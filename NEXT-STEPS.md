# Next steps: use a ChatGPT subscription for lesson generation

Recorded on December 1, 2026. **Step 1 is complete:** see the [prerequisite review](docs/chatgpt-subscription-readiness.md) for verified protocol requirements, Docker/callback design, eligibility limits, and remaining live checks. Subscription provider implementation starts at step 2; no subscription sign-in or billing changes have been implemented.

## Goal

Let this personal, locally hosted TOEIC app generate lessons using the user's eligible monthly ChatGPT allowance. Show whether sign-in and plan usage are enabled before generation. When usage is exhausted, stop and explain the limit; never silently switch to separately billed API requests or fixture questions.

Authentication expiry and usage exhaustion are different conditions. Refreshing or repeating sign-in can repair authentication; it does not replenish the subscription allowance.

## Available official options

**Subscription sign-in is the intended next integration.** OpenAI documents Sign in with ChatGPT for open-source and locally hosted apps, with optional permission to use an eligible ChatGPT plan for Responses requests. Eligible Plus/Pro users can authorize this without supplying a conventional API key. Eligibility, workspace policy, models, and preview restrictions must be rechecked before implementation; this user's eligibility has not been verified. See the [quickstart](https://developers.openai.com/siwc/quickstart) and [local/open-source overview](https://developers.openai.com/siwc/token-sharing-open-source).

**A conventional API key remains a separate option.** Eligible Pro and Business subscriptions can claim an API-credit benefit by linking an API organization; Plus does not qualify for that particular benefit. Activation, eligibility, available balances, and any paid recharge settings must be checked in the account. This is separate from sharing ChatGPT subscription allowance. See [API-credit eligibility and activation](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions).

Do not enroll the user in billing, activate recharge, or switch funding methods automatically. The request here is to document the subscription-backed path for later implementation.

## Current app and constraints to preserve

- Angular 21 frontend, NestJS 11 API, shared Zod schemas, and volume-backed SQLite.
- Exactly two Compose services, `web` and `api`; the browser uses same-origin `/api/` requests. The API has no published host port.
- The host port is configurable as `WEB_PORT` in `.env` or the shell, defaulting to `8080`. The local installation uses `18080`. Use normal `docker compose up`; no preview override file is needed. Avoid fixed callback or preview ports.
- Current providers are `openai` (API key) and `fixture` (explicit samples). The provider banner checks status on load, manually, and before generation.
- The existing API-key status check verifies key/model metadata access, not quota, billing, or successful generation. Do not present it as a remaining-allowance check.
- Each newly saved lesson records its provider. Historical lessons without provenance show `unknown`; never infer their source from current settings.
- All passages, answer keys, and explanations are generated before Ready. Start, answering, grading, and reviewing saved content do not need an OpenAI connection. Preserve this behavior during expiry or usage exhaustion.
- Keep answer keys private until submission. Answers, unsure flags, and learner reasoning stay local and must not enter OpenAI prompts.
- Existing checks: 7 API tests and 5 browser flows passed, including offline fixtures. Live API-key generation and live subscription sign-in remain unverified without the user's credentials/consent.

## Implementation plan

1. **Completed December 1, 2026:** re-read the official sign-in, session, model, and error documentation and review the local Docker/browser architecture. The documented loopback callback can fit the existing configurable port and proxy; account/private-client admission and live Structured Output generation remain unverified. See the [step 1 findings](docs/chatgpt-subscription-readiness.md).
2. Add an explicit subscription provider alongside the existing API-key and fixture modes. A possible configuration name is `QUESTION_PROVIDER=chatgpt`; this value is a proposal, not currently supported.
3. Add a **Continue with ChatGPT** action. Request identity and plan-usage permission separately; a successful login alone must not enable generation. Handle declined consent and ineligible accounts clearly.
4. Implement the supported OAuth flow with state, nonce, PKCE, verified identity, and granted-scope checks. Persist a stable host identifier and the issued client ID so container restarts and later sign-ins reuse the registration. Do not copy credentials from the Codex app or browser storage.
5. Keep access/refresh tokens in protected API-side storage with restrictive permissions and an appropriate encryption/secret-management strategy. Persist them across restarts without placing them in Git, images, frontend assets, URLs, or logs. Support disconnect and removal of locally stored credentials.
6. Design the OAuth callback around the configured local origin and official redirect requirements. Keep the two-service deployment and loopback binding. If the official flow requires a separate listener, resolve its configurable port and Compose implications explicitly before implementation rather than hard-coding a port or quietly adding a service.
7. Discover models using the subscription flow's supported mechanism; do not assume the API-key model or `models.retrieve` check applies unchanged. Adapt generation to the supported Responses request format while retaining schema and semantic validation before saving an exercise.
8. Renew expired access tokens automatically using the supported refresh flow. Coordinate simultaneous refreshes so rotating refresh credentials are not reused. Ask for sign-in again only after confirmed revocation or terminal refresh failure; a temporary network outage must not erase the connection.
9. Extend the shared status/attempt schemas, API routes, source provenance, and UI. Update `docs/api-contract.md`, `.env.example`, README, and verification notes. Preserve old exercises, results, timestamps, and idempotent Start/Submit behavior.

