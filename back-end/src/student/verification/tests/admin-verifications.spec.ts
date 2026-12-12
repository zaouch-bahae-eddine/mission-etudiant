import { getQueueToken } from '@nestjs/bullmq';
import { JwtService } from '@nestjs/jwt';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { vi } from 'vitest';
import { getTestingModule } from '../../../test/setup.js';
import { UserSpecHelper } from '../../../users/tests/user-spec-helper.js';
import { UsersService } from '../../../users/users.service.js';
import { s3ManagerService } from '../../../s3/s3-manager.service.js';
import { StudentVerificationRepository } from '../student-verification.repository.js';
import { VerificationDocumentRepository } from '../verification-document.repository.js';
import { VerificationDocument } from '../verification-document.model.js';
import { VERIFY_IDENTITY_QUEUE } from '../student-verification.module.js';

it('protects review documents and commits just one decision and notification per request', async () => {
    const module = getTestingModule();
    const app = module.createNestApplication();
    await app.init();
    const http = request(app.getHttpServer());
    const [admin, student] = await Promise.all([1, 2].map(async () => {
        const { id, email } = await new UserSpecHelper().createUserSpec();
        const token = module.get(JwtService).sign({ sub: id, type: 'access' });
        return { id, email, auth: { Authorization: 'Bearer ' + token } };
    }));
    const repo = module.get(StudentVerificationRepository);
    const documents = module.get(VerificationDocumentRepository);
    const download = vi.spyOn(module.get(s3ManagerService), 'downloadFile').mockResolvedValue(new Uint8Array([1, 2]).buffer);
    const cleanup = vi.spyOn(module.get<Queue>(getQueueToken(VERIFY_IDENTITY_QUEUE)), 'add').mockResolvedValue({} as never);
    const ids: number[] = [];
    const path = '/crm/verifications';
    try {
        vi.stubEnv('CRM_ADMIN_USER_IDS', '');
        await http.get(path).expect(401);
        await http.get(path).set(admin.auth).expect(403);
        vi.stubEnv('CRM_ADMIN_USER_IDS', String(admin.id));
        const make = async (userId: number) => {
            const row = await repo.create({ userId, status: 'MANUAL_REVIEW' });
            ids.push(row.id);
            return row.id;
        };
        const self = await make(admin.id);
        const old = await make(student.id);
        const id = await make(student.id);
        const doc = await documents.create({
            verificationId: id, fileExtension: 'png', documentType: 'IDENTITY_DOCUMENT', objectKey: 'private-test-key',
        });
        const decide = (target: number, status: string) => http.patch(path + '/' + target).set(admin.auth)
            .send(status === 'VERIFIED' ? { status } : { status, reason: 'Incomplet' });
        const file = path + '/' + id + '/documents/' + doc.id;
        await http.get(file).set(student.auth).expect(403);
        await http.patch(path + '/' + id).set(student.auth).send({ status: 'VERIFIED' }).expect(403);
        await http.get(path + '/' + old + '/documents/' + doc.id).set(admin.auth).expect(404);
        expect(download).not.toHaveBeenCalled();
        await decide(self, 'VERIFIED').expect(403);
        await decide(old, 'VERIFIED').expect(409);
        const list = await http.get(path).query({ q: student.email }).set(admin.auth).expect(200);
        expect(list.body.items).toMatchObject([{ id, actionable: true, documents: [{ id: doc.id }] }]);
        expect(list.text).not.toContain('private-test-key');
        await http.get(file).set(admin.auth).expect('Content-Type', /image\/png/).expect('Cache-Control', /no-store/).expect(200);
        await http.patch(path + '/' + id).set(admin.auth).send({ status: 'REJECTED' }).expect(400);
        const results = await Promise.all([decide(id, 'VERIFIED'), decide(id, 'VERIFIED')]);
        expect(results.map(r => r.status).sort()).toEqual([200, 409]);
        await http.get(file).set(admin.auth).expect(404);
        const second = await make(student.id);
        await decide(second, 'REJECTED').expect(200);
        expect((await repo.findById(second))?.decisionReason).toBe('Incomplet');
        const history = await http.get('/notifications').set(student.auth).expect(200);
        expect(history.body.items).toMatchObject([
            { type: 'ACCOUNT_REJECTED', data: { verificationId: second } },
            { type: 'ACCOUNT_VERIFIED', data: { verificationId: id } },
        ]);
        expect(history.text).not.toContain('Incomplet');
        expect(cleanup).toHaveBeenCalledTimes(2);
    } finally {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        await VerificationDocument.destroy({ where: { verificationId: ids } });
        for (const id of ids) await repo.delete({ id });
        for (const { id } of [admin, student]) await module.get(UsersService).delete(id);
        await app.close();
    }
}, 15000);
