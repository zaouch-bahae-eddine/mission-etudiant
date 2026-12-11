import { type INestApplication } from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { MissionController } from '../mission.controller.js';
import { Mission } from '../mission.model.js';
import { MissionCategory } from '../mission-category.model.js';
import { getTestingModule } from '../../test/setup.js';
import { MissionSpecHelper } from './mission-spec-helper.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { UsersService } from '../../users/users.service.js';

describe('MissionController (integration)', () => {
    let httpApp: INestApplication;
    let controller: MissionController;
    let missionHelper: MissionSpecHelper;
    let userHelper: UserSpecHelper;

    beforeAll(async () => {
        controller =
            getTestingModule().get<MissionController>(MissionController);
        missionHelper = new MissionSpecHelper();
        userHelper = new UserSpecHelper();
        httpApp = getTestingModule().createNestApplication();
        await httpApp.init();
    });

    afterAll(async () => {
        await httpApp?.close();
    });

    it.concurrent('should be defined', () => {
        expect(controller).toBeDefined();
    });

    it('filters and sorts the complete feed before paginating it', async () => {
        const module = getTestingModule();
        const owner = await userHelper.createUserSpec();
        const firstCategory = await MissionCategory.create({ name: `Catégorie A ${owner.id}` });
        const secondCategory = await MissionCategory.create({ name: `Catégorie B ${owner.id}` });
        const keyword = `verif${owner.id}`;
        const input = {
            authorId: owner.id,
            categoryId: firstCategory.id,
            title: `Réparation ${keyword}`,
            description: 'Vélo',
            location: 'Saint-Étienne 42000',
            datetime: new Date('2027-01-15T10:00:00Z'),
        };
        try {
            await Mission.bulkCreate([
                ...Array.from({ length: 13 }, (_, index) => ({
                    ...input,
                    categoryId: index % 2 ? firstCategory.id : secondCategory.id,
                    price: String((index + 1) * 10),
                    createdAt: new Date(Date.UTC(2026, 9, 1 + index)),
                })),
                { ...input, location: 'Lyon', price: '1' },
                { ...input, categoryId: null, price: '2' },
                { ...input, description: 'Chaise', price: '3' },
            ]);
            const jwt = module.get(JwtService).sign({ sub: owner.id, type: 'access' });
            const http = request(httpApp.getHttpServer());
            const filters = { q: `${keyword.toUpperCase()} velo`, city: 'SAINT-ETIENNE', categories: `${firstCategory.id},${secondCategory.id}` };
            const feed = (query: Record<string, string | number>) =>
                http.get('/mission/feed').auth(jwt, { type: 'bearer' }).query({ ...filters, ...query });

            const { body: firstPage } = await feed({ sort: 'price-asc' }).expect(200);
            expect(firstPage.nextCursor).toEqual(expect.any(String));
            expect(firstPage.missions.map(({ price }: { price: string }) => Number(price)))
                .toEqual(Array.from({ length: 12 }, (_, i) => (i + 1) * 10));
            const { body: secondPage } = await feed({ sort: 'price-asc', cursor: firstPage.nextCursor }).expect(200);
            expect(secondPage).toMatchObject({ nextCursor: null, missions: [{ price: '130.00' }] });
            await feed({ sort: 'price-desc', cursor: firstPage.nextCursor }).expect(400);
            for (const [sort, first, last] of [
                ['oldest', '10.00', '130.00'], ['recent', '130.00', '10.00'], ['price-desc', '130.00', '10.00'],
            ]) {
                const { body } = await feed({ sort }).expect(200);
                expect(body.missions[0].price).toBe(first);
                const { body: tail } = await feed({ sort, cursor: body.nextCursor }).expect(200);
                expect(tail).toMatchObject({ nextCursor: null, missions: [{ price: last }] });
            }
            await feed({ categories: '0,2' }).expect(400);
            await Mission.bulkCreate([
                { ...input, location: 'Saint-Étienne 142000', price: '1' },
                { ...input, location: 'Saint-Étienne 42001', price: '2' },
            ]);
            const { body: postalPage } = await feed({ postalCode: '42000' }).expect(200);
            const { body: postalResults } = await feed({ postalCode: '42000', cursor: postalPage.nextCursor }).expect(200);
            expect(postalResults).toMatchObject({
                nextCursor: null,
                missions: [{ location: 'Saint-Étienne 42000' }],
            });
            await feed({ postalCode: '4200' }).expect(400);
        } finally {
            await Mission.destroy({ where: { authorId: owner.id }, force: true });
            await firstCategory.destroy();
            await secondCategory.destroy();
            await module.get(UsersService).delete(owner.id);
        }
    });

    it.concurrent('should return missions from PostgreSQL using the requested filters', async () => {
        const user = await userHelper.createUserSpec();
        const mission = await missionHelper.createMissionSpec({
            authorId: user.id,
        });
        const missions = await controller.getAllMission({
            page: 1,
            limit: 1,
            sortBy: 'id',
            sortOrder: 'DESC',
        });

        expect(missions).toHaveLength(1);
        expect(missions[0]).toBeInstanceOf(Mission);
    });

    it('lists only missions created by the connected account', async () => {
        const owner = await userHelper.createUserSpec();
        const other = await userHelper.createUserSpec();
        const mine = await missionHelper.createMissionSpec({ authorId: owner.id });
        const theirs = await missionHelper.createMissionSpec({ authorId: other.id });
        const users = getTestingModule().get(UsersService);
        try {
            const result = await controller.getMine(owner, 1);
            expect(result.missions.map(({ id }) => id)).toEqual([mine.id]);
            expect(result.hasNextPage).toBe(false);
            expect((await controller.getMine(owner, 2)).missions).toEqual([]);
            const feed = await controller.getFeed(undefined, owner);
            expect(feed.missions.map(({ id }) => id)).toEqual(expect.arrayContaining([mine.id, theirs.id]));
        } finally {
            await mine.destroy({ force: true });
            await theirs.destroy({ force: true });
            await users.delete(owner.id);
            await users.delete(other.id);
        }
    });

    it('creates a mission from JSON and lists it only for its owner', async () => {
        const module = getTestingModule();
        const owner = await userHelper.createUserSpec();
        const other = await userHelper.createUserSpec();
        const jwt = module.get(JwtService);
        const headers = (id: number) => ({
            Authorization: 'Bearer ' + jwt.sign({ sub: id, type: 'access' }),
        });
        const http = request(httpApp.getHttpServer());
        const input = {
            title: 'Mission créée depuis le formulaire',
            description: 'Aide aux devoirs',
            location: 'Lyon',
            datetime: '2027-01-15T10:00:00.000Z',
            price: '25.50',
        };
        let missionId: number | undefined;
        try {
            await http.post('/mission').send(input).expect(401);
            await http.post('/mission').set(headers(owner.id))
                .send({ ...input, authorId: other.id }).expect(403);
            await http.post('/mission').set(headers(owner.id))
                .send({ ...input, datetime: 'invalid' }).expect(400);
            const { body } = await http.post('/mission').set(headers(owner.id)).send(input).expect(201);
            missionId = body.id;
            expect(body).toMatchObject({ ...input, authorId: owner.id, status: 'OPEN' });

            const mine = await http.get('/mission/me').set(headers(owner.id)).expect(200);
            expect(mine.body.missions).toHaveLength(1);
            expect(mine.body.missions[0]).toMatchObject({ id: missionId, title: input.title, status: 'OPEN' });
            const theirs = await http.get('/mission/me').set(headers(other.id)).expect(200);
            expect(theirs.body.missions).toEqual([]);
            const path = '/mission/' + missionId;
            await http.get(path).expect(401);
            await http.get(path).set(headers(owner.id)).expect(200)
                .expect(({ body }) => expect(body).toMatchObject({ ...input, ownMission: true, applicationStatus: null }));
            await http.get(path).set(headers(other.id)).expect(200)
                .expect(({ body }) => expect(body).toMatchObject({ ...input, ownMission: false, applicationStatus: null }));
            const application = await http.post(path + '/applications').set(headers(other.id)).expect(201);
            await http.get(path).set(headers(other.id)).expect(200)
                .expect(({ body }) => expect(body.applicationStatus).toBe(application.body.status));
            await http.put(path).set(headers(other.id)).send({ title: 'Intrusion' }).expect(404);
            await http.delete(path).set(headers(other.id)).expect(404);
            const statusPath = path + '/status';
            await http.patch(statusPath).send({ status: 'IN_PROGRESS' }).expect(401);
            await http.patch(statusPath).set(headers(other.id)).send({ status: 'IN_PROGRESS' }).expect(404);
            await http.patch(statusPath).set(headers(owner.id)).send({ status: 'invalid' }).expect(400);
            await http.patch(statusPath).set(headers(owner.id))
                .send({ status: 'IN_PROGRESS', title: 'Intrusion' }).expect(400);
            await http.put(path).set(headers(owner.id)).send({ status: 'IN_PROGRESS' }).expect(400);
            await http.patch(statusPath).set(headers(owner.id)).send({ status: 'IN_PROGRESS' })
                .expect(200).expect(({ body }) => expect(body).toMatchObject({ ...input, status: 'IN_PROGRESS' }));
            await http.get(path).set(headers(other.id)).expect(200)
                .expect(({ body }) => expect(body.status).toBe('IN_PROGRESS'));
            await http.put(path).set(headers(owner.id)).send({ title: 'Mission modifiée', datetime: input.datetime })
                .expect(200).expect(({ body }) => expect(body.title).toBe('Mission modifiée'));
            await http.delete(path).set(headers(owner.id)).expect(200, 'true');
            await http.get(path).set(headers(other.id)).expect(404);
            const remaining = await http.get('/mission/me').set(headers(owner.id)).expect(200);
            expect(remaining.body.missions).toEqual([]);
        } finally {
            if (missionId !== undefined) await Mission.destroy({ where: { id: missionId }, force: true });
            const users = module.get(UsersService);
            await users.delete(owner.id);
            await users.delete(other.id);
        }
    });


    it.concurrent('should create a new mission in PostgreSQL', async () => {
        const user = await userHelper.createUserSpec();
        const newMission = await controller.createMission({
            title: 'Integration Test Mission',
            description: 'Integration Test Description',
            datetime: new Date(),
            price: '100.00',
            location: 'Integration Test Location',
            authorId: user.id,
        }, user);

        expect(newMission).toBeDefined();
        expect(newMission.title).toEqual('Integration Test Mission');
    });

    it.concurrent('should update an existing mission in PostgreSQL', async () => {
        const user = await userHelper.createUserSpec();
        const newMission = await controller.createMission({
            title: 'Integration Test Mission to Update',
            description: 'Integration Test Description',
            datetime: new Date(),
            price: '100.00',
            location: 'Integration Test Location',
            authorId: user.id,
        }, user);

        const updatedMission = await controller.updateMission(newMission.id, {
            title: 'Updated Integration Test Mission',
            description: 'Updated Integration Test Description',
            datetime: new Date(),
            price: '150.00',
            location: 'Updated Integration Test Location',
        }, user);

        expect(updatedMission).toBeDefined();
        expect(updatedMission?.title).toEqual(
            'Updated Integration Test Mission',
        );
    });

    it.concurrent('should delete a mission from PostgreSQL', async () => {
        const user = await userHelper.createUserSpec();
        const newMission = await controller.createMission({
            title: 'Integration Test Mission to Delete',
            description: 'Integration Test Description',
            datetime: new Date(),
            price: '100.00',
            location: 'Integration Test Location',
            authorId: user.id,
        }, user);

        const deleted = await controller.deleteMission(newMission.id, user);
        expect(deleted).toBe(true);

        const foundMission = await controller.getAllMission({
            page: 1,
            limit: 10,
            sortBy: 'id',
            sortOrder: 'ASC',
        });

        const missionExists = foundMission.some(
            (mission) => mission.id === newMission.id,
        );
        expect(missionExists).toBe(false);
    });
});
