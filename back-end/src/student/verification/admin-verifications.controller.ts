import {
    BadRequestException, Body, type CanActivate, ConflictException, Controller, type ExecutionContext,
    ForbiddenException, Get, Header, Inject, Injectable, Logger, NotFoundException, Param, Patch, Query,
    ServiceUnavailableException, StreamableFile, UseGuards,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/sequelize';
import type { Queue } from 'bullmq';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { z } from 'zod';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../auth/jwtAuth.guard.js';
import { cursorPage, decodeCursor, encodeCursor } from '../../pagination/cursor.js';
import { s3ManagerService } from '../../s3/s3-manager.service.js';
import type { User } from '../../users/user.model.js';
import { VERIFY_IDENTITY_QUEUE } from './student-verification.module.js';
import { StudentVerificationRepository } from './student-verification.repository.js';

@Injectable()
export class CrmAdminGuard implements CanActivate {
    constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

    canActivate(context: ExecutionContext) {
        const { user } = context.switchToHttp().getRequest<{ user: User }>();
        const allowed = this.config.get<string>('CRM_ADMIN_USER_IDS', '').split(',').map(id => id.trim());
        return allowed.includes(String(user.id));
    }
}

const idSchema = z.coerce.number().int().positive().max(2147483647);
const filters = z.object({
    status: z.enum(['MANUAL_REVIEW', 'VERIFIED', 'REJECTED', 'ALL']).default('MANUAL_REVIEW'),
    q: z.string().trim().max(100).default(''),
    cursor: z.string().max(2048).optional(),
});
const decision = z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal('VERIFIED') }),
    z.strictObject({ status: z.literal('REJECTED'), reason: z.string().trim().min(1).max(100) }),
]);

// A previous submission must never supersede a more recent request.
const latest = `NOT EXISTS (
    SELECT 1 FROM student_verifications newer WHERE newer.user_id = v.user_id AND newer.id > v.id
)`;

@UseGuards(JwtAuthGuard, CrmAdminGuard)
@Controller('crm/verifications')
export class AdminVerificationsController {
    constructor(
        @InjectConnection() private readonly db: Sequelize,
        @Inject(StudentVerificationRepository) private readonly verifications: StudentVerificationRepository,
        @Inject(s3ManagerService) private readonly storage: s3ManagerService,
        @InjectQueue(VERIFY_IDENTITY_QUEUE) private readonly queue: Queue,
    ) {}

    @Get()
    @Header('Cache-Control', 'private, no-store')
    async list(@CurrentUser() admin: User, @Query({ schema: filters }) query: z.infer<typeof filters>) {
        const scope = JSON.stringify(['crm', admin.id, query.status, query.q]);
        const before = decodeCursor(query.cursor, scope, idSchema, () => new BadRequestException('Curseur invalide'));
        const rows = await this.db.query<{ id: number; total: number }>(`
            WITH filtered AS (
                SELECT v.id, v.status, v.created_at AS "createdAt", v.processed_at AS "processedAt",
                    v.decision_reason AS reason, u.first_name AS "firstName", u.last_name AS "lastName", u.email,
                    (v.status = 'MANUAL_REVIEW' AND v.user_id <> $1 AND ${latest}) AS actionable,
                    count(*) OVER ()::int AS total
                FROM student_verifications v JOIN users u ON u.id = v.user_id
                WHERE ($2 = 'ALL' OR v.status::text = $2)
                  AND (v.status <> 'MANUAL_REVIEW' OR $2 = 'ALL' OR ${latest})
                  AND ($3 = '' OR strpos(lower(concat_ws(' ', u.first_name, u.last_name, u.email)), lower($3)) > 0
                       OR v.id::text = $3)
            )
            SELECT f.*, CASE WHEN f.actionable THEN COALESCE((
                SELECT json_agg(json_build_object('id', d.id, 'type', d.document_type, 'extension', d.file_extension)
                    ORDER BY d.id)
                FROM verification_documents d WHERE d.verification_id = f.id AND d.deleted_at IS NULL
            ), '[]'::json) ELSE '[]'::json END AS documents
            FROM filtered f WHERE ($4::integer IS NULL OR f.id < $4) ORDER BY f.id DESC LIMIT 21
        `, { bind: [admin.id, query.status, query.q, before ?? null], type: QueryTypes.SELECT });
        const page = cursorPage(rows, 20, row => encodeCursor(scope, row.id));
        return {
            ...page, items: page.items.map(({ total, ...item }) => item),
            total: rows[0]?.total ?? 0, admin: { name: admin.firstName + ' ' + admin.lastName },
        };
    }

    @Get(':id/documents/:documentId')
    @Header('Cache-Control', 'private, no-store')
    @Header('X-Content-Type-Options', 'nosniff')
    async document(
        @CurrentUser() admin: User,
        @Param('id', { schema: idSchema }) id: number,
        @Param('documentId', { schema: idSchema }) documentId: number,
    ) {
        const [doc] = await this.db.query<{ key: string; extension: string }>(`
            SELECT d.object_key AS key, d.file_extension AS extension
            FROM verification_documents d JOIN student_verifications v ON v.id = d.verification_id
            WHERE v.id = $1 AND d.id = $2 AND d.deleted_at IS NULL AND v.user_id <> $3
              AND v.status = 'MANUAL_REVIEW' AND ${latest}
        `, { bind: [id, documentId, admin.id], type: QueryTypes.SELECT });
        if (!doc) throw new NotFoundException('Justificatif indisponible');
        const type = doc.extension === 'pdf' ? 'application/pdf' : doc.extension === 'png' ? 'image/png' : 'image/jpeg';
        try {
            const bytes = await this.storage.downloadFile(doc.key);
            return new StreamableFile(Buffer.from(bytes), { type, disposition: 'inline' });
        } catch {
            throw new ServiceUnavailableException('Impossible de charger le justificatif');
        }
    }

    @Patch(':id')
    async decide(
        @CurrentUser() admin: User,
        @Param('id', { schema: idSchema }) id: number,
        @Body({ schema: decision }) input: z.infer<typeof decision>,
    ) {
        await this.db.transaction(async transaction => {
            const [request] = await this.db.query<{ userId: string; status: string; current: boolean }>(`
                SELECT v.user_id AS "userId", v.status, ${latest} AS current
                FROM student_verifications v WHERE v.id = $1 FOR UPDATE OF v
            `, { bind: [id], transaction, type: QueryTypes.SELECT });
            if (!request) throw new NotFoundException();
            if (Number(request.userId) === admin.id) throw new ForbiddenException();
            if (!request.current || request.status !== 'MANUAL_REVIEW') {
                throw new ConflictException('Cette demande a déjà été traitée ou remplacée.');
            }
            const saved = await this.verifications.update({
                id, status: input.status, processedAt: new Date(),
                decisionReason: input.status === 'REJECTED' ? input.reason : null,
            }, transaction);
            if (!saved) throw new ConflictException();
        });
        Logger.log(`CRM admin=${admin.id} verification=${id} status=${input.status}`, AdminVerificationsController.name);
        // Existing worker resumes document cleanup for a final decision without running OCR again.
        await this.queue.add(VERIFY_IDENTITY_QUEUE, { verificationId: id }).catch(() =>
            Logger.error(`Cleanup pending for verification ${id}`, AdminVerificationsController.name));
        return { id, status: input.status };
    }
}
