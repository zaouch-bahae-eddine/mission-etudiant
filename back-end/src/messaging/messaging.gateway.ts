import { type ArgumentsHost, Catch, UseFilters } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import {
    BaseWsExceptionFilter,
    ConnectedSocket,
    MessageBody,
    type OnGatewayInit,
    SubscribeMessage,
    WebSocketGateway,
    WebSocketServer,
    WsException,
} from '@nestjs/websockets';
import { Sequelize } from 'sequelize-typescript';
import { QueryTypes } from 'sequelize';
import { fileTypeFromBuffer } from 'file-type';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import { Mission } from '../missions/mission.model.js';
import { User } from '../users/user.model.js';
import { s3ManagerService } from '../s3/s3-manager.service.js';
import { UsersService } from '../users/users.service.js';
import { ConversationParticipantsRepository } from './conversation-participants.repository.js';
import { ConversationsRepository } from './conversations.repository.js';
import { decodePhoto, encodeLocation, encodeMissionShare, encodePhoto, locationSchema, serializeMessage, textMessageContent } from './message-content.js';
import type { Message } from './message.model.js';
import { MessagesRepository } from './messages.repository.js';

const id = z.string().regex(/^[1-9]\d{0,18}$/)
    .refine((value) => value.length < 19 || value <= '9223372036854775807');
const startSchema = z.object({
    missionId: id.refine((value) => Number(value) <= 2147483647),
    recipientId: id.refine((value) => Number(value) <= 2147483647).optional(),
    content: textMessageContent.optional(),
});
const photoBucket = 'AWS_AVATAR_BUCKET';
const maxPhotoBytes = 700 * 1024;
const photoMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const sendSchema = z.object({
    conversationId: id,
    content: textMessageContent.optional(),
    photo: z.custom<Buffer>((value) => Buffer.isBuffer(value) && value.length > 0 && value.length <= maxPhotoBytes).optional(),
    location: locationSchema.optional(),
}).refine(({ content, photo, location }) => !(photo && location) && (content !== undefined || photo !== undefined || location !== undefined));
const historySchema = z.object({
    conversationId: id,
    beforeId: id.optional(),
    limit: z.number().int().min(1).max(100).default(50),
});
const readSchema = z.object({ conversationId: id, messageId: id });
const writingSchema = z.object({
    conversationId: id,
    writing: z.boolean(),
});

function userRoom(userId: string): string {
    return `user:${userId}`;
}

@Catch(WsException)
class MessagingExceptionFilter extends BaseWsExceptionFilter {
    catch(exception: WsException, host: ArgumentsHost) {
        const ack: unknown = host.getArgByIndex(2);
        if (typeof ack !== 'function') return super.catch(exception, host);
        const error = exception.getError();
        ack({ error: typeof error === 'string' ? error : 'FORBIDDEN' });
    }
}

@UseFilters(MessagingExceptionFilter)
@WebSocketGateway({
    namespace: '/messaging',
    cors: {
        origin: (origin, callback) => {
            const allowedOrigins = process.env.MESSAGING_CORS_ORIGINS?.split(',')
                .map((value) => value.trim()) ?? [];
            callback(null, origin !== undefined && allowedOrigins.includes(origin));
        },
    },
})
export class MessagingGateway implements OnGatewayInit<Namespace> {
    @WebSocketServer()
    private namespace: Namespace;

    constructor(
        private readonly jwt: JwtService,
        private readonly users: UsersService,
        private readonly conversations: ConversationsRepository,
        private readonly participants: ConversationParticipantsRepository,
        private readonly messages: MessagesRepository,
        private readonly storage: s3ManagerService,
        @InjectConnection() private readonly sequelize: Sequelize,
        @InjectModel(Mission) private readonly missions: typeof Mission,
        @InjectModel(User) private readonly userModel: typeof User,
    ) {}

