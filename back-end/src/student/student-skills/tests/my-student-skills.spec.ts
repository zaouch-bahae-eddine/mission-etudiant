import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { getTestingModule } from '../../../test/setup.js';
import { UserSpecHelper } from '../../../users/tests/user-spec-helper.js';
import { UsersService } from '../../../users/users.service.js';
import { StudentProfileService } from '../../profile/student-profile.service.js';
import { SkillService } from '../../skills/skill.service.js';

describe('My student skills (HTTP)', () => {
    let app: INestApplication;

    beforeAll(async () => {
        app = getTestingModule().createNestApplication();
        await app.init();
    });

    afterAll(async () => {
        await app?.close();
    });

    it('lists the catalogue and persists only the connected student selection', async () => {
        const module = getTestingModule();
        const user = await new UserSpecHelper().createUserSpec();
        const other = await new UserSpecHelper().createUserSpec();
        const jwt = module.get(JwtService);
        const headers = (id: number) => ({
            Authorization: 'Bearer ' + jwt.sign({ sub: id, type: 'access' }),
        });
        const http = request(app.getHttpServer());
        const path = '/students/me/skills';
        const name = 'Test ' + randomUUID();
        const skills = module.get(SkillService);
        const skill = await skills.create({ name });
        const catalogPath = path + '/catalog';
        const selectionPath = path + '/' + skill.id;

        try {
            await http.get(catalogPath).expect(401);
            await http.post(`/students/${user.id}/skills`).set(headers(user.id)).send({ name }).expect(400);
            await http.put(selectionPath).set(headers(user.id)).expect(404);
            await module.get(StudentProfileService).create({ userId: user.id });

            const before = await http.get(catalogPath).set(headers(user.id)).expect(200);
            expect(before.body.catalog).toContainEqual({ id: skill.id, name });
            expect(before.body.selectedIds).toEqual([]);

            await http.put(selectionPath).set(headers(user.id)).expect(204);
            await http.put(selectionPath).set(headers(user.id)).expect(204);
            await http.delete(selectionPath).set(headers(other.id)).expect(204);

            const selected = await http.get(catalogPath).set(headers(user.id)).expect(200);
            expect(selected.body.selectedIds).toEqual([skill.id]);
            const otherCatalog = await http.get(catalogPath).set(headers(other.id)).expect(200);
            expect(otherCatalog.body.catalog).toContainEqual({ id: skill.id, name });
            expect(otherCatalog.body.selectedIds).toEqual([]);

            await http.delete(selectionPath).set(headers(user.id)).expect(204);
            const removed = await http.get(catalogPath).set(headers(user.id)).expect(200);
            expect(removed.body.catalog).toContainEqual({ id: skill.id, name });
            expect(removed.body.selectedIds).toEqual([]);
        } finally {
            const users = module.get(UsersService);
            await users.delete(user.id);
            await users.delete(other.id);
            await skills.delete(skill.id);
        }
    });
});
