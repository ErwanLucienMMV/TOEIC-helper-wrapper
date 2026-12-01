import { Body, Controller, Get, HttpCode, Module, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { createAttemptSchema, startSchema, submitSchema } from '../../shared/src/contract';
import { AppError } from './errors';
import { Provider, QuestionProvider } from './provider';
import { AttemptStore } from './store';
import { ChatGPTAuth } from './auth/chatgpt';
import { authControllers } from './auth/controller';

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError(400, 'INVALID_INPUT', 'Check the request fields, answer choices, and the 2,000-character reasoning limit.');
  return parsed.data;
}
const attemptId = (id: string) => parse(z.string().min(1).max(100), id);

export function appModule(store: AttemptStore, provider: QuestionProvider = new Provider(), auth?: ChatGPTAuth) {
  @Controller('api/v1')
  class AttemptsController {
    private generating = false;
    @Get('health') health() { return { status: 'ok' }; }
    @Get('provider-status') providerStatus() { return provider.connectionStatus(); }
    @Post('attempts') async create(@Body() body: unknown, @Req() request: {headers: {origin?: string}}) {
      if (auth && request.headers.origin && request.headers.origin !== auth.origin()) throw new AppError(403, 'ORIGIN_REJECTED', 'Generate lessons from this app’s configured loopback address.');
      const config = parse(createAttemptSchema, body);
      if (this.generating) throw new AppError(429, 'GENERATION_BUSY', 'An exercise is already being generated. Please wait a moment.', true);
      this.generating = true;
      const source = provider.kind();
      try { return store.create(config, await provider.generate(config), source); }
      finally { this.generating = false; }
    }
    @Get('attempts/:id') get(@Param('id') id: string) { return store.get(attemptId(id)); }
    @Post('attempts/:id/start') @HttpCode(200) start(@Param('id') id: string, @Body() body: unknown) {
      parse(startSchema, body === undefined ? {} : body);
      return store.start(attemptId(id));
    }
    @Post('attempts/:id/submit') @HttpCode(200) submit(@Param('id') id: string, @Body() body: unknown) {
      return store.submit(attemptId(id), parse(submitSchema, body).answers);
    }
  }
  @Module({ controllers: [AttemptsController, ...(auth ? authControllers(auth) : [])] })
  class AppModule {}
  return AppModule;
}
