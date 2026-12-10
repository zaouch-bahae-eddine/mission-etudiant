import { Test, TestingModule } from '@nestjs/testing';
import { MissionsService } from '../missions.service.js';
import { AppModule } from '../../app.module.js';
import { getTestingModule } from '../../test/setup.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { Mission } from '../mission.model.js';
import { getRedisConnectionToken } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import { MissionSpecHelper } from './mission-spec-helper.js';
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

    it('caches all missions of one author, paginates them, and invalidates after writes', async () => {
        const module = getTestingModule();
        const redis = module.get<Redis>(getRedisConnectionToken());
        const author = await userHelper.createUserSpec();
        const other = await userHelper.createUserSpec();
        const key = `missions:owner:v2:${author.id}`;
        const otherKey = `missions:owner:v2:${other.id}`;
        const helper = new MissionSpecHelper();
        try {
            await service.findOwnedPage(author.id, 1, 1);
            await service.findOwnedPage(other.id, 1, 1);
            const first = await helper.createMissionSpec({ authorId: author.id });
            expect(await redis.get(key)).toBeNull();
            const second = await helper.createMissionSpec({ authorId: author.id });
            expect(await service.findOwnedPage(author.id, 1, 1)).toMatchObject({ rows: [{ id: second.id }], count: 2 });
            expect(await redis.ttl(key)).toBeGreaterThan(86_390);
            expect(await redis.ttl(key)).toBeLessThanOrEqual(86_400);
            const findAll = vi.spyOn(Mission, 'findAll');
            try {
                expect(await service.findOwnedPage(author.id, 2, 1)).toMatchObject({ rows: [{ id: first.id }], count: 2 });
                expect(findAll).not.toHaveBeenCalled();
            } finally {
                findAll.mockRestore();
            }

            await service.update(first.id, { title: 'Mission modifiée' }, author.id);
            expect(await redis.get(key)).toBeNull();
            expect(await service.findOwnedPage(author.id, 2, 1)).toMatchObject({ rows: [{ title: 'Mission modifiée' }] });
            await service.updateStatus(second.id, 'COMPLETED', author.id);
            expect(await redis.get(key)).toBeNull();
            expect(await service.findOwnedPage(author.id, 1, 1)).toMatchObject({ rows: [{ status: 'COMPLETED' }] });
            await service.delete(second.id, author.id);
            expect(await redis.get(key)).toBeNull();
            expect(await redis.get(otherKey)).toBe('[]');

            const get = vi.spyOn(redis, 'get').mockRejectedValueOnce(new Error('Redis indisponible'));
            try {
                expect(await service.findOwnedPage(author.id, 1, 1)).toMatchObject({ rows: [{ id: first.id }], count: 1 });
            } finally {
                get.mockRestore();
            }
        } finally {
            await redis.del(key, otherKey);
            await Mission.destroy({ where: { authorId: author.id }, force: true });
            const users = module.get(UsersService);
            await users.delete(author.id);
            await users.delete(other.id);
        }
    });
});
