import assert from 'node:assert/strict';
import { test } from 'node:test';
import OpenAI from 'openai';
import { Provider } from '../src/provider';
import { providerStatusSchema } from '../../shared/src/contract';

test('provider checks distinguish fixtures, configuration, rejected keys, model access and outages without generating content', async () => {
  const names = ['QUESTION_PROVIDER', 'OPENAI_API_KEY', 'OPENAI_MODEL'] as const;
  const saved = names.map(name => process.env[name]);
  let factoryCalls = 0;
  let modelCalls = 0;
  let failure: unknown;
  const secret = 'test-secret-never-returned';
  const client = {
    responses: { parse() { assert.fail('Connection checks must not generate content.'); } },
    models: { async retrieve(model: string) {
      assert.equal(model, 'test-model'); modelCalls++;
      if (failure) throw failure;
      return { id: model };
    } },
  } as unknown as Pick<OpenAI, 'responses' | 'models'>;
  const provider = new Provider(options => {
    factoryCalls++; assert.equal(options?.apiKey, secret);
    assert.equal(options?.timeout, 10_000); assert.equal(options?.maxRetries, 0);
    return client;
  });
  try {
    process.env.QUESTION_PROVIDER = 'fixture';
    assert.equal((await provider.connectionStatus()).state, 'fixture');
    assert.equal(factoryCalls, 0);
    process.env.QUESTION_PROVIDER = 'invalid';
    assert.equal((await provider.connectionStatus()).state, 'configuration_error');
    process.env.QUESTION_PROVIDER = 'openai'; delete process.env.OPENAI_API_KEY;
    assert.equal((await provider.connectionStatus()).state, 'configuration_error');
    process.env.OPENAI_API_KEY = secret; process.env.OPENAI_MODEL = ' ';
    assert.equal((await provider.connectionStatus()).state, 'configuration_error');
    assert.equal(factoryCalls, 0);
    process.env.OPENAI_MODEL = 'test-model';
    const connected = provider.connectionStatus();
    assert.equal(provider.connectionStatus(), connected, 'concurrent checks share one upstream request');
    const result = providerStatusSchema.parse(await connected);
    assert.equal(result.state, 'connected'); assert.equal(result.model, 'test-model');
    assert.equal(modelCalls, 1); assert.ok(result.checkedAt.endsWith('Z'));
    assert.equal(JSON.stringify(result).includes(secret), false);
    for (const [error, state] of [
      [OpenAI.APIError.generate(401, {}, secret, new Headers()), 'authentication_error'],
      [OpenAI.APIError.generate(403, {}, secret, new Headers()), 'model_error'],
      [OpenAI.APIError.generate(404, {}, secret, new Headers()), 'model_error'],
      [OpenAI.APIError.generate(429, {}, secret, new Headers()), 'rate_limited'],
      [OpenAI.APIError.generate(500, {}, secret, new Headers()), 'unavailable'],
      [new OpenAI.APIConnectionTimeoutError(), 'unavailable'],
      [new OpenAI.APIConnectionError({ message: secret }), 'unavailable'],
    ] as const) {
      failure = error;
      const status = await provider.connectionStatus();
      assert.equal(status.state, state);
      assert.equal(JSON.stringify(status).includes(secret), false);
    }
    failure = undefined;
    assert.equal((await provider.connectionStatus()).state, 'connected', 'checking again recovers after a credential/network failure');
  } finally {
    names.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
  }
});
