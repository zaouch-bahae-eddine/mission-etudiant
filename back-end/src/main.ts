import { startTelemetry } from './telemetry.js';

async function bootstrap() {
  await startTelemetry('mission-etudiant-api');
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule, ObserveInstrument } = await import('./app.module.js');
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
