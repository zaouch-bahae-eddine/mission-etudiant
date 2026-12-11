import { getConnectionToken } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CacheService } from '../../cache/cache.service.js';
import { MissionsService } from '../missions.service.js';
import { getTestingModule } from '../../test/setup.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { MissionCategory } from '../mission-category.model.js';
import { Mission } from '../mission.model.js';
import { getRedisConnectionToken } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import { UsersService } from '../../users/users.service.js';

describe('MissionsService', () => {
    let service: MissionsService;
    let userHelper: UserSpecHelper;

    beforeAll(async () => {
        service = getTestingModule().get<MissionsService>(MissionsService);
        userHelper = new UserSpecHelper();
    });

    it.concurrent('should be defined', () => {
        expect(service).toBeDefined();
    });

    it.concurrent('should return an array of missions', async () => {
        const result = await service.findAll({
            page: 1,
            limit: 10,
            sortBy: 'id',
            sortOrder: 'ASC',
        });
        expect(Array.isArray(result)).toBe(true);
    });

    it.concurrent('should return a mission by id', async () => {
        const user = await userHelper.createUserSpec();
        const mission = await service.create({
            title: 'Test Mission',
            description: 'Test Description',
            datetime: new Date(),
            price: '100.00',
            location: 'Test Location',
            authorId: user.id,
        });
        const foundMission = await service.findOne(mission.id);
        expect(foundMission).toBeDefined();
        expect(foundMission?.id).toEqual(mission.id);
    });

    it.concurrent('should create a new mission', async () => {
        const user = await userHelper.createUserSpec();
        const mission = await service.create({
            title: 'New Mission',
            description: 'Test Description',
            datetime: new Date(),
            price: '100.00',
            location: 'Test Location',
            authorId: user.id,
        });
        expect(mission).toBeDefined();
        expect(mission.title).toEqual('New Mission');
    });

    it.concurrent('should update an existing mission', async () => {
        const user = await userHelper.createUserSpec();
        const mission = await service.create({
            title: 'Update Mission',
            description: 'Test Description',
            datetime: new Date(),
            price: '100.00',
            location: 'Test Location',
            authorId: user.id,
        });
        const updatedMission = await service.update(mission.id, {
            title: 'Updated Mission',
        });
        expect(updatedMission).toBeDefined();
        expect(updatedMission?.title).toEqual('Updated Mission');
    });

    it.concurrent('should soft delete a mission and exclude it from updates', async () => {
        const user = await userHelper.createUserSpec();
        const mission = await service.create({
            title: 'Delete Mission',
            description: 'Test Description',
            datetime: new Date(),
            price: '100.00',
            location: 'Test Location',
            authorId: user.id,
        });
        const deleted = await service.delete(mission.id);
        expect(deleted).toBe(true);
        const foundMission = await service.findOne(mission.id);
        expect(foundMission).toBeNull();
        expect(await service.update(mission.id, { title: 'Updated' })).toBeNull();
        expect(await service.delete(mission.id)).toBe(false);
        const stored = await Mission.findByPk(mission.id, { paranoid: false });
        expect(stored?.deletedAt).toBeInstanceOf(Date);
        expect(stored?.title).toBe(mission.title);
    });

    const missionInput = {
        title: 'Mission de cache',
        description: 'Description',
        datetime: new Date('2027-01-15T10:00:00Z'),
        price: '30.00',
        location: 'Paris 75001',
    };

    it('caches only the fixed first owned page and paginates other requests in SQL', async () => {
        const module = getTestingModule();
        const redis = module.get<Redis>(getRedisConnectionToken());
        const author = await userHelper.createUserSpec();
        const other = await userHelper.createUserSpec();
        const key = `missions:owner:page:${author.id}`;
        const otherKey = `missions:owner:page:${other.id}`;
        try {
            await service.findOwnedPage(author.id, 1);
            await service.findOwnedPage(other.id, 1);
            const first = await service.create({ ...missionInput, authorId: author.id });
            expect(await redis.get(key)).toBeNull();
            const extraRows = await Mission.bulkCreate(Array.from({ length: 12 }, () => ({
                ...missionInput, authorId: author.id,
            })));
            const latest = extraRows.at(-1)!;
            const firstPage = await service.findOwnedPage(author.id, 1);
            expect(firstPage.count).toBe(13);
            expect(firstPage.rows).toHaveLength(12);
            expect(firstPage.rows[0].id).toBe(latest.id);
            expect(firstPage.rows[0]).toBeInstanceOf(Mission);
            expect(await redis.ttl(key)).toBeGreaterThan(295);
            expect(await redis.ttl(key)).toBeLessThanOrEqual(300);
            const cached = JSON.parse((await redis.get(key))!);
            expect(cached.rows).toHaveLength(12);
            expect(cached.rows[0]).toMatchObject({ id: latest.id, datetime: missionInput.datetime.toISOString() });
            expect(cached.rows[0]).not.toHaveProperty('dataValues');

            const sqlPage = vi.spyOn(Mission, 'findAndCountAll');
            try {
                await service.findOwnedPage(author.id, 1);
                expect(sqlPage).not.toHaveBeenCalled();
                expect(await service.findOwnedPage(author.id, 1, 1)).toMatchObject({ rows: [{ id: latest.id }], count: 13 });
                expect(await service.findOwnedPage(author.id, 2)).toMatchObject({ rows: [{ id: first.id }], count: 13 });
                expect(sqlPage).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 12, offset: 12 }));
                expect(JSON.parse((await redis.get(key))!)).toEqual(cached);
            } finally {
                sqlPage.mockRestore();
            }

            await service.update(first.id, { title: 'Mission modifiée' }, author.id);
            expect(await redis.get(key)).toBeNull();
            expect((await service.findOwnedPage(author.id, 2)).rows[0].title).toBe('Mission modifiée');
            await service.findOwnedPage(author.id, 1);
            await service.updateStatus(latest.id, 'COMPLETED', author.id);
            expect(await redis.get(key)).toBeNull();
            expect((await service.findOwnedPage(author.id, 1)).rows[0].status).toBe('COMPLETED');
            await service.delete(latest.id, author.id);
            expect(await redis.get(key)).toBeNull();
            expect(await redis.get(otherKey)).toBe('{"rows":[],"count":0}');
            expect((await service.findOwnedPage(author.id, 1)).count).toBe(12);
        } finally {
            await redis.del(key, otherKey);
            await Mission.destroy({ where: { authorId: author.id }, force: true });
            const users = module.get(UsersService);
            await users.delete(author.id);
            await users.delete(other.id);
        }
    });

    it('shares recent feed pages with exact cursors and invalidates affected scopes after commit', async () => {
        const module = getTestingModule();
        const redis = module.get<Redis>(getRedisConnectionToken());
        const sequelize = module.get<Sequelize>(getConnectionToken());
        const cache = module.get(CacheService);
        const author = await userHelper.createUserSpec();
        const [category, destination, unrelated] = await Promise.all(['A', 'B', 'C'].map((suffix) =>
            MissionCategory.create({ name: `Cache ${author.id} ${suffix}` })));
        const allKey = 'missions:feed:recent:v2:all';
        const categoryKey = `missions:feed:recent:v2:${category.id}`;
        const destinationKey = `missions:feed:recent:v2:${destination.id}`;
        const unrelatedKey = `missions:feed:recent:v2:${unrelated.id}`;
        const ownedKey = `missions:owner:page:${author.id}`;
        try {
            const input = { ...missionInput, authorId: author.id, categoryId: category.id };
            const created = await Mission.bulkCreate(Array.from({ length: 13 }, () => input));
            const oldest = created[0];
            const latest = created.at(-1)!;
            await sequelize.query(`
                UPDATE missions
                SET created_at = TIMESTAMPTZ '2026-01-01 00:00:00.123+00'
                    + (id - :firstId + 1) * INTERVAL '1 microsecond'
                WHERE id IN (:ids)
            `, { replacements: { firstId: oldest.id, ids: created.map(({ id }) => id) } });
            await cache.invalidate(allKey, categoryKey);
            const filters = { categories: [category.id] };
            await service.findFeedPage({});
            await service.findFeedPage({ categories: [destination.id] });
            await service.findFeedPage({ categories: [unrelated.id] });
            await service.findOwnedPage(author.id, 1);
            const first = await service.findFeedPage(filters);
            expect(first.rows).toHaveLength(12);
            expect(first.hasMore).toBe(true);
            expect(await redis.ttl(categoryKey)).toBeGreaterThan(25);
            expect(await redis.ttl(categoryKey)).toBeLessThanOrEqual(30);
            const cached = (await redis.get(categoryKey))!;
            expect(JSON.parse(cached).rows[0]).toMatchObject({ data: { id: latest.id }, value: '2026-01-01T00:00:00.123013Z' });
            expect(JSON.parse(cached).rows[0].data).not.toHaveProperty('cursorTimestamp');

            const select = vi.spyOn(Mission, 'findAll');
            try {
                const warm = await service.findFeedPage({ sort: 'recent', ...filters });
                expect(select).not.toHaveBeenCalled();
                const last = warm.rows.at(-1)!;
                expect(last.value).toBe('2026-01-01T00:00:00.123002Z');
                const tail = await service.findFeedPage(filters, { id: last.mission.id, value: last.value });
                expect(tail.rows.map(({ mission }) => mission.id)).toEqual([oldest.id]);
                expect(tail.hasMore).toBe(false);
                await service.findFeedPage({ ...filters, q: 'cache' });
                await service.findFeedPage({ ...filters, city: 'Paris' });
                await service.findFeedPage({ ...filters, postalCode: '75001' });
                await service.findFeedPage({ categories: [category.id, destination.id] });
                await service.findFeedPage({ ...filters, sort: 'oldest' });
                expect(select).toHaveBeenCalledTimes(6);
                expect(await redis.get(categoryKey)).toBe(cached);
            } finally {
                select.mockRestore();
            }

            const rollback = new Error('rollback');
            await expect(sequelize.transaction(async (transaction) => {
                await service.create(input, transaction);
                expect(await redis.get(categoryKey)).toBe(cached);
                throw rollback;
            })).rejects.toBe(rollback);
            expect(await redis.get(categoryKey)).toBe(cached);

            const committed = await sequelize.transaction(async (transaction) => {
                const mission = await service.create(input, transaction);
                expect(await redis.get(categoryKey)).toBe(cached);
                return mission;
            });
            expect(await redis.mget(allKey, categoryKey, ownedKey)).toEqual([null, null, null]);
            expect(await redis.get(destinationKey)).not.toBeNull();
            expect(await redis.get(unrelatedKey)).not.toBeNull();

            await service.findFeedPage({});
            await service.findFeedPage(filters);
            await service.update(committed.id, { categoryId: destination.id }, author.id);
            expect(await redis.mget(allKey, categoryKey, destinationKey)).toEqual([null, null, null]);
            expect(await redis.get(unrelatedKey)).not.toBeNull();
            const detailKey = `missions:detail:${committed.id}`;
            expect((await service.findOne(committed.id))?.categoryId).toBe(destination.id);
            expect(await redis.ttl(detailKey)).toBeGreaterThan(55);
            const moved = { categories: [destination.id] };
            expect((await service.findFeedPage(moved)).rows[0].mission.id).toBe(committed.id);
            await service.updateStatus(committed.id, 'CANCELLED', author.id);
            expect(await redis.mget(destinationKey, detailKey)).toEqual([null, null]);
            expect((await service.findOne(committed.id))?.status).toBe('CANCELLED');
            expect((await service.findFeedPage(moved)).rows[0].mission.status).toBe('CANCELLED');
            await service.updateStatus(committed.id, 'COMPLETED', author.id);
            expect(await redis.get(destinationKey)).toBeNull();
            expect((await service.findFeedPage(moved)).rows).toEqual([]);
            expect((await service.findFeedPage({ ...moved, sort: 'oldest' })).rows).toEqual([]);
            expect((await service.findOwnedPage(author.id, 1)).rows[0].status).toBe('COMPLETED');

            await service.updateStatus(committed.id, 'OPEN', author.id);
            expect(await redis.get(destinationKey)).toBeNull();
            expect((await service.findFeedPage(moved)).rows[0].mission.status).toBe('OPEN');

            await service.delete(committed.id, author.id);
            expect(await redis.mget(destinationKey, detailKey)).toEqual([null, null]);
            expect(await service.findOne(committed.id)).toBeNull();
            await redis.del(detailKey);
            expect((await service.findFeedPage(moved)).rows).toEqual([]);
        } finally {
            await cache.invalidate(allKey, categoryKey, destinationKey, unrelatedKey, ownedKey);
            await Mission.destroy({ where: { authorId: author.id }, force: true });
            await Promise.all([category, destination, unrelated].map((row) => row.destroy()));
            await module.get(UsersService).delete(author.id);
        }
    });
});
