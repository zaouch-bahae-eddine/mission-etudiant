import { register } from 'node:module';

export async function startTelemetry(defaultServiceName: string) {
    // Local tracing is opt-in. Node reads the flag from .env before starting Nest.
    if (process.env.OTEL_SDK_DISABLED?.trim().toLowerCase() !== 'false') return;

    // Install the ESM hook before the entry points import Nest and the database clients.
    register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
    const [
        { NodeSDK },
        { HttpInstrumentation },
        { PgInstrumentation },
        { IORedisInstrumentation },
    ] = await Promise.all([
        import('@opentelemetry/sdk-node'),
        import('@opentelemetry/instrumentation-http'),
        import('@opentelemetry/instrumentation-pg'),
        import('@opentelemetry/instrumentation-ioredis'),
    ]);

    process.env.OTEL_METRICS_EXPORTER ??= 'none';
    process.env.OTEL_LOGS_EXPORTER ??= 'none';
    const sdk = new NodeSDK({
        serviceName: process.env.OTEL_SERVICE_NAME || defaultServiceName,
        instrumentations: [
            new HttpInstrumentation(),
            new PgInstrumentation({ enhancedDatabaseReporting: false }),
            new IORedisInstrumentation({ dbStatementSerializer: (command) => command }),
        ],
    });
    sdk.start();
    return sdk;
}
