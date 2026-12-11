import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { WsException } from '@nestjs/websockets';
import { z } from 'zod';
import { decodeCursor, encodeCursor } from '../pagination/cursor.js';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Mission } from '../missions/mission.model.js';
import { User } from '../users/user.model.js';
import { UsersService } from '../users/users.service.js';
import { ConversationCacheService } from './conversation-cache.service.js';
import { ConversationParticipantsRepository } from './conversation-participants.repository.js';
import { ConversationsRepository } from './conversations.repository.js';
import { decodePhoto, encodeMissionShare, serializeMessage } from './message-content.js';
import { Message } from './message.model.js';
import { MessagesRepository } from './messages.repository.js';

@Injectable()
export class MessagingService {
    constructor(
        @InjectConnection() private readonly sequelize: Sequelize,
        @InjectModel(Mission) private readonly missions: typeof Mission,
        @InjectModel(User) private readonly userModel: typeof User,
        private readonly users: UsersService,
        private readonly conversations: ConversationsRepository,
        private readonly participants: ConversationParticipantsRepository,
        private readonly messages: MessagesRepository,
        private readonly conversationCache: ConversationCacheService,
    ) {}

    async list(userId: string, { cursor, conversationId, recipientId, missionIds, search, unreadOnly }: {
        cursor?: string; conversationId?: string; recipientId?: string; missionIds?: string[]; search?: string; unreadOnly?: boolean;
    } = {}) {
        const normalizedSearch = search?.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
        const scope = JSON.stringify([
            'conversations', userId, conversationId, recipientId, missionIds, normalizedSearch,
            ...(unreadOnly ? [true] : []),
        ]);
        const bigintId = z.string().regex(/^(0|[1-9]\d{0,18})$/)
            .refine((id) => id.length < 19 || id <= '9223372036854775807');
        const boundary = decodeCursor(cursor, scope, z.object({
            messageId: bigintId, conversationId: bigintId,
        }), () => new WsException('INVALID_PAYLOAD'));
        const { rows, hasMore } = await this.conversationCache.list(userId, {
            boundary, conversationId, recipientId, missionIds, search: normalizedSearch, unreadOnly,
        });
        const last = rows.at(-1);
        const nextCursor = hasMore && last ? encodeCursor(scope, {
            messageId: last.lastMessageId ?? '0', conversationId: last.id,
        }) : null;
        const conversations = await Promise.all(rows.map(async ({
            recipientAvatarKey, unreadCount, lastMessageId, lastSenderId, lastContent, lastCreatedAt, ...conversation
        }) => ({
            ...conversation,
            unreadCount: Number(unreadCount),
            recipientAvatarUrl: await this.users.getAvatarUrl(recipientAvatarKey).catch(() => null),
            lastMessage: lastMessageId && lastSenderId && lastContent !== null && lastCreatedAt
                ? this.preview(Message.build({
                    id: lastMessageId, conversationId: conversation.id, senderId: lastSenderId,
                    content: lastContent, createdAt: new Date(lastCreatedAt),
                }))
                : null,
        })));
        return { userId, conversations, nextCursor };
    }

    async start(senderId: string, missionId: string, recipientId?: string, content?: string) {
        const { conversation, message, targetId, created } = await this.sequelize.transaction(async (transaction) => {
            const mission = await this.missions.findByPk(missionId, {
                transaction,
                lock: transaction.LOCK.UPDATE,
            });
            if (!mission) throw new WsException('MISSION_NOT_FOUND');

            const ownerId = String(mission.authorId);
            const isOwner = senderId === ownerId;
            if (!isOwner && recipientId !== undefined && recipientId !== ownerId) {
                throw new WsException({status: 'FORBIDDEN' , message: 'Vous pouver duscuter autoure d\'une mission'});
            }

            const targetId = isOwner ? recipientId : ownerId;
            const firstContent = isOwner ? encodeMissionShare(missionId, content) : content;
            if (!targetId || targetId === senderId || firstContent === undefined) {
                throw new WsException('INVALID_PAYLOAD');
            }
            if (!await this.userModel.findByPk(targetId, { attributes: ['id'], transaction })) {
                throw new WsException('RECIPIENT_NOT_FOUND');
            }

            const existing = await this.sequelize.query<{ id: string }>(`
                SELECT c.id
                FROM conversations c
                JOIN conversation_participants sender ON sender.conversation_id = c.id
                    AND sender.user_id = :senderId AND sender.deleted_at IS NULL
                JOIN conversation_participants recipient ON recipient.conversation_id = c.id
                    AND recipient.user_id = :targetId AND recipient.deleted_at IS NULL
                WHERE c.mission_id = :missionId AND c.deleted_at IS NULL
                ORDER BY c.id DESC LIMIT 1
            `, { replacements: { missionId, senderId, targetId }, transaction, type: QueryTypes.SELECT });
            let conversation = existing[0] && await this.conversations.findById(existing[0].id, transaction);
            const created = !conversation;
            if (!conversation) {
                conversation = await this.conversations.create(missionId, transaction);
                await this.participants.create(conversation.id, senderId, transaction);
                await this.participants.create(conversation.id, targetId, transaction);
            }
            const message = await this.messages.create({
                conversationId: conversation.id,
                senderId,
                content: firstContent,
            }, transaction);
            return { conversation, message, targetId, created };
        });
        await this.conversationCache.invalidateUsers([senderId, targetId]);
        return { conversation, message, targetId, created };
    }

    async send(conversationId: string, senderId: string, content: string) {
        const { message, recipients } = await this.sequelize.transaction(async (transaction) => {
            const participants = await this.participants.findByConversationId(conversationId, transaction);
            const message = await this.messages.create({ conversationId, senderId, content }, transaction);
            return { message, recipients: participants.map(({ userId }) => userId) };
        });
        await this.conversationCache.invalidateUsers(recipients);
        return { message, recipients };
    }

    async markRead(conversationId: string, userId: string, messageId: string) {
        const message = await this.messages.findById(messageId);
        if (!message || message.conversationId !== conversationId || message.senderId === userId) {
            throw new WsException('INVALID_PAYLOAD');
        }
        const recipients = await this.sequelize.transaction(async (transaction) => {
            if (!await this.participants.markRead(conversationId, userId, messageId, transaction)) return [];
            const participants = await this.participants.findByConversationId(conversationId, transaction);
            return participants.map((participant) => participant.userId);
        });
        if (recipients.length) await this.conversationCache.invalidateUsers(recipients);
        return recipients;
    }

    private preview(message: Message) {
        const photo = decodePhoto(message.content);
        const data = serializeMessage(message);
        return photo ? { ...data, content: { type: 'photo', url: null, text: photo.text } } : data;
    }
}
