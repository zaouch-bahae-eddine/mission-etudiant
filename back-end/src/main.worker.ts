import { startTelemetry } from './telemetry.js';

async function bootstrap() {
    await startTelemetry('mission-etudiant-worker');
    const { NestFactory } = await import('@nestjs/core');
    const { WorkersModule } = await import('./workers.module.js');
    const app = await NestFactory.createApplicationContext(WorkersModule);

    app.enableShutdownHooks();
}

await bootstrap();
