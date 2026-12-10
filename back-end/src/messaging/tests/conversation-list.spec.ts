import type { Socket } from 'socket.io';
import { getRedisConnectionToken } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import { getTestingModule } from '../../test/setup.js';
import { MissionSpecHelper } from '../../missions/tests/mission-spec-helper.js';
import { MissionsService } from '../../missions/missions.service.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { UsersService } from '../../users/users.service.js';
import { Conversation } from '../conversation.model.js';
import { ConversationParticipant } from '../conversation-participant.model.js';
import { encodePhoto } from '../message-content.js';
import { Message } from '../message.model.js';
import { MessagingGateway } from '../messaging.gateway.js';
import { MessagingService } from '../messaging.service.js';
import { CacheService } from '../../cache/cache.service.js';

it('returns the latest message and unread count without exposing a photo key', async () => {
    const module = getTestingModule();
    const helper = new UserSpecHelper();
    const recipient = await helper.createUserSpec();
    const sender = await helper.createUserSpec();
    const mission = await new MissionSpecHelper().createMissionSpec({ authorId: sender.id });
    const conversation = await Conversation.create({ missionId: mission.id });
    const key = 'message-photos/45aed60e-0b0c-4c36-8a9a-e868317fbb20.png';
    const userId = String(recipient.id);
    const senderId = String(sender.id);
    const redis = module.get<Redis>(getRedisConnectionToken());
    const recipientKey = `messaging:conversations:v2:${userId}`;
    const senderKey = `messaging:conversations:v2:${senderId}`;
    const service = module.get(MessagingService);
    const socket = { data: { userId, expiresAt: Date.now() + 60_000 } } as Socket;
    try {
        await ConversationParticipant.bulkCreate([
            { conversationId: conversation.id, userId },
            { conversationId: conversation.id, userId: String(sender.id) },
        ]);
        await Message.create({ conversationId: conversation.id, senderId: sender.id, content: 'Premier message' });
        const latest = await Message.create({
            conversationId: conversation.id, senderId: sender.id, content: encodePhoto(key, 'Photo du lieu'),
        });
        const result = await module.get(MessagingGateway).list(socket);
        const cached = result.conversations.find(({ id }) => id === conversation.id);
        expect(cached).toMatchObject({
            unreadCount: 2,
            lastMessage: {
                id: latest.id,
                conversationId: conversation.id,
                senderId: String(sender.id),
                content: { type: 'photo', url: null, text: 'Photo du lieu' },
            },
        });
        expect(JSON.stringify(cached)).not.toContain(key);
        expect(await redis.ttl(recipientKey)).toBeGreaterThanOrEqual(299);
        expect(await redis.ttl(recipientKey)).toBeLessThanOrEqual(300);
        await service.list(senderId);
        await Message.create({ conversationId: conversation.id, senderId, content: 'Écriture directe' });
        expect((await service.list(userId)).conversations[0]?.unreadCount).toBe(2);
        const get = vi.spyOn(redis, 'get').mockRejectedValueOnce(new Error('Redis indisponible'));
        try {
            expect((await service.list(userId)).conversations[0]?.unreadCount).toBe(3);
        } finally {
            get.mockRestore();
        }

        const { message } = await service.send(conversation.id, senderId, 'Dernier message');
        expect(await redis.mget(recipientKey, senderKey)).toEqual([null, null]);
        expect((await service.list(userId)).conversations[0]?.unreadCount).toBe(4);
        await service.list(senderId);
        await service.markRead(conversation.id, userId, message.id);
        expect(await redis.mget(recipientKey, senderKey)).toEqual([null, null]);
        expect((await service.list(userId)).conversations[0]?.unreadCount).toBe(0);
        expect((await service.list(senderId)).conversations[0]).toMatchObject({
            recipientLastReadMessageId: message.id,
        });

        await service.start(senderId, String(mission.id), userId, 'Nouveau partage');
        expect(await redis.mget(recipientKey, senderKey)).toEqual([null, null]);
        await service.list(userId);
        await service.list(senderId);
        await module.get(MissionsService).update(mission.id, { title: 'Mission modifiée' }, sender.id);
        expect(await redis.mget(recipientKey, senderKey)).toEqual([null, null]);
        expect((await service.list(userId)).conversations[0]).toMatchObject({ missionTitle: 'Mission modifiée' });
    } finally {
        await redis.del(recipientKey, senderKey);
        await ConversationParticipant.destroy({ where: { conversationId: conversation.id }, force: true });
        await Message.destroy({ where: { conversationId: conversation.id }, force: true });
        await conversation.destroy({ force: true });
        await mission.destroy({ force: true });
        await module.get(UsersService).delete(recipient.id);
        await module.get(UsersService).delete(sender.id);
    }
});

it('does not refill an invalidated conversation key with an in-flight snapshot', async () => {
    const module = getTestingModule();
    const cache = module.get(CacheService);
    const key = `test:messaging:conversations:${crypto.randomUUID()}`;
    const guarded = { protectInvalidation: true };
    const old = Promise.withResolvers<string>();
    const started = Promise.withResolvers<void>();
    const request = cache.getOrSet(key, () => {
        started.resolve();
        return old.promise;
    }, 300, guarded);
    try {
        await started.promise;
        await cache.invalidate(key);
        expect(await cache.getOrSet(key, async () => 'new', 300, guarded)).toBe('new');
        old.resolve('old');
        expect(await request).toBe('old');
        expect(await cache.getOrSet(key, async () => 'unexpected', 300, guarded)).toBe('new');
    } finally {
        old.resolve('old');
        await request;
        await cache.invalidate(key);
    }
});
