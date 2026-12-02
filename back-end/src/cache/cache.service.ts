import { Injectable } from '@nestjs/common';
import { InjectRedis } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';

@Injectable()
export class CacheService {
    constructor(
        @InjectRedis()
        private readonly redis: Redis,
    ) {}

    async getOrSet<T>(
        key: string,
        loader: () => Promise<T>,
        ttl = 60,
    ): Promise<T> {
        try {
            const cached = await this.redis.get(key);

            if (cached) {
                return JSON.parse(cached) as T;
            }
        } catch {
            // Redis indisponible : on utilise la base de données.
        }

        const value = await loader();

        await this.redis
            .set(key, JSON.stringify(value), 'EX', ttl)
            .catch(() => undefined);

        return value;
    }

    async invalidate(...keys: string[]): Promise<void> {
        await this.redis.del(...keys).catch(() => undefined);
    }
}