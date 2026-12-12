import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { Mission } from './mission.model.js';
import { MissionController } from './mission.controller.js';
import { MissionsService } from './missions.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { MissionApplicationsModule } from '../mission-applications/mission-applications.module.js';
import { UsersModule } from '../users/users.module.js';
import { User } from '../users/user.model.js';
import { StudentProfile } from '../student/profile/student-profile.model.js';
import { FileManagerService } from '../file/file-manager.service.js';
import { S3Module } from '../s3/s3.module.js';
import { MissionImageReader } from './mission-image-reader.js';
import { MissionImage } from './mission-image.model.js';
import { MissionImagesService } from './mission-images.service.js';
import { ConversationCacheModule } from '../messaging/conversation-cache.module.js';
import { CacheModule } from '../cache/cache.module.js';
import { MissionCategory } from './mission-category.model.js';
import { MissionCategoriesController } from './mission-categories.controller.js';
import { MissionCategoriesRepository } from './mission-categories.repository.js';

@Module({
    imports: [
        SequelizeModule.forFeature([MissionCategory, Mission, MissionImage, User, StudentProfile]),
        AuthModule,
        MissionApplicationsModule,
        UsersModule,
        S3Module,
        ConversationCacheModule,
        CacheModule,
    ],
    controllers: [MissionController, MissionCategoriesController],
    providers: [MissionsService, MissionImageReader, MissionImagesService, MissionCategoriesRepository, FileManagerService],
    exports: [MissionsService],
})
export class MissionsModule {}
