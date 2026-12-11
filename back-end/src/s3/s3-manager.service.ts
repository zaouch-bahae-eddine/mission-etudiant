import {
    DeleteObjectCommand,
    GetObjectCommand,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { extname } from 'path';

type BucketSetting = 'AWS_IDENTITIES_BUCKET' | 'AWS_AVATAR_BUCKET' | 'AWS_MISSION_IMAGES_BUCKET';

@Injectable()
export class s3ManagerService {
    private client?: S3Client;

    constructor(private readonly configService: ConfigService) {}

    private get s3Client(): S3Client {
        const endpoint = this.configService
            .get<string>('AWS_ENDPOINT_URL_S3')
            ?.trim();
        return (this.client ??= new S3Client({
            ...(endpoint && { endpoint, forcePathStyle: true }),
            region: this.configService.getOrThrow<string>('AWS_REGION'),
            credentials: {
                accessKeyId:
                    this.configService.getOrThrow<string>('AWS_ACCESS_KEY_ID'),
                secretAccessKey: this.configService.getOrThrow<string>(
                    'AWS_SECRET_ACCESS_KEY',
                ),
            },
        }));
    }

    async downloadFile(
        key: string,
        bucket: BucketSetting = 'AWS_IDENTITIES_BUCKET',
    ): Promise<ArrayBuffer> {
        const { Body } = await this.s3Client.send(
            new GetObjectCommand({
                Bucket: this.configService.getOrThrow<string>(bucket),
                Key: key,
            }),
        );
        if (!Body) throw new Error('Missing S3 object body');
        return Uint8Array.from(await Body.transformToByteArray()).buffer;
    }

    signDownloadUrl(key: string, bucket: BucketSetting, expiresIn: number) {
        return getSignedUrl(
            this.s3Client,
            new GetObjectCommand({
                Bucket: this.configService.getOrThrow<string>(bucket),
                Key: key,
            }),
            { expiresIn },
        );
    }

    async uploadFile(
        file: Pick<Express.Multer.File, 'buffer' | 'mimetype' | 'originalname'>,
        bucket: BucketSetting = 'AWS_IDENTITIES_BUCKET',
        prefix = bucket === 'AWS_AVATAR_BUCKET' ? 'avatars/' : '',
    ): Promise<string> {
        const key = `${prefix}${crypto.randomUUID()}${extname(file.originalname).toLowerCase()}`;

        const command = new PutObjectCommand({
            Bucket: this.configService.getOrThrow<string>(bucket),
            Key: key,
            Body: file.buffer,
            ContentType: file.mimetype,
        });

        await this.s3Client.send(command);
        return key;
    }

    async deleteFile(
        key: string,
        bucket: BucketSetting = 'AWS_IDENTITIES_BUCKET',
    ): Promise<void> {
        const command = new DeleteObjectCommand({
            Bucket: this.configService.getOrThrow<string>(bucket),
            Key: key,
        });

        await this.s3Client.send(command);
    }
}
