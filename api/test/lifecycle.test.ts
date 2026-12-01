import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { Answer, CreateAttempt, createAttemptSchema, submitSchema } from '../../shared/src/contract';
import { fixture } from '../src/fixture';
import { validateExercise } from '../src/exercise';
import { AttemptStore } from '../src/store';
import { AppError, ErrorFilter } from '../src/errors';
import { appModule } from '../src/app';

const config: CreateAttempt = { mode: 'mixed', difficulty: 'standard' };
const noKey = (data: unknown) => assert.doesNotMatch(JSON.stringify(data), /correctOptionId|explanation|distractorNotes|evidence/);

test('all six configurations have valid original fixtures and expected counts', () => {
  for (const mode of ['mixed', 'part5', 'part7'] as const) for (const difficulty of ['standard', 'challenging'] as const) {
    const exercise = fixture({ mode, difficulty });
    assert.equal(exercise.questions.length, mode === 'mixed' ? 6 : 4);
    validateExercise(exercise, { mode, difficulty });
  }
});

test('reject invalid exercises, including mismatched evidence and options', () => {
  for (const mutate of [
    (e: ReturnType<typeof fixture>) => { e.questions[0].options[1].text = e.questions[0].options[0].text; },
    (e: ReturnType<typeof fixture>) => { e.questions[0].options[1].id = 'A'; },
    (e: ReturnType<typeof fixture>) => { e.questions[1].id = e.questions[0].id; },
    (e: ReturnType<typeof fixture>) => { e.questions.pop(); },
    (e: ReturnType<typeof fixture>) => { e.questions[3].passageIds = ['missing']; },
    (e: ReturnType<typeof fixture>) => { e.questions[3].evidence[0].quote = 'Invented supporting sentence.'; },
    (e: ReturnType<typeof fixture>) => { e.questions[3].evidence = []; },
    (e: ReturnType<typeof fixture>) => { e.questions[0].passageIds = ['notice']; },
  ]) { const exercise = fixture(config); mutate(exercise); assert.throws(() => validateExercise(exercise, config)); }
});

test('ready is private, starts are idempotent, first result is immutable, database survives reopen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'reading-test-'));
  const path = join(dir, 'test.sqlite');
  let store = new AttemptStore(path);
  try {
    assert.equal(store.create(config, fixture(config)).provider, 'unknown', 'old or unrecorded sources must not be guessed');
    const ready = store.create(config, fixture(config), 'fixture');
    assert.equal(ready.provider, 'fixture');
    assert.equal(ready.status, 'ready'); noKey(ready);
    assert.ok(!('questions' in ready)); assert.ok(!('startedAt' in ready));
    assert.throws(() => store.submit(ready.attemptId, []), /Start the lesson/);
    await new Promise(resolve => setTimeout(resolve, 1100));
    const before = Date.now();
    const active = store.start(ready.attemptId);
    assert.equal(active.status, 'in_progress'); if (active.status !== 'in_progress') return;
    assert.ok(Date.parse(active.startedAt) >= before);
    noKey(active); assert.deepEqual(store.start(ready.attemptId), active);
    const answers: Answer[] = [{ questionId: active.questions[0].id, selectedOptionId: 'A', guessed: true, reasoning: 'The deadline suggests by.' }];
    assert.throws(() => store.submit(ready.attemptId, [answers[0], answers[0]]), /unique questions/);
    assert.throws(() => store.submit(ready.attemptId, [{ ...answers[0], questionId: 'unknown' }]), /unique questions/);
    await new Promise(resolve => setTimeout(resolve, 30));
    const result = store.submit(ready.attemptId, answers);
    assert.equal(result.correctCount, 1); assert.equal(result.totalCount, 6);
    assert.ok(result.elapsedMs >= 20 && result.elapsedMs < 1000);
    assert.equal(result.items[0].guessed, true); assert.equal(result.items[0].reasoning, answers[0].reasoning);
    assert.equal(result.items[1].selectedOptionId, null); assert.equal(result.items[1].isCorrect, false);
    assert.deepEqual(store.submit(ready.attemptId, []), result);
    assert.throws(() => store.start(ready.attemptId), /already submitted/);
    store.close(); store = new AttemptStore(path);
    const restored = store.get(ready.attemptId);
    assert.equal(restored.provider, 'fixture');
    assert.equal(restored.status, 'submitted'); if (restored.status === 'submitted') assert.deepEqual(restored.result, result);
    assert.throws(() => store.get('missing'), /could not be found/);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});

test('runtime request schemas reject malformed inputs', () => {
  assert.equal(createAttemptSchema.safeParse({ mode: 'other', difficulty: 'standard' }).success, false);
  for (const answer of [
    { questionId: 'q', selectedOptionId: 'E', guessed: false },
    { questionId: 'q', selectedOptionId: 'A', guessed: 'yes' },
    { questionId: 'q', selectedOptionId: null, guessed: false, reasoning: 'x'.repeat(2001) },
  ]) assert.equal(submitSchema.safeParse({ answers: [answer] }).success, false);
});

test('HTTP contract: JSON errors, failure recovery, validation and concurrent submissions', async () => {
  const store = new AttemptStore(':memory:');
  let fail = true;
  const app = await NestFactory.create(appModule(store, { kind: () => 'fixture', async connectionStatus() {
    return { provider: 'fixture', state: 'fixture', model: null, checkedAt: new Date().toISOString(), message: 'Sample questions.' };
  }, async generate(c) {
    if (fail) { fail = false; throw new AppError(504, 'PROVIDER_TIMEOUT', 'Generation timed out. Retry.', true); }
    return fixture(c);
  } }), { logger: false });
  app.useGlobalFilters(new ErrorFilter());
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const post = (path: string, body: unknown) => fetch(base + '/api/v1' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const status = await fetch(base + '/api/v1/provider-status');
    assert.equal(status.status, 200);
    assert.equal((await status.json() as {state: string}).state, 'fixture');
    const failed = await post('/attempts', config);
    assert.equal(failed.status, 504); assert.deepEqual(await failed.json(), { error: { code: 'PROVIDER_TIMEOUT', message: 'Generation timed out. Retry.', retryable: true } });
    assert.equal((await post('/attempts', { ...config, extra: true })).status, 400);
    const created = await post('/attempts', config); assert.equal(created.status, 201);
    const ready = await created.json() as { attemptId: string }; noKey(ready);
    const path = `/attempts/${ready.attemptId}`;
    assert.equal((await post(path + '/submit', { answers: [] })).status, 409);
    const started = await (await post(path + '/start', {})).json() as { startedAt: string; questions: { id: string }[] }; noKey(started);
    assert.deepEqual(await (await post(path + '/start', {})).json(), started);
    const first = { answers: [{ questionId: started.questions[0].id, selectedOptionId: 'A', guessed: true, reasoning: 'local note' }] };
    const responses = await Promise.all([post(path + '/submit', first), post(path + '/submit', { answers: [] })]);
    assert.ok(responses.every(r => r.status === 200));
    assert.deepEqual(await responses[0].json(), await responses[1].json());
    assert.equal((await post(path + '/start', {})).status, 409);
    const missing = await fetch(base + '/api/v1/attempts/missing'); assert.equal(missing.status, 404);
    assert.equal((await missing.json() as { error: { code: string } }).error.code, 'ATTEMPT_NOT_FOUND');
    const malformed = await fetch(base + '/api/v1/attempts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken' });
    assert.equal(malformed.status, 400); assert.ok((await malformed.json() as {error: unknown}).error);
  } finally { await app.close(); store.close(); }
});
