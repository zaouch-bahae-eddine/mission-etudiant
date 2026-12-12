import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getRedisConnectionToken } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { vi } from 'vitest';
import { MissionImage } from '../../missions/mission-image.model.js';
import { s3ManagerService } from '../../s3/s3-manager.service.js';
import { MissionsService } from '../../missions/missions.service.js';
import { MissionSpecHelper } from '../../missions/tests/mission-spec-helper.js';
import { getTestingModule } from '../../test/setup.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { UsersService } from '../../users/users.service.js';
import { MissionApplication, MissionApplicationStatus } from '../mission-application.model.js';

describe('Mission applications (HTTP and PostgreSQL)', () => {
    let app: INestApplication;
    let jwt: JwtService;
    let missions: MissionsService;

    beforeAll(async () => {
        const module = getTestingModule();
        jwt = module.get(JwtService);
        missions = module.get(MissionsService);
        app = module.createNestApplication();
        await app.init();
    });

    afterAll(async () => {
        await app?.close();
    });

    async function createActor() {
        const user = await new UserSpecHelper().createUserSpec();
        const token = await jwt.signAsync({ sub: user.id, type: 'access' });
        return { id: user.id, authorization: `Bearer ${token}` };
    }

    it('authenticates, scopes and decides applications, and preserves them after soft deletion', async () => {
        const owner = await createActor();
        const otherClient = await createActor();
        const student = await createActor();
        const otherStudent = await createActor();
        const mission = await new MissionSpecHelper().createMissionSpec({
            authorId: owner.id,
        });
        const path = `/mission/${mission.id}/applications`;
        const http = request(app.getHttpServer());

        await http.post(path).expect(401);
        await http.post(path).set('Authorization', owner.authorization).expect(403);
        await http
            .post('/mission/invalid/applications')
            .set('Authorization', student.authorization)
            .expect(400);

        const submissions = await Promise.all([
            http.post(path).set('Authorization', student.authorization),
            http.post(path).set('Authorization', student.authorization),
        ]);
        expect(submissions.map((response) => response.status).sort()).toEqual([
            201, 409,
        ]);
        const application = submissions.find(
            (response) => response.status === 201,
        )?.body;
        expect(application).toMatchObject({
            missionId: String(mission.id),
            userId: String(student.id),
            status: 'PENDING',
        });
        expect(typeof application.id).toBe('string');

        const studentMission = await new MissionSpecHelper().createMissionSpec({
            authorId: student.id,
        });
        const studentMissionPath = `/mission/${studentMission.id}/applications`;
        await http
            .post(studentMissionPath)
            .set('Authorization', owner.authorization)
            .expect(201);
        await http
            .get(studentMissionPath)
            .set('Authorization', student.authorization)
            .expect(200)
            .expect(({ body }) => expect(body.applications).toHaveLength(1));

        const feed = await http.get('/mission/feed')
            .set('Authorization', student.authorization).expect(200);
        expect(feed.body.missions).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: mission.id, ownMission: false, applicationStatus: 'PENDING' }),
            expect.objectContaining({ id: studentMission.id, ownMission: true, applicationStatus: null }),
        ]));

        const ownPath = '/mission-applications/me';
        await http
            .get(ownPath)
            .set('Authorization', student.authorization)
            .expect(200)
            .expect(({ body }) =>
                expect(body.applications).toMatchObject([{
                    id: application.id,
                    missionTitle: mission.title,
                    mission: {
                        id: mission.id,
                        title: mission.title,
                        description: mission.description,
                        location: mission.location,
                        price: mission.price,
                        authorId: owner.id,
                        authorAvatarUrl: null,
                    },
                }]),
            );
        await http
            .get(ownPath)
            .set('Authorization', otherStudent.authorization)
            .expect(200, { applications: [], nextCursor: null });
        await http
            .get(path)
            .set('Authorization', otherClient.authorization)
            .expect(404);
        await http
            .get(path)
            .set('Authorization', owner.authorization)
            .expect(200)
            .expect(({ body }) => expect(body.applications).toHaveLength(1));

        const decisionPath = `${path}/${application.id}`;
        await http
            .patch(`${studentMissionPath}/${application.id}`)
            .set('Authorization', student.authorization)
            .send({ status: 'ACCEPTED' })
            .expect(404);
        await http
            .patch(`${decisionPath}/withdraw`)
            .set('Authorization', otherStudent.authorization)
            .expect(404);
        await http
            .patch(decisionPath)
            .set('Authorization', otherClient.authorization)
            .send({ status: 'ACCEPTED' })
            .expect(404);
        await http
            .patch(`${path}/invalid`)
            .set('Authorization', owner.authorization)
            .send({ status: 'ACCEPTED' })
            .expect(400);
        await http
            .patch(decisionPath)
            .set('Authorization', owner.authorization)
            .send({ status: 'WITHDRAWN' })
            .expect(400);
        await http.patch(decisionPath)
            .set('Authorization', owner.authorization).send({ status: 'REJECTED' })
            .expect(200).expect(({ body }) => expect(body.status).toBe('REJECTED'));
        await http.patch(decisionPath)
            .set('Authorization', student.authorization).send({ status: 'PENDING' }).expect(404);
        await http.patch(decisionPath)
            .set('Authorization', owner.authorization).send({ status: 'PENDING' })
            .expect(200).expect(({ body }) => expect(body.status).toBe('PENDING'));
        await http
            .patch(decisionPath)
            .set('Authorization', owner.authorization)
            .send({ status: 'ACCEPTED' })
            .expect(200)
            .expect(({ body }) => expect(body.status).toBe('ACCEPTED'));
        await http
            .patch(`${decisionPath}/withdraw`)
            .set('Authorization', student.authorization)
            .expect(409);

        const redis = getTestingModule().get<Redis>(getRedisConnectionToken());
        const otherStudentKey = `mission_applications:page:user:${otherStudent.id}`;
        const studentKey = `mission_applications:page:user:${student.id}`;
        const missionKey = `mission_applications:page:mission:${mission.id}`;
        await http.get(path).set('Authorization', owner.authorization).expect(200);
        expect(await redis.ttl(missionKey)).toBeGreaterThan(295);
        expect(await redis.ttl(missionKey)).toBeLessThanOrEqual(300);
        expect(JSON.parse((await redis.get(otherStudentKey))!)).toEqual({ items: [], nextCursor: null });
        expect(await redis.ttl(otherStudentKey)).toBeGreaterThan(295);
        expect(await redis.ttl(otherStudentKey)).toBeLessThanOrEqual(300);
        await http.get(ownPath).set('Authorization', student.authorization).expect(200);
        const studentCache = await redis.get(studentKey);
        expect(studentCache).not.toBeNull();
        const secondApplication = await http
            .post(path)
            .set('Authorization', otherStudent.authorization)
            .expect(201);
        expect(await redis.get(otherStudentKey)).toBeNull();
        expect(await redis.get(missionKey)).toBeNull();
        expect(await redis.get(studentKey)).toBe(studentCache);
        await http.get('/mission/me').set('Authorization', owner.authorization).expect(200)
            .expect(({ body }) => expect(body.missions).toContainEqual(
                expect.objectContaining({ id: mission.id, applicationCount: 2 }),
            ));
        await http.get(`/mission/${mission.id}`).set('Authorization', owner.authorization).expect(200)
            .expect(({ body }) => expect(body.applicationCount).toBe(2));
        await http.get(`/mission/${mission.id}`).set('Authorization', student.authorization).expect(200)
            .expect(({ body }) => expect(body).not.toHaveProperty('applicationCount'));
        const ownerList = await http
            .get(path)
            .set('Authorization', owner.authorization)
            .expect(200);
        expect(ownerList.body.applications).toMatchObject([
            { id: secondApplication.body.id, status: 'PENDING' },
            { id: application.id, status: 'ACCEPTED' },
        ]);
        await http
            .get(ownPath)
            .set('Authorization', otherStudent.authorization)
            .expect(200)
            .expect(({ body }) =>
                expect(body.applications).toMatchObject([
                    { id: secondApplication.body.id, status: 'PENDING' },
                ]),
            );
        const findAll = vi.spyOn(MissionApplication, 'findAll');
        try {
            await http
                .get(path)
                .set('Authorization', owner.authorization)
                .expect(200, ownerList.body);
            expect(findAll).not.toHaveBeenCalled();

            const claim = vi
                .spyOn(redis, 'eval')
                .mockRejectedValueOnce(new Error('Redis unavailable'));
            try {
                await http
                    .get(path)
                    .set('Authorization', owner.authorization)
                    .expect(200, ownerList.body);
                expect(findAll).toHaveBeenCalledOnce();
            } finally {
                claim.mockRestore();
            }
        } finally {
            findAll.mockRestore();
        }
        await missions.updateStatus(mission.id, 'COMPLETED', owner.id);
        for (const status of ['ACCEPTED', 'REJECTED']) {
            await http.patch(`${path}/${secondApplication.body.id}`)
                .set('Authorization', owner.authorization).send({ status }).expect(409);
        }
        expect((await MissionApplication.findByPk(secondApplication.body.id))?.status).toBe('PENDING');
        await missions.updateStatus(mission.id, 'OPEN', owner.id);
        await http
            .patch(`${path}/${secondApplication.body.id}/withdraw`)
            .set('Authorization', otherStudent.authorization)
            .expect(200)
            .expect(({ body }) => expect(body.status).toBe('WITHDRAWN'));
        await http
            .get(ownPath)
            .set('Authorization', otherStudent.authorization)
            .expect(200)
            .expect(({ body }) =>
                expect(body.applications).toMatchObject([
                    { id: secondApplication.body.id, status: 'WITHDRAWN' },
                ]),
            );
        await http
            .get(path)
            .set('Authorization', owner.authorization)
            .expect(200)
            .expect(({ body }) =>
                expect(body.applications[0]).toMatchObject({
                    id: secondApplication.body.id,
                    status: 'WITHDRAWN',
                }),
            );

        expect(await missions.delete(mission.id)).toBe(true);
        await http
            .post(path)
            .set('Authorization', student.authorization)
            .expect(404);
        await http
            .get(path)
            .set('Authorization', owner.authorization)
            .expect(404);
        expect(
            (await MissionApplication.findByPk(application.id))?.status,
        ).toBe('ACCEPTED');
    });

    it('paginates both scopes and filters the full result without caching filtered pages', async () => {
        const owner = await createActor();
        const student = await createActor();
        const helpers = new UserSpecHelper();
        const missionHelper = new MissionSpecHelper();
        const candidates = await Promise.all(Array.from({ length: 12 }, () => helpers.createUserSpec()));
        const shared = await missionHelper.createMissionSpec({ authorId: owner.id, title: 'Réparation vélo' });
        const others = await Promise.all(Array.from({ length: 12 }, () =>
            missionHelper.createMissionSpec({ authorId: owner.id, title: 'Cours de maths' })));
        const missionIds = [shared.id, ...others.map(({ id }) => id)];
        const redis = getTestingModule().get<Redis>(getRedisConnectionToken());
        const userKey = `mission_applications:page:user:${student.id}`;
        const missionKey = `mission_applications:page:mission:${shared.id}`;
        const http = request(app.getHttpServer());
        const own = () => http.get('/mission-applications/me').set('Authorization', student.authorization);
        const received = () => http.get(`/mission/${shared.id}/applications`).set('Authorization', owner.authorization);
        const sign = vi.spyOn(getTestingModule().get(s3ManagerService), 'signDownloadUrl')
            .mockImplementation(async (key) => 'https://example.org/' + key);
        try {
            await MissionImage.bulkCreate([
                { missionId: shared.id, position: 1, objectKey: 'second.jpg' },
                { missionId: shared.id, position: 0, objectKey: 'first.jpg' },
            ]);
            const [oldest] = await MissionApplication.bulkCreate([
                { missionId: shared.id, userId: student.id, status: MissionApplicationStatus.ACCEPTED },
                ...others.map(({ id }) => ({ missionId: id, userId: student.id })),
                ...candidates.map(({ id }) => ({ missionId: shared.id, userId: id })),
            ]);
            for (const [list, key] of [[own, userKey], [received, missionKey]] as const) {
                const { body: first } = await list().expect(200);
                expect(first.applications).toHaveLength(12);
                expect(first.nextCursor).toEqual(expect.any(String));
                const cached = await redis.get(key);
                expect(JSON.parse(cached!).items).toHaveLength(12);
                const { body: last } = await list().query({ cursor: first.nextCursor }).expect(200);
                expect(last).toMatchObject({ applications: [{ id: oldest.id }], nextCursor: null });
                await list().query({ cursor: first.nextCursor, status: 'ACCEPTED' }).expect(400);
                const { body: filtered } = await list().query({ status: 'ACCEPTED' }).expect(200);
                expect(filtered).toMatchObject({ applications: [{ id: oldest.id }], nextCursor: null });
                expect(await redis.get(key)).toBe(cached);
            }
            const { body: byTitle } = await own().query({ q: 'reparation VELO' }).expect(200);
            expect(byTitle).toMatchObject({ applications: [{ id: oldest.id }], nextCursor: null });
            const { body: byMission } = await own().query({ missionIds: String(shared.id) }).expect(200);
            expect(byMission.applications[0].mission.images).toEqual([
                { id: expect.any(String), position: 0, url: 'https://example.org/first.jpg' },
                { id: expect.any(String), position: 1, url: 'https://example.org/second.jpg' },
            ]);
            expect(byMission).toMatchObject({ applications: [{ id: oldest.id }], nextCursor: null });
            await http.get(`/mission/${shared.id}/applications`).set('Authorization', student.authorization).expect(404);
            await http.get('/mission-applications/me').expect(401);
        } finally {
            sign.mockRestore();
            await redis.del(userKey, missionKey);
            await MissionApplication.destroy({ where: { missionId: missionIds } });
            await Promise.all([shared, ...others].map((mission) => mission.destroy({ force: true })));
            const users = getTestingModule().get(UsersService);
            await Promise.all([owner, student, ...candidates].map(({ id }) => users.delete(id)));
        }
    });
});
