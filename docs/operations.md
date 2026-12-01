# Operations and recovery

Use the [README](../README.md) for the three-command first launch and the [configuration reference](configuration.md) for every setting. Commands below work in PowerShell and, unless labeled otherwise, a POSIX shell. Run them from the checkout. Docker Desktop must be running with Linux containers.

## Everyday commands

| Action | Command |
| --- | --- |
| Start, or apply `.env` changes to both services | `docker compose up -d --wait` |
| Build and start after source changes | `docker compose up --build -d --wait` |
| View status | `docker compose ps` |
| View recent logs | `docker compose logs --tail 100` |
| Stop while keeping containers/data | `docker compose stop` |
| Resume stopped containers with unchanged configuration | `docker compose start` |
| Remove containers/network, preserve data | `docker compose down` |

Keep the same project name for these commands. Back up before upgrading, then `git pull --ff-only` and build/start. Docker volumes survive builds and ordinary `down`; **`down --volumes` deletes server data**. Avoid volume-pruning commands for this installation. Never post raw `.env`, vault contents, authorization URLs, or callback codes in issue reports.

Port/key/provider environment changes require `up`, not just `restart`. Start any unfinished sign-in again at the new origin after changing ports. Saved connections remain in the volume. Nginx restarts when Compose recreates its API dependency so it resolves the new API container.

## Consistent backups

A volume backup includes lessons, results, SQLite journal files, and saved connections. Browser drafts are separate; finish/submit practice first. Stop the app to avoid copying an active SQLite database or rotating credentials halfway through a write.

```powershell
docker compose stop
docker compose run --rm --no-deps --entrypoint sh api -c "umask 077 && tar --exclude=./backup.tgz --exclude=./.restore.tgz -czf /tmp/backup.tgz -C /data . && mv /tmp/backup.tgz /data/backup.tgz"
docker compose cp api:/data/backup.tgz ./reading-room-backup.tgz
docker compose start
```

Check that each command succeeds. If archiving/copying fails, keep any prior backup and resume with `docker compose start` while investigating. The helper builds an owner-only archive outside the data directory, then moves it into the volume only on success. It uses the existing API image; no separate backup service or host Node.js is needed. `docker compose cp` copies binary data safely in Windows PowerShell. Move/rename the archive securely before the next backup, which overwrites this filename. The last archive also remains in `/data/backup.tgz` until replaced; it is excluded from subsequent archives.

Protect the archive as a credential backup: it contains the default encryption key along with encrypted sessions. When using an external `CHATGPT_ENCRYPTION_KEY`, retain the matching value separately; the volume archive cannot recover it. Keep a secure copy of `.env` separately if you need to restore API keys or installation settings. Do not commit any of these files.

## Restore to a fresh volume on this computer

Keep the original volume intact. Choose a **new, unused** project name (the example is `reading-room-restored`); restoring into an existing populated volume can overwrite data. Use the same checkout/version and matching `.env`/external encryption key. Stop the original deployment first so the port is free and the same renewable credentials cannot be used concurrently by two API processes.

```powershell
docker compose stop
docker compose -p reading-room-restored create --build
docker compose -p reading-room-restored cp ./reading-room-backup.tgz api:/data/.restore.tgz
docker compose -p reading-room-restored run --rm --no-deps --user root --entrypoint tar api -xzf /data/.restore.tgz -C /data
docker compose -p reading-room-restored up -d --wait
```

Proceed only if creation, copy, and extraction succeed. The temporary root helper preserves archived ownership/modes; the normal API runs as the `node` user. Verify saved results and connection status in the browser. Use `-p reading-room-restored` for all subsequent operations on this restored installation. To return to the original, stop the restored project before starting the original. Do not run both copies with the same saved sessions. Restoring to another machine may require fresh provider registration/sign-in; this recipe is for recovery on this computer.

