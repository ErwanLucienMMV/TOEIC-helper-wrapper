# ChatGPT connection

The app implements the documented local ChatGPT plan-usage flow. A successful live registration and generation still depend on OpenAI admitting your account/client and granting the required capabilities. The automated tests use a local mock identity/model server with signed tokens, never your real credentials.

## Connect and generate

1. Start Docker Compose and open `http://127.0.0.1:<WEB_PORT>` in a browser on the same computer. The local installation uses `18080`; the example default is `8080`. Use `127.0.0.1` consistently, including after changing ports.
2. Select **ChatGPT subscription** under **Lesson source**. This explicit choice is saved in the API volume. `QUESTION_PROVIDER` supplies the default only until a saved selection exists.
3. Keep **Request permission to use my ChatGPT plan** enabled if you want subscription generation, then select **Continue with ChatGPT**. You can uncheck it to sign in for identity only. OpenAI handles authentication and consent in its own browser page; never paste tokens into this app or share Codex/browser credentials.
4. Review the requested permission. Identity sign-in alone does not authorize plan usage. If permission is declined or unavailable, the app keeps generation disabled and explains the state.
5. After successful plan authorization, acknowledge the first-use confirmation, choose a model from your account's discovered catalog, and prepare a lesson. The app shows **Using ChatGPT plan**, but only the generation response establishes that the request was admitted and completed.

The account picker keeps separate registrations distinct, even if they have the same email address. **Add another account** registers another account/workspace; reconnecting a saved account reuses its issued client ID. **Disconnect** removes its local tokens and attempts to revoke the renewable session remotely, while keeping the account/client mapping and installation host ID for later sign-in. If remote revocation is unavailable, the notice says so and directs you to ChatGPT settings.

Selecting **OpenAI API key** or **Sample lessons** is an explicit provider change. Failures never switch to another provider automatically. Existing lessons retain their original source independently of current settings.

## Connection and usage states

| State | Action |
| --- | --- |
| Not connected | Continue with ChatGPT |
| Signed in, plan usage disabled | Request plan permission and reconnect the saved account |
| Using ChatGPT plan | Choose an available model and prepare a lesson |
| Sign-in required | Reconnect the saved account after renewal/revocation failure |
| Usage limit reached | Manage usage; wait for or adjust the applicable limit, then explicitly Check again |
| Account ineligible | Review account/workspace/client eligibility; repeating the same login does not fix admission |
| Model/request unsupported | Choose an available compatible model; unsupported Structured Output requests are not downgraded to prompt-only JSON |
| Temporarily unavailable | Preserve the saved connection and retry later |

Plan and app-specific limits are distinct. The app neither invents a remaining-token count nor estimates a reset time. ChatGPT's [usage settings](https://chatgpt.com/settings/usage) govern applicable plan limits and whether additional ChatGPT credits may be used. The app does not change those settings or promise a plan-only cost ceiling. It never falls back to separately billed API-key requests.

A confirmed subscription usage limit is saved and stops subsequent generation, including after refresh or API restart. **Check again** explicitly clears that local pause and rechecks session/model access; it does not replenish the allowance or guarantee that the next request will succeed. Token expiry is handled separately, with automatic renewal where possible. New sign-in is required for unusable/revoked refresh credentials. Temporary network failures keep credentials intact.

Prepared lessons already contain their questions and explanations locally. A disconnected account or exhausted allowance does not prevent Start, answering, deterministic grading, or reviewing an existing result.

## Callback and deployment

The callback is `http://127.0.0.1:<WEB_PORT>/api/v1/auth/chatgpt/callback`. The browser reaches `web`; Nginx forwards this path to the API. There are still exactly two Compose services and no API host port. Compose passes `WEB_PORT` to the API so the callback and published port agree. OAuth state, nonce, PKCE verifier, browser-correlation cookie, and the exact callback URI are bound to each pending attempt. A restart during an unfinished sign-in requires starting that attempt again; completed registrations persist.

Browser connection mutations require the configured Host, same-origin Origin header, and JSON. Identity tokens are verified with JOSE against OpenAI's JWKS, issuer, client audience, expiry, nonce, and returning-account identity. Credentials are exchanged server-side. Callback query data and authorization URLs are excluded from Nginx auth-path logs. Successful callbacks redirect to a clean local URL; OAuth bearer/refresh tokens never appear in JSON responses or browser storage. A retained ID-token hint is sent only in the server's redirect to OpenAI's documented authorization endpoint.

This loopback callback assumes a browser on the Docker host. It is not a remote/public web deployment design. OpenAI's separate [self-hosted VM guidance](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms) applies when the browser is elsewhere.

## Storage and recovery

The API stores `chatgpt-auth/sessions.enc` under the database directory in `reading_data`. The record includes accounts, client mappings, active account/model, selected provider, host identity, rotated credentials, and known generation restrictions. AES-256-GCM protects the record. The directory uses Unix mode `0700`; encrypted records and the generated `encryption.key` use `0600`. Writes replace records atomically. One API process owns the volume; concurrent renewal requests within that process share one refresh operation. Multiple API replicas sharing a credential volume are not supported.

By default the encryption key is generated once beside the encrypted record. This protects against accidental exposure of an individual record, not full-volume access. For a separately managed key, set `CHATGPT_ENCRYPTION_KEY` to a base64-encoded 32-byte value **before the vault is first created** and preserve it outside Git/builds. Do not casually change or remove an existing key: the app fails closed if it cannot decrypt the vault, and does not replace a missing key for an existing encrypted record. Key rotation/migration needs a controlled backup and is not automatic.

Back up the data volume and its matching key together, or preserve the externally managed key separately. Restore the original key on a decryption error; never delete existing lesson/result data to repair sign-in. Disconnect clears local tokens but deliberately retains non-secret account/client registration metadata and the host ID.

See [configuration](configuration.md) for all environment settings and [operations](operations.md#consistent-backups) for consistent backup/restore commands. After changing `WEB_PORT`, apply it to both services with `docker compose up -d --wait`.

## Generation implementation

The selected account's model catalog is discovered through the subscription route and cached briefly. Only visible models are offered. The official SDK sends a streaming Responses request with developer instructions, `store: false`, and the same strict Zod Structured Output format used for lesson validation. Unsupported subscription parameters such as `max_output_tokens` are omitted. A 120-second deadline covers the complete inference stream, including a stream that opens and then stalls. Only a completed, non-refusal response with valid exercise structure/counts/options/evidence is saved. Interrupted streams and quota failures save no partial exercise.

Mode, difficulty, schema, and exercise instructions are the only lesson-generation inputs. Learner answers, confidence flags, and reasoning stay local. Model access checks are not allowance checks; a quota error can arrive after streaming has begun.

## Official references

- [Local/open-source plan usage](https://developers.openai.com/siwc/token-sharing-open-source)
- [Registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
- [Accounts, token refresh, and revocation](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)
- [Model discovery and streaming inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- [Errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)
- [Preview restrictions](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)

See [verification](verification.md) for what has actually been tested and [Next steps](../NEXT-STEPS.md) for any live acceptance still pending.
