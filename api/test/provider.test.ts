import assert from 'node:assert/strict';
import { test } from 'node:test';
import OpenAI from 'openai';
import { Provider } from '../src/provider';
import { fixture } from '../src/fixture';
import { AppError } from '../src/errors';

const config = { mode: 'mixed', difficulty: 'standard' } as const;
test('Responses Structured Outputs generation and provider failures are classified safely', async () => {
  const saved = { provider: process.env.QUESTION_PROVIDER, key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL };
  process.env.QUESTION_PROVIDER = 'openai'; process.env.OPENAI_API_KEY = 'test-only-placeholder'; process.env.OPENAI_MODEL = 'test-model';
  let response: unknown = { status: 'completed', output: [], output_parsed: fixture(config) };
  let failure: unknown;
  const client = { responses: { parse: async (request: Parameters<OpenAI['responses']['parse']>[0]) => {
    assert.equal(request.model, 'test-model'); assert.equal(request.store, false);
    assert.equal(request.text?.format?.type, 'json_schema');
    assert.equal(JSON.stringify(request).includes('test-only-placeholder'), false);
    assert.equal(JSON.stringify(request).includes('selectedOptionId'), false);
    if (failure) throw failure;
    return response;
  } } } as unknown as Pick<OpenAI, 'responses' | 'models'>;
  const provider = new Provider(options => { assert.equal(options?.maxRetries, 0); assert.equal(options?.timeout, 120_000); return client; });
  const code = (expected: string) => (error: unknown) => error instanceof AppError && (error.getResponse() as { error: { code: string } }).error.code === expected;
  try {
    assert.deepEqual(await provider.generate(config), fixture(config));
    for (const [value, expected] of [
      [{ status: 'incomplete', output: [], output_parsed: null }, 'PROVIDER_INCOMPLETE'],
      [{ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }], output_parsed: null }, 'PROVIDER_REFUSAL'],
      [{ status: 'completed', output: [], output_parsed: null }, 'PROVIDER_INVALID_OUTPUT'],
      [{ status: 'completed', output: [], output_parsed: { questions: [] } }, 'PROVIDER_INVALID_OUTPUT'],
    ] as const) { response = value; await assert.rejects(() => provider.generate(config), code(expected)); }
    for (const [value, expected] of [
      [new OpenAI.APIConnectionTimeoutError(), 'PROVIDER_TIMEOUT'],
      [new OpenAI.APIConnectionError({ message: 'private upstream detail' }), 'PROVIDER_UNAVAILABLE'],
      [OpenAI.APIError.generate(429, {}, 'private upstream detail', new Headers()), 'PROVIDER_RATE_LIMIT'],
      [OpenAI.APIError.generate(401, {}, 'private upstream detail', new Headers()), 'PROVIDER_CONFIG'],
      [OpenAI.APIError.generate(403, {}, 'private upstream detail', new Headers()), 'PROVIDER_CONFIG'],
      [OpenAI.APIError.generate(500, {}, 'private upstream detail', new Headers()), 'PROVIDER_UNAVAILABLE'],
    ] as const) { failure = value; await assert.rejects(() => provider.generate(config), code(expected)); }
    failure = undefined; response = { status: 'completed', output: [], output_parsed: fixture(config) };
    assert.deepEqual(await provider.generate(config), fixture(config));
    delete process.env.OPENAI_API_KEY;
    await assert.rejects(() => provider.generate(config), code('PROVIDER_CONFIG'));
    process.env.QUESTION_PROVIDER = 'unknown';
    await assert.rejects(() => provider.generate(config), code('PROVIDER_CONFIG'));
    process.env.QUESTION_PROVIDER = 'fixture';
    assert.deepEqual(await provider.generate(config), fixture(config));
  } finally {
    for (const [name, value] of [['QUESTION_PROVIDER', saved.provider], ['OPENAI_API_KEY', saved.key], ['OPENAI_MODEL', saved.model]]) {
      if (value === undefined) delete process.env[name!]; else process.env[name!] = value;
    }
  }
});
