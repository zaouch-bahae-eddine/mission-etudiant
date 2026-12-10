import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { CacheModule } from '../cache/cache.module.js';
import { MissionApplication } from '../mission-applications/mission-application.model.js';
import { Mission } from '../missions/mission.model.js';
import { Review } from './review.model.js';
import { ReviewsRepository } from './reviews.repository.js';
import { User } from '../users/user.model.js';
import { UsersModule } from '../users/users.module.js';
import { StudentProfile } from '../student/profile/student-profile.model.js';

@Module({
    imports: [SequelizeModule.forFeature([Review, Mission, MissionApplication, User, StudentProfile]), CacheModule, UsersModule],
    providers: [ReviewsRepository],
    exports: [ReviewsRepository],
})
export class ReviewsModule {}
