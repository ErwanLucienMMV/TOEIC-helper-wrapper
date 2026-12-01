import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuthVault } from '../src/auth/vault';
import { ChatGPTAuth } from '../src/auth/chatgpt';
import { openAIMock } from './support/openai-mock';

test('OAuth verifies signed identity, browser state, nonce and client; encrypted registration survives restart', async () => {
  const mock = await openAIMock(); const directory = mkdtempSync(join(tmpdir(), 'reading-auth-'));
  const vault = new AuthVault(directory); const options = { issuer: mock.issuer, apiBase: mock.apiBase, now: mock.now };
  const auth = new ChatGPTAuth(vault, options);
  try {
    assert.equal((await auth.connectionStatus()).state, 'signed_out');
    const first = await mock.authorize(auth);
    assert.equal(first.url.searchParams.get('client_id'), 'dynamic_agent_client');
    assert.equal(first.url.searchParams.get('code_challenge_method'), 'S256');
    await assert.rejects(() => auth.callback(first.query, 'another-browser'), /does not belong/);
    await assert.rejects(() => auth.callback({ ...first.query, state: 'unknown' }, first.cookie), /does not belong/);
    assert.equal(await auth.callback(first.query, first.cookie), 'success');
    await assert.rejects(() => auth.callback(first.query, first.cookie), /does not belong/);
    const account = vault.read().accounts[0]; assert.ok(account.tokens);
    assert.equal((await auth.connectionStatus()).state, 'connected');
    const publicData = JSON.stringify(auth.publicSession());
    for (const token of [account.tokens.accessToken, account.tokens.refreshToken, account.tokens.idToken, account.clientId]) assert.equal(publicData.includes(token!), false);
    assert.equal(auth.publicSession().models.length, 1); assert.equal(auth.publicSession().needsWelcome, true);
    auth.acknowledgeWelcome(); assert.equal(auth.publicSession().needsWelcome, false);
    const newVault = new AuthVault(directory); const resumed = new ChatGPTAuth(newVault, options);
    assert.equal(newVault.read().hostId, vault.read().hostId); assert.equal(await resumed.accessToken(), account.tokens.accessToken);
    assert.equal((await resumed.connectionStatus()).state, 'connected');
    for (const filename of readdirSync(directory)) {
      if (filename.endsWith('.enc')) assert.equal(readFileSync(join(directory, filename)).includes(Buffer.from(account.tokens.refreshToken!)), false);
      if (process.platform !== 'win32') assert.equal(statSync(join(directory, filename)).mode & 0o777, 0o600);
    }
    assert.throws(() => new AuthVault(directory, Buffer.alloc(32, 7).toString('base64')), /cannot be decrypted/);
    const again = await mock.authorize(resumed, account.id);
    assert.equal(again.url.searchParams.get('client_id'), account.clientId); assert.equal(again.url.searchParams.has('agent_name_hint'), false);
    assert.equal(await resumed.callback(again.query, again.cookie), 'success');
    for (const field of ['badNonce', 'badAudience', 'badIssuer', 'badSignature'] as const) {
      mock.controls[field] = true; const bad = await mock.authorize(resumed, account.id);
      await assert.rejects(() => resumed.callback(bad.query, bad.cookie), /verification failed/); mock.controls[field] = false;
      assert.equal(newVault.read().activeId, account.id);
    }
    mock.controls.subject = 'another-user';
    const mismatch = await mock.authorize(resumed, account.id);
    await assert.rejects(() => resumed.callback(mismatch.query, mismatch.cookie), /does not match/);
    assert.equal(newVault.read().accounts.length, 1);
    assert.deepEqual(mock.checks, []);
  } finally { await mock.close(); rmSync(directory, { recursive: true }); }
});

