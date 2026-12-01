# Reading Room API · v1

Base path: `/api/v1`. Requests and responses are JSON, IDs are opaque nonempty strings, and timestamps are UTC ISO 8601 strings. Durations are nonnegative integer milliseconds. Breaking changes require a new API version. The executable shared contract is [`shared/src/contract.ts`](../shared/src/contract.ts), imported by both Angular and NestJS. Incoming requests and outgoing attempt/result shapes are validated at runtime. Unknown request fields are rejected. Responses are not cached.

## Shared data

For deployment environment variables, provider selection precedence, and operational recovery, see the [configuration reference](configuration.md) and [operations guide](operations.md). These do not change the v1 request/response contract.

```ts
type OptionId = 'A' | 'B' | 'C' | 'D';
type Mode = 'part5' | 'part7' | 'mixed';
type Difficulty = 'standard' | 'challenging';
type Passage = { id: string; title: string; text: string };
type Question = {
  id: string; part: 'part5' | 'part7'; prompt: string;
  passageIds: string[];
  options: { id: OptionId; text: string }[]; // exactly four, IDs A–D
};
type Answer = {
  questionId: string; selectedOptionId: OptionId | null;
  guessed: boolean; reasoning?: string; // max 2,000 characters
};
type Evidence = { passageId: string; quote: string };
type ResultItem = {
  questionId: string; selectedOptionId: OptionId | null;
  correctOptionId: OptionId; isCorrect: boolean; guessed: boolean;
  reasoning: string | null; explanation: string; distractorNotes: string;
  evidence: Evidence[];
};
type Result = {
  attemptId: string; startedAt: string; submittedAt: string; elapsedMs: number;
  correctCount: number; totalCount: number; items: ResultItem[];
};
```

`distractorNotes` is a string explaining the incorrect options. Options have unique IDs and unique normalized text. Part 5 has empty `passageIds` and no evidence. Part 7 references existing passages and has at least one evidence item whose quote appears exactly in its referenced passage. Private questions add `correctOptionId`, `explanation`, `distractorNotes`, and `evidence`. Private source/fixtures/answer values never enter frontend assets or pre-submission API responses. The public Result schema necessarily describes the fields returned after submission.

Omitted questions and null selections count as unanswered and incorrect. `guessed` is independent of correctness and selection. Omitted questions produce `guessed: false` and `reasoning: null`; an explicitly empty reasoning string is preserved. Duplicate/unknown question IDs are rejected for a first submission. A request may contain at most six answers. The server grades every exercise question, never merely the submitted list.

## Attempt responses

All statuses share `{ attemptId, status, title, questionCount, mode, difficulty, provider }`. `provider` is `"fixture" | "openai" | "chatgpt" | "unknown"` and records the source at generation time, independently of the current provider configuration. Historical exercises without recorded provenance return `unknown`. Generation captures its provider before awaiting the upstream request, so changing the selection during generation does not relabel that lesson.

| Status | Additional fields |
| --- | --- |
| `ready` | None. No passages, questions, answer keys, or start timestamp. |
| `in_progress` | `startedAt`, `passages: Passage[]`, `questions: Question[]` |
| `submitted` | `startedAt`, `passages`, `questions`, `result: Result` |

## Routes

| Method and route | Request | Success |
| --- | --- | --- |
| `POST /attempts` | `{ mode, difficulty }` | `201` ready attempt metadata |
| `POST /attempts/:id/start` | Empty body or `{}` | `200` in-progress attempt |
| `GET /attempts/:id` | None | `200` status-appropriate attempt |
| `POST /attempts/:id/submit` | `{ answers: Answer[] }` | `200 Result` |
| `GET /health` | None | `200 { status: "ok" }` |
| `GET /provider-status` | None | `200` provider connection status (see below) |

Mixed lessons contain three Part 5 and three Part 7 questions. Single-part lessons contain four. The UI defaults to mixed/standard. Only `POST /attempts` generates content; generation is validated before an exercise/attempt is saved. Provider failures save no partial attempt. A single-user generation guard returns `GENERATION_BUSY` for overlapping generation calls.

### Provider connection status

`GET /provider-status` returns `{ provider, state, model, checkedAt, message }`, validated by the shared `providerStatusSchema`. `provider` is `fixture`, `openai`, `chatgpt`, or `unknown`; `model` is a model name or null; `checkedAt` is UTC ISO 8601. States are `fixture`, `connected`, `configuration_error`, `authentication_error`, `model_error`, `rate_limited`, `unavailable`, `signed_out`, `plan_disabled`, `sign_in_required`, `usage_limited`, and `ineligible`. Expected connection failures use this `200` status response; unexpected server errors retain the documented `500` envelope.

