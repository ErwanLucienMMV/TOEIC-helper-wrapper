# ChatGPT subscription integration: prerequisite review

This is the historical prerequisite review. The integration described below has since been implemented; see [current setup and behavior](chatgpt-connection.md) and [verification](verification.md). Statements about unimplemented handlers describe the repository at the time of this review.

Implementation-plan step 1 completed on December 1, 2026. This review covers the published protocol and the current repository. It does not establish that this particular account/client has been admitted to subscription-backed inference. No OAuth registration, billing change, or live model request was performed.

## Decision

The documented local-app flow fits the existing two-service architecture: a browser on the Docker host can return through the configured loopback web port to a NestJS callback behind Nginx. Use the existing API process for OAuth and generation; no third service or additional published port is needed for this design. This is an architectural conclusion from the documented redirect rules and the routing check below, not a completed OAuth test. [Registration and redirect rules](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)

Proceed with a separate subscription provider, retaining explicit API-key and fixture modes. Keep subscription access unavailable until identity, consent, model discovery, and the actual generation response have passed their respective checks.

## Eligibility remains conditional

The quickstart identifies eligible Plus/Pro users, describes general availability for open-source clients, and limits private-client/commercial participation. The local/open-source guide includes locally hosted apps. These statements support investigating this deployment, but they do not prove this personal client's admission or this account's eligibility. A paid subscription by itself is insufficient evidence. Do not change repository visibility, licensing, or billing to try to obtain access. [Quickstart and availability](https://developers.openai.com/siwc/quickstart), [local/open-source scope](https://developers.openai.com/siwc/token-sharing-open-source)

A future live sign-in must establish the selected account/workspace and granted permissions. If OpenAI refuses admission, retain a clear unavailable state rather than trying another billing path. API promotional credits are a different integration and are outside this review.

## Callback and Docker design

Proposed callback:

```text
http://127.0.0.1:<WEB_PORT>/api/v1/auth/chatgpt/callback
```

The documented flow uses HTTP on `127.0.0.1`; subsequent sign-ins may change the port while retaining the original scheme, host, and path. Each authorization attempt must use the identical full redirect URI for authorization and code exchange. Keep that URI with the pending attempt; do not reconstruct it after a configuration change. [Callback contract](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)

Repository-specific implementation decisions for later steps:

- Pass the same Compose `WEB_PORT` setting into the API and derive the trusted local origin from server configuration. It currently controls only the published web port. Avoid a second independently configured callback port.
- Keep the callback under `/api/`, which Nginx already proxies to NestJS. Browser-to-app requests remain same-origin; server-to-OpenAI requests originate in `api`.
- Do not derive the OAuth redirect from an arbitrary incoming Host header. Current Nginx sets upstream Host to `$host`, which also drops the public port.
- Add narrowly scoped callback handling that exchanges the code server-side and redirects to a clean local URL. Redact callback query parameters and authorization URLs from Nginx/API diagnostics; default Nginx request logging can expose authorization codes.
- Keep the existing browser CSP. OAuth uses top-level browser navigation; it does not require opening browser `connect-src` to the model API.
- The browser and Docker host must be the same computer for this callback design. A browser on another computer would send its loopback callback elsewhere; remote deployment requires the separate documented local-sign-in/credential-transfer approach. [Remote VM distinction](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms)

The custom callback path still needs verification during the first real registration. Keep it stable once a registration exists.

## Authentication and session requirements

Use the public-client registration flow, fresh state/nonce/PKCE, and the issued client ID returned by registration. Verify the ID token with OpenAI's JWKS and check issuer, audience, expiry, nonce, and returning-account identity. Inference also requires the granted `chatgpt.tokens.use.direct` permission. A verified identity without that grant is a signed-in account with plan usage disabled. [Sign-in and validation](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)

Persist each account registration separately, including its client ID and credentials, plus a stable installation host ID. Do not regenerate the host ID on container restart. Serialize refresh operations and atomically replace rotated credentials. Store tokens only in protected API-side persistent storage; choose and document encryption/key handling before implementation. The existing volume can provide persistence but does not itself provide encryption. Sign-out should attempt remote revocation and accurately report when only local removal succeeded. [Host identity](https://developers.openai.com/siwc/token-sharing-open-source), [sessions, refresh, revocation, and storage](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)

The current token reference documents one-hour access tokens and rotating refresh tokens with a 30-day lifetime. Schedule renewal from the actual response's expiry/refresh metadata rather than treating these values as permanent application constants. [Token reference](https://developers.openai.com/siwc/token-sharing-open-source/token-reference)

The current app has no OIDC/JWKS verification dependency or OAuth transaction/session module. Select a maintained verification library before wiring token exchange; the OpenAI generation SDK alone does not implement this complete browser sign-in flow.

## Generation compatibility

| Area | Existing implementation | Required subscription adaptation |
| --- | --- | --- |
| Model selection | Configured API-key model; `models.retrieve` status check | Fetch the selected account's catalog and validate its `models` entries; use visible entries' `slug` values, not the ordinary SDK list's assumed `data` shape |
| Transport | Non-streaming `responses.parse` | Streaming Responses request with `store: false`; require a completed terminal event |
| Instructions | A system message | Developer messages or `instructions` |
| Output cap | Sends `max_output_tokens` | Omit this unsupported parameter on the subscription route |
| Output validation | Zod Structured Output format plus semantic exercise validation | Preserve both; verify the selected model and subscription route accept the required format before enabling generation |
| Status | Key/model access labeled connected | Separate identity, plan permission, model access, and known usage-limit state |

The subscription model catalog and stream contract are documented in [models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference). Its request restrictions are documented in [preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations).

The lockfile and running API both contain OpenAI SDK **6.49.0**. Read-only inspection confirmed `responses.stream` and `responses.create` methods exist. This establishes that a streaming entry point is installed; it does not prove subscription admission, model compatibility, or successful Structured Output parsing.

General Structured Output documentation supports Zod/JSON Schema and requires separate refusal/incomplete/error handling. The reviewed subscription examples do not demonstrate this app's exercise schema. Therefore a subscription-backed, schema-constrained lesson remains an explicit live verification gate; do not replace the requirement with prompt-only JSON. Keep using `validateExercise` before storage. [Structured Output requirements](https://developers.openai.com/api/docs/guides/structured-outputs)

## Limits and failure handling

| Condition | Future behavior |
| --- | --- |
| Consent missing | Keep identity sign-in, disable subscription generation |
| `subscription_sharing_user_not_eligible` | Explain eligibility restriction; stop repeated sign-in/request attempts |
| `subscription_sharing_usage_limit_exceeded` | Stop new generation and offer Manage usage; an app-specific limit may apply |
| Usage/account service temporarily unavailable | Preserve the connection and offer bounded retry |
| Confirmed unusable refresh token or revoked connection | Clear unusable credentials and offer sign-in again |
| Failed, incomplete, refused, or interrupted generation stream | Save no exercise; surface the applicable recovery state |

Admission failures can have a `detail` body instead of the usual API error envelope. Quota errors can also arrive after streaming begins. Handle both paths without accepting partial exercise output. Never infer remaining tokens or a reset time from a connected badge, model catalog, or generic 429. [Error and recovery contract](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery), [terminal stream events](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)

Follow the published UI guidance: a first-use plan confirmation, a visible indication when the plan funds generation, and a Manage usage link to ChatGPT settings. That page also controls whether applicable credits can be used after plan limits, so the app must not promise a plan-only cost ceiling without accounting for those settings. No automatic fallback to this app's API key or fixture provider is permitted. [UI and usage controls](https://developers.openai.com/siwc/ui-ux-guidelines), [account usage settings](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)

Prepared lessons must remain usable when new generation is blocked; their questions, grading, and results are already local.

## Verification completed and remaining gates

Completed for step 1:

- Re-read official sign-in, session, model, error, token, UI, and preview documentation; citations above identify the sources checked.
- Inspected provider, exercise validation, shared schema, Docker, and proxy code against those contracts.
- Confirmed SDK version and streaming entry points without issuing an OpenAI request.
- Requested the proposed callback path through `http://127.0.0.1:18080`. It reached NestJS and returned the expected JSON `404 NOT_FOUND`: the proxy routing works, while no OAuth callback handler is implemented.

Remaining gates for later implementation: actual account/client admission and consent, the first registered callback, persistent protected credentials and refresh races, account-specific model discovery, schema-constrained streaming generation, and quota/revocation recovery. No new runtime tests are claimed for this documentation review; the existing fixture app was left running with its data intact.

This review originally unblocked step 2. Steps 2–9 have since been implemented; see the [current connection guide](chatgpt-connection.md). Live account/client admission and a real subscription lesson remain the outstanding acceptance check.