test('plan consent, cancellation, expired transactions and failed grants preserve the previous connection', async () => {
  const mock = await openAIMock(); const directory = mkdtempSync(join(tmpdir(), 'reading-consent-'));
  const vault = new AuthVault(directory); const auth = new ChatGPTAuth(vault, { issuer: mock.issuer, apiBase: mock.apiBase, now: mock.now });
  try {
    const identity = await mock.authorize(auth, null, false);
    assert.equal(await auth.callback(identity.query, identity.cookie), 'plan_disabled');
    assert.equal((await auth.connectionStatus()).state, 'plan_disabled'); assert.equal(mock.counts.models, 0);
    const accountId = vault.read().activeId!;
    const enable = await mock.authorize(auth, accountId, true);
    assert.equal(enable.url.searchParams.get('prompt'), 'consent');
    await auth.callback(enable.query, enable.cookie); assert.equal((await auth.connectionStatus()).state, 'connected');
    mock.controls.denyConsent = true;
    const cancelled = await mock.authorize(auth);
    assert.equal(await auth.callback(cancelled.query, cancelled.cookie), 'cancelled');
    assert.equal(vault.read().activeId, accountId);
    mock.controls.denyConsent = false; mock.controls.missingClient = true;
    const missingClient = await mock.authorize(auth);
    await assert.rejects(() => auth.callback(missingClient.query, missingClient.cookie), /unexpected registration/);
    mock.controls.missingClient = false;
    const expired = await mock.authorize(auth); mock.advance(11 * 60_000);
    await assert.rejects(() => auth.callback(expired.query, expired.cookie), /expired/);
    mock.controls.invalidGrant = true; const badCode = await mock.authorize(auth);
    await assert.rejects(() => auth.callback(badCode.query, badCode.cookie));
    const retry = await auth.begin(null, true, badCode.cookie);
    const retryUrl = new URL(auth.authorizationUrl(retry.authorizePath.split('/').pop()!, retry.cookie));
    assert.equal(retryUrl.searchParams.get('client_id'), badCode.query.client_id);
    assert.equal(vault.read().activeId, accountId);
    assert.deepEqual(mock.checks, []);
  } finally { await mock.close(); rmSync(directory, { recursive: true }); }
});

test('rotating refresh is serialized, outages keep credentials, terminal failure requires sign-in, disconnect revokes', async () => {
  const mock = await openAIMock(); const directory = mkdtempSync(join(tmpdir(), 'reading-refresh-'));
  const vault = new AuthVault(directory); const auth = new ChatGPTAuth(vault, { issuer: mock.issuer, apiBase: mock.apiBase, now: mock.now });
  try {
    const first = await mock.authorize(auth); await auth.callback(first.query, first.cookie);
    const id = vault.read().activeId!; const original = vault.read().accounts[0].tokens!;
    mock.advance(3600_000);
    const tokens = await Promise.all([auth.accessToken(), auth.accessToken(), auth.accessToken()]);
    assert.equal(new Set(tokens).size, 1); assert.equal(mock.counts.refreshes, 1);
    assert.notEqual(vault.read().accounts[0].tokens!.refreshToken, original.refreshToken);
    mock.advance(3600_000); mock.controls.refreshUnavailable = true;
    await assert.rejects(() => auth.accessToken(), /temporarily unavailable/);
    assert.ok(vault.read().accounts[0].tokens);
    mock.controls.refreshUnavailable = false; mock.controls.invalidRefresh = true;
    await assert.rejects(() => auth.accessToken(), /new sign-in/);
    assert.equal(vault.read().accounts[0].tokens, null); assert.equal((await auth.connectionStatus()).state, 'sign_in_required');
    mock.controls.invalidRefresh = false;
    const reconnect = await mock.authorize(auth, id); await auth.callback(reconnect.query, reconnect.cookie);
    mock.controls.revokeUnavailable = true; await auth.disconnect(id);
    assert.equal(vault.read().accounts[0].tokens, null); assert.match(auth.publicSession().notice!, /not confirmed/);
    assert.equal(vault.read().accounts[0].clientId, first.query.client_id);
    const reconnectAgain = await mock.authorize(auth, id); await auth.callback(reconnectAgain.query, reconnectAgain.cookie);
    mock.controls.revokeUnavailable = false; await auth.disconnect(id);
    assert.match(auth.publicSession().notice!, /Disconnected\./); assert.equal(mock.counts.revocations, 2);
    assert.deepEqual(mock.checks, []);
  } finally { await mock.close(); rmSync(directory, { recursive: true }); }
});
