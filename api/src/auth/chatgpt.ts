import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { z } from 'zod';
import { ChatGPTSession, ProviderKind, ProviderStatus, chatgptSessionSchema, providerStatusSchema, selectableProviderSchema } from '../../../shared/src/contract';
import { AppError } from '../errors';
import { AuthVault, Profile, Tokens } from './vault';
import { ChatGPTFault, subscriptionFault } from './faults';

const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const USAGE_URL = 'https://chatgpt.com/settings/usage' as const;
export const AUTH_COOKIE = 'reading_room_oauth';
const hash = (value: string) => createHash('sha256').update(value).digest();
const equal = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));
const tokenSchema = z.object({
  access_token: z.string().min(1).optional(), refresh_token: z.string().min(1).optional(),
  id_token: z.string().min(1).optional(), expires_in: z.number().positive(), scope: z.string(),
  earliest_refresh_at: z.union([z.number(), z.string()]).optional(),
});
const catalogSchema = z.object({ models: z.array(z.object({
  slug: z.string().min(1).max(100), display_name: z.string().min(1).optional(), visibility: z.string(),
})).max(1000) });
type Pending = { state: string; nonce: string; verifier: string; cookie: string; redirectUri: string;
  expiresAt: number; accountId: string | null; clientId: string; usePlan: boolean; authorizationUrl: string };
type Options = { issuer?: string; apiBase?: string; origin?: () => string; fetch?: typeof fetch; now?: () => number };

