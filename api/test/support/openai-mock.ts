import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { fixture } from '../../src/fixture';
import { ChatGPTAuth } from '../../src/auth/chatgpt';

export async function openAIMock() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const { privateKey: wrongKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256', use: 'sig' };
  let origin = ''; let clock = Date.now(); let clientCount = 0;
  const codes = new Map<string, { clientId: string; nonce: string; challenge: string; redirect: string; scope: string; subject: string }>();
  const refreshTokens = new Map<string, { clientId: string; subject: string; scope: string }>();
  const accessTokens = new Set<string>();
  const controls = {
    subject: 'user-1', email: '', denyConsent: false, badNonce: false, badAudience: false, badIssuer: false, badSignature: false,
    missingClient: false, invalidGrant: false, invalidRefresh: false, refreshUnavailable: false,
    revokeUnavailable: false, modelsUnavailable: false,
    stream: 'success' as 'success' | 'quota' | 'ineligible' | 'partial' | 'incomplete' | 'invalid' | 'refusal' | 'unavailable' | 'unsupported' | 'stalled',
  };
  const counts = { grants: 0, refreshes: 0, models: 0, generations: 0, revocations: 0 };
  const bodies: Record<string, unknown>[] = [];
  const checks: unknown[] = [];
  async function body(req: IncomingMessage) { let text = ''; for await (const chunk of req) text += chunk; return text; }
  const send = (res: ServerResponse, status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
  const server = createServer((req, res) => void (async () => {
    const url = new URL(req.url!, origin);
    if (url.pathname === '/.well-known/openid-configuration') return send(res, 200, { issuer: origin, jwks_uri: `${origin}/jwks`, revocation_endpoint: `${origin}/revoke` });
    if (url.pathname === '/jwks') return send(res, 200, { keys: [jwk] });
    if (url.pathname === '/api/accounts/authorize') {
      const state = url.searchParams.get('state')!; const redirect = new URL(url.searchParams.get('redirect_uri')!);
      redirect.searchParams.set('state', state);
      if (controls.denyConsent) redirect.searchParams.set('error', 'access_denied');
      else {
        const clientId = url.searchParams.get('client_id') === 'dynamic_agent_client' ? `oaiapp_mock-${++clientCount}` : url.searchParams.get('client_id')!;
        const code = randomUUID(); codes.set(code, { clientId, nonce: url.searchParams.get('nonce')!, challenge: url.searchParams.get('code_challenge')!,
          redirect: url.searchParams.get('redirect_uri')!, scope: url.searchParams.get('scope')!, subject: controls.subject });
        redirect.searchParams.set('code', code);
        if (!controls.missingClient) redirect.searchParams.set('client_id', clientId);
      }
      res.writeHead(302, { Location: redirect.href }); return res.end();
    }
    if (url.pathname === '/api/accounts/oauth/token') {
      const form = new URLSearchParams(await body(req));
      if (form.get('grant_type') === 'refresh_token') {
        counts.refreshes++;
        if (controls.refreshUnavailable) return send(res, 503, { detail: 'test upstream outage' });
        const old = form.get('refresh_token')!; const profile = refreshTokens.get(old);
        if (controls.invalidRefresh || !profile) return send(res, 400, { error: 'invalid_grant' });
        assert.equal(form.get('client_id'), profile.clientId); assert.equal(form.get('resource'), `${origin}/v1`); assert.equal(form.has('scope'), false);
        refreshTokens.delete(old);
        const access = `access-${randomUUID()}`; const refresh = `refresh-${randomUUID()}`;
        accessTokens.add(access); refreshTokens.set(refresh, profile);
        return send(res, 200, { access_token: access, refresh_token: refresh, expires_in: 3600, scope: profile.scope });
      }
      counts.grants++;
      if (controls.invalidGrant) return send(res, 400, { error: 'invalid_grant' });
      const grant = codes.get(form.get('code')!); assert.ok(grant);
      codes.delete(form.get('code')!);
      assert.equal(form.get('client_id'), grant.clientId); assert.equal(form.get('redirect_uri'), grant.redirect);
      assert.equal(form.get('resource'), `${origin}/v1`);
      assert.equal(createHash('sha256').update(form.get('code_verifier')!).digest('base64url'), grant.challenge);
      const token = await new SignJWT({ nonce: controls.badNonce ? 'wrong-nonce' : grant.nonce, email: controls.email || `${grant.subject}@example.test` })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' }).setIssuer(controls.badIssuer ? 'https://wrong.example' : origin)
        .setAudience(controls.badAudience ? 'wrong-client' : grant.clientId).setSubject(grant.subject)
        .setIssuedAt(Math.floor(clock / 1000)).setExpirationTime(Math.floor(clock / 1000) + 3600).sign(controls.badSignature ? wrongKey : privateKey);
      const access = `access-${randomUUID()}`; const refresh = `refresh-${randomUUID()}`;
      accessTokens.add(access); refreshTokens.set(refresh, { clientId: grant.clientId, subject: grant.subject, scope: grant.scope });
      return send(res, 200, { access_token: access, refresh_token: refresh, id_token: token, expires_in: 3600, scope: grant.scope });
    }
    if (url.pathname === '/revoke') {
      counts.revocations++;
      if (controls.revokeUnavailable) return send(res, 503, {});
      const form = new URLSearchParams(await body(req)); assert.equal(form.get('token_type_hint'), 'refresh_token');
      refreshTokens.delete(form.get('token')!); res.writeHead(200); return res.end();
    }
    if (url.pathname === '/v1/models' || url.pathname === '/v1/responses') {
      assert.ok(accessTokens.has(req.headers.authorization?.replace('Bearer ', '') ?? ''), 'expected a mock access token');
      if (url.pathname === '/v1/models') {
        counts.models++;
        if (controls.modelsUnavailable) return send(res, 503, { detail: 'temporary catalog outage' });
        return send(res, 200, { models: [{ slug: 'test-model', display_name: 'Test reading model', visibility: 'list' }, { slug: 'hidden-model', visibility: 'hide' }] });
      }
      counts.generations++;
      const input = JSON.parse(await body(req)); bodies.push(input);
      assert.equal(input.stream, true); assert.equal(input.store, false); assert.equal(input.max_output_tokens, undefined);
      assert.equal(input.text.format.type, 'json_schema'); assert.equal(input.text.format.strict, true);
      assert.equal(input.input[0].role, 'developer');
      if (controls.stream === 'unavailable') return send(res, 503, { detail: 'temporary generation outage' });
      if (controls.stream === 'unsupported') return send(res, 400, { error: { code: 'invalid_json_schema', message: 'Test unsupported schema' } });
      const output = controls.stream === 'invalid' ? '{}' : JSON.stringify(fixture({ mode: 'mixed', difficulty: 'standard' }));
      const response = { id: 'resp_test', object: 'response', created_at: Math.floor(clock / 1000), model: 'test-model', status: 'completed', error: null,
        output: [{ id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: controls.stream === 'refusal'
          ? [{ type: 'refusal', refusal: 'Test refusal' }] : [{ type: 'output_text', text: output, annotations: [] }] }] };
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const event = (type: string, value: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`);
      event('response.output_text.delta', { delta: output.slice(0, 20), item_id: 'msg_test', output_index: 0, content_index: 0, sequence_number: 0 });
      if (controls.stream === 'stalled') return; // Hold the stream open until the caller's total deadline aborts it.
      if (controls.stream === 'quota' || controls.stream === 'ineligible') event('response.failed', { response: { ...response, status: 'failed', error: {
        code: controls.stream === 'quota' ? 'subscription_sharing_usage_limit_exceeded' : 'subscription_sharing_user_not_eligible', message: 'Test limit' } }, sequence_number: 1 });
      else if (controls.stream === 'incomplete') event('response.incomplete', { response: { ...response, status: 'incomplete' }, sequence_number: 1 });
      else if (controls.stream !== 'partial') event('response.completed', { response, sequence_number: 1 });
      return res.end();
    }
    return send(res, 404, {});
  })().catch(error => { checks.push(error); if (!res.headersSent) send(res, 500, { error: 'mock_failure' }); else res.end(); }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    issuer: origin, apiBase: `${origin}/v1`, now: () => clock, advance: (ms: number) => { clock += ms; }, controls, counts, bodies, checks,
    async authorize(auth: ChatGPTAuth, accountId: string | null = null, usePlan = true, previousCookie = '') {
      const start = await auth.begin(accountId, usePlan, previousCookie);
      const state = start.authorizePath.split('/').pop()!;
      const url = auth.authorizationUrl(state, start.cookie);
      const response = await fetch(url, { redirect: 'manual' });
      const callback = new URL(response.headers.get('location')!);
      return { cookie: start.cookie, state, url: new URL(url), query: Object.fromEntries(callback.searchParams) };
    },
    async close() { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); },
  };
}
