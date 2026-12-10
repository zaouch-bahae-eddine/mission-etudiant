import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CacheService } from '../cache/cache.service.js';

const keyForUser = (userId: string | number) => `messaging:conversations:v2:${userId}`;
const ttlSeconds = 300;

@Injectable()
export class ConversationCacheService {
    private readonly logger = new Logger(ConversationCacheService.name);

    constructor(
        @InjectConnection() private readonly sequelize: Sequelize,
        private readonly cache: CacheService,
    ) {}

    list(userId: string) {
        return this.cache.getOrSet(keyForUser(userId), () => this.load(userId), ttlSeconds, { protectInvalidation: true });
    }

    async invalidateUsers(userIds: readonly (string | number)[]) {
        const keys = [...new Set(userIds.map(keyForUser))];
        if (keys.length) await this.cache.invalidate(...keys);
    }

    async invalidateForMission(missionId: number) {
        const participants = await this.sequelize.query<{ userId: string }>(`
            SELECT DISTINCT p.user_id::text AS "userId"
            FROM conversations c
            JOIN conversation_participants p ON p.conversation_id = c.id AND p.deleted_at IS NULL
            WHERE c.mission_id = :missionId AND c.deleted_at IS NULL
        `, { replacements: { missionId }, type: QueryTypes.SELECT }).catch(() => {
            this.logger.error('Impossible de trouver les participants pour invalider le cache de la mission.');
            return [];
        });
        await this.invalidateUsers(participants.map(({ userId }) => userId));
    }

    async invalidateForUser(changedUserId: number) {
        const participants = await this.sequelize.query<{ userId: string }>(`
            SELECT DISTINCT p.user_id::text AS "userId"
            FROM conversation_participants changed
            JOIN conversations c ON c.id = changed.conversation_id AND c.deleted_at IS NULL
            JOIN conversation_participants p ON p.conversation_id = c.id AND p.deleted_at IS NULL
            WHERE changed.user_id = :changedUserId AND changed.deleted_at IS NULL
        `, { replacements: { changedUserId }, type: QueryTypes.SELECT }).catch(() => {
            this.logger.error('Impossible de trouver les participants pour invalider le cache des profils.');
            return [];
        });
        await this.invalidateUsers(participants.map(({ userId }) => userId));
    }

    private load(userId: string) {
        return this.sequelize.query<{
            id: string;
            missionCategoryId: number | null;
            recipientAvatarKey: string | null;
            unreadCount: string;
            lastMessageId: string | null;
            lastSenderId: string | null;
            lastContent: string | null;
            lastCreatedAt: Date | string | null;
        }>(`
            SELECT c.id::text, c.mission_id::text AS "missionId", m.title AS "missionTitle", m.category_id AS "missionCategoryId",
                m.description AS "missionDescription", m.location AS "missionLocation",
                m.datetime AS "missionDatetime", m.price AS "missionPrice",
                (m.deleted_at IS NULL) AS "missionAvailable",
                other.user_id::text AS "recipientId",
                other.last_read_message_id::text AS "recipientLastReadMessageId",
                me.last_read_message_id::text AS "lastReadMessageId",
                concat_ws(' ', u.first_name, u.last_name) AS "recipientName",
                EXISTS (SELECT 1 FROM student_profiles p WHERE p.user_id = other.user_id) AS "recipientHasPublicProfile",
                u.avatar_key AS "recipientAvatarKey",
                latest.id::text AS "lastMessageId", latest.sender_id::text AS "lastSenderId",
                latest.content AS "lastContent", latest.created_at AS "lastCreatedAt",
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
                SELECT id, sender_id, content, created_at FROM messages WHERE conversation_id = c.id AND deleted_at IS NULL
                ORDER BY id DESC LIMIT 1
            ) latest ON TRUE
            WHERE me.user_id = :userId AND me.deleted_at IS NULL
            ORDER BY latest.id DESC NULLS LAST, c.id DESC
        `, { replacements: { userId }, type: QueryTypes.SELECT });
    }
}
