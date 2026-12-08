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

@Module({
    imports: [
        SequelizeModule.forFeature([Mission, User, StudentProfile]),
        AuthModule,
        MissionApplicationsModule,
        UsersModule,
    ],
    controllers: [MissionController],
    providers: [MissionsService],
    exports: [MissionsService],
})
export class MissionsModule {}
