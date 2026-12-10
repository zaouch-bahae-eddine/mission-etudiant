import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppService } from './app.service.js';
import { SequelizeModule } from '@nestjs/sequelize';
import { MissionsModule } from './missions/missions.module.js';
import { Mission } from './missions/mission.model.js';
import { MissionApplicationsModule } from './mission-applications/mission-applications.module.js';
import { UsersModule } from './users/users.module.js';
import { StudentModule } from './student/student.module.js';
import { AuthModule } from './auth/auth.module.js';
import { APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { RedisModule } from '@nestjs-modules/ioredis';
import { QueueModule } from './queue.module.js';
import { MessagingModule } from './messaging/messaging.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
    imports: [
        // Distributed tracing, auto-correlated logs, request/job metrics, error
        // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
        // then run `npx @nestjs/observe link` to write your key pair into .env.
        ObserveModule.forRoot({
            appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
            appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
            serviceId: 'application',
        }),

        ConfigModule.forRoot({
            isGlobal: true,
        }),

        //sequelize module for database connection
        SequelizeModule.forRoot({
            dialect: 'postgres',
            host: process.env.DB_HOST || 'localhost',
            port: Number(process.env.DB_PORT) || 5432,
            username: process.env.DB_USERNAME || 'dev',
            password: process.env.DB_PASSWORD || 'dev123',
            database: process.env.DB_DATABASE || 'nestjs_db',
            autoLoadModels: true,
            synchronize: true,
            models: [Mission],
        }),

        RedisModule.forRootAsync({
            inject: [ConfigService],
            useFactory: (config: ConfigService) => ({
                type: 'single',
                options: {
                    host: config.get('REDIS_HOST', 'localhost'),
                    port: config.get<number>('REDIS_PORT', 6379),
                    password: config.get<string>('REDIS_PASSWORD'),
                    maxRetriesPerRequest: 1,
                    enableOfflineQueue: false,
                    commandTimeout: 500,
                },
            }),
        }),

        QueueModule,

        AuthModule,
        MissionsModule,
        MissionApplicationsModule,
        UsersModule,
        StudentModule,
        MessagingModule,
    ],
    providers: [
        { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
        AppService,
    ],
})
export class AppModule {}
