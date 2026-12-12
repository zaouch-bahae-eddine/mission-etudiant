import { cursorPage, decodeCursor, encodeCursor } from '../pagination/cursor.js';
import { InjectRedis } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import { verificationChannel } from '../notifications/notification.js';
import { type ArgumentsHost, Catch, Logger, UseFilters } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectConnection } from '@nestjs/sequelize';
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
import { s3ManagerService } from '../s3/s3-manager.service.js';
import { UsersService } from '../users/users.service.js';
import { ConversationParticipantsRepository } from './conversation-participants.repository.js';
import { ConversationsRepository } from './conversations.repository.js';
import { decodePhoto, encodeLocation, encodePhoto, locationSchema, serializeMessage, textMessageContent } from './message-content.js';
import type { Message } from './message.model.js';
import { MessagingService } from './messaging.service.js';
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
    cursor: z.string().max(2048).optional(),
    limit: z.number().int().min(1).max(100).default(50),
});
const listSchema = z.object({
    cursor: z.string().max(2048).optional(),
    conversationId: id.optional(),
    recipientId: id.optional(),
    missionIds: z.array(id).min(1).max(12).optional(),
    search: z.string().trim().max(120).optional(),
    unreadOnly: z.boolean().optional(),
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
        private readonly messaging: MessagingService,
        @InjectRedis() private readonly redis: Redis,
    ) {}

    notify(userId: number, event: 'notification:new' | 'notification:read', payload?: object) {
        this.namespace.to(userRoom(String(userId))).emit(event, payload);
    }

    private verificationSubscriber?: Redis;

    onModuleDestroy() {
        this.verificationSubscriber?.disconnect();
    }

    afterInit(namespace: Namespace): void {
        const subscriber = this.redis.duplicate({ enableOfflineQueue: true });
        this.verificationSubscriber = subscriber;
        subscriber.on('message', (channel, raw) => {
            if (channel !== verificationChannel) return;
            try {
                const { userId, notice } = JSON.parse(raw);
                if (Number.isSafeInteger(userId) && ['ACCOUNT_VERIFIED', 'ACCOUNT_REJECTED', 'ACCOUNT_MANUAL_REVIEW'].includes(notice?.type)) {
                    this.notify(userId, 'notification:new', notice);
                }
            } catch {
                Logger.warn('Invalid verification notification', MessagingGateway.name);
            }
        });
        subscriber.on('ready', () => {
            void subscriber.subscribe(verificationChannel).catch(() =>
                Logger.warn('Unable to subscribe to verification decisions', MessagingGateway.name));
        });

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

        const { conversation, message, targetId, created } = await this.messaging.start(senderId, missionId, recipientId, content);

        const audience = this.namespace.to([userRoom(senderId), userRoom(targetId)]);
        const payload = serializeMessage(message);
        if (created) audience.emit('conversation:new', { conversation });
        audience.emit('message:new', payload);
        return { conversation, message: payload };
    }

    @SubscribeMessage('conversation:list')
    async list(@ConnectedSocket() socket: Socket, @MessageBody() body?: unknown) {
        const parsed = listSchema.safeParse(body ?? {});
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        return this.messaging.list(this.requireUser(socket), parsed.data);
    }

    @SubscribeMessage('message:send')
    async send(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
        const parsed = sendSchema.safeParse(body);
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        const { conversationId, content, photo, location } = parsed.data;
        const senderId = await this.requireParticipant(socket, conversationId);
        const key = photo && await this.uploadPhoto(photo);
        const storedContent = key ? encodePhoto(key, content) : location ? encodeLocation(location, content) : content;
        if (storedContent === undefined) throw new WsException('INVALID_PAYLOAD');
        let sent: Awaited<ReturnType<MessagingService['send']>>;
        try {
            sent = await this.messaging.send(conversationId, senderId, storedContent);
        } catch (error) {
            if (key) await this.storage.deleteFile(key, photoBucket).catch(() => undefined);
            throw error;
        }

        const payload = await this.serializeForClient(sent.message);
        this.namespace.to(sent.recipients.map(userRoom))
            .emit('message:new', payload);
        return { message: payload };
    }

    @SubscribeMessage('message:history')
    async history(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
        const parsed = historySchema.safeParse(body);
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        const { conversationId, cursor, limit } = parsed.data;
        await this.requireParticipant(socket, conversationId);
        const scope = `messages:${conversationId}`;
        const beforeId = decodeCursor(cursor, scope, id, () => new WsException('INVALID_PAYLOAD'));
        const rows = await this.messages.findByConversationId(conversationId, { limit: limit + 1, beforeId });
        const { items, nextCursor } = cursorPage(rows, limit, (message) => encodeCursor(scope, message.id));
        return {
            messages: await Promise.all(items.map((message) => this.serializeForClient(message))),
            nextCursor,
        };
    }

    @SubscribeMessage('message:read')
    async read(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
        const parsed = readSchema.safeParse(body);
        if (!parsed.success) throw new WsException('INVALID_PAYLOAD');
        const { conversationId, messageId } = parsed.data;
        const userId = await this.requireParticipant(socket, conversationId);
        const recipients = await this.messaging.markRead(conversationId, userId, messageId);
        if (recipients.length) {
            this.namespace.to(recipients.map(userRoom)).emit('message:read', { conversationId, messageId, userId });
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
