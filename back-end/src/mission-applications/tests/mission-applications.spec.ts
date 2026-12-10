import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getRedisConnectionToken } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { vi } from 'vitest';
import { MissionsService } from '../../missions/missions.service.js';
import { MissionSpecHelper } from '../../missions/tests/mission-spec-helper.js';
import { getTestingModule } from '../../test/setup.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { MissionApplication } from '../mission-application.model.js';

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
            .expect(({ body }) => expect(body).toHaveLength(1));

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
                expect(body).toMatchObject([{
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
            .expect(200, []);
        await http
            .get(path)
            .set('Authorization', otherClient.authorization)
            .expect(404);
        await http
            .get(path)
            .set('Authorization', owner.authorization)
            .expect(200)
            .expect(({ body }) => expect(body).toHaveLength(1));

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
        const otherStudentKey = `mission_applications:user:${otherStudent.id}`;
        const studentKey = `mission_applications:user:${student.id}`;
        const missionKey = `mission_applications:mission:${mission.id}`;
        await http.get(path).set('Authorization', owner.authorization).expect(200);
        expect(await redis.ttl(missionKey)).toBeGreaterThan(295);
        expect(await redis.ttl(missionKey)).toBeLessThanOrEqual(300);
        expect(await redis.get(otherStudentKey)).toBe('[]');
        expect(await redis.ttl(otherStudentKey)).toBeGreaterThan(86_390);
        expect(await redis.ttl(otherStudentKey)).toBeLessThanOrEqual(86_400);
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
        const ownerList = await http
            .get(path)
            .set('Authorization', owner.authorization)
            .expect(200);
        expect(ownerList.body).toMatchObject([
            { id: secondApplication.body.id, status: 'PENDING' },
            { id: application.id, status: 'ACCEPTED' },
        ]);
        await http
            .get(ownPath)
            .set('Authorization', otherStudent.authorization)
            .expect(200)
            .expect(({ body }) =>
                expect(body).toMatchObject([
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

            const get = vi
                .spyOn(redis, 'get')
                .mockRejectedValueOnce(new Error('Redis unavailable'));
            try {
                await http
                    .get(path)
                    .set('Authorization', owner.authorization)
                    .expect(200, ownerList.body);
                expect(findAll).toHaveBeenCalledOnce();
            } finally {
                get.mockRestore();
            }
        } finally {
            findAll.mockRestore();
        }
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
                expect(body).toMatchObject([
                    { id: secondApplication.body.id, status: 'WITHDRAWN' },
                ]),
            );
        await http
            .get(path)
            .set('Authorization', owner.authorization)
            .expect(200)
            .expect(({ body }) =>
                expect(body[0]).toMatchObject({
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
});
