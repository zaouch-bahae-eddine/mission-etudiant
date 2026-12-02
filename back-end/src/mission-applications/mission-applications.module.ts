import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { AuthModule } from '../auth/auth.module.js';
import { Mission } from '../missions/mission.model.js';
import { UsersModule } from '../users/users.module.js';
import { MissionApplication } from './mission-application.model.js';
import { MissionApplicationsController } from './mission-applications.controller.js';
import { MissionApplicationsRepository } from './mission-applications.repository.js';

@Module({
    imports: [
        SequelizeModule.forFeature([Mission, MissionApplication]),
        AuthModule,
        UsersModule,
    ],
    controllers: [MissionApplicationsController],
    providers: [MissionApplicationsRepository],
})
export class MissionApplicationsModule {}
