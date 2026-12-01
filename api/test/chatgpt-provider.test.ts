import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AuthVault } from '../src/auth/vault';
import { ChatGPTAuth } from '../src/auth/chatgpt';
import { ChatGPTProvider } from '../src/auth/provider';
import { AttemptStore } from '../src/store';
import { Provider } from '../src/provider';
import { appModule } from '../src/app';
import { AppError, ErrorFilter } from '../src/errors';
import { openAIMock } from './support/openai-mock';

const config = { mode: 'mixed', difficulty: 'standard' } as const;
const errorCode = (code: string) => (error: unknown) => error instanceof AppError && (error.getResponse() as {error: {code: string}}).error.code === code;

test('real SDK streaming validates completed exercises, rejects partial/refused output, and persists quota/ineligibility without fallback', async () => {
  const mock = await openAIMock(); const directory = mkdtempSync(join(tmpdir(), 'reading-stream-'));
  const vault = new AuthVault(directory); const auth = new ChatGPTAuth(vault, { issuer: mock.issuer, apiBase: mock.apiBase, now: mock.now });
  const subscription = new ChatGPTProvider(auth); const provider = new Provider(undefined, subscription);
  try {
    auth.selectProvider('chatgpt');
    await assert.rejects(() => provider.generate(config), errorCode('CHATGPT_SIGNED_OUT'));
    const first = await mock.authorize(auth); await auth.callback(first.query, first.cookie);
    const exercise = await provider.generate(config); assert.equal(exercise.questions.length, 6);
    assert.equal(provider.kind(), 'chatgpt');
    for (const [mode, code] of [['partial', 'PROVIDER_INCOMPLETE'], ['incomplete', 'PROVIDER_INCOMPLETE'], ['invalid', 'PROVIDER_INVALID_OUTPUT'], ['refusal', 'PROVIDER_REFUSAL'], ['unavailable', 'CHATGPT_UNAVAILABLE'], ['unsupported', 'CHATGPT_UNSUPPORTED']] as const) {
      mock.controls.stream = mode; await assert.rejects(() => provider.generate(config), errorCode(code));
    }
    mock.controls.stream = 'stalled';
    await assert.rejects(() => new ChatGPTProvider(auth, undefined, 75).generate(config), errorCode('PROVIDER_TIMEOUT'));
    mock.controls.stream = 'quota';
    await assert.rejects(() => provider.generate(config), errorCode('CHATGPT_USAGE_LIMIT'));
    const count = mock.counts.generations;
    assert.equal((await provider.connectionStatus()).state, 'usage_limited');
    await assert.rejects(() => provider.generate(config), errorCode('CHATGPT_USAGE_LIMIT'));
    const resumed = new ChatGPTAuth(new AuthVault(directory), { issuer: mock.issuer, apiBase: mock.apiBase, now: mock.now });
    assert.equal((await resumed.connectionStatus()).state, 'usage_limited');
    assert.equal(mock.counts.generations, count);
    auth.recheck(); mock.controls.stream = 'success';
    assert.equal((await provider.generate(config)).questions.length, 6);
    mock.controls.stream = 'ineligible';
    await assert.rejects(() => provider.generate(config), errorCode('CHATGPT_INELIGIBLE'));
    const ineligibleCount = mock.counts.generations;
    assert.equal((await provider.connectionStatus()).state, 'ineligible');
    await assert.rejects(() => provider.generate(config), errorCode('CHATGPT_INELIGIBLE'));
    assert.equal(mock.counts.generations, ineligibleCount);
    auth.selectProvider('fixture'); assert.equal((await provider.generate(config)).questions.length, 6);
    assert.equal(provider.kind(), 'fixture'); assert.equal(mock.counts.generations, ineligibleCount);
    for (const request of mock.bodies) assert.equal(JSON.stringify(request).includes('selectedOptionId'), false);
    assert.deepEqual(mock.checks, []);
  } finally { await mock.close(); rmSync(directory, { recursive: true }); }
});

