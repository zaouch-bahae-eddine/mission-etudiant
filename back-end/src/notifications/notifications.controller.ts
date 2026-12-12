import { BadRequestException, Controller, Get, Header, HttpCode, Inject, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { z } from 'zod';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';
import { cursorPage, decodeCursor, encodeCursor } from '../pagination/cursor.js';
import type { User } from '../users/user.model.js';
import { MessagingGateway } from '../messaging/messaging.gateway.js';

const idSchema = z.string().regex(/^[1-9]\d{0,18}$/).refine(id => id.length < 19 || id <= '9223372036854775807');
const pageSchema = z.object({ cursor: z.string().optional(), unreadOnly: z.enum(['true', 'false']).optional() });

@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
    constructor(
        @InjectConnection() private readonly db: Sequelize,
        @Inject(MessagingGateway) private readonly gateway: MessagingGateway,
    ) {}

    @Get()
    @Header('Cache-Control', 'private, no-store')
    async list(@CurrentUser() user: User, @Query({ schema: pageSchema }) query: z.infer<typeof pageSchema>) {
        const unread = query.unreadOnly === 'true';
        const scope = `notifications:${user.id}:${unread}`;
        const cursor = decodeCursor(query.cursor, scope, idSchema, () => new BadRequestException('Curseur invalide'));
        const rows = await this.db.query<{ id: string }>(`
            SELECT id, type, data, created_at AS "createdAt", read_at AS "readAt"
            FROM notifications WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2)
            ${unread ? 'AND read_at IS NULL' : ''}
            ORDER BY id DESC LIMIT 16
        `, { bind: [user.id, cursor ?? null], type: QueryTypes.SELECT });
        return cursorPage(rows, 15, row => encodeCursor(scope, row.id));
    }

    @Get('unread-count')
    @Header('Cache-Control', 'private, no-store')
    async count(@CurrentUser() user: User) {
        const [result] = await this.db.query<{ count: number }>(
            'SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL',
            { bind: [user.id], type: QueryTypes.SELECT },
        );
        return result;
    }

    @Patch('read-all')
    @HttpCode(204)
    readAll(@CurrentUser() user: User) {
        return this.mark(user.id);
    }

    @Patch(':id/read')
    @HttpCode(204)
    read(@CurrentUser() user: User, @Param('id', { schema: idSchema }) id: string) {
        return this.mark(user.id, id);
    }

    private async mark(userId: number, id?: string) {
        const [, changed] = await this.db.query(`
            UPDATE notifications SET read_at = now()
            WHERE user_id = $1 AND read_at IS NULL AND ($2::bigint IS NULL OR id = $2)
        `, { bind: [userId, id ?? null], type: QueryTypes.UPDATE });
        if (changed) this.gateway.notify(userId, 'notification:read');
    }
}
