import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { CacheService } from '../../cache/cache.service.js';
import { s3ManagerService } from '../../s3/s3-manager.service.js';
import { getTestingModule } from '../../test/setup.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { UsersService } from '../../users/users.service.js';
import { MissionImage } from '../mission-image.model.js';
import { MAX_MISSION_IMAGE_BYTES } from '../mission-images.service.js';
import { Mission } from '../mission.model.js';
import { MissionCategory } from '../mission-category.model.js';
import { missionCategoriesListKey } from '../mission-categories.repository.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLfsAAAAASUVORK5CYII=', 'base64');
const jpeg = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const imageOptions = { filename: 'image.png', contentType: 'image/png' };
const bucket = 'AWS_MISSION_IMAGES_BUCKET';
const input = {
    title: 'Mission avec images',
    description: 'Aide aux devoirs',
    location: 'Paris',
    datetime: '2027-01-15T10:00:00.000Z',
    price: '25.50',
};

describe('Mission images (HTTP and PostgreSQL)', () => {
    let app: INestApplication;

    beforeAll(async () => {
        app = getTestingModule().createNestApplication();
        await app.init();
    });

    afterEach(() => vi.restoreAllMocks());
    afterAll(async () => app?.close());

    function setupStorage() {
        const storage = getTestingModule().get(s3ManagerService);
        const objects = new Set<string>();
        let next = 0;
        const upload = vi.spyOn(storage, 'uploadFile').mockImplementation(async () => {
            const key = `missions/test-${++next}.png`;
            objects.add(key);
            return key;
        });
        const remove = vi.spyOn(storage, 'deleteFile').mockImplementation(async (key) => {
            objects.delete(key);
        });
        const sign = vi.spyOn(storage, 'signDownloadUrl').mockResolvedValue('https://storage.example/image?signature=test');
        return { objects, upload, remove, sign };
    }

    function client() {
        const http = request(app.getHttpServer());
        const jwt = getTestingModule().get(JwtService);
        const bearer = (id: number) => jwt.sign({ sub: id, type: 'access' });
        return { http, bearer };
    }

    async function cleanUsers(ids: number[]) {
        await Mission.destroy({ where: { authorId: ids }, force: true });
        const users = getTestingModule().get(UsersService);
        await Promise.all(ids.map((id) => users.delete(id)));
    }

    it('serves signed images, enforces ownership and serializes concurrent additions', async () => {
        const { objects, remove, sign } = setupStorage();
        const userHelper = new UserSpecHelper();
        const owner = await userHelper.createUserSpec();
        const other = await userHelper.createUserSpec();
        const { http, bearer } = client();
        const token = bearer(owner.id);
        const cache = getTestingModule().get(CacheService);
        const category = await MissionCategory.create({ name: `Catégorie test ${owner.id}` });
        const editedCategory = await MissionCategory.create({ name: `Catégorie modifiée ${owner.id}` });
        try {
            await cache.invalidate(missionCategoriesListKey);
            await http.get('/categories').expect(200).expect(({ body }) =>
                expect(body).toContainEqual({ id: category.id, name: category.name }));
            await http.post('/missions').auth(token, { type: 'bearer' })
                .send({ ...input, categoryId: 2_147_483_647 }).expect(400);
            const empty = await http.post('/missions').auth(token, { type: 'bearer' }).send(input).expect(201);
            expect(empty.body.images).toEqual([]);
            const { body } = await http.post('/missions').auth(token, { type: 'bearer' })
                .field({ ...input, authorId: String(owner.id), categoryId: String(category.id) })
                .attach('images', jpeg, { filename: 'image.jpg', contentType: 'image/jpeg' })
                .attach('images', webp, { filename: 'image.webp', contentType: 'image/webp' })
                .expect(201);
            expect(body.categoryId).toBe(category.id);
            await http.put(`/missions/${body.id}`).auth(token, { type: 'bearer' })
                .send({ categoryId: editedCategory.id }).expect(200)
                .expect(({ body }) => expect(body.categoryId).toBe(editedCategory.id));
            expect(body.images).toHaveLength(2);
            expect(body.images[0]).toEqual({
                id: expect.any(String), position: 0, url: 'https://storage.example/image?signature=test',
            });
            expect(sign).toHaveBeenCalledWith('missions/test-1.png', bucket, 900);
            const imagePath = `/missions/${body.id}/images`;
            const add = (accessToken: string) => http.post(imagePath).auth(accessToken, { type: 'bearer' })
                .attach('images', png, imageOptions);
            await add(bearer(other.id)).expect(404);
            const results = await Promise.all([add(token), add(token)]);
            expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
            expect(objects.size).toBe(3);

            const detail = await http.get(`/mission/${body.id}`).auth(bearer(other.id), { type: 'bearer' }).expect(200);
            expect(detail.body.categoryId).toBe(editedCategory.id);
            expect(detail.body.images).toHaveLength(3);
            expect(detail.text).not.toContain('objectKey');
            expect(detail.text).not.toContain('missions/test-');

            const deletePath = `${imagePath}/${body.images[0].id}`;
            await http.delete(deletePath).auth(bearer(other.id), { type: 'bearer' }).expect(404);
            await http.delete(`/missions/${empty.body.id}/images/${body.images[0].id}`)
                .auth(token, { type: 'bearer' }).expect(404);
            remove.mockRejectedValueOnce(new Error('S3 offline'));
            await http.delete(deletePath).auth(token, { type: 'bearer' }).expect(503);
            expect(await MissionImage.findByPk(body.images[0].id)).not.toBeNull();
            await http.delete(deletePath).auth(token, { type: 'bearer' }).expect(204);
            expect(remove).toHaveBeenCalledWith('missions/test-1.png', bucket);
            expect(await MissionImage.findByPk(body.images[0].id)).toBeNull();
            await add(token).expect(201);
        } finally {
            await cleanUsers([owner.id, other.id]);
            await category.destroy();
            await editedCategory.destroy();
            await cache.invalidate(missionCategoriesListKey);
        }
    });

    it('rejects invalid uploads and removes objects when a database insert fails', async () => {
        const { objects, upload, remove } = setupStorage();
        const owner = await new UserSpecHelper().createUserSpec();
        const { http, bearer } = client();
        const token = bearer(owner.id);
        const create = () => http.post('/missions').auth(token, { type: 'bearer' }).field(input);
        try {
            await http.post('/missions').send(input).expect(401);
            await create().attach('images', Buffer.from('not PNG'), imageOptions).expect(415);
            await create().attach('images', png, { filename: 'invalid.webp', contentType: 'image/webp' }).expect(415);
            await create().attach('images', Buffer.alloc(MAX_MISSION_IMAGE_BYTES + 1), imageOptions).expect(413);
            await create().attach('images', png, imageOptions).attach('images', png, imageOptions)
                .attach('images', png, imageOptions).attach('images', png, imageOptions).expect(400);
            expect(upload).not.toHaveBeenCalled();

            const insert = MissionImage.create.bind(MissionImage);
            vi.spyOn(MissionImage, 'create')
                .mockImplementationOnce((...args) => insert(...args))
                .mockRejectedValueOnce(new Error('Insert failed'));
            await create().attach('images', png, imageOptions).attach('images', png, imageOptions).expect(500);
            expect(objects.size).toBe(0);
            expect(remove).toHaveBeenCalledWith('missions/test-1.png', bucket);
            expect(remove).toHaveBeenCalledWith('missions/test-2.png', bucket);
            expect(await Mission.count({ where: { authorId: owner.id } })).toBe(0);
        } finally {
            await cleanUsers([owner.id]);
        }
    });
});
