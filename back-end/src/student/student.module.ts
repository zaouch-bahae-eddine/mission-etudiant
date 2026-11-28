import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SequelizeModule } from '@nestjs/sequelize';
import { StudentProfile } from './profile/student-profile.model.js';
import { StudentProfileService } from './profile/student-profile.service.js';
import { StudentAvailability } from './availability/student-availability.model.js';
import { StudentAvailabilityService } from './availability/student-availability.service.js';
import { Skill } from './skills/skill.model.js';
import { SkillService } from './skills/skill.service.js';
import { StudentSkill } from './student-skills/student-skill.model.js';
import { StudentSkillService } from './student-skills/student-skill.service.js';
import { StudentController } from './student.controller.js';
import { StudentVerification } from './verification/student-verification.model.js';
import { VerificationDocument } from './verification/verification-document.model.js';
import { StudentVerificationRepository } from './verification/student-verification.repository.js';
import { VerificationDocumentRepository } from './verification/verification-document.repository.js';
import { VerifyStudentIdentity } from './verification/verify-student-identity.service.js';
import { s3ManagerService } from '../s3/s3-manager.service.js';
import { UsersModule } from '../users/users.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { FileManagerService } from '../file/file-manager.service.js';

@Module({
    imports: [
        ConfigModule,
        AuthModule,
        UsersModule,
        SequelizeModule.forFeature([
            StudentProfile,
            StudentAvailability,
            Skill,
            StudentSkill,
            StudentVerification,
            VerificationDocument,
        ]),
    ],
    providers: [
        FileManagerService,
        VerifyStudentIdentity,
        s3ManagerService,
        StudentVerificationRepository,
        VerificationDocumentRepository,
        StudentProfileService,
        StudentAvailabilityService,
        SkillService,
        StudentSkillService,
    ],
    exports: [
        VerifyStudentIdentity,
        StudentVerificationRepository,
        VerificationDocumentRepository,
        StudentProfileService,
        StudentAvailabilityService,
        SkillService,
        StudentSkillService,
    ],
    controllers: [StudentController],
})
export class StudentModule {}
