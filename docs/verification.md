# Verification

Verified locally on December 1, 2026 using production Docker images and Chromium.

| Check | Result |
| --- | --- |
| Angular production build and NestJS TypeScript build | Passed |
| Compose configuration | Exactly `web` and `api`; only loopback `${WEB_PORT:-8080}` published; API private; SQLite volume configured |
| API, schema, persistence, provider tests | 7 passed |
| Real-browser acceptance flows | 5 passed, also on an internal Docker network without internet access |
| Desktop/mobile screenshot review | Passed after correcting the production stylesheet loader to work with CSP |
| Production dependency audit | No known vulnerabilities reported |
| Live OpenAI generation | **Unverified: no credentials used** |

The API tests cover all six mode/difficulty fixtures, question counts, invalid options and evidence, generation time exclusion, original Start timestamp, blanks, guesses, reasoning, runtime request validation, duplicate/unknown question rejection, concurrent/changed Submit retries, invalid transitions, JSON errors, failure recovery, and reopening SQLite. Provider tests use a mocked SDK client to verify Structured Output request configuration and handling for refusals, incomplete/invalid responses, timeouts, rate limits, connection errors, and denied access. They do not prove live model availability or generation quality.

Provider status tests additionally verify fixture/missing configuration checks make no upstream calls, model metadata checks generate no content, concurrent checks share a request, rejected/revoked/expired keys are reported safely, model permissions and rate limits are distinguished, secrets never appear in status responses, and a fresh check can recover. These authentication failures are mocked; a live OpenAI connection check remains unverified without a real key.

Chromium completes a mixed lesson with one blank, a correct but unsure answer, and reasoning. It checks Ready privacy, hidden question content until Start, draft and timer recovery after refresh, unanswered count, confirmation cancellation and acceptance, score, exact evidence, immutable retries, result recovery, and creating another lesson. Separate flows check retry after a provider failure and a mobile challenging Part 7 lesson with keyboard selection. The complete flows were run against containers on `internal: true`, using already-built images and no API key.

Two additional flows verify the fixture warning before generation, saved lesson provenance after a provider change, continuing a prepared lesson with a failed connection check, blocking generation up front on a rejected key, and manual recheck recovery. The provider banner is checked on app load and again before generating new content.

A separate check submitted a fixture attempt, restarted the deployed API container, and verified the exact saved result. Served JavaScript and CSS were checked for private fixture content and credential configuration; the browser suite also guards the JavaScript asset and checks that the layout stylesheet applies.

Port 8080 was occupied by an existing Matcha frontend on this machine. The preview uses **http://127.0.0.1:18080**, configured through `WEB_PORT=18080` in the ignored local `.env`, without stopping Matcha. The committed Compose file publishes `127.0.0.1:${WEB_PORT:-8080}`; choose any free port through `.env` or the shell. Playwright uses the same port setting unless `BASE_URL` is supplied. No preview override file is required. Test containers and the offline test volume are separate from the preview data.

Port configuration checks verified the default, local `.env`, shell precedence, and Playwright's `BASE_URL` override. The web page and proxied API both responded successfully on the configured host port using standard Compose configuration.

See [README](../README.md) for reproducible build and test commands.
