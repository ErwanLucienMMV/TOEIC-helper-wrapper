# Reading Room

A personal TOEIC Reading practice app: Angular 21, NestJS 11, shared Zod runtime schemas, and volume-backed SQLite. Original practice material, not an official ETS product.

ChatGPT subscription sign-in is implemented alongside API-key and offline sample modes. See [connection setup](docs/chatgpt-connection.md), [implementation progress](NEXT-STEPS.md), and the [prerequisite review](docs/chatgpt-subscription-readiness.md). Live account/client eligibility and successful subscription generation still require your sign-in and consent.

## Launch

Install and start Docker Desktop with Linux containers. No host Node.js installation is needed.

```powershell
Copy-Item .env.example .env
```

Set `WEB_PORT` in `.env` to a free port, then start the app:

```powershell
docker compose up --build
```

Open `http://127.0.0.1:<WEB_PORT>` (`8080` by default). On macOS/Linux, use `cp .env.example .env` for the first command. Defaults work without a `.env` too.

Choose any free host port by setting `WEB_PORT` in `.env`, for example `WEB_PORT=18080` gives **http://127.0.0.1:18080**. You can also set `WEB_PORT` in your shell; shell values override `.env`. After changing the port, run `docker compose up -d web` to apply it; no image rebuild or Compose override file is needed. The container ports stay internal and unchanged, and the browser continues using same-origin `/api/` requests.

- **Fixture mode:** keep `QUESTION_PROVIDER=fixture`. All six mode/difficulty combinations work without credentials or runtime internet access after building. Fixtures are a small, repeatable practice set; new lessons reuse their content.
- **ChatGPT subscription:** choose **ChatGPT subscription** under **Lesson source**, then **Continue with ChatGPT**. Review the separate permission to use your plan. Account/client eligibility and available models depend on OpenAI; a monthly subscription alone does not guarantee admission. Choose a discovered model, acknowledge the first-use confirmation, and prepare a lesson. No API key is required. See [the full connection guide](docs/chatgpt-connection.md).
- **OpenAI mode:** set `QUESTION_PROVIDER=openai`, a real `OPENAI_API_KEY`, and `OPENAI_MODEL` in your ignored `.env`. The example model is `gpt-4.1-mini`; choose a model available to your account that supports the Responses API and Structured Outputs. Run `docker compose up --build` again after changes. Connection checks and generation require an internet connection.

`QUESTION_PROVIDER=fixture|openai|chatgpt` sets the initial provider. The **Lesson source** selector explicitly changes it and remembers your choice in the API volume; that saved choice takes precedence over the environment default. Select **Sample lessons** for offline practice. There is no automatic switch between providers or billing paths.

The provider banner checks on load and before preparing a lesson. **Check again** refreshes it manually. API-key mode checks key/model metadata access, not billing or remaining allowance. Subscription mode verifies the saved session, plan permission, and account-specific model catalog; it likewise cannot promise enough allowance for the next lesson. Actual generation validates the completed exercise before saving it.

In API-key mode, update a rejected key in `.env`, recreate the API with `docker compose up -d api`, and check again. In subscription mode, access tokens renew automatically; unusable or revoked sessions show **Sign-in required**. A confirmed usage limit pauses generation across refreshes and API restarts. Review **Manage usage**, then explicitly **Check again** after a reset or limit change. Re-login does not replenish allowance, and the app never silently substitutes fixtures or API-key billing. Each lesson records its source; older lessons without metadata show **Source unknown**. Prepared lessons remain usable offline or after disconnect.

The timer starts when you click **Start lesson**, with no time limit. Answers, unsure flags, and optional reasoning save in your browser during practice. Submit to save a permanent local result and review explanations, distractor notes, and exact Part 7 evidence. Blank answers require confirmation and count as incorrect. The displayed score is a raw practice score, not a scaled TOEIC estimate.

`docker compose down` stops the app and preserves lessons/results. Restart with `docker compose up`. The named `reading_data` volume holds `/data/reading.sqlite`. Deleting that volume deletes the saved server data. Browser drafts belong to the origin and browser profile you use; changing the host port creates a different browser origin, so finish an active lesson before changing it. The SQLite volume is shared across port changes.

## Privacy and architecture

Exactly two Compose services run: `web` serves the production frontend using Nginx and proxies `/api/` to `api`; the API has no published host port. Only `127.0.0.1:${WEB_PORT:-8080}` is exposed. This is a local, single-user app with no authentication.

Only the API reads OpenAI credentials. `.env` and runtime data are ignored by Git and excluded from build contexts. Subscription tokens are encrypted in the local volume with owner-only permissions; an owner-only key is generated there unless `CHATGPT_ENCRYPTION_KEY` supplies an external key before first startup. A complete volume backup includes the default key, so encryption does not protect against someone who can read the entire volume. See [storage and recovery](docs/chatgpt-connection.md#storage-and-recovery). No credentials go into build arguments or frontend assets. No external fonts or analytics are used; the browser visits OpenAI only for the user-approved sign-in flow, while model requests stay in the API.

During generation, OpenAI receives mode, difficulty, exercise schema, and generation instructions, with response storage disabled. Connection checks retrieve model metadata using the selected server-side credential. Answers, confidence flags, and reasoning never go to OpenAI. Drafts remain in browser storage; submitted answers and reasoning are stored in SQLite. Feedback explains questions and options and does not evaluate your reasoning.

Private fixtures, answer keys, and provider code are included only in the API image. Ready responses contain metadata only. In-progress responses expose public questions and passages only. Grading is deterministic; the first accepted result and original timestamps survive retries and restarts. See [the v1 API contract](docs/api-contract.md).

## Checks

With fixture-mode Compose running, build and run the test container on its network:

```powershell
docker build -f Dockerfile.test -t reading-room-tests .
docker run --rm --network toeic-helper-wrapper_default -e BASE_URL=http://web -e WEB_PORT=8080 reading-room-tests
```

Use the app's configured `WEB_PORT` in that command (for example `18080`). The test runner forwards its internal loopback port to `web`, so origin checks remain active without publishing another host port. Use a disposable fixture deployment when the main app has a different provider selected. For a different Compose project name, substitute `<project>_default`. The temporary test container is not an additional Compose service. Tests cover lessons, drafts/timers, grading, OAuth/JWKS, encrypted sessions, rotation, quotas, and real Chromium redirects through a local mock identity server. They do not consume a real subscription or prove live account eligibility. Mount a local directory at `/app/test-results` to retain screenshots/traces.

For development with Node.js 24: `npm ci`, `npm run build`, and `npm test`. Browser tests use `npx playwright install chromium` followed by `npm run test:e2e` against the running Compose app. Playwright reads `WEB_PORT` from the shell or project `.env`, with the same `8080` default as Compose. `BASE_URL` overrides the whole test URL (as in the Docker command above); the internal Compose address `http://web` is independent of the host port.

Production image builds and `docker compose config --quiet` validate the deployment. OpenAI response/error handling is tested without credentials; a live OpenAI generation requires your own key and model access.

See [the verification record](docs/verification.md) for the checks completed and the local preview port used during implementation.
