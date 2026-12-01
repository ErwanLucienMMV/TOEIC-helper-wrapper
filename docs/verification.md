# Verification

Verified locally on December 1, 2026 using production Docker images and Chromium. Setup, operations, and the complete automated suite were rechecked on December 2, 2026 as recorded below.

## Configuration and documentation verification, December 2

- First launch is documented as three commands from an existing checkout with Docker installed/running: preserve/create `.env`, edit it, and build/start Compose. All five installation settings, provider preference precedence, browser-origin storage, and test overrides have a [configuration reference](configuration.md).
- The committed [isolated check recipe](operations.md#isolated-checks) built and started successfully: exactly two services, no published ports, blank credentials, fixture source, matching internal callback port, and an internal Docker network. All **12 API tests and 8 Chromium tests passed** using its three commands. No real provider credentials were used.
- The documented backup/restore commands were exercised against disposable fixture data. The archive included SQLite database/journal files and encrypted-vault/key files, excluded itself, and was copied through `docker compose cp`. Restored bytes and Unix permissions matched before startup; the restored API started healthy and returned the exact saved result.
- Changing the disposable API's environment recreated the API and restarted its dependent web service successfully. Production Compose configuration validation passed. Markdown file links and Git whitespace checks passed.
- The personal deployment remained running on `127.0.0.1:18080`; its settings and volume were not changed. Live ChatGPT eligibility/generation and live API-key generation remain unverified.

## Application verification, December 1

| Check | Result |
| --- | --- |
| Angular production build and NestJS TypeScript build | Passed |
| Compose configuration | Exactly `web` and `api`; only loopback `${WEB_PORT:-8080}` published; API private; SQLite volume configured |
| API, schema, persistence, provider/authentication tests | 12 passed |
| Real-browser acceptance flows | 8 passed, also on an internal Docker network without internet access |
| Desktop/mobile screenshot review | Passed after correcting the production stylesheet loader to work with CSP |
| Production dependency audit | No known vulnerabilities reported |
| Live API-key generation | **Unverified: no credentials used** |
| Live ChatGPT subscription sign-in and generation | **Pending the user's real sign-in/consent and OpenAI account/client admission** |

The API tests cover all six mode/difficulty fixtures, question counts, invalid options and evidence, generation time exclusion, original Start timestamp, blanks, guesses, reasoning, runtime request validation, duplicate/unknown question rejection, concurrent/changed Submit retries, invalid transitions, JSON errors, failure recovery, and reopening SQLite. Provider tests use a mocked SDK client to verify Structured Output request configuration and handling for refusals, incomplete/invalid responses, timeouts, rate limits, connection errors, and denied access. They do not prove live model availability or generation quality.

Provider status tests additionally verify fixture/missing configuration checks make no upstream calls, model metadata checks generate no content, concurrent checks share a request, rejected/revoked/expired keys are reported safely, model permissions and rate limits are distinguished, secrets never appear in status responses, and a fresh check can recover. These authentication failures are mocked; a live OpenAI connection check remains unverified without a real key.

Chromium completes a mixed lesson with one blank, a correct but unsure answer, and reasoning. It checks Ready privacy, hidden question content until Start, draft and timer recovery after refresh, unanswered count, confirmation cancellation and acceptance, score, exact evidence, immutable retries, result recovery, and creating another lesson. Separate flows check retry after a provider failure and a mobile challenging Part 7 lesson with keyboard selection. The complete flows were run against containers on `internal: true`, using already-built images and no API key.

Two additional flows verify the fixture warning before generation, saved lesson provenance after a provider change, continuing a prepared lesson with a failed connection check, blocking generation up front on a rejected key, and manual recheck recovery. The provider banner is checked on app load and again before generating new content.

The subscription integration adds real HTTP OAuth/code exchange against a local mock identity server, with JOSE-signed tokens and JWKS verification. API tests reject wrong nonce/audience/issuer/signature, preserve an active account after cancelled or failed sign-in, distinguish identity-only permission, reuse client/host IDs, verify encrypted record persistence/permissions, serialize simultaneous refreshes, preserve credentials on outages, handle terminal refresh failure and remote revocation, discover visible models, and stream through the actual OpenAI SDK. Interrupted, incomplete, refused, unsupported, and invalid lessons are rejected. A stream held open after its first event is aborted by the total deadline, producing a retryable timeout without saving partial content. Quota/ineligibility pauses persist and block further upstream generation. The HTTP flow also checks origin/cookie protections and completion of a prepared lesson after disconnect.

Three Chromium flows use the production Angular build with the API and local mock OpenAI server: complete browser redirects and first-use confirmation, a streamed lesson with private reasoning and saved review after disconnect, quota pause/recheck with no fixture substitution, and mobile identity-only consent followed by plan permission, renewal, and distinct same-email registrations. These tests make no real subscription calls. Desktop and mobile subscription screenshots were inspected.

The Docker test runner forwards its internal configured loopback origin to the Compose `web` service. This preserves application Host/Origin checks during networked browser tests; it does not weaken the production guard or publish another host port. Use the same `WEB_PORT` as the test API. The new browser flows use separate temporary API/identity instances inside the test container, without adding Compose services.

A disposable deployment returned a clean callback redirect with `Referrer-Policy: no-referrer`; a sentinel callback code/state was absent from both Nginx log channels. Runtime vault permissions were `0700` for the directory and `0600` for the key/encrypted record. No real credentials were inspected. The live app still reported `signed_out` with no saved registrations, so live eligibility and inference are not marked verified.

A separate check submitted a fixture attempt, restarted the deployed API container, and verified the exact saved result. Served JavaScript and CSS were checked for private fixture content and credential configuration; the browser suite also guards the JavaScript asset and checks that the layout stylesheet applies.

Port 8080 was occupied by an existing Matcha frontend on this machine. The preview uses **http://127.0.0.1:18080**, configured through `WEB_PORT=18080` in the ignored local `.env`, without stopping Matcha. The committed Compose file publishes `127.0.0.1:${WEB_PORT:-8080}`; choose any free port through `.env` or the shell. Playwright uses the same port setting unless `BASE_URL` is supplied. No preview override file is required. Test containers and the offline test volume are separate from the preview data.

Port configuration checks verified the default, local `.env`, shell precedence, and Playwright's `BASE_URL` override. The web page and proxied API both responded successfully on the configured host port using standard Compose configuration.

See [README](../README.md) for reproducible build and test commands.
