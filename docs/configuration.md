# Configuration reference

The [three-command setup](../README.md#start-in-three-commands) creates an ignored `.env`, lets you edit it, and starts both containers. Docker Desktop with Linux containers and a recent Compose v2 must already be running. Preserve an existing `.env`; keep real credentials out of tracked files, screenshots, and command arguments.

## User settings

All installation settings fit in the root `.env`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `WEB_PORT` | `8080` | A free host TCP port, 1–65535. Publishes `127.0.0.1:<port>` and configures the API's exact OAuth callback/allowed origin. Internal web/API ports remain 80/3000. |
| `QUESTION_PROVIDER` | `fixture` | Initial source: `fixture`, `chatgpt`, or `openai`. A saved UI selection overrides this default. |
| `OPENAI_API_KEY` | Empty | Required only for `openai`; server-side API credential. Never required for fixtures or ChatGPT subscription sign-in. |
| `OPENAI_MODEL` | `gpt-4.1-mini` | API-key provider model; requires account access to Responses and Structured Outputs. Does not select a subscription model. |
| `CHATGPT_ENCRYPTION_KEY` | Empty; generated key | Optional separately managed vault key: base64-encoded 32 random bytes. Set only before the vault is first created and retain securely. Normal setup needs no manual key. |

Keep `WEB_PORT` as a plain number, for example `WEB_PORT=18080`. Open `http://127.0.0.1:18080`, consistently using `127.0.0.1` rather than `localhost`. The callback is `/api/v1/auth/chatgpt/callback` on this same origin. Use a browser on the Docker host. One API process owns the session volume; API replicas sharing it are unsupported.

Compose reads `.env` in the checkout, with exported shell variables taking precedence. Clear an old shell override if editing the file appears ineffective. Run commands from the same directory and with the same Compose project name so they address the same containers and volume.

After editing any setting, run:

```powershell
docker compose up -d --wait
```

Compose recreates changed services; the web dependency restarts when Compose updates the API. Apply port changes to both services so the callback and web binding agree. `docker compose restart` preserves old environment values. No rebuild is needed for `.env` edits; source changes require `--build`.

## Provider preferences and secrets

The **Lesson source** selector explicitly saves the selected provider in the server volume. Changing `QUESTION_PROVIDER` does not replace that saved choice. Choose a different source in the UI when needed. The selected subscription account/model and first-use confirmation also persist. Subscription models come from the selected account's discovered catalog; `OPENAI_MODEL` applies only to API-key generation.

For ChatGPT, select the source, complete browser sign-in, and approve plan usage. Identity-only sign-in leaves generation disabled. The API manages session renewal; **Sign-in required** means reconnect the saved account. **Usage limit reached** means manage/wait for allowance and explicitly recheck. Neither a login nor a successful metadata check adds allowance. No automatic source or billing fallback exists. Follow the [connection guide](chatgpt-connection.md) for all states and live eligibility limitations.

`OPENAI_API_KEY` is injected into the API's runtime environment. ChatGPT tokens are exchanged server-side and encrypted in the volume. The default key is `/data/chatgpt-auth/encryption.key`; the encrypted record is `/data/chatgpt-auth/sessions.enc`. A full-volume backup contains both. External `CHATGPT_ENCRYPTION_KEY` values must be backed up separately and matched exactly during restoration. Changing/removing a key for an existing vault causes a decryption failure; automatic key migration is not implemented.

The local `.env`, dependency directories, databases, logs, test outputs, `backups/`, and `*.tgz`/`*.tar.gz` archives are ignored by Git and excluded from Docker builds. Store backups outside the checkout when practical. Docker administrators can inspect container environments and volumes; use a trusted computer.

## Data and internal settings

| Setting/location | Purpose |
| --- | --- |
| Compose volume `reading_data` | Project-scoped persistent server data; actual Docker name is normally `<project>_reading_data`. |
| `DATABASE_PATH=/data/reading.sqlite` | Set in `compose.yaml`; SQLite stores lessons/results, including journal files when present. Not a normal `.env` setting. |
| `/data/chatgpt-auth/` | Encrypted sessions, key, registrations, selected source/account/model, and usage restrictions. |
| `NODE_ENV=production` | Set in the API image. |
| Browser local storage | Draft answers, reasoning, flags, and current attempt recovery; tied to browser profile and exact origin. Not included in volume backups. |

Changing `WEB_PORT` leaves server data intact but changes browser storage origin. Finish active practice before changing it. Changing the directory/project name may select a new Docker volume and make the app appear empty; return to the original project to access the original data.

## Test and development settings

| Setting | Default/usage |
| --- | --- |
| Playwright `WEB_PORT` | Shell, then project `.env`, then `8080`; determines the loopback test origin. |
| Playwright `BASE_URL` | Optional complete test URL override. Inside Docker use `http://web`; the runner proxies its loopback origin to that service. |
| Compose `-p <name>` / `COMPOSE_PROJECT_NAME` | Selects project-specific containers, network, and volume. Use a distinct project for disposable tests. |
| `compose.test.yaml` | Test-only overlay: fixture source, blank credentials, internal network, no published ports, API callback port `8080`. Always use with a separate project. |

The [isolated check recipe](operations.md#isolated-checks) supplies the matching test-runner port explicitly. It builds with internet, then runs the app/tests without runtime internet or real provider credentials. It does not change your normal `.env` or data. No OAuth endpoint overrides, credentials borrowed from another app, or additional production service are needed.
