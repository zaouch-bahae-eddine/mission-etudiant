import { Injectable } from '@nestjs/common';
import { InjectRedis } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';

// An invalidation also removes the marker, so an older loader cannot repopulate the key.
const fillPrefix = 'cache-fill:';
const finishFill = `
    if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
    if ARGV[2] == '' then return redis.call('DEL', KEYS[1]) end
    return redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
`;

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
        { protectInvalidation = false }: { protectInvalidation?: boolean } = {},
    ): Promise<T> {
        let fill: string | undefined;
        try {
            const cached = await this.redis.get(key);

            if (cached) {
                if (!protectInvalidation || !cached.startsWith(fillPrefix)) return JSON.parse(cached) as T;
            } else if (protectInvalidation) {
                const marker = fillPrefix + crypto.randomUUID();
                if (await this.redis.set(key, marker, 'EX', 15, 'NX')) fill = marker;
            }
        } catch {
            // Redis indisponible : on utilise la base de données.
        }

        if (protectInvalidation) {
            try {
                const value = await loader();
                if (fill) {
                    await this.redis.eval(finishFill, 1, key, fill, JSON.stringify(value), ttl).catch(() => undefined);
                }
                return value;
            } catch (error) {
                if (fill) await this.redis.eval(finishFill, 1, key, fill, '', ttl).catch(() => undefined);
                throw error;
            }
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
