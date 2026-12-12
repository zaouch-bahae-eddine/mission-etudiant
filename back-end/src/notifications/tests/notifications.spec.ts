import { JwtService } from '@nestjs/jwt';
import { Sequelize } from 'sequelize-typescript';
import request from 'supertest';
import { MissionSpecHelper } from '../../missions/tests/mission-spec-helper.js';
import { StudentVerificationRepository } from '../../student/verification/student-verification.repository.js';
import { getTestingModule } from '../../test/setup.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { UsersService } from '../../users/users.service.js';

it('delivers committed notifications immediately and scopes history and reads to their recipient', async () => {
    const module = getTestingModule();
    const app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    const http = request(app.getHttpServer());
    const db = module.get(Sequelize);
    const actors = await Promise.all(Array.from({ length: 4 }, async () => {
        const { id } = await new UserSpecHelper().createUserSpec();
        const token = await module.get(JwtService).signAsync({ sub: id, type: 'access' }, { expiresIn: 120 });
        return { id, token, auth: { Authorization: 'Bearer ' + token } };
    }));
    const [owner, first, second, third] = actors;
    const mission = await new MissionSpecHelper().createMissionSpec({ authorId: owner.id });
    const path = `/mission/${mission.id}/applications`;
    const socket = new WebSocket((await app.getUrl()).replace('http:', 'ws:') + '/socket.io/?EIO=4&transport=websocket');
    const history = async (actor: typeof owner) =>
        (await http.get('/notifications').set(actor.auth).expect(200)).body.items;
    try {
        await new Promise<void>((resolve, reject) => {
            socket.onmessage = ({ data }) => {
                if (data.startsWith('0')) socket.send('40/messaging,' + JSON.stringify({ token: owner.token }));
                if (data.startsWith('40/messaging,')) resolve();
                if (data.startsWith('44')) reject(new Error(data));
            };
            socket.onerror = () => reject(new Error('WebSocket unavailable'));
        });
        const delivered = new Promise<string>(resolve => { socket.onmessage = ({ data }) => resolve(data); });
        const a = await http.post(path).set(first.auth).expect(201);
        const items = await history(owner);
        expect(items).toMatchObject([{ type: 'APPLICATION_RECEIVED', data: {
            missionId: mission.id, applicationId: a.body.id, count: 1,
        } }]);
        const packet = await delivered;
        expect(packet.startsWith('42/messaging,')).toBe(true);
        expect(JSON.parse(packet.slice('42/messaging,'.length))).toEqual(['notification:new', items[0]]);
        await http.post(path).set(first.auth).expect(409);
        expect(await history(owner)).toHaveLength(1);
        await http.get('/notifications').expect(401);
        await http.get('/notifications').set(first.auth).expect(200, { items: [], nextCursor: null });
        const read = '/notifications/' + items[0].id + '/read';
        await http.patch(read).set(first.auth).expect(204);
        await http.get('/notifications/unread-count').set(owner.auth).expect(200, { count: 1 });
        await http.patch(read).set(owner.auth).expect(204);
        await http.get('/notifications?unreadOnly=true').set(owner.auth).expect(200, { items: [], nextCursor: null });
        const decide = (id: string, status: string) => http.patch(path + '/' + id).set(owner.auth).send({ status }).expect(200);
        await decide(a.body.id, 'ACCEPTED');
        expect(await history(first)).toMatchObject([{ type: 'APPLICATION_ACCEPTED' }]);
        await decide(a.body.id, 'PENDING');
        expect((await history(first)).slice(0, 1)).toMatchObject([{ type: 'APPLICATION_PENDING' }]);
        const [b, c] = await Promise.all([second, third].map(actor => http.post(path).set(actor.auth).expect(201)));
        await decide(b.body.id, 'REJECTED');
        await decide(b.body.id, 'PENDING');
        expect(await history(second)).toMatchObject([{ type: 'APPLICATION_PENDING' }, { type: 'APPLICATION_REJECTED' }]);
        await http.patch(`${path}/${c.body.id}/withdraw`).set(third.auth).expect(200);
        expect((await history(owner))[0].type).toBe('APPLICATION_WITHDRAWN');
        await http.patch('/notifications/invalid/read').set(first.auth).expect(400);
        await db.query(`
            INSERT INTO notifications (user_id, type, data)
            SELECT $1, 'APPLICATION_RECEIVED', '{}'::jsonb FROM generate_series(1, 16)
        `, { bind: [owner.id] });
        const page = await http.get('/notifications').set(owner.auth).expect(200);
        expect(page.body.items).toHaveLength(15);
        const cursor = page.body.nextCursor;
        await http.get('/notifications').query({ cursor }).set(first.auth).expect(400);
        const next = await http.get('/notifications').query({ cursor }).set(owner.auth).expect(200);
        expect(next.body.items).toHaveLength(5);
        expect(next.body.nextCursor).toBeNull();
        // The verification worker publishes to the same authenticated socket as applications.
        const verifications = module.get(StudentVerificationRepository);
        for (const status of ['REJECTED', 'VERIFIED'] as const) {
            const verification = await verifications.create({ userId: owner.id, status: 'PROCESSING' });
            const id = verification.id;
            try {
                let before = (await http.get('/notifications/unread-count').set(owner.auth)).body.count;
                for (const decision of ['MANUAL_REVIEW', status] as const) {
                    const event = new Promise<string>(resolve => { socket.onmessage = ({ data }) => resolve(data); });
                    await verifications.update({ id, status: decision, decisionReason: 'private' });
                    const [name, notice] = JSON.parse((await event).slice('42/messaging,'.length));
                    expect(name).toBe('notification:new');
                    expect(notice.type).toBe('ACCOUNT_' + decision);
                    expect(notice.data).toEqual({ verificationId: id });
                    expect(notice).toEqual((await history(owner))[0]);
                    await verifications.update({ id, status: decision });
                    before++;
                    await http.get('/notifications/unread-count').set(owner.auth).expect(200, { count: before });
                }
            } finally {
                await verifications.delete({ id });
            }
        }
        await http.patch('/notifications/read-all').set(first.auth).expect(204);
        await http.get('/notifications/unread-count').set(first.auth).expect(200, { count: 0 });
    } finally {
        socket.close();
        await mission.destroy({ force: true });
        await Promise.all(actors.map(({ id }) => module.get(UsersService).delete(id)));
        await app.close();
    }
}, 15000);