    afterInit(namespace: Namespace): void {
        namespace.use(async (socket, next) => {
            try {
                const token: unknown = socket.handshake.auth.token;
                if (typeof token !== 'string') throw new Error();

                const { sub, type, exp } = await this.jwt.verifyAsync<{
                    sub: number;
                    type: string;
                    exp: number;
                }>(token);
                if (type !== 'access' || !Number.isSafeInteger(sub) || sub <= 0 ||
                    !Number.isSafeInteger(exp) || !await this.users.findOne(sub)) {
                    throw new Error();
                }

                const remainingMs = exp * 1000 - Date.now();
                if (remainingMs <= 0) throw new Error();

                const userId = String(sub);
                socket.data.userId = userId;
                socket.data.expiresAt = exp * 1000;
                const expiration = setTimeout(() => socket.disconnect(), remainingMs);
                socket.once('disconnect', () => clearTimeout(expiration));
            } catch {
                next(new Error('UNAUTHORIZED'));
                return;
            }
            next();
        });
        namespace.on('connection', (socket) => {
            void socket.join(userRoom(socket.data.userId));
        });
    }

    @SubscribeMessage('conversation:start')
    async start(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
        const parsed = startSchema.safeParse(body);
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        const senderId = this.requireUser(socket);
        const { missionId, recipientId, content } = parsed.data;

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

        const audience = this.namespace.to([userRoom(senderId), userRoom(targetId)]);
        const payload = serializeMessage(message);
        if (created) audience.emit('conversation:new', { conversation });
        audience.emit('message:new', payload);
        return { conversation, message: payload };
    }

    @SubscribeMessage('conversation:list')
    async list(@ConnectedSocket() socket: Socket) {
        const userId = this.requireUser(socket);
        const rows = await this.sequelize.query<{ recipientAvatarKey: string | null; unreadCount: string }>(`
            SELECT c.id::text, c.mission_id::text AS "missionId", m.title AS "missionTitle",
                m.description AS "missionDescription", m.location AS "missionLocation",
                m.datetime AS "missionDatetime", m.price AS "missionPrice",
                (m.deleted_at IS NULL) AS "missionAvailable",
                other.user_id::text AS "recipientId",
                other.last_read_message_id::text AS "recipientLastReadMessageId",
                me.last_read_message_id::text AS "lastReadMessageId",
                concat_ws(' ', u.first_name, u.last_name) AS "recipientName",
                EXISTS (SELECT 1 FROM student_profiles p WHERE p.user_id = other.user_id) AS "recipientHasPublicProfile",
                u.avatar_key AS "recipientAvatarKey",
                (
                    SELECT COUNT(*) FROM messages unread
                    WHERE unread.conversation_id = c.id AND unread.deleted_at IS NULL
                        AND unread.sender_id <> me.user_id
                        AND unread.id > COALESCE(me.last_read_message_id, 0)
                ) AS "unreadCount"
            FROM conversation_participants me
            JOIN conversations c ON c.id = me.conversation_id AND c.deleted_at IS NULL
            JOIN missions m ON m.id = c.mission_id
            LEFT JOIN conversation_participants other ON other.conversation_id = c.id
                AND other.user_id <> me.user_id AND other.deleted_at IS NULL
            LEFT JOIN users u ON u.id = other.user_id
            LEFT JOIN LATERAL (
                SELECT id FROM messages WHERE conversation_id = c.id AND deleted_at IS NULL
                ORDER BY id DESC LIMIT 1
            ) latest ON TRUE
            WHERE me.user_id = :userId AND me.deleted_at IS NULL
            ORDER BY latest.id DESC NULLS LAST, c.id DESC
        `, { replacements: { userId }, type: QueryTypes.SELECT });
        const conversations = await Promise.all(rows.map(async ({ recipientAvatarKey, unreadCount, ...conversation }) => ({
            ...conversation,
            unreadCount: Number(unreadCount),
            recipientAvatarUrl: await this.users.getAvatarUrl(recipientAvatarKey).catch(() => null),
        })));
        return { userId, conversations };
    }

    @SubscribeMessage('message:send')
    async send(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
        const parsed = sendSchema.safeParse(body);
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        const { conversationId, content, photo, location } = parsed.data;
        const senderId = await this.requireParticipant(socket, conversationId);
        const recipients = await this.participants.findByConversationId(conversationId);
        const key = photo && await this.uploadPhoto(photo);
        const storedContent = key ? encodePhoto(key, content) : location ? encodeLocation(location, content) : content;
        if (storedContent === undefined) throw new WsException('INVALID_PAYLOAD');
        let message: Message;
        try {
            message = await this.messages.create({ conversationId, senderId, content: storedContent });
        } catch (error) {
            if (key) await this.storage.deleteFile(key, photoBucket).catch(() => undefined);
            throw error;
        }

        const payload = await this.serializeForClient(message);
        this.namespace.to(recipients.map(({ userId }) => userRoom(userId)))
            .emit('message:new', payload);
        return { message: payload };
    }

