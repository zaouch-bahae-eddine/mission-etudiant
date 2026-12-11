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
    const extraIds: string[] = [];
    const key = 'message-photos/45aed60e-0b0c-4c36-8a9a-e868317fbb20.png';
    const userId = String(recipient.id);
    const senderId = String(sender.id);
    const redis = module.get<Redis>(getRedisConnectionToken());
    const recipientKey = `messaging:conversation-page:${userId}`;
    const senderKey = `messaging:conversation-page:${senderId}`;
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
        const gateway = module.get(MessagingGateway);
        const firstPage = await gateway.history(socket, { conversationId: conversation.id, limit: 1 });
        expect(firstPage.messages.map(({ id }) => id)).toEqual([latest.id]);
        expect(firstPage.nextCursor).toEqual(expect.any(String));
        const lastPage = await gateway.history(socket, {
            conversationId: conversation.id, limit: 1, cursor: firstPage.nextCursor,
        });
        expect(lastPage.messages.map(({ content }) => content)).toEqual(['Premier message']);
        expect(lastPage.nextCursor).toBeNull();

        const result = await gateway.list(socket);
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
        expect((await gateway.list(socket, { unreadOnly: true })).conversations.map(({ id }) => id))
            .toEqual([conversation.id]);
        expect((await service.list(senderId, { unreadOnly: true })).conversations).toEqual([]);
        expect(await redis.ttl(recipientKey)).toBeGreaterThanOrEqual(299);
        expect(await redis.ttl(recipientKey)).toBeLessThanOrEqual(300);
        await service.list(senderId);
        await Message.create({ conversationId: conversation.id, senderId, content: 'Écriture directe' });
        expect((await service.list(userId)).conversations[0]?.unreadCount).toBe(2);
        const claim = vi.spyOn(redis, 'eval').mockRejectedValueOnce(new Error('Redis indisponible'));
        try {
            expect((await service.list(userId)).conversations[0]?.unreadCount).toBe(3);
        } finally {
            claim.mockRestore();
        }

        const { message } = await service.send(conversation.id, senderId, 'Dernier message');
        expect(await redis.mget(recipientKey, senderKey)).toEqual([null, null]);
        expect((await service.list(userId)).conversations[0]?.unreadCount).toBe(4);
        await service.list(senderId);
        await service.markRead(conversation.id, userId, message.id);
        expect(await redis.mget(recipientKey, senderKey)).toEqual([null, null]);
        expect((await service.list(userId)).conversations[0]?.unreadCount).toBe(0);
        expect((await gateway.list(socket, { unreadOnly: true })).conversations).toEqual([]);
        expect((await service.list(senderId)).conversations[0]).toMatchObject({
            recipientLastReadMessageId: message.id,
        });

        const afterRead = await redis.mget(recipientKey, senderKey);
        expect(await service.markRead(conversation.id, userId, message.id)).toEqual([]);
        expect(await redis.mget(recipientKey, senderKey)).toEqual(afterRead);

        await service.start(senderId, String(mission.id), userId, 'Nouveau partage');
        expect(await redis.mget(recipientKey, senderKey)).toEqual([null, null]);
        await service.list(userId);
        await service.list(senderId);
        await module.get(MissionsService).update(mission.id, { title: 'Mission modifiée' }, sender.id);
        expect(await redis.mget(recipientKey, senderKey)).toEqual([null, null]);
        expect((await service.list(userId)).conversations[0]).toMatchObject({ missionTitle: 'Mission modifiée' });
        const extra = await Conversation.bulkCreate(Array.from({ length: 20 }, () => ({ missionId: mission.id })));
        extraIds.push(...extra.map(({ id }) => id));
        await ConversationParticipant.bulkCreate(extraIds.map((conversationId) => ({ conversationId, userId })));
        const first = await gateway.list(socket, { missionIds: [String(mission.id)] });
        expect(first.conversations).toHaveLength(20);
        expect(first.conversations[0]?.id).toBe(conversation.id);
        expect(first.nextCursor).toEqual(expect.any(String));
        const last = await gateway.list(socket, { missionIds: [String(mission.id)], cursor: first.nextCursor });
        expect(last.conversations.map(({ id }) => id)).toEqual([extraIds[0]]);
        expect(last.nextCursor).toBeNull();
        await redis.del(recipientKey);
        const firstUnfiltered = await gateway.list(socket);
        expect(firstUnfiltered.conversations).toHaveLength(20);
        const cachedPage = await redis.get(recipientKey);
        expect(JSON.parse(cachedPage!)).toMatchObject({ rows: expect.any(Array), hasMore: true });
        expect(JSON.parse(cachedPage!).rows).toHaveLength(20);
        await gateway.list(socket, { cursor: firstUnfiltered.nextCursor });
        await gateway.list(socket, { search: sender.firstName });
        expect(await redis.get(recipientKey)).toBe(cachedPage);
    } finally {
        await redis.del(recipientKey, senderKey);
        if (extraIds.length) {
            await ConversationParticipant.destroy({ where: { conversationId: extraIds }, force: true });
            await Conversation.destroy({ where: { id: extraIds }, force: true });
        }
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
    const old = Promise.withResolvers<string>();
    const started = Promise.withResolvers<void>();
    const request = cache.getOrSet(key, () => {
        started.resolve();
        return old.promise;
    }, 300);
    try {
        await started.promise;
        await cache.invalidate(key);
        expect(await cache.getOrSet(key, async () => 'new', 300)).toBe('new');
        old.resolve('old');
        expect(await request).toBe('old');
        expect(await cache.getOrSet(key, async () => 'unexpected', 300)).toBe('new');
    } finally {
        old.resolve('old');
        await request;
        await cache.invalidate(key);
    }
});
