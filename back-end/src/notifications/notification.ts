import { QueryTypes, type Transaction } from 'sequelize';
import type { Sequelize } from 'sequelize-typescript';

export const verificationChannel = 'notifications:student-verification';

export async function insertNotification(
    db: Sequelize, transaction: Transaction, userId: number, actorId: number | null, type: string, data: object,
) {
    const [notice] = await db.query<{ id: string; type: string; data: object; createdAt: Date; readAt: null }>(`
        INSERT INTO notifications (user_id, actor_id, type, data)
        VALUES ($1, $2, $3, $4::jsonb)
        RETURNING id, type, data, created_at AS "createdAt", read_at AS "readAt"
    `, {
        bind: [userId, actorId, type, JSON.stringify(data)],
        transaction, type: QueryTypes.SELECT,
    });
    return notice;
}
