# Next steps: use a ChatGPT subscription for lesson generation

Updated December 1, 2026. **Implementation steps 1–9 are complete**, with automated OAuth, encrypted-session, streaming-generation, and browser coverage. See the [connection guide](docs/chatgpt-connection.md) and [verification record](docs/verification.md). **Live acceptance is still pending the user's sign-in, plan-usage consent, account/client admission, and one real subscription lesson.** No billing enrollment, recharge activation, or automatic funding fallback has been added.

## Goal

Let this personal, locally hosted TOEIC app generate lessons using the user's eligible monthly ChatGPT allowance. Show whether sign-in and plan usage are enabled before generation. When usage is exhausted, stop and explain the limit; never silently switch to separately billed API requests or fixture questions.

Authentication expiry and usage exhaustion are different conditions. Refreshing or repeating sign-in can repair authentication; it does not replenish the subscription allowance.

## Available official options

**Subscription sign-in is the intended next integration.** OpenAI documents Sign in with ChatGPT for open-source and locally hosted apps, with optional permission to use an eligible ChatGPT plan for Responses requests. Eligible Plus/Pro users can authorize this without supplying a conventional API key. Eligibility, workspace policy, models, and preview restrictions must be rechecked before implementation; this user's eligibility has not been verified. See the [quickstart](https://developers.openai.com/siwc/quickstart) and [local/open-source overview](https://developers.openai.com/siwc/token-sharing-open-source).

**A conventional API key remains a separate option.** Eligible Pro and Business subscriptions can claim an API-credit benefit by linking an API organization; Plus does not qualify for that particular benefit. Activation, eligibility, available balances, and any paid recharge settings must be checked in the account. This is separate from sharing ChatGPT subscription allowance. See [API-credit eligibility and activation](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions).

Do not enroll the user in billing, activate recharge, or switch funding methods automatically. Promotional API-credit activation remains a separate user/account action, not part of this subscription integration.

## Current app and constraints to preserve

- Angular 21 frontend, NestJS 11 API, shared Zod schemas, and volume-backed SQLite.
- Exactly two Compose services, `web` and `api`; the browser uses same-origin `/api/` requests. The API has no published host port.
- The host port is configurable as `WEB_PORT` in `.env` or the shell, defaulting to `8080`. The local installation uses `18080`. Use normal `docker compose up`; no preview override file is needed. Avoid fixed callback or preview ports.
- Implemented providers are `chatgpt` (subscription), `openai` (API key), and `fixture` (explicit samples). The provider banner checks status on load, manually, and before generation. The explicit UI selection persists and takes precedence over the environment's initial default.
- The existing API-key status check verifies key/model metadata access, not quota, billing, or successful generation. Do not present it as a remaining-allowance check.
- Each newly saved lesson records its provider. Historical lessons without provenance show `unknown`; never infer their source from current settings.
- All passages, answer keys, and explanations are generated before Ready. Start, answering, grading, and reviewing saved content do not need an OpenAI connection. Preserve this behavior during expiry or usage exhaustion.
- Keep answer keys private until submission. Answers, unsure flags, and learner reasoning stay local and must not enter OpenAI prompts.
- Verification: 12 API tests and 8 browser flows, including offline fixtures and a complete browser OAuth flow against a local mock identity/model server. Live API-key generation and live subscription sign-in remain separate, unverified checks without the user's credentials/consent.

## Implementation plan

1. **Completed December 1, 2026:** re-read the official sign-in, session, model, and error documentation and review the local Docker/browser architecture. The documented loopback callback can fit the existing configurable port and proxy; account/private-client admission and live Structured Output generation remain unverified. See the [step 1 findings](docs/chatgpt-subscription-readiness.md).
2. **Implemented:** explicit `chatgpt` provider alongside API-key and fixture modes; `QUESTION_PROVIDER=chatgpt` is supported, and the UI offers a remembered Lesson source selection. No automatic fallback exists.
3. **Implemented:** Continue with ChatGPT, an explicit plan-permission request choice, identity-only/declined-consent states, account/model selection, first-use confirmation, Manage usage, and disconnect.
4. **Implemented:** browser-bound single-use state, nonce, PKCE, JOSE/JWKS identity verification, and granted-scope checks. Host and issued client IDs persist; saved registrations are reused rather than borrowing Codex/browser credentials.
5. **Implemented:** AES-256-GCM API-side credential vault with owner-only permissions, atomic replacement, persistence, optional externally supplied encryption key, and local token removal with remote-revocation reporting. See the connection guide for key management and the full-volume-access limitation.
6. **Implemented:** callback through the existing Nginx/API route on `127.0.0.1:<WEB_PORT>`, with trusted origin/Host checks and sensitive-path logging disabled. Exactly two services and one configurable published loopback port remain.
7. **Implemented:** account-specific visible-model discovery, supported streaming Responses requests with strict Structured Outputs, completed-event checks, and existing exercise semantic validation. Unsupported formats are rejected rather than downgraded. Live model/route compatibility still needs the real-lesson check below.
8. **Implemented:** serialized automatic refresh per account, atomic rotating credential replacement, terminal-failure reauthentication, and credential preservation on temporary outages. The deployment supports one API process owning the credential volume.
9. **Implemented:** shared runtime schemas and connection routes, saved `chatgpt` provenance, desktop/mobile UI, configuration/docs, and regression coverage for previous lessons and Start/Submit semantics.

