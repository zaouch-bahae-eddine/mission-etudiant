import { forwardRef, Module } from '@nestjs/common';
import { UsersService } from './users.service.js';
import { UsersController } from './users.controller.js';
import { User } from './user.model.js';
import { SequelizeModule } from '@nestjs/sequelize';
import { AuthModule } from '../auth/auth.module.js';
import { FileManagerService } from '../file/file-manager.service.js';
import { S3Module } from '../s3/s3.module.js';
import { CacheModule } from '../cache/cache.module.js';
import { ConversationCacheModule } from '../messaging/conversation-cache.module.js';

@Module({
    imports: [
        SequelizeModule.forFeature([User]),
        forwardRef(() => AuthModule),
        S3Module,
        ConversationCacheModule,
        CacheModule,
    ],
    providers: [UsersService, FileManagerService],
    exports: [UsersService],
    controllers: [UsersController],
})
export class UsersModule {}
