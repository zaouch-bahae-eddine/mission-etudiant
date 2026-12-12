import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { MessagingModule } from '../messaging/messaging.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CacheModule } from '../cache/cache.module.js';
import { MissionImageReader } from '../missions/mission-image-reader.js';
import { S3Module } from '../s3/s3.module.js';
import { MissionImage } from '../missions/mission-image.model.js';
import { Mission } from '../missions/mission.model.js';
import { UsersModule } from '../users/users.module.js';
import { StudentProfile } from '../student/profile/student-profile.model.js';
import { User } from '../users/user.model.js';
import { MissionApplication } from './mission-application.model.js';
import { MissionApplicationsController } from './mission-applications.controller.js';
import { MissionApplicationsRepository } from './mission-applications.repository.js';

@Module({
    imports: [
        SequelizeModule.forFeature([Mission, MissionImage, MissionApplication, User, StudentProfile]),
        S3Module,
        AuthModule,
        MessagingModule,
        CacheModule,
        UsersModule,
    ],
    controllers: [MissionApplicationsController],
    exports: [MissionApplicationsRepository],
    providers: [MissionImageReader, MissionApplicationsRepository],
})
export class MissionApplicationsModule {}
