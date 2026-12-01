import { NestFactory } from '@nestjs/core';
import { WorkersModule } from './workers.module.js';

async function bootstrap() {
    const app = await NestFactory.createApplicationContext(WorkersModule);

    app.enableShutdownHooks();
}

await bootstrap();
