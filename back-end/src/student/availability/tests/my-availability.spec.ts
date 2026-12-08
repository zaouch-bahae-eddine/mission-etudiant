import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { getTestingModule } from '../../../test/setup.js';
import { UserSpecHelper } from '../../../users/tests/user-spec-helper.js';
import { UsersService } from '../../../users/users.service.js';

describe('My availability (HTTP)', () => {
    let app: INestApplication;

    beforeAll(async () => {
        app = getTestingModule().createNestApplication();
        await app.init();
    });

    afterAll(async () => {
        await app?.close();
    });

    it('saves weekly slots without dates and scopes changes to their owner', async () => {
        const module = getTestingModule();
        const users = module.get(UsersService);
        const user = await new UserSpecHelper().createUserSpec();
        const other = await new UserSpecHelper().createUserSpec();
        const jwt = module.get(JwtService);
        const headers = (id: number) => ({
            Authorization: 'Bearer ' + jwt.sign({ sub: id, type: 'access' }),
        });
        const http = request(app.getHttpServer());
        const path = '/students/me/availability';
        const start = { dayOfWeek: 1, startTime: '10:00', endTime: '11:00' };

        try {
            await http.get(path).expect(401);
            const empty = await http.get(path).set(headers(user.id)).expect(200);
            expect(empty.body).toEqual([]);

            const created = await http.post(path).set(headers(user.id)).send(start).expect(201);
            expect(created.body).toMatchObject(start);
            expect(created.body).not.toHaveProperty('date');
            await http.post(path).set(headers(user.id)).send({ ...start, date: '2026-12-07' }).expect(400);
            const duplicate = await http.post(path).set(headers(user.id)).send(start).expect(201);
            expect(duplicate.body.id).toBe(created.body.id);
            const weekly = { ...start, startTime: '23:00', endTime: '24:00' };
            const recurring = await http.post(path).set(headers(user.id)).send(weekly).expect(201);
            expect(recurring.body).toMatchObject(weekly);

            const target = path + '/' + created.body.id;
            const moved = { ...start, dayOfWeek: 2, endTime: '12:00' };
            await http.put(target).set(headers(other.id)).send(moved).expect(404);
            await http.delete(target).set(headers(other.id)).expect(404);
            await http.put(target).set(headers(user.id)).send({ ...moved, dayOfWeek: 8 }).expect(400);
            const updated = await http.put(target).set(headers(user.id)).send(moved).expect(200);
            expect(updated.body).toMatchObject(moved);
            await http.delete(target).set(headers(user.id)).expect(204);

            const remaining = await http.get(path).set(headers(user.id)).expect(200);
            expect(remaining.body).toEqual([recurring.body]);
        } finally {
            await users.delete(user.id);
            await users.delete(other.id);
        }
    });
});