Fixture/missing configuration checks require no upstream request. With OpenAI configured, the API calls the official SDK's `models.retrieve` with a 10-second timeout and no retries. Concurrent checks share a single pending request; completed responses are not cached. A 401 means the key was rejected (invalid/revoked/expired), 403/404 indicate permission/model access problems, and 429 indicates a rate limit. Safe messages never return credentials or upstream error bodies. The model endpoint requires model-read permission. A `connected` result verifies key acceptance and model metadata access only; generation permissions, billing/quota, and Structured Output support are not guaranteed. See the [official model endpoint](https://developers.openai.com/api/reference/resources/models/methods/retrieve/).

The browser checks on load, on manual **Check again**, and before generation. A failed preflight prevents new generation; saved lessons remain usable. In subscription mode the API renews credentials when needed and discovers visible models, caching that catalog for 30 seconds. A connected result confirms session/permission/model access, not remaining allowance or successful Structured Output generation. Confirmed quota and eligibility failures are saved. Ordinary checks do not clear them; explicit subscription recheck clears the local quota pause and performs another access check. The app never falls back to another provider automatically.

### Provider and ChatGPT connection routes

These routes are installed in the production API. All POSTs in this table require the configured loopback Host, matching Origin, and `Content-Type: application/json`. JSON schemas are shared with the frontend; unknown input fields are rejected. ChatGPT GET routes also validate the loopback Host. The OAuth callback additionally requires browser-bound, unexpired state; it does not require the OpenAI page to send our Origin header.

| Method and route | Request | Success |
| --- | --- | --- |
| `POST /provider` | `{ provider: "fixture" | "openai" | "chatgpt" }` | `200 { provider }`; remembers the explicit choice |
| `GET /auth/chatgpt/session` | None | `200 ChatGPTSession`, public local snapshot without bearer/refresh/ID tokens or client IDs |
| `POST /auth/chatgpt/start` | `{ accountId: string | null, usePlan: boolean }` | `200 { authorizePath }` and HttpOnly, SameSite=Lax correlation cookie with 10-minute lifetime |
| `GET /auth/chatgpt/authorize/:state` | Correlation cookie | `302` to the official authorization endpoint after state/cookie validation |
| `GET /auth/chatgpt/callback` | OAuth query and correlation cookie | `303` to configured origin with only `chatgpt_auth=success|plan_disabled|cancelled|error` |
| `POST /auth/chatgpt/account` | `{ accountId }` | `200 ChatGPTSession`; selects a saved registration |
| `POST /auth/chatgpt/model` | `{ model }` | `200 ChatGPTSession`; selects a model visible to that account |
| `POST /auth/chatgpt/recheck` | `{}` | `200 ChatGPTSession`; explicit recheck after reviewing usage/reset |
| `POST /auth/chatgpt/welcome` | `{}` | `200 ChatGPTSession`; acknowledges the first-use plan confirmation |
| `POST /auth/chatgpt/disconnect` | `{ accountId }` | `200 ChatGPTSession`; attempts revocation, then removes local tokens, retaining registration metadata |

`authorizePath` is a same-origin path, not an OpenAI URL containing login hints. The browser navigates there; the server's redirect may include the documented retained ID-token hint only for OpenAI. Neither bearer nor refresh tokens enter browser URLs. The callback catches errors, sets a safe session notice, and redirects to a clean local URL; OAuth state is single-use, and query parameters are never echoed into that destination. Failed/unfinished sign-in never replaces a validated active account. Initial code-exchange retries can reuse the newly issued client within the browser-bound pending flow; completed profiles retain their client ID across restarts.

```ts
type ChatGPTSession = {
  state: ProviderStatusState;
  accountId: string | null;
  accounts: { id: string; label: string; email: string | null; signedIn: boolean; planEnabled: boolean }[];
  models: { id: string; name: string }[];
  model: string | null;
  message: string;
  notice: string | null;
  needsWelcome: boolean;
  usageUrl: 'https://chatgpt.com/settings/usage';
};
```

The session snapshot is not a quota probe. Model/status checks occur separately, and live allowance can fail after streaming starts. The generation API aggregates the stream internally and retains its existing `201` Ready response only after a completed, validated exercise; streaming events and answer keys are never sent to the browser before submission.

First Start saves the server's timestamp in a SQLite transaction. Repeated Start while in progress returns the exact original timestamp and public exercise. Generation and Ready time are excluded. The visible timer is derived from that timestamp and the HTTP server Date header; tab inactivity and refresh do not reset it. Submission elapsed time uses the server clock, not the browser timer.

First Submit atomically stores the complete result in a `BEGIN IMMEDIATE` transaction. Concurrent or repeated submissions return that saved result, even if they send different answers. JSON shape validation still applies to retries; question ID membership/uniqueness checks run only before the first result is stored. Submitting before Start returns `409 NOT_STARTED`; starting after submission returns `409 ALREADY_SUBMITTED`. GET retrieves the saved result after refresh, process restart, or container recreation with the same volume.

Creating attempts is not idempotent: retrying a create whose response was lost can create another independent ready attempt, without starting either timer. Start and Submit are safe to retry. No API accepts reasoning for analysis by the provider.

## Errors

