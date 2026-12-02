import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { S3Module } from '../../s3/s3.module.js';
import { StudentVerification } from './student-verification.model.js';
import { StudentVerificationRepository } from './student-verification.repository.js';
import { VerificationDocument } from './verification-document.model.js';
import { VerificationDocumentRepository } from './verification-document.repository.js';

export const VERIFY_IDENTITY_QUEUE = 'verify-identity';

@Module({
    imports: [
        S3Module,
        SequelizeModule.forFeature([StudentVerification, VerificationDocument]),
        BullModule.registerQueue({ name: VERIFY_IDENTITY_QUEUE }),
    ],
    providers: [StudentVerificationRepository, VerificationDocumentRepository],
    exports: [
        BullModule,
        S3Module,
        StudentVerificationRepository,
        VerificationDocumentRepository,
    ],
})
export class StudentVerificationModule {}
