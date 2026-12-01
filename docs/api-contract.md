# Reading Room API · v1

Base path: `/api/v1`. Requests and responses are JSON, IDs are opaque nonempty strings, and timestamps are UTC ISO 8601 strings. Durations are nonnegative integer milliseconds. Breaking changes require a new API version. The executable shared contract is [`shared/src/contract.ts`](../shared/src/contract.ts), imported by both Angular and NestJS. Incoming requests and outgoing attempt/result shapes are validated at runtime. Unknown request fields are rejected. Responses are not cached.

## Shared data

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

All statuses share `{ attemptId, status, title, questionCount, mode, difficulty, provider }`. `provider` is `"fixture" | "openai" | "unknown"` and records the source at generation time, independently of the current provider configuration. Historical exercises without recorded provenance return `unknown`.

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

`GET /provider-status` returns `{ provider, state, model, checkedAt, message }`, validated by the shared `providerStatusSchema`. `provider` is `fixture`, `openai`, or `unknown`; `model` is a model name or null; `checkedAt` is UTC ISO 8601. `state` is one of `fixture`, `connected`, `configuration_error`, `authentication_error`, `model_error`, `rate_limited`, or `unavailable`. Expected connection failures are represented in this `200` status response rather than an error envelope. Unexpected server errors retain the documented `500` envelope.

Fixture/missing configuration checks require no upstream request. With OpenAI configured, the API calls the official SDK's `models.retrieve` with a 10-second timeout and no retries. Concurrent checks share a single pending request; completed responses are not cached. A 401 means the key was rejected (invalid/revoked/expired), 403/404 indicate permission/model access problems, and 429 indicates a rate limit. Safe messages never return credentials or upstream error bodies. The model endpoint requires model-read permission. A `connected` result verifies key acceptance and model metadata access only; generation permissions, billing/quota, and Structured Output support are not guaranteed. See the [official model endpoint](https://developers.openai.com/api/reference/resources/models/methods/retrieve/).

The browser checks on load, on manual **Check again**, and immediately before generation. A failed preflight prevents a new generation request. Existing saved lessons remain usable with a failed connection check. There is no automatic fallback to fixture content, and this app does not use a ChatGPT login session.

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

The official OpenAI SDK calls `responses.parse` with a Zod Structured Output format and no automatic retries. Refusals, incomplete responses, and errors do not fall back silently to fixtures. Set `QUESTION_PROVIDER=fixture` explicitly for offline operation. See the [official SDK example](https://github.com/openai/openai-node/blob/main/examples/responses/structured-outputs.ts).