Every error is `{ "error": { "code": "…", "message": "…", "retryable": true | false } }`. Messages are safe for display; SDK error payloads, secrets, and request reasoning are not logged. The UI retains the current draft and lesson when an operation fails, offers Retry, and allows a new lesson.

| HTTP | Code | Applies to | Retryable |
| --- | --- | --- | --- |
| 400 | `INVALID_INPUT` | Create: invalid mode/difficulty/extra fields; Start: nonempty body; Submit: invalid shape/option/flags, reasoning over 2,000 chars, duplicate or unknown question IDs; all: malformed JSON or invalid ID length | false |
| 413 | `INVALID_INPUT` | Request exceeds the default 100 KiB JSON body limit | false |
| 404 | `ATTEMPT_NOT_FOUND` | GET, Start, Submit: unknown attempt | false |
| 404 | `NOT_FOUND` | Unknown route | false |
| 409 | `NOT_STARTED` | Submit before Start | false |
| 409 | `ALREADY_SUBMITTED` | Start after Submit | false |
| 429 | `GENERATION_BUSY` | Create while another generation is running | true |
| 429 | `PROVIDER_RATE_LIMIT` | Create: upstream rate limit or exhausted quota | true; wait/check quota |
| 503 | `PROVIDER_CONFIG` | Create: invalid provider, missing key/model, denied access | false; fix configuration |
| 502 | `PROVIDER_REFUSAL` | Create: refused generation | true |
| 502 | `PROVIDER_INCOMPLETE` | Create: truncated/incomplete response | true |
| 502 | `PROVIDER_INVALID_OUTPUT` | Create: absent parsed output or failed schema/semantic validation | true |
| 502 | `PROVIDER_UNAVAILABLE` | Create: upstream connection/API failure | true |
| 504 | `PROVIDER_TIMEOUT` | Create: 120-second upstream timeout | true |
| 500 | `INTERNAL_ERROR` | Any route: unexpected server/storage error | true |

Additional connection/subscription errors:

| HTTP | Code | Applies to | Retryable |
| --- | --- | --- | --- |
| 403 | `ORIGIN_REJECTED` | Connection mutations or browser generation from a different origin; ChatGPT routes with a different Host | false |
| 400 | `CHATGPT_INVALID_STATE`, `CHATGPT_INVALID_CLIENT`, `CHATGPT_AUTH_FAILED`, `CHATGPT_ACCOUNT_MISMATCH` | Invalid/expired OAuth transaction or wrong registration/identity; callback errors are translated to the safe redirect/notice above | false |
| 404 | `CHATGPT_ACCOUNT_NOT_FOUND` | Unknown saved account on start/select/disconnect | false |
| 400/409 | `CHATGPT_MODEL_UNAVAILABLE` | Invalid model selection or a previously selected model no longer in the account catalog | false |
| 409 | `CHATGPT_SIGNED_OUT`, `CHATGPT_PLAN_DISABLED` | Subscription generation before sign-in or without plan permission | false |
| 401 | `CHATGPT_SIGN_IN_REQUIRED`, `CHATGPT_ACCOUNT_MISMATCH` | Session rejected, unusable refresh, or renewal identity mismatch | false |
| 429 | `CHATGPT_USAGE_LIMIT` | Confirmed subscription/app usage limit, including a failed terminal stream event | false; Manage usage |
| 403 | `CHATGPT_INELIGIBLE`, `CHATGPT_ACCESS_DENIED` | Account/client/workspace eligibility or permission failure | false |
| 429 | `CHATGPT_RATE_LIMIT` | Temporary upstream rate limit | true |
| 502 | `CHATGPT_UNSUPPORTED` | Unsupported model/request capability or rejected Structured Output format | false |
| 502/503 | `CHATGPT_NO_MODELS`, `CHATGPT_MODELS_INVALID` | Empty/invalid subscription model catalog | invalid catalog can be rechecked |
| 503 | `CHATGPT_UNAVAILABLE`, `CHATGPT_REFRESH_INVALID` | Network, service, or incomplete renewal response | true; saved credentials retained |
| 502 | `CHATGPT_IDENTITY_INVALID` | Unverifiable OIDC metadata/ID token; callback redirects with a safe notice | false |
| 503 | `CHATGPT_CONFIG` | Invalid configured loopback port/origin | false |

A 401 does not trigger an automatic billing fallback. Terminal refresh failures remove unusable tokens while retaining the account/client mapping. Temporary outages preserve credentials. Restrictions apply to new generation, never deterministic grading of an already saved lesson.

API-key mode uses the official SDK's `responses.parse` with a Zod Structured Output format. Subscription mode uses its streaming `responses.create` with the same strict format, developer instructions, `store: false`, and no unsupported `max_output_tokens`. Both disable automatic SDK retries and validate semantics before storage. Refusals, incomplete responses, and errors never fall back to fixtures. Select Sample lessons for offline operation. See the [SDK example](https://github.com/openai/openai-node/blob/main/examples/responses/structured-outputs.ts) and [subscription request contract](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference).
