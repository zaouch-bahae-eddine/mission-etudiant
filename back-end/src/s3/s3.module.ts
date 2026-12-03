import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { s3ManagerService } from './s3-manager.service.js';

@Module({
    imports: [ConfigModule],
    providers: [s3ManagerService],
    exports: [s3ManagerService],
})
export class S3Module {}
