import { Injectable, Logger } from '@nestjs/common';
import { InjectRedis } from '@nestjs-modules/ioredis';
import { SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import type { Redis } from 'ioredis';
import { setTimeout as delay } from 'node:timers/promises';

const tracer = trace.getTracer('mission-etudiant.cache');
const defaultTimeoutMs = 10_000;
const fillPrefix = 'cache-fill:';

// Claiming and reading the key in one operation lets a single loader run across processes.
const claimFill = `
    local current = redis.call('GET', KEYS[1])
    if current then return current end
    redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
    return ARGV[1]
`;
const finishFill = `
    if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
    if ARGV[2] == '' then return redis.call('DEL', KEYS[1]) end
    return redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
`;

type CacheOptions = {
    module?: string;
    /** Maximum time for the shared read, fill or wait for another process. */
    timeoutMs?: number;
};

type Flight = {
    result: Promise<unknown>;
    invalidated: boolean;
    ownsFill: boolean;
    marker: string;
};

export class CacheLoadTimeoutError extends Error {
    constructor(timeoutMs: number) {
        super(`Cache load timed out after ${timeoutMs} ms`);
        this.name = 'CacheLoadTimeoutError';
    }
}

@Injectable()
export class CacheService {
    private readonly logger = new Logger(CacheService.name);
    private readonly flights = new Map<string, Flight>();

    constructor(
        @InjectRedis()
        private readonly redis: Redis,
    ) {}

    async getOrSet<T>(
        key: string,
        loader: () => Promise<T>,
        ttl = 60,
        { module = 'unknown', timeoutMs = defaultTimeoutMs }: CacheOptions = {},
    ): Promise<T> {
        if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
            throw new RangeError('timeoutMs must be a positive integer within the Node.js timer range');
        }
        return tracer.startActiveSpan('cache.get_or_set', { attributes: { 'cache.module': module } }, async (span) => {
            try {
                let existing = this.flights.get(key);
                while (existing) {
                    const marker = existing.marker;
                    const stillOwnsFill = !existing.ownsFill
                        || await this.redis.get(key).then((value) => value === marker, () => true);
                    if (existing === this.flights.get(key)) {
                        if (stillOwnsFill) {
                            span.setAttribute('cache.result', 'shared');
                            return await existing.result as T;
                        }
                        existing.invalidated = true;
                        this.flights.delete(key);
                    }
                    existing = this.flights.get(key);
                }

                const controller = new AbortController();
                const deadline = Date.now() + timeoutMs;
                const marker = fillPrefix + crypto.randomUUID();
                const flight: Flight = {
                    invalidated: false,
                    ownsFill: false,
                    marker,
                    result: Promise.resolve().then(() =>
                        this.loadOrGet(key, loader, ttl, marker, deadline, flight, controller.signal, span)),
                };
                this.flights.set(key, flight);
                const timeout = setTimeout(() => controller.abort(new CacheLoadTimeoutError(timeoutMs)), timeoutMs);
                const expired = new Promise<never>((_, reject) => {
                    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
                });
                flight.result = Promise.race([flight.result, expired]).finally(() => {
                    clearTimeout(timeout);
                    if (this.flights.get(key) === flight) this.flights.delete(key);
                    if (flight.ownsFill) this.releaseFill(key, marker, flight);
                });
                return await flight.result as T;
            } catch (error) {
                span.setStatus({ code: SpanStatusCode.ERROR });
                throw error;
            } finally {
                span.end();
            }
        });
    }

    private async loadOrGet<T>(
        key: string,
        loader: () => Promise<T>,
        ttl: number,
        marker: string,
        deadline: number,
        flight: Flight,
        signal: AbortSignal,
        span: Span,
    ): Promise<T> {
        while (!flight.invalidated && !signal.aborted) {
            let cached: string;
            try {
                cached = await this.redis.eval(claimFill, 1, key, marker, Math.max(1, deadline - Date.now())) as string;
            } catch {
                // A Redis outage still allows one local loader for this key.
                break;
            }
            if (cached === marker) {
                flight.ownsFill = true;
                if (signal.aborted) this.releaseFill(key, marker, flight);
                break;
            }
            if (flight.invalidated || signal.aborted) break;
            if (!cached.startsWith(fillPrefix)) {
                try {
                    const value = JSON.parse(cached) as T;
                    span.updateName('cache.hit');
                    span.setAttribute('cache.result', 'hit');
                    return value;
                } catch {
                    // Ignore a malformed value and let it expire.
                    break;
                }
            }
            await delay(50 + Math.floor(Math.random() * 50), undefined, { signal });
        }

        signal.throwIfAborted();
        span.updateName('cache.miss');
        span.setAttribute('cache.result', 'miss');
        const value = await loader();
        signal.throwIfAborted();
        if (flight.ownsFill && !flight.invalidated) {
            const payload = JSON.stringify(value);
            if (payload !== undefined) {
                try {
                    await this.redis.eval(finishFill, 1, key, marker, payload, ttl);
                    flight.ownsFill = false;
                } catch {
                    // A cache write failure does not invalidate the loaded result.
                }
            }
        }
        return value;
    }

    private releaseFill(key: string, marker: string, flight: Flight) {
        flight.ownsFill = false;
        void this.redis.eval(finishFill, 1, key, marker, '', 0).catch(() => undefined);
    }

    async invalidate(...keys: string[]): Promise<void> {
        if (!keys.length) return;
        for (const key of keys) {
            const flight = this.flights.get(key);
            if (flight) {
                flight.invalidated = true;
                this.flights.delete(key);
            }
        }
        for (const waitMs of [0, 50, 150]) {
            if (waitMs) await delay(waitMs);
            try {
                await this.redis.del(...keys);
                return;
            } catch {
                // Retry a transient Redis error after the database write has committed.
            }
        }
        this.logger.warn(`Unable to invalidate ${keys.length} cache key(s) after 3 attempts`);
    }
}
