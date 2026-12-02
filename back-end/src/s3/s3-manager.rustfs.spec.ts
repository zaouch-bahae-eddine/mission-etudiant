import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import { ConfigService } from '@nestjs/config';
import { expect, it } from 'vitest';
import { s3ManagerService } from './s3-manager.service.js';
import { getTestingModule } from '../test/setup.js';

const fixtureName = 'LeJobEtudiant_SPECIMEN_MRZ_TD1.png';
const fixture = new URL(
    '../student/verification/tests/' + fixtureName,
    import.meta.url,
);
let config: ConfigService;

beforeAll(() => {
    config = getTestingModule().get<ConfigService>(ConfigService);
});

it(
    'uploads, downloads and deletes the specimen in RustFS',
    async () => {
        const storage = new s3ManagerService(
            new ConfigService({
                AWS_ENDPOINT_URL_S3: config.getOrThrow<string>('AWS_ENDPOINT_URL_S3'),
                AWS_REGION: config.getOrThrow<string>('AWS_REGION'),
                AWS_ACCESS_KEY_ID: config.getOrThrow<string>('AWS_ACCESS_KEY_ID'),
                AWS_SECRET_ACCESS_KEY: config.getOrThrow<string>('AWS_SECRET_ACCESS_KEY'),
                AWS_BUCKET: config.getOrThrow<string>('AWS_BUCKET'),
            }),
        );
        const buffer = await readFile(fixture);
        const file = {
            originalname: fixtureName,
            mimetype: 'image/png',
            buffer,
        } as Express.Multer.File;

        const key = await storage.uploadFile(file);
        try {
            expect(key).toMatch(/\.png$/);
            expect(
                Buffer.from(await storage.downloadFile(key)).equals(buffer),
            ).toBe(true);
        } finally {
            await storage.deleteFile(key);
        }

        await expect(storage.downloadFile(key)).rejects.toMatchObject({
            name: 'NoSuchKey',
        });
    },
    30_000,
);
