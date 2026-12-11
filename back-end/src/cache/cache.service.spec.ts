import { getRedisConnectionToken } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import { getTestingModule } from '../test/setup.js';
import { CacheLoadTimeoutError, CacheService } from './cache.service.js';

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
}

let redis: Redis;
let cache: CacheService;
let otherCache: CacheService;
let key: string;

beforeEach(() => {
    redis = getTestingModule().get<Redis>(getRedisConnectionToken());
    cache = new CacheService(redis);
    otherCache = new CacheService(redis);
    key = `test:cache:single-flight:${crypto.randomUUID()}`;
});

afterEach(async () => {
    await cache.invalidate(key);
});

it('shares a fill between local callers and other cache instances', async () => {
    const value = deferred<string>();
    const started = deferred<void>();
    const loader = vi.fn(() => {
        started.resolve();
        return value.promise;
    });
    const unexpected = vi.fn(async () => 'duplicate');
    const first = cache.getOrSet(key, loader);
    await started.promise;
    const local = cache.getOrSet(key, unexpected);
    const remote = otherCache.getOrSet(key, unexpected);
    value.resolve('shared');
    expect(await Promise.all([first, local, remote])).toEqual(['shared', 'shared', 'shared']);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(unexpected).not.toHaveBeenCalled();
});

it.each(['local', 'remote'])('detaches an old writer after %s invalidation', async (source) => {
    const old = deferred<string>();
    const started = deferred<void>();
    const first = cache.getOrSet(key, () => {
        started.resolve();
        return old.promise;
    });
    await started.promise;
    try {
        await (source === 'local' ? cache : otherCache).invalidate(key);
        expect(await cache.getOrSet(key, async () => 'fresh')).toBe('fresh');
    } finally {
        old.resolve('old');
        expect(await first).toBe('old');
    }
    expect(await otherCache.getOrSet(key, async () => 'unexpected')).toBe('fresh');
});

it('bounds shared waits and allows a retry without publishing a late result', async () => {
    const old = deferred<string>();
    const started = deferred<void>();
    const first = cache.getOrSet(key, () => {
        started.resolve();
        return old.promise;
    }, 60, { timeoutMs: 200 });
    const timedOut = expect(first).rejects.toBeInstanceOf(CacheLoadTimeoutError);
    await started.promise;
    const unexpected = vi.fn(async () => 'duplicate');
    await Promise.all([
        timedOut,
        expect(cache.getOrSet(key, unexpected)).rejects.toBeInstanceOf(CacheLoadTimeoutError),
        expect(otherCache.getOrSet(key, unexpected, 60, { timeoutMs: 75 })).rejects.toBeInstanceOf(CacheLoadTimeoutError),
    ]);
    expect(unexpected).not.toHaveBeenCalled();
    expect(await otherCache.getOrSet(key, async () => 'fresh')).toBe('fresh');
    old.resolve('late');
    expect(await redis.get(key)).toBe('"fresh"');
});

it('releases the fill after a loader failure', async () => {
    await expect(cache.getOrSet(key, async () => { throw new Error('load failed'); })).rejects.toThrow('load failed');
    expect(await otherCache.getOrSet(key, async () => 'retried')).toBe('retried');
});

it('retries an invalidation after a transient Redis error', async () => {
    await cache.getOrSet(key, async () => 'cached');
    const del = vi.spyOn(redis, 'del').mockRejectedValueOnce(new Error('Redis temporarily unavailable'));
    try {
        await cache.invalidate(key);
        expect(del).toHaveBeenCalledTimes(2);
        expect(await redis.get(key)).toBeNull();
    } finally {
        del.mockRestore();
    }
});
