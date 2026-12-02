import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { s3ManagerService } from '../../s3/s3-manager.service.js';
import { StudentVerification } from './student-verification.model.js';
import { StudentVerificationRepository } from './student-verification.repository.js';
import { VerificationDocument } from './verification-document.model.js';
import { VerificationDocumentRepository } from './verification-document.repository.js';

export const VERIFY_IDENTITY_QUEUE = 'verify-identity';

@Module({
    imports: [
        SequelizeModule.forFeature([StudentVerification, VerificationDocument]),
        BullModule.registerQueue({ name: VERIFY_IDENTITY_QUEUE }),
    ],
    providers: [
        s3ManagerService,
        StudentVerificationRepository,
        VerificationDocumentRepository,
    ],
    exports: [
        BullModule,
        s3ManagerService,
        StudentVerificationRepository,
        VerificationDocumentRepository,
    ],
})
export class StudentVerificationModule {}
