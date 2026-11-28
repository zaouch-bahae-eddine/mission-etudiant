import {
    DeleteObjectCommand,
    GetObjectCommand,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { extname } from 'path';

@Injectable()
export class s3ManagerService {
    private client?: S3Client;

    constructor(private readonly configService: ConfigService) {}

    private get s3Client(): S3Client {
        const endpoint = this.configService.get<string>('AWS_ENDPOINT_URL_S3')?.trim();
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

    private get bucket(): string {
        return this.configService.getOrThrow<string>('AWS_BUCKET');
    }

    async downloadFile(key: string): Promise<ArrayBuffer> {
        const { Body } = await this.s3Client.send(
            new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        );
        if (!Body) throw new Error('Missing verification document body');
        return Uint8Array.from(await Body.transformToByteArray()).buffer;
    }

    async uploadFile(file: Express.Multer.File): Promise<string> {
        const key = `${crypto.randomUUID()}${extname(file.originalname)}`;

        const command = new PutObjectCommand({
            Bucket: this.bucket,
            Key: key,
            Body: file.buffer,
            ContentType: file.mimetype,
        });

        await this.s3Client.send(command);
        return key;
    }

    async deleteFile(key: string): Promise<void> {
        const command = new DeleteObjectCommand({
            Bucket: this.bucket,
            Key: key,
        });

        await this.s3Client.send(command);
    }
}
