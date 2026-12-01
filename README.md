# Reading Room

A personal TOEIC Reading practice app: Angular 21, NestJS 11, shared Zod runtime schemas, and volume-backed SQLite. Original practice material, not an official ETS product.

Planned follow-up: [Next steps — ChatGPT subscription sign-in](NEXT-STEPS.md). This integration is documented for later implementation and is not yet available in the app.

Step 1 is complete: [subscription integration prerequisite review](docs/chatgpt-subscription-readiness.md), including the Docker callback design and eligibility limitations. The next implementation step is the explicit subscription provider.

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
- **OpenAI mode:** set `QUESTION_PROVIDER=openai`, a real `OPENAI_API_KEY`, and `OPENAI_MODEL` in your ignored `.env`. The example model is `gpt-4.1-mini`; choose a model available to your account that supports the Responses API and Structured Outputs. Run `docker compose up --build` again after changes. Connection checks and generation require an internet connection.

The provider banner checks the connection when you open the app and again before preparing a lesson. **Check again** refreshes it manually. Fixture mode clearly says **sample lessons**. OpenAI mode checks the API key and configured model through the model metadata endpoint, without generating content. Restricted keys need model-read permission for this check. A successful check confirms authentication/model access, not billing, quota, or Structured Output generation. These are verified by the generation request itself.

This app uses an OpenAI API key, separate from a ChatGPT login. If a key is rejected, update it in `.env`, recreate the API with `docker compose up -d api`, then check again. It never silently replaces failed OpenAI generation with fixtures. Each saved lesson records its provider; older lessons without that metadata show **Source unknown**. Once prepared, a lesson can be completed even if the OpenAI connection is lost.

The timer starts when you click **Start lesson**, with no time limit. Answers, unsure flags, and optional reasoning save in your browser during practice. Submit to save a permanent local result and review explanations, distractor notes, and exact Part 7 evidence. Blank answers require confirmation and count as incorrect. The displayed score is a raw practice score, not a scaled TOEIC estimate.

`docker compose down` stops the app and preserves lessons/results. Restart with `docker compose up`. The named `reading_data` volume holds `/data/reading.sqlite`. Deleting that volume deletes the saved server data. Browser drafts belong to the origin and browser profile you use; changing the host port creates a different browser origin, so finish an active lesson before changing it. The SQLite volume is shared across port changes.

## Privacy and architecture

Exactly two Compose services run: `web` serves the production frontend using Nginx and proxies `/api/` to `api`; the API has no published host port. Only `127.0.0.1:${WEB_PORT:-8080}` is exposed. This is a local, single-user app with no authentication.

Only the API reads the OpenAI environment variables. `.env` and runtime data are ignored by Git and excluded from Docker build contexts. Credentials are runtime environment values, never build arguments. Do not commit keys. No external fonts, analytics, or browser calls to OpenAI are used.

During generation, OpenAI receives only lesson mode, difficulty, and generation instructions, with response storage disabled. Connection checks retrieve metadata for the configured model using the server-side API key. Answers, confidence flags, and reasoning never go to OpenAI. Drafts remain in browser storage; submitted answers and reasoning are stored in the local SQLite volume. Feedback explains questions and options and does not evaluate your reasoning.

Private fixtures, answer keys, and provider code are included only in the API image. Ready responses contain metadata only. In-progress responses expose public questions and passages only. Grading is deterministic; the first accepted result and original timestamps survive retries and restarts. See [the v1 API contract](docs/api-contract.md).

## Checks

With fixture-mode Compose running, build and run the test container on its network:

```powershell
docker build -f Dockerfile.test -t reading-room-tests .
docker run --rm --network toeic-helper-wrapper_default -e BASE_URL=http://web reading-room-tests
```

If you set a different Compose project name, substitute its `<project>_default` network. This test container is temporary and is not an additional Compose service. It runs API/schema/storage tests and real Chromium browser flows, including refresh, timing, blank submission, reasoning, unsure answers, provider-error recovery, and mobile layout. To retain screenshots/traces, mount a local directory at `/app/test-results`.

For development with Node.js 24: `npm ci`, `npm run build`, and `npm test`. Browser tests use `npx playwright install chromium` followed by `npm run test:e2e` against the running Compose app. Playwright reads `WEB_PORT` from the shell or project `.env`, with the same `8080` default as Compose. `BASE_URL` overrides the whole test URL (as in the Docker command above); the internal Compose address `http://web` is independent of the host port.

Production image builds and `docker compose config --quiet` validate the deployment. OpenAI response/error handling is tested without credentials; a live OpenAI generation requires your own key and model access.

See [the verification record](docs/verification.md) for the checks completed and the local preview port used during implementation.