test('HTTP OAuth flow guards mutations, protects redirects, records provenance, and preserves prepared lessons after disconnect', async () => {
  const mock = await openAIMock(); const directory = mkdtempSync(join(tmpdir(), 'reading-oauth-http-'));
  let base = 'http://127.0.0.1:18080';
  const auth = new ChatGPTAuth(new AuthVault(directory), { issuer: mock.issuer, apiBase: mock.apiBase, now: mock.now, origin: () => base });
  const store = new AttemptStore(':memory:');
  const provider = new Provider(undefined, new ChatGPTProvider(auth));
  const app = await NestFactory.create(appModule(store, provider, auth), { logger: false }); app.useGlobalFilters(new ErrorFilter());
  await app.listen(0, '127.0.0.1'); base = await app.getUrl();
  const post = (path: string, value: unknown, origin = base) => fetch(base + '/api/v1' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(value) });
  try {
    assert.equal((await post('/provider', {provider: 'chatgpt'}, 'https://other.example')).status, 403);
    assert.equal((await post('/provider', {provider: 'chatgpt'})).status, 200);
    assert.equal((await (await fetch(base + '/api/v1/provider-status')).json() as {state: string}).state, 'signed_out');
    const start = await post('/auth/chatgpt/start', { accountId: null, usePlan: true }); assert.equal(start.status, 200);
    const cookie = start.headers.get('set-cookie')!.split(';')[0];
    assert.match(start.headers.get('set-cookie')!, /HttpOnly/); assert.match(start.headers.get('set-cookie')!, /SameSite=Lax/);
    const startBody = await start.json() as {authorizePath: string};
    assert.equal((await fetch(base + startBody.authorizePath, { redirect: 'manual' })).status, 400);
    const authRedirect = await fetch(base + startBody.authorizePath, { headers: {Cookie: cookie}, redirect: 'manual' });
    assert.equal(authRedirect.status, 302);
    const authorize = new URL(authRedirect.headers.get('location')!);
    assert.equal(authorize.searchParams.get('redirect_uri'), base + '/api/v1/auth/chatgpt/callback');
    const grant = await fetch(authorize, {redirect: 'manual'});
    const callback = await fetch(grant.headers.get('location')!, { headers: {Cookie: cookie}, redirect: 'manual' });
    assert.equal(callback.status, 303); assert.equal(callback.headers.get('location'), base + '/?chatgpt_auth=success');
    const status = await (await fetch(base + '/api/v1/provider-status')).json() as {state: string}; assert.equal(status.state, 'connected');
    const session = await (await fetch(base + '/api/v1/auth/chatgpt/session')).json() as {accountId: string; needsWelcome: boolean};
    assert.equal(session.needsWelcome, true);
    assert.equal((await post('/auth/chatgpt/welcome', {})).status, 200);
    assert.equal((await post('/auth/chatgpt/model', {model:'hidden-model'})).status, 400);
    assert.equal((await post('/auth/chatgpt/model', {model:'test-model'})).status, 200);
    const created = await post('/attempts', config); assert.equal(created.status, 201);
    const ready = await created.json() as {attemptId: string; provider: string}; assert.equal(ready.provider, 'chatgpt');
    assert.doesNotMatch(JSON.stringify(ready), /correctOptionId|explanation|evidence/);
    await post('/auth/chatgpt/disconnect', { accountId: session.accountId });
    const active = await post(`/attempts/${ready.attemptId}/start`, {}); assert.equal(active.status, 200);
    const result = await post(`/attempts/${ready.attemptId}/submit`, {answers: []}); assert.equal(result.status, 200);
    assert.equal((await result.json() as {totalCount: number}).totalCount, 6);
    assert.equal((await post('/attempts', config)).status, 409);
    const badCallback = await fetch(base + '/api/v1/auth/chatgpt/callback?state=not-a-flow&code=secret-placeholder', { redirect: 'manual' });
    assert.equal(badCallback.status, 303); assert.equal(badCallback.headers.get('location'), base + '/?chatgpt_auth=error');
    const publicText = JSON.stringify(await (await fetch(base + '/api/v1/auth/chatgpt/session')).json());
    assert.doesNotMatch(publicText, /secret-placeholder|access-|refresh-|eyJ/);
    assert.deepEqual(mock.checks, []);
  } finally { await app.close(); store.close(); await mock.close(); rmSync(directory, { recursive: true }); }
});
