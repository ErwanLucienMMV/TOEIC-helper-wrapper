# Reading Room

A personal TOEIC Reading practice app: Angular 21, NestJS 11, shared Zod schemas, and SQLite. Original practice material, not an official ETS product.

## Start in three commands

Install and start Docker Desktop with Linux containers and a recent Docker Compose v2. From this checkout in PowerShell:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
docker compose up --build -d --wait
```

In the editor, choose a free `WEB_PORT` (default `8080`) and save. Open **http://127.0.0.1:<WEB_PORT>**. This machine uses **http://127.0.0.1:18080**. An existing `.env` is preserved. No host Node.js installation is needed; image downloads/builds need internet on the first launch.

On macOS/Linux, the equivalent three commands are:

```sh
test -f .env || cp .env.example .env
vi .env
docker compose up --build -d --wait
```

Choose your lesson source:

| Source | Configuration |
| --- | --- |
| Offline samples | Leave `QUESTION_PROVIDER=fixture`; no credentials or runtime internet needed. Content is a small, repeatable set. |
| ChatGPT subscription | Set `QUESTION_PROVIDER=chatgpt`, or choose it under **Lesson source**. Click **Continue with ChatGPT**, approve plan usage, confirm first use, and select a discovered model. No API key or manual encryption-key setup is needed. |
| OpenAI API key | Set `QUESTION_PROVIDER=openai`, `OPENAI_API_KEY`, and `OPENAI_MODEL` in `.env`. This uses API billing. |

The app remembers explicit **Lesson source** choices; they override the initial environment default. The connection banner checks on load and before preparing a lesson. Expired sessions renew automatically where possible; unusable sessions request sign-in. Usage limits pause generation. Connection checks cannot guarantee allowance for the next request, and failures never silently switch sources.

ChatGPT sign-in is implemented and tested against a local mock service. **Live account/client eligibility and successful subscription generation still require your sign-in, consent, and a real lesson.** See the [connection guide](docs/chatgpt-connection.md).

## Practice

Choose mode and difficulty, then prepare a lesson. All content is saved before **Ready**. **Start lesson** starts an untimed stopwatch. Answers, unsure flags, and optional reasoning save in your browser. Submit to save a permanent local result with explanations, distractor notes, and exact Part 7 evidence. Blank answers require confirmation and count as incorrect. The raw score is not a scaled TOEIC estimate.

Prepared lessons remain usable after the provider disconnects or reaches a usage limit. Browser drafts belong to the current browser profile and origin; finish an active lesson before changing ports. Submitted results remain in the Docker data volume across restarts and port changes.

## Configuration and maintenance

After changing `.env`, apply it to **both** services:

```powershell
docker compose up -d --wait
```

This updates the API's OAuth callback as well as the published web port. Shell variables override `.env`. A container restart alone does not reread configuration. After source updates, use `docker compose up --build -d --wait`.

`docker compose down` stops the app and preserves server data. **Do not add `--volumes` to your normal deployment:** that deletes saved lessons, results, and connections. Back up before upgrades; see [operations and recovery](docs/operations.md).

| Document | Contents |
| --- | --- |
| [Configuration reference](docs/configuration.md) | Every setting, defaults, precedence, ports, credentials, and test configuration |
| [Operations and recovery](docs/operations.md) | Start/stop/update, backups and restoration, troubleshooting, isolated checks, and development |
| [ChatGPT connection](docs/chatgpt-connection.md) | Sign-in, consent, accounts/models, renewal, usage limits, storage, and security |
| [API contract](docs/api-contract.md) | Routes, runtime schemas, state transitions, and error responses |
| [Verification record](docs/verification.md) | Completed checks and live acceptance still pending |
| [Next steps](NEXT-STEPS.md) | Completed implementation plan and remaining real-account acceptance |
| [Prerequisite review](docs/chatgpt-subscription-readiness.md) | Historical review that informed the subscription implementation |

## Privacy and architecture

Exactly two Compose services run: Nginx `web` serves Angular and proxies `/api/` to `api`; the API has no published host port. Only `127.0.0.1:${WEB_PORT:-8080}` is exposed. There is no app-access password: this is a local, single-user deployment. Provider sign-in authorizes generation, not access to the local app. Use a browser on the same computer and the documented loopback address.

Only the API reads credentials. `.env`, runtime data, and backup archives are excluded from Git and Docker build contexts. Subscription tokens use an encrypted server-side vault with owner-only permissions. The default generated key lives beside it; a full-volume copy includes that key. The [connection guide](docs/chatgpt-connection.md#storage-and-recovery) explains external keys and recovery. No credentials enter frontend assets or build arguments. No external fonts or analytics are used.

OpenAI receives only mode, difficulty, exercise schema, and generation instructions, with response storage disabled. Connection checks retrieve model metadata. Learner answers, confidence flags, and reasoning remain local. Drafts use browser storage; submitted results use SQLite. Feedback explains questions and does not evaluate learner reasoning.

Private fixtures, answer keys, and provider code are included only in the API image. Ready responses contain metadata; in-progress responses expose public questions and passages. Grading is deterministic: the first accepted result and original timestamps survive retries and restarts. See the [API contract](docs/api-contract.md).