A vault decryption error requires the **original matching encryption key**. Do not delete the database, volume, or encrypted record to repair authentication. Expired/revoked sessions can require reconnection even after restoration. A backup does not restore allowance. See [session storage and recovery](chatgpt-connection.md#storage-and-recovery).

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Docker daemon unavailable / wrong container platform | Start Docker Desktop and select Linux containers. |
| Compose rejects `!reset` or dependency options | Update Docker Desktop/Compose v2. The test overlay requires `!reset` support. |
| Host port already allocated | Choose a free `WEB_PORT` in `.env`, then run `docker compose up -d --wait` for both services. |
| Edited setting appears unchanged | Check shell overrides; run `up` rather than `restart`. For source choice, use the saved **Lesson source** selector. |
| Empty history after moving/renaming the checkout | Check the Compose project/volume name; reconnect to the original project instead of deleting volumes. |
| OAuth or provider mutations rejected for origin/Host | Open exactly `http://127.0.0.1:<WEB_PORT>` on the Docker host. Reapply `.env` to both services; start a fresh sign-in attempt. |
| No sign-in after an API restart during OAuth | Pending attempts are in memory. Start sign-in again; completed connections persist. |
| Sign-in required | Reconnect the saved account. Automatic renewal cannot repair revoked/unusable refresh credentials. |
| Signed in but plan usage disabled | Reconnect requesting plan permission, then complete first-use confirmation. |
| Usage limit reached | Review **Manage usage**, wait for/adjust the applicable limit, then explicitly **Check again**. Re-login does not replenish allowance. |
| Account/client ineligible or no compatible model | Follow the displayed eligibility error; select an available compatible model. Unsupported Structured Outputs are not downgraded. Mock tests do not establish live eligibility. |
| API key rejected or missing | Update the ignored `.env`, apply with `up -d --wait`, select the API-key source, then **Check again**. |
| Vault fails to decrypt | Restore the matching external/generated key and archive; preserve existing server data. |
| Generation fails, times out, or is interrupted | No partial lesson is saved. Check connection/model/usage state and retry when appropriate. Prepared lessons still work. |
| Draft disappears after a port/browser change | Return to the original origin/profile. Server results persist, but browser drafts are not part of volume backups. |
| Web/API unavailable after a container update | Check `docker compose ps` and logs. Apply `docker compose up -d --wait`; if only Nginx has stale upstream resolution, `docker compose restart web`. |

## Isolated checks

Use this **separate disposable project**, even if your normal app has a real provider selected. These three commands build the two-service test app, build the test runner, and run all API/browser tests:

```powershell
docker compose -p reading-room-checks -f compose.yaml -f compose.test.yaml up --build -d --wait
docker build -f Dockerfile.test -t reading-room-tests .
docker run --rm --network reading-room-checks_default -e BASE_URL=http://web -e WEB_PORT=8080 reading-room-tests
```

The overlay removes host port bindings, blanks provider credentials, forces fixtures, and makes the runtime network internal. It has its own data volume; your normal app remains running. Image builds need internet; runtime checks use fixtures and local mock OAuth/JWKS/model servers. They neither consume real allowance nor prove real-account eligibility. The runner's private loopback proxy preserves Host/Origin checks without publishing another port. It is a temporary test container, not an additional Compose service. Tests mutate their disposable data, so never use this recipe against your personal deployment.

After inspecting results, remove **only this disposable project and its volume**:

```powershell
docker compose -p reading-room-checks -f compose.yaml -f compose.test.yaml down --volumes
```

To retain screenshots/traces, create a local `test-results` directory and add `--mount "type=bind,source=<absolute-path-to-test-results>,target=/app/test-results"` before the image name in `docker run`. Test output is ignored by Git/builds. Validate production Compose structure with `docker compose config --quiet`; avoid sharing unredacted config output because it can include secrets.

## Development without the test image

Install Node.js 24 and run `npm ci`, `npm run build`, and `npm test` from the root. Root npm workspaces build NestJS and Angular; shared runtime schemas live in `shared/src/contract.ts`. API tests are under `api/test/`, browser flows under `tests/`. Install Chromium with `npx playwright install chromium` before `npm run test:e2e`. Browser tests need a separate running fixture deployment; set `BASE_URL` to its loopback address and use its matching `WEB_PORT`. On a host, use a browser-reachable address, not the Docker-only hostname `web`.

Production serving uses built Angular and Nginx. Server code is in `api/src/`, subscription modules in `api/src/auth/`, UI in `web/src/`, and routing/CSP/logging in `web/nginx.conf`. See the [API contract](api-contract.md), [connection implementation](chatgpt-connection.md), and [verification record](verification.md).
