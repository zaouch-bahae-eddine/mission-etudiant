import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import { ConfigService } from '@nestjs/config';
import { expect, it } from 'vitest';
import { s3ManagerService } from './s3-manager.service.js';

const fixtureName = 'LeJobEtudiant_SPECIMEN_MRZ_TD1.png';
const fixture = new URL(
    '../student/verification/tests/' + fixtureName,
    import.meta.url,
);

function requiredEnv(name: string): string {
    const value = process.env[name]?.trim();
    if (!value) throw new Error('Missing test configuration: ' + name);
    return value;
}

it.runIf(process.env.RUN_RUSTFS_TEST === '1')(
    'uploads, downloads and deletes the specimen in RustFS',
    async () => {
        const storage = new s3ManagerService(
            new ConfigService({
                AWS_ENDPOINT_URL_S3: 'http://127.0.0.1:9000',
                AWS_REGION: 'eu-west-3',
                AWS_ACCESS_KEY_ID: requiredEnv('RUSTFS_TEST_ACCESS_KEY'),
                AWS_SECRET_ACCESS_KEY: requiredEnv('RUSTFS_TEST_SECRET_KEY'),
                AWS_BUCKET: requiredEnv('RUSTFS_TEST_BUCKET'),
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