Main code areas: `api/src/provider.ts`, `api/src/app.ts`, `api/src/store.ts`, `shared/src/contract.ts`, and `web/src/app.*`. Add focused authentication/session modules rather than crowding all OAuth behavior into the existing provider class.

## Generation, limits, and UI behavior

- Distinguish **Not signed in**, **Plan usage not enabled**, **Connected**, **Sign-in required**, **Usage limit reached**, **Account/model unavailable**, and **Temporarily unavailable**.
- Report only status information supplied by supported APIs. A connected account or populated model list does not prove sufficient allowance for the next lesson. Do not invent a remaining-token count or reset time.
- On `subscription_sharing_usage_limit_exceeded`, pause new subscription-backed requests and link to [ChatGPT usage settings](https://chatgpt.com/settings/usage). The limit can belong to the app rather than the whole plan. Do not retry repeatedly or request re-login to bypass it.
- On `subscription_sharing_user_not_eligible`, explain the restriction instead of looping through OAuth. On temporary availability failures, preserve credentials and offer bounded retry.
- If generation is interrupted, refused, incomplete, or invalid, save no partial exercise and offer the appropriate recovery action. Continue validating counts, options, references, and supporting quotes.
- Never silently fall back to API-key billing or fixtures. A user can deliberately select another supported provider, with the funding/source clearly identified.
- Keep prepared and submitted lessons accessible when new generation is blocked. Show the saved lesson's actual source independently of current connection status.

See [errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery).

## Important request-format differences to verify

The documented preview currently requires `store: false`, `stream: true`, and array-form `input`. It uses developer messages or `instructions`; explicit system-message items are rejected. Several parameters used by ordinary API requests, including `max_output_tokens`, are unsupported on this route. The existing provider uses non-streaming parsing, a system message, and `max_output_tokens`, so changing only the bearer credential will not be sufficient.

Confirm Structured Output support and the chosen SDK's streaming/parsing behavior before implementing. Require successful completion and validate the final parsed exercise; never accept partial streamed JSON as a lesson. See [preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) and [models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference).

## Acceptance checks for the future implementation

- Complete sign-in, consent to plan usage, discover an available model, and generate a valid original lesson using the subscription path.
- Confirm declined consent, ineligibility, expired access tokens, successful renewal, revoked/expired refresh tokens, and temporary outages produce the intended states.
- Simulate usage exhaustion: generation stops with a clear message, no hidden retries, no paid billing fallback, and no fixture substitution.
- Confirm saved/prepared lessons still start, submit, and restore with the subscription disconnected or exhausted.
- Confirm token/client/host persistence across API restarts; test simultaneous refresh attempts and verify credential values never appear in responses, assets, logs, or Git.
- Preserve the full fixture flow without runtime internet, shared contract validation, deterministic grading, and privacy guarantees.
- Verify a non-default `WEB_PORT`, supported OAuth callbacks, production builds, Compose configuration, and desktop/mobile keyboard flows.
- Use mocked authentication/quota cases for automated tests. Perform a live subscription flow only with the user's sign-in and explicit plan-usage consent; report any unverified eligibility or live behavior separately.

## Resuming after the reset

Read this file, inspect the latest repository state and official docs, then implement the subscription provider when the user requests it. Commit and push working milestones to `main`, as already requested. Preserve configurable ports and the running local app's data.
