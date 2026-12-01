import { Body, Controller, Get, HttpCode, Module, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { createAttemptSchema, startSchema, submitSchema } from '../../shared/src/contract';
import { AppError } from './errors';
import { Provider, QuestionProvider } from './provider';
import { AttemptStore } from './store';

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError(400, 'INVALID_INPUT', 'Check the request fields, answer choices, and the 2,000-character reasoning limit.');
  return parsed.data;
}
const attemptId = (id: string) => parse(z.string().min(1).max(100), id);

export function appModule(store: AttemptStore, provider: QuestionProvider = new Provider()) {
  @Controller('api/v1')
  class AttemptsController {
    private generating = false;
    @Get('health') health() { return { status: 'ok' }; }
    @Get('provider-status') providerStatus() { return provider.connectionStatus(); }
    @Post('attempts') async create(@Body() body: unknown) {
      const config = parse(createAttemptSchema, body);
      if (this.generating) throw new AppError(429, 'GENERATION_BUSY', 'An exercise is already being generated. Please wait a moment.', true);
      this.generating = true;
      try { return store.create(config, await provider.generate(config), provider.kind()); }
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
  @Module({ controllers: [AttemptsController] })
  class AppModule {}
  return AppModule;
}
