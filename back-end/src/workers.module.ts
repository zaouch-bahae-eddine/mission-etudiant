import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { SequelizeModule } from '@nestjs/sequelize';
import { QueueModule } from './queue.module.js';
import { StudentVerificationModule } from './student/verification/student-verification.module.js';
import { VerifyStudentIdentityService } from './student/verification/verify-student-identity.service.js';
import { VerifyIdentityWorker } from './student/verification/workers/verify-identity.worker.js';
import { UsersModule } from './users/users.module.js';

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        SequelizeModule.forRootAsync({
            inject: [ConfigService],
            useFactory: (config: ConfigService) => ({
                dialect: 'postgres',
                host: config.get('DB_HOST') || 'localhost',
                port: Number(config.get('DB_PORT')) || 5432,
                username: config.get('DB_USERNAME') || 'dev',
                password: config.get('DB_PASSWORD') || 'dev123',
                database: config.get('DB_DATABASE') || 'nestjs_db',
                autoLoadModels: true,
                synchronize: false,
            }),
        }),
        QueueModule,
        UsersModule,
        StudentVerificationModule,
    ],
    providers: [VerifyStudentIdentityService, VerifyIdentityWorker],
})
export class WorkersModule {}
