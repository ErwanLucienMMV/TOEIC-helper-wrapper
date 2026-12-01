import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { appModule } from './app';
import { AttemptStore } from './store';
import { ErrorFilter } from './errors';

async function main() {
  const store = new AttemptStore(process.env.DATABASE_PATH ?? '/data/reading.sqlite');
  const app = await NestFactory.create(appModule(store), { logger: ['error', 'warn'] });
  app.useGlobalFilters(new ErrorFilter());
  app.use((_request: unknown, response: { setHeader: (name: string, value: string) => void }, next: () => void) => {
    response.setHeader('Cache-Control', 'no-store'); next();
  });
  app.enableShutdownHooks();
  await app.listen(3000, '0.0.0.0');
}
void main();
