import { RedisModule } from '@nestjs-modules/ioredis';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Module({
    imports: [
        RedisModule.forRootAsync({
            inject: [ConfigService],
            useFactory: (config: ConfigService) => ({
                type: 'single',
                options: {
                    host: config.get('REDIS_HOST', 'localhost'),
                    port: Number(config.get('REDIS_PORT', 6379)),
                    password: config.get<string>('REDIS_PASSWORD'),
                    maxRetriesPerRequest: 1,
                    enableOfflineQueue: false,
                    commandTimeout: 500,
                },
            }),
        }),
    ],
})
export class CacheRedisModule {}