export class ChatGPTAuth {
  private readonly issuer: string;
  readonly apiBase: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly pending = new Map<string, Pending>();
  private readonly retryClients = new Map<string, { clientId: string; expiresAt: number }>();
  private readonly refreshes = new Map<string, Promise<string>>();
  private readonly catalogs = new Map<string, { at: number; models: { id: string; name: string }[] }>();
  private discovery: { jwks_uri: string; revocation_endpoint: string | null } | null = null;
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
  private lastStatus: { accountId: string; value: ProviderStatus } | null = null;
  private notice: string | null = null;
  constructor(readonly vault: AuthVault, private readonly options: Options = {}) {
    this.issuer = options.issuer ?? 'https://auth.openai.com';
    this.apiBase = options.apiBase ?? 'https://api.openai.com/v1';
    this.fetcher = options.fetch ?? fetch; this.now = options.now ?? Date.now;
  }
  origin() {
    const port = process.env.WEB_PORT || '8080';
    if (!this.options.origin && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) throw new AppError(503, 'CHATGPT_CONFIG', 'Choose a valid WEB_PORT before signing in.');
    const value = this.options.origin?.() ?? `http://127.0.0.1:${port}`;
    const url = new URL(value);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new AppError(503, 'CHATGPT_CONFIG', 'ChatGPT sign-in requires the configured HTTP loopback origin.');
    return url.origin;
  }
  providerKind(): ProviderKind {
    const selected = this.vault.read().provider ?? process.env.QUESTION_PROVIDER ?? 'fixture';
    return selectableProviderSchema.safeParse(selected).success ? selected as ProviderKind : 'unknown';
  }
  selectProvider(value: z.infer<typeof selectableProviderSchema>) {
    this.vault.update(data => { data.provider = value; });
  }
  private active(): Profile | null {
    const data = this.vault.read(); return data.accounts.find(a => a.id === data.activeId) ?? null;
  }
  private profile(id: string): Profile {
    const account = this.vault.read().accounts.find(a => a.id === id);
    if (!account) throw new AppError(404, 'CHATGPT_ACCOUNT_NOT_FOUND', 'Choose a saved ChatGPT account or add another.');
    return account;
  }
  async begin(accountId: string | null, usePlan: boolean, previousCookie = ''): Promise<{ authorizePath: string; cookie: string }> {
    const account = accountId ? this.profile(accountId) : null;
    if (account?.restriction === 'ineligible') throw new AppError(403, 'CHATGPT_INELIGIBLE', 'This saved account is not eligible. Review your workspace or account settings before reconnecting.');
    for (const [key, value] of this.pending) if (value.expiresAt < this.now()) this.pending.delete(key);
    for (const [key, value] of this.retryClients) if (value.expiresAt < this.now()) this.retryClients.delete(key);
    if (this.pending.size >= 10) this.pending.delete(this.pending.keys().next().value!);
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const cookie = randomBytes(32).toString('base64url');
    const redirectUri = `${this.origin()}/api/v1/auth/chatgpt/callback`;
    const retryKey = hash(previousCookie).toString('base64url');
    const retry = previousCookie ? this.retryClients.get(retryKey) : undefined;
    const clientId = account?.clientId ?? retry?.clientId ?? 'dynamic_agent_client';
    if (retry) this.retryClients.delete(retryKey);
    const url = new URL('/api/accounts/authorize', this.issuer);
    const scopes = ['openid', 'profile', 'email', ...(usePlan ? ['offline_access', 'resource.invoke', PLAN_SCOPE] : [])];
    for (const [key, value] of Object.entries({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri,
      scope: scopes.join(' '), resource: this.apiBase, state, nonce, code_challenge_method: 'S256',
      code_challenge: hash(verifier).toString('base64url'), ext_agent_host_id: this.vault.read().hostId })) url.searchParams.set(key, value);
    if (clientId === 'dynamic_agent_client') url.searchParams.set('agent_name_hint', 'Reading Room');
    if (account?.tokens?.idToken) url.searchParams.set('id_token_hint', account.tokens.idToken);
    if (account?.email) url.searchParams.set('login_hint', account.email);
    if (account && usePlan && !account.tokens?.scopes.includes(PLAN_SCOPE)) url.searchParams.set('prompt', 'consent');
    this.pending.set(state, { state, nonce, verifier, cookie, redirectUri, clientId, accountId,
      usePlan, expiresAt: this.now() + 10 * 60_000, authorizationUrl: url.href });
    this.notice = null;
    // Tokens/login hints are confined to the server's redirect to OpenAI, never JSON.
    return { authorizePath: `/api/v1/auth/chatgpt/authorize/${state}`, cookie };
  }
  authorizationUrl(state: string, cookie: string): string {
    return this.pendingAttempt(state, cookie).authorizationUrl;
  }
  private pendingAttempt(state: string, cookie: string) {
    const pending = this.pending.get(state);
    if (!pending || pending.expiresAt < this.now() || !cookie || !equal(pending.cookie, cookie)) throw new AppError(400, 'CHATGPT_INVALID_STATE', 'This sign-in attempt expired or does not belong to this browser. Start again.');
    return pending;
  }
  async callback(query: Record<string, unknown>, cookie: string): Promise<'success' | 'plan_disabled' | 'cancelled'> {
    const input = z.object({ state: z.string().max(200), code: z.string().max(16384).optional(),
      error: z.string().max(200).optional(), client_id: z.string().max(200).optional() }).parse(query);
    const pending = this.pendingAttempt(input.state, cookie);
    this.pending.delete(input.state);
    if (input.error === 'access_denied') { this.notice = 'Sign-in was cancelled. Your saved connection was kept.'; return 'cancelled'; }
    if (input.error || !input.code) throw new AppError(400, 'CHATGPT_AUTH_FAILED', 'ChatGPT sign-in did not complete. Please try again.');
    const registered = pending.clientId !== 'dynamic_agent_client';
    const clientId = registered ? pending.clientId : input.client_id;
    if (!clientId || clientId === 'dynamic_agent_client' || (registered && input.client_id && input.client_id !== clientId)) throw new AppError(400, 'CHATGPT_INVALID_CLIENT', 'ChatGPT returned an unexpected registration. Start sign-in again.');
    // Preserve a newly issued registration even when the code exchange needs retry.
    const retryKey = hash(cookie).toString('base64url');
    this.retryClients.set(retryKey, { clientId, expiresAt: this.now() + 10 * 60_000 });
    const response = await this.tokenRequest(new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId,
      code: input.code, code_verifier: pending.verifier, redirect_uri: pending.redirectUri, resource: this.apiBase }));
    if (!response.id_token) throw new AppError(502, 'CHATGPT_IDENTITY_INVALID', 'ChatGPT did not return a verifiable identity.');
    const identity = await this.verify(response.id_token, clientId, pending.nonce);
    if (pending.accountId && this.profile(pending.accountId).subject !== identity.sub) throw new AppError(400, 'CHATGPT_ACCOUNT_MISMATCH', 'The returned identity does not match the selected saved account.');
    const tokens = this.tokens(response, response.id_token);
    const data = this.vault.read();
    const existing = pending.accountId ? this.profile(pending.accountId) : data.accounts.find(a => a.clientId === clientId && a.subject === identity.sub);
    const id = existing?.id ?? randomUUID();
    this.vault.update(next => {
      const profile: Profile = { id, clientId, issuer: this.issuer, subject: identity.sub!, email: typeof identity.email === 'string' ? identity.email : null,
        label: existing?.label ?? `Account ${next.accounts.length + 1}`, tokens, model: existing?.model ?? null,
        welcomeAcknowledged: existing?.welcomeAcknowledged ?? false, restriction: existing?.restriction === 'usage_limited' ? 'usage_limited' : null };
      const index = next.accounts.findIndex(a => a.id === id);
      if (index >= 0) next.accounts[index] = profile; else next.accounts.push(profile);
      next.activeId = id;
    });
    this.catalogs.delete(id); this.lastStatus = null;
    this.retryClients.delete(retryKey);
    const enabled = tokens.scopes.includes(PLAN_SCOPE);
    this.notice = enabled ? 'Signed in. ChatGPT plan usage is enabled; check model access before preparing a lesson.' : 'Signed in for identity only. ChatGPT plan usage is not enabled.';
    return enabled ? 'success' : 'plan_disabled';
  }
  callbackFailure(error: unknown) {
    this.notice = error instanceof AppError ? error.message : 'ChatGPT sign-in could not be completed. Please start again.';
  }
  private async metadata() {
    if (this.discovery) return this.discovery;
    const data = z.object({ issuer: z.string(), jwks_uri: z.string().url(), revocation_endpoint: z.string().url().optional() })
      .parse(await this.json(`${this.issuer}/.well-known/openid-configuration`));
    if (data.issuer !== this.issuer || new URL(data.jwks_uri).origin !== new URL(this.issuer).origin ||
      (data.revocation_endpoint && new URL(data.revocation_endpoint).origin !== new URL(this.issuer).origin)) throw new AppError(502, 'CHATGPT_IDENTITY_INVALID', 'ChatGPT identity configuration could not be verified.');
    this.discovery = { jwks_uri: data.jwks_uri, revocation_endpoint: data.revocation_endpoint ?? null };
    return this.discovery;
  }
  private async verify(token: string, clientId: string, nonce?: string): Promise<JWTPayload> {
    const metadata = await this.metadata();
    this.jwks ??= createRemoteJWKSet(new URL(metadata.jwks_uri), { timeoutDuration: 10_000 });
    try {
      const { payload } = await jwtVerify(token, this.jwks, { issuer: this.issuer, audience: clientId,
        algorithms: ['RS256', 'ES256'], clockTolerance: 5, currentDate: new Date(this.now()) });
      if (!payload.sub || (nonce && payload.nonce !== nonce)) throw new Error('Invalid identity');
      return payload;
    } catch { throw new AppError(502, 'CHATGPT_IDENTITY_INVALID', 'ChatGPT identity verification failed. Start sign-in again.'); }
  }
  private tokens(data: z.infer<typeof tokenSchema>, idToken: string): Tokens {
    const expiresAt = this.now() + data.expires_in * 1000;
    const raw = data.earliest_refresh_at;
    let earliest = 0;
    if (typeof raw === 'number') earliest = raw > 1e12 ? raw : raw * 1000;
    else if (raw) earliest = Number.isFinite(Number(raw)) ? Number(raw) * 1000 : Date.parse(raw);
    return { accessToken: data.access_token ?? null, refreshToken: data.refresh_token ?? null, idToken,
      expiresAt, earliestRefreshAt: Number.isFinite(earliest) ? Math.min(earliest, expiresAt) : 0,
      scopes: [...new Set(data.scope.split(/\s+/).filter(Boolean))] };
  }
  private async tokenRequest(body: URLSearchParams, refreshing = false) {
    return tokenSchema.parse(await this.json(`${this.issuer}/api/accounts/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
    }, refreshing));
  }
  async json(url: string, init: RequestInit = {}, refreshing = false): Promise<unknown> {
    try {
      const response = await this.fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
      const data: unknown = await response.json();
      if (!response.ok) {
        const parsed = z.object({ error: z.union([z.string(), z.object({ code: z.string().optional() })]).optional() }).safeParse(data);
        const error = parsed.success ? parsed.data.error : undefined;
        throw subscriptionFault(response.status, typeof error === 'string' ? error : error?.code, refreshing);
      }
      return data;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw subscriptionFault(503);
    }
  }
  async accessToken(accountId = this.active()?.id): Promise<string> {
    if (!accountId) throw new ChatGPTFault('signed_out', 409, 'CHATGPT_SIGNED_OUT', 'Continue with ChatGPT before generating a subscription lesson.');
    const profile = this.profile(accountId);
    if (profile.restriction === 'usage_limited') throw subscriptionFault(429, 'subscription_sharing_usage_limit_exceeded');
    if (profile.restriction === 'ineligible') throw subscriptionFault(403, 'subscription_sharing_user_not_eligible');
    if (profile.restriction === 'sign_in_required') throw subscriptionFault(401);
    if (!profile.tokens) throw new ChatGPTFault('signed_out', 409, 'CHATGPT_SIGNED_OUT', 'Continue with the saved ChatGPT account to sign in again.');
    const tokens = profile.tokens;
    if (!tokens.scopes.includes(PLAN_SCOPE)) throw new ChatGPTFault('plan_disabled', 409, 'CHATGPT_PLAN_DISABLED', 'Sign-in succeeded, but ChatGPT plan usage is not enabled. Enable it before generating a lesson.');
    if (tokens.accessToken && this.now() < tokens.expiresAt - 60_000) return tokens.accessToken;
    if (tokens.accessToken && this.now() < tokens.expiresAt && this.now() < tokens.earliestRefreshAt) return tokens.accessToken;
    if (!tokens.refreshToken) { this.terminalRefresh(accountId); throw subscriptionFault(401); }
    const pending = this.refreshes.get(accountId);
    if (pending) return pending;
    const refreshing = this.refresh(profile).finally(() => this.refreshes.delete(accountId));
    this.refreshes.set(accountId, refreshing); return refreshing;
  }
  private async refresh(profile: Profile): Promise<string> {
    const original = profile.tokens!;
    try {
      const response = await this.tokenRequest(new URLSearchParams({ grant_type: 'refresh_token', client_id: profile.clientId,
        refresh_token: original.refreshToken!, resource: this.apiBase }), true);
      if (response.id_token) {
        const identity = await this.verify(response.id_token, profile.clientId);
        if (identity.sub !== profile.subject) throw new ChatGPTFault('sign_in_required', 401, 'CHATGPT_ACCOUNT_MISMATCH', 'Session renewal returned another identity. Sign in again.');
      }
      const tokens = this.tokens(response, response.id_token ?? original.idToken);
      if (!tokens.accessToken || !tokens.refreshToken) throw new ChatGPTFault('unavailable', 503, 'CHATGPT_REFRESH_INVALID', 'ChatGPT returned an incomplete renewal response. Please check the connection again.', true);
      if (this.profile(profile.id).tokens?.refreshToken !== original.refreshToken) throw subscriptionFault(401);
      this.vault.update(data => { data.accounts.find(a => a.id === profile.id)!.tokens = tokens; });
      return tokens.accessToken;
    } catch (error) {
      if (error instanceof ChatGPTFault && error.state === 'sign_in_required') this.terminalRefresh(profile.id);
      throw error;
    }
  }
  private terminalRefresh(id: string) {
    this.vault.update(data => { const account = data.accounts.find(a => a.id === id)!; account.tokens = null; account.restriction = 'sign_in_required'; });
    this.catalogs.delete(id);
  }
  recordFailure(error: unknown, accountId = this.active()?.id) {
    if (!accountId || !(error instanceof ChatGPTFault)) return;
    if (['usage_limited', 'ineligible', 'sign_in_required'].includes(error.state)) this.vault.update(data => {
      data.accounts.find(a => a.id === accountId)!.restriction = error.state as Profile['restriction'];
    });
  }
  async models(accountId = this.active()?.id) {
    if (!accountId) throw subscriptionFault(401);
    const token = await this.accessToken(accountId);
    const cached = this.catalogs.get(accountId);
    if (cached && this.now() - cached.at < 30_000) return cached.models;
    try {
      const catalog = catalogSchema.parse(await this.json(`${this.apiBase}/models`, { headers: { Authorization: `Bearer ${token}` } }));
      const models = [...new Map(catalog.models.filter(m => m.visibility === 'list').map(m => [m.slug, { id: m.slug, name: m.display_name ?? m.slug }])).values()];
      this.catalogs.set(accountId, { at: this.now(), models });
      if (!models.length) throw new ChatGPTFault('model_error', 503, 'CHATGPT_NO_MODELS', 'No models are available to this ChatGPT account. Check account and workspace access.');
      return models;
    } catch (error) {
      const fault = error instanceof AppError ? error : new ChatGPTFault('model_error', 502, 'CHATGPT_MODELS_INVALID', 'ChatGPT returned an unexpected model catalog. Try checking the connection again.', true);
      this.recordFailure(fault, accountId); throw fault;
    }
  }
  async connectionStatus(): Promise<ProviderStatus> {
    const profile = this.active();
    const make = (state: ProviderStatus['state'], message: string) => providerStatusSchema.parse({ provider: 'chatgpt', state,
      model: profile ? this.profile(profile.id).model : null, checkedAt: new Date(this.now()).toISOString(), message });
    let value: ProviderStatus;
    try {
      if (!profile) throw new ChatGPTFault('signed_out', 409, 'CHATGPT_SIGNED_OUT', 'Continue with ChatGPT to connect your account. Plan usage requires your permission.');
      const models = await this.models(profile.id);
      if (!profile.model) this.vault.update(data => { data.accounts.find(a => a.id === profile.id)!.model = models[0].id; });
      else if (!models.some(m => m.id === profile.model)) throw new ChatGPTFault('model_error', 409, 'CHATGPT_MODEL_UNAVAILABLE', 'Your selected model is no longer available. Choose another model.');
      value = make('connected', 'Using your ChatGPT plan for new lessons. Model access is available; allowance is checked during generation. Manage plan and credit limits in ChatGPT settings.');
    } catch (error) {
      value = make(error instanceof ChatGPTFault ? error.state : 'unavailable', error instanceof AppError ? error.message : 'ChatGPT could not be checked. Your saved connection has been kept.');
    }
    if (profile) this.lastStatus = { accountId: profile.id, value };
    return value;
  }
  publicSession(): ChatGPTSession {
    const data = this.vault.read(); const active = this.active();
    let state: ProviderStatus['state'] = !active ? 'signed_out' : active.restriction ?? (!active.tokens ? 'signed_out' : active.tokens.scopes.includes(PLAN_SCOPE) ? 'connected' : 'plan_disabled');
    let message = state === 'signed_out' ? 'Continue with ChatGPT to connect an account.' : 'Check the connection before preparing a lesson.';
    if (active && this.lastStatus?.accountId === active.id) { state = this.lastStatus.value.state; message = this.lastStatus.value.message; }
    if (active?.restriction) state = active.restriction;
    return chatgptSessionSchema.parse({ state, accountId: data.activeId,
      accounts: data.accounts.map(a => ({ id: a.id, label: a.label, email: a.email, signedIn: !!a.tokens, planEnabled: !!a.tokens?.scopes.includes(PLAN_SCOPE) })),
      models: active ? this.catalogs.get(active.id)?.models ?? [] : [], model: active?.model ?? null, message,
      notice: this.notice, needsWelcome: !!active?.tokens?.scopes.includes(PLAN_SCOPE) && !active.welcomeAcknowledged, usageUrl: USAGE_URL });
  }
  selectAccount(id: string) {
    this.profile(id); this.vault.update(data => { data.activeId = id; }); this.lastStatus = null; this.notice = null;
  }
  async selectModel(model: string) {
    const profile = this.active(); if (!profile) throw subscriptionFault(401);
    if (!(await this.models(profile.id)).some(m => m.id === model)) throw new AppError(400, 'CHATGPT_MODEL_UNAVAILABLE', 'Select a model available to this account.');
    this.vault.update(data => { data.accounts.find(a => a.id === profile.id)!.model = model; }); this.lastStatus = null;
  }
  recheck() {
    const active = this.active();
    if (active) {
      this.catalogs.delete(active.id);
      this.vault.update(data => { const a = data.accounts.find(p => p.id === active.id)!; if (a.restriction === 'usage_limited') a.restriction = null; });
    }
    this.lastStatus = null; this.notice = null;
  }
  acknowledgeWelcome() {
    const active = this.active(); if (active) this.vault.update(data => { data.accounts.find(a => a.id === active.id)!.welcomeAcknowledged = true; });
  }
  async disconnect(id: string): Promise<void> {
    this.profile(id);
    for (const [key, pending] of this.pending) if (pending.accountId === id) this.pending.delete(key);
    await this.refreshes.get(id)?.catch(() => undefined);
    const profile = this.profile(id); let revoked = !profile.tokens?.refreshToken;
    if (profile.tokens?.refreshToken) {
      try {
        const metadata = await this.metadata();
        if (metadata.revocation_endpoint) {
          const response = await this.fetcher(metadata.revocation_endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: profile.tokens.refreshToken,
              token_type_hint: 'refresh_token', client_id: profile.clientId }) });
          revoked = response.status === 200;
        }
      } catch { /* Local disconnect must remain possible during an outage. */ }
    }
    this.vault.update(data => { const a = data.accounts.find(p => p.id === id)!; a.tokens = null; a.restriction = null; });
    this.catalogs.delete(id); this.lastStatus = null;
    this.notice = revoked ? 'Disconnected. Saved account registration is kept for future sign-in.' : 'Disconnected locally. Remote revocation was not confirmed; disconnect this app in ChatGPT settings too.';
  }
  activeAccountId() { return this.active()?.id ?? null; }
  selectedModel() { return this.active()?.model ?? null; }
  async generationContext() {
    const profile = this.active();
    if (!profile) throw new ChatGPTFault('signed_out', 409, 'CHATGPT_SIGNED_OUT', 'Continue with ChatGPT before preparing a subscription lesson.');
    const models = await this.models(profile.id);
    const model = this.profile(profile.id).model ?? models[0].id;
    if (!models.some(m => m.id === model)) throw new ChatGPTFault('model_error', 409, 'CHATGPT_MODEL_UNAVAILABLE', 'Choose an available model before preparing a lesson.');
    if (!profile.model) this.vault.update(data => { data.accounts.find(a => a.id === profile.id)!.model = model; });
    return { accountId: profile.id, model, accessToken: await this.accessToken(profile.id) };
  }
}