    @SubscribeMessage('message:history')
    async history(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
        const parsed = historySchema.safeParse(body);
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        const { conversationId, ...pagination } = parsed.data;
        await this.requireParticipant(socket, conversationId);
        const messages = await this.messages.findByConversationId(conversationId, pagination);
        return { messages: await Promise.all(messages.map((message) => this.serializeForClient(message))) };
    }

    @SubscribeMessage('message:read')
    async read(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
        const parsed = readSchema.safeParse(body);
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        const { conversationId, messageId } = parsed.data;
        const userId = await this.requireParticipant(socket, conversationId);
        const message = await this.messages.findById(messageId);
        if (!message || message.conversationId !== conversationId || message.senderId === userId) {
            throw new WsException('INVALID_PAYLOAD');
        }
        if (await this.participants.markRead(conversationId, userId, messageId)) {
            const participants = await this.participants.findByConversationId(conversationId);
            this.namespace.to(participants.map((participant) => userRoom(participant.userId)))
                .emit('message:read', { conversationId, messageId, userId });
        }
        return { ok: true };
    }

    @SubscribeMessage('message:unread')
    async unread(@ConnectedSocket() socket: Socket) {
        const userId = this.requireUser(socket);
        const [result] = await this.sequelize.query<{ total: string }>(`
            SELECT COUNT(*) AS total
            FROM conversation_participants p
            JOIN conversations c ON c.id = p.conversation_id AND c.deleted_at IS NULL
            JOIN messages m ON m.conversation_id = c.id
                AND m.deleted_at IS NULL AND m.sender_id <> p.user_id
                AND m.id > COALESCE(p.last_read_message_id, 0)
            WHERE p.user_id = :userId AND p.deleted_at IS NULL
        `, { replacements: { userId }, type: QueryTypes.SELECT });
        return { count: Number(result?.total ?? 0), userId };
    }

    @SubscribeMessage('writing')
    async writing(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
        const parsed = writingSchema.safeParse(body);
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        const { conversationId, writing } = parsed.data;
        const userId = await this.requireParticipant(socket, conversationId);
        const participants = await this.participants.findByConversationId(conversationId);
        const rooms = participants
            .filter((participant) => participant.userId !== userId)
            .map((participant) => userRoom(participant.userId));

        if (rooms.length > 0) {
            this.namespace.to(rooms).emit('writing', { conversationId, userId, writing });
        }
        return { ok: true };
    }

    private requireUser(socket: Socket): string {
        const { userId, expiresAt } = socket.data;
        if (typeof userId !== 'string' || Date.now() >= expiresAt) {
            throw new WsException('UNAUTHORIZED');
        }
        return userId;
    }

    private async uploadPhoto(buffer: Buffer): Promise<string> {
        const type = await fileTypeFromBuffer(buffer).catch(() => undefined);
        if (!type || !photoMimeTypes.has(type.mime)) throw new WsException('INVALID_PHOTO');
        return this.storage.uploadFile({
            buffer, mimetype: type.mime, originalname: `photo.${type.ext}`,
        }, photoBucket, 'message-photos/').catch(() => {
            throw new WsException('PHOTO_UPLOAD_FAILED');
        });
    }

    private async serializeForClient(message: Message) {
        const photo = decodePhoto(message.content);
        const data = serializeMessage(message);
        if (!photo) return data;
        const url = await this.storage.signDownloadUrl(photo.key, photoBucket, 3600).catch(() => null);
        return { ...data, content: { type: 'photo', url, text: photo.text } };
    }

    private async requireParticipant(socket: Socket, conversationId: string): Promise<string> {
        const userId = this.requireUser(socket);
        const [conversation, participant] = await Promise.all([
            this.conversations.findById(conversationId),
            this.participants.findOne(conversationId, userId),
        ]);
        if (!conversation || !participant) throw new WsException('FORBIDDEN');
        return userId;
    }
}
