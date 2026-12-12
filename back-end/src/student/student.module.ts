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
import { AdminVerificationsController } from './verification/admin-verifications.controller.js';
import { PublicStudentController } from './public-student.controller.js';
import { StudentVerificationModule } from './verification/student-verification.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { FileManagerService } from '../file/file-manager.service.js';
import { MissionsModule } from '../missions/missions.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { CacheModule } from '../cache/cache.module.js';
import { ConversationCacheModule } from '../messaging/conversation-cache.module.js';

@Module({
    imports: [
        ConfigModule,
        AuthModule,
        UsersModule,
        MissionsModule,
        ReviewsModule,
        ConversationCacheModule,
        CacheModule,
        SequelizeModule.forFeature([
            StudentProfile,
            StudentAvailability,
            Skill,
            StudentSkill,
        ]),

        StudentVerificationModule,
    ],
    providers: [
        FileManagerService,
        StudentProfileService,
        StudentAvailabilityService,
        SkillService,
        StudentSkillService,
    ],
    exports: [
        StudentVerificationModule,
        StudentProfileService,
        StudentAvailabilityService,
        SkillService,
        StudentSkillService,
    ],
    controllers: [StudentController, PublicStudentController, AdminVerificationsController],
})
export class StudentModule {}
