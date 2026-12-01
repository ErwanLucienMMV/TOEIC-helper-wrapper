import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { appModule } from './app';
import { AttemptStore } from './store';
import { ErrorFilter } from './errors';
import { ChatGPTAuth } from './auth/chatgpt';
import { AuthVault } from './auth/vault';
import { dirname, join } from 'node:path';
import { Provider } from './provider';
import { ChatGPTProvider } from './auth/provider';

async function main() {
  const database = process.env.DATABASE_PATH ?? '/data/reading.sqlite';
  const store = new AttemptStore(database);
  const auth = new ChatGPTAuth(new AuthVault(join(dirname(database), 'chatgpt-auth'), process.env.CHATGPT_ENCRYPTION_KEY || undefined));
  const app = await NestFactory.create(appModule(store, new Provider(undefined, new ChatGPTProvider(auth)), auth), { logger: ['error', 'warn'] });
  app.useGlobalFilters(new ErrorFilter());
  app.use((_request: unknown, response: { setHeader: (name: string, value: string) => void }, next: () => void) => {
    response.setHeader('Cache-Control', 'no-store'); next();
  });
  app.enableShutdownHooks();
  await app.listen(3000, '0.0.0.0');
}
void main();