Main code areas: focused modules in `api/src/auth/`, `api/src/provider.ts`, `api/src/app.ts`, `api/src/store.ts`, `shared/src/contract.ts`, and `web/src/app.*`.

## Generation, limits, and UI behavior

- Distinguish **Not signed in**, **Plan usage not enabled**, **Connected**, **Sign-in required**, **Usage limit reached**, **Account/model unavailable**, and **Temporarily unavailable**.
- Report only status information supplied by supported APIs. A connected account or populated model list does not prove sufficient allowance for the next lesson. Do not invent a remaining-token count or reset time.
- On `subscription_sharing_usage_limit_exceeded`, pause new subscription-backed requests and link to [ChatGPT usage settings](https://chatgpt.com/settings/usage). The limit can belong to the app rather than the whole plan. Do not retry repeatedly or request re-login to bypass it.
- On `subscription_sharing_user_not_eligible`, explain the restriction instead of looping through OAuth. On temporary availability failures, preserve credentials and offer bounded retry.
- If generation is interrupted, refused, incomplete, or invalid, save no partial exercise and offer the appropriate recovery action. Continue validating counts, options, references, and supporting quotes.
- Never silently fall back to API-key billing or fixtures. A user can deliberately select another supported provider, with the funding/source clearly identified.
- Keep prepared and submitted lessons accessible when new generation is blocked. Show the saved lesson's actual source independently of current connection status.

See [errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery).

## Implemented request-format differences

The subscription provider uses `store: false`, `stream: true`, array-form input, developer messages, and strict Zod/JSON Schema output formatting. It omits `max_output_tokens` and waits for completed inference before validation/storage. The API-key provider retains its own supported non-streaming format; the subscription route does not merely substitute a bearer credential into that request.

The official SDK streaming path, strict format request, and semantic validation are verified against the mock server. Real model/route Structured Output support is still subject to the live acceptance check. Interrupted, incomplete, refused, unsupported, or invalid output never becomes a lesson. See [preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) and [models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference).

## Acceptance status

- [ ] **Live:** user signs in and approves plan use; OpenAI admits this client/account; a visible compatible model completes a real lesson. This requires the user and cannot be substituted with mocked success.
- [x] **Mocked API/browser:** sign-in, model discovery, strict streamed lesson, first-use confirmation, draft restore, and review.
- [x] **Mocked API:** declined/identity-only consent, invalid nonce/audience/issuer/signature, ineligibility, token expiry, renewal, terminal refresh failure, and temporary outages.
- [x] **Mocked API/browser:** usage exhaustion stops requests, persists the pause, offers Manage usage and explicit recheck, and never substitutes another funding/source path.
- [x] **Mocked API/browser:** prepared lessons start, submit, and restore after disconnect; existing fixture timing/idempotence/privacy checks pass.
- [x] **Local tests:** encrypted vault and host/client/token persistence, same-account refresh serialization, and credential-free public JSON/assets. Sensitive-route logging is disabled in production Nginx.
- [x] **Offline deployment:** full fixture flow and mock subscription checks run without runtime internet after images are built.
- [x] **Build/browser:** production builds, Compose structure, configurable non-default loopback origin/callback, desktop/mobile layout, and keyboard controls.

## Remaining live acceptance

Setup and maintenance are documented in the [three-command quickstart](README.md#start-in-three-commands), [configuration reference](docs/configuration.md), and [operations guide](docs/operations.md). The latter includes isolated checks that preserve personal data and use no real provider credentials.

Open the running local app, select ChatGPT subscription, complete Continue with ChatGPT, and review the plan permission. If the account connects, prepare one lesson and verify the source is ChatGPT plan. Record real success or the exact safe eligibility/model error in `docs/verification.md`; never record tokens, codes, authorization URLs, or credentials. Do not claim live acceptance is complete merely because the automated suite passes. Continue to commit/push requested changes and preserve local lesson data.
