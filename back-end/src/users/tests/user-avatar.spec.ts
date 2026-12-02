import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { s3ManagerService } from '../../s3/s3-manager.service.js';
import { getTestingModule } from '../../test/setup.js';
import { UsersService } from '../users.service.js';
import { UserSpecHelper } from './user-spec-helper.js';

describe('User avatar (HTTP, PostgreSQL and S3)', () => {
    const path = '/users/me/avatar';
    const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLfsAAAAASUVORK5CYII=',
        'base64',
    );
    let app: INestApplication;

    beforeAll(async () => {
        app = getTestingModule().createNestApplication();
        await app.init();
    });

    afterAll(async () => {
        await app?.close();
    });

    it('authenticates, validates, stores, replaces and removes an avatar', async () => {
        const module = getTestingModule();
        const users = module.get(UsersService);
        const storage = module.get(s3ManagerService);
        const user = await new UserSpecHelper().createUserSpec();
        const http = request(app.getHttpServer());
        const accessToken = await module.get(JwtService).signAsync({
            sub: user.id,
            type: 'access',
        });
        const bearer = `Bearer ${accessToken}`;

        try {
            await http.put(path).expect(401);
            await http.get(path).set('Authorization', bearer).expect(404);
            await http.put(path).set('Authorization', bearer).expect(400);
            await http
                .put(path)
                .set('Authorization', bearer)
                .attach('file', Buffer.from('fake image'), {
                    filename: 'avatar.png',
                    contentType: 'image/png',
                })
                .expect(400);

            const upload = () =>
                http
                    .put(path)
                    .set('Authorization', bearer)
                    .attach('file', png, {
                        filename: 'avatar.PNG',
                        contentType: 'image/png',
                    })
                    .expect(200);
            const first = (await upload()).body.avatarKey;
            expect(first).toMatch(/^avatars\/.*\.png$/);
            expect((await users.findOne(user.id))?.avatarKey).toBe(first);
            expect(
                Buffer.from(
                    await storage.downloadFile(first, 'AWS_AVATAR_BUCKET'),
                ),
            ).toEqual(png);
            await http
                .get('/users/me')
                .set('Authorization', bearer)
                .expect(200)
                .expect(({ body }) => expect(body.avatarKey).toBe(first));
            const download = await http
                .get(path)
                .set('Authorization', bearer)
                .expect(200)
                .expect('Content-Type', /image\/png/);
            expect(download.body).toEqual(png);

            const second = (await upload()).body.avatarKey;
            expect(second).not.toBe(first);
            await expect(
                storage.downloadFile(first, 'AWS_AVATAR_BUCKET'),
            ).rejects.toMatchObject({ name: 'NoSuchKey' });

            await http.delete(path).set('Authorization', bearer).expect(204);
            expect((await users.findOne(user.id))?.avatarKey).toBeNull();
            await http.get(path).set('Authorization', bearer).expect(404);
            await expect(
                storage.downloadFile(second, 'AWS_AVATAR_BUCKET'),
            ).rejects.toMatchObject({ name: 'NoSuchKey' });
        } finally {
            await users.delete(user.id);
        }
    });
});
