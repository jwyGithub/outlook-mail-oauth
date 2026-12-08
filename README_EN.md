# Relay · OAuth Redirect Workbench & Mail API

[简体中文](./README.md)

A Microsoft OAuth 2.0 authorization workbench plus a mail openapi service, deployed on Cloudflare Workers. The authorization flow uses browser PKCE for the authorization-code exchange; the service also exposes a set of mail / token proxy endpoints for other services to call.

## Scope

- Microsoft Entra ID v2.0 authorization-code flow with PKCE S256, SPA (public client) mode only.
- The `/callback` page stores the callback result in a localStorage callback store keyed by `state`; the workbench polls every 200ms and takes the result (pop semantics — taken once, never cross-delivered). The callback tab closes itself after success.
- After authorization, the browser exchanges the code directly against the Microsoft token endpoint; no client secret is involved.
- 8 openapi endpoints (`/check_token`, `/refresh_token`, `/refresh_batch`, `/get_mails`, etc.) are provided for other services; Microsoft responses are passed through verbatim.
- The service stores no credentials; for openapi calls the `client_id` must be supplied explicitly by the caller.
- Workbench tokens exist only in the current page memory and disappear on refresh or close.

## Requirements

- A Node.js runtime compatible with the project dependencies
- pnpm 10, pinned through the `packageManager` field
- A Cloudflare account and Wrangler deployment permission, only for deployment
- An existing Microsoft Entra ID app registration (**Single-page application** platform type)

## Quick Start

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5000`. Register this exact redirect URI (SPA platform) in Azure:

```text
http://localhost:5000/callback
```

## Azure App Registration

1. Open the [Azure portal](https://portal.azure.com/) and create or select an app registration.
2. Under **Authentication**, add a **Single-page application** platform with the redirect URI:

   ```text
   http://localhost:5000/callback
   ```

3. Copy the **Application (client) ID** from **Overview** into the workbench.
4. Under **API permissions**, grant the delegated permissions your use case requires. The UI offers `offline_access`, `User.Read`, `Mail.ReadWrite`, and optional `Mail.Send`.

After deployment, replace the local URI with your real Worker URL, for example:

```text
https://<worker-name>.<account-subdomain>.workers.dev/callback
```

The redirect URI must match the Azure registration character-for-character. The workbench locks it to `/callback` on the current origin so an authorization code cannot be sent to an arbitrary address.

## Workbench Usage

1. Enter the Application (client) ID.
2. Select the Microsoft Graph scopes you need. At least one scope is required.
3. Confirm that the read-only Redirect URI is registered in Azure (SPA platform).
4. Click **Run OAuth Job**, then complete Microsoft sign-in and consent in the new tab.
5. The callback tab closes itself on success; the workbench then shows the token result or an error.

The workbench writes the authorization URL to its log as a fallback. If the browser does not open the consent tab, allow popups for the site or open that URL manually.

## Authorization Flow

```text
Original workbench tab
  ├─ Generates state, code_verifier, and S256 code_challenge in memory
  ├─ Opens Microsoft authorization
  └─ Polls the localStorage callback store every 200ms, keyed by state (up to 10 minutes)
                 │
Microsoft sign-in and consent
                 │
                 ▼
/callback?code=...&state=...
  ├─ Validates callback parameters (state accepts 16-64 hex chars)
  ├─ Stores the result keyed by state (write-once)
  └─ Closes the tab automatically after 300ms
                 │
                 ▼
Browser exchanges the code directly at the Microsoft token endpoint (SPA, no secret)
                 │
                 ▼
Tokens remain only in the current page memory
```

## openapi Endpoints

All endpoints below are POST + JSON body (except `/callback`) and are meant to be called by other services; Microsoft responses are passed through verbatim. Full request/response details: [API.md](./API.md) (human-readable) and [openapi.yaml](./openapi.yaml) (OpenAPI 3.1 spec).

| Endpoint | Purpose |
| --- | --- |
| `POST /check_token` | Validate an access_token (GET /v1.0/me); response includes the stable `sub` account identifier |
| `POST /refresh_token` | Refresh an access_token; `client_id` required, response includes the rotated new refresh_token |
| `POST /refresh_batch` | Batch refresh (≤50 items, concurrency 1-10), per-item success/failure; `invalid_grant` means a dead account |
| `POST /get_mails` | List messages; supports `unread_only`, `folder` (inbox/junkemail/...), `top` |
| `POST /get_mail_detail` | Full single-message content (HTML body) or metadata only |
| `POST /send_mail` | Send mail (requires Mail.Send) |
| `POST /mark_read` | Mark read/unread |
| `POST /delete_mail` | Delete a message (soft delete) |

### Origin requirement for SPA apps

Microsoft requires SPA client-type token redemptions to carry a CORS `Origin` header
matching a registered redirect origin (error `AADSTS90023`). `/refresh_token`
forwards the caller's Origin automatically (request header first, body `origin` field as fallback).

### Typical call sequences

```text
Verification-code retrieval loop:
refresh_token → get_mails(unread_only) → get_mail_detail(extract code)
  → mark_read → delete_mail (optional)

Account-pool maintenance:
refresh_batch (≤50 per call) → persist the new refresh_token for ok=true
  → remove accounts with error=invalid_grant
```

## Privacy and Security

### What the application does not retain

- Workbench: `state`, the PKCE verifier, and tokens exist only in page memory; callback
  results transit through localStorage and are deleted on pickup (`takeCallbackResult` is
  pop semantics); stale entries are pruned after 30 minutes.
- openapi: the server is stateless and stores no credentials; Microsoft responses are
  forwarded as-is with no secondary storage.
- Callback and openapi responses set `Cache-Control: no-store` and related security headers.

### Important limits

- The `/callback` request still passes through Cloudflare and Microsoft. No application persistence does not mean a cloud provider, browser extension, enterprise network, or endpoint security product can never record request metadata.
- Anyone able to inspect the current page, browser developer tools, or injected scripts may read tokens in page memory. Use only on trusted devices and trusted origins.
- The openapi endpoints have no authentication: do not expose a deployed instance publicly. Restrict access via Cloudflare Access / WAF or keep it on a trusted network.

## Deploy to Cloudflare Workers

1. Authenticate Wrangler:

    ```bash
    pnpm exec wrangler login
    ```

2. Change the Worker `name` in [wrangler.jsonc](./wrangler.jsonc) if needed.
3. Deploy:

    ```bash
    pnpm deploy
    ```

4. Copy the Worker URL printed by Wrangler and register this path in Azure as an SPA redirect URI:

    ```text
    https://<your-domain>/callback
    ```

The current `wrangler.jsonc` has no KV, D1, R2, or secret bindings.

## Commands

```bash
pnpm test        # OAuth parameter tests
pnpm dev         # Local development server, port 5000
pnpm build       # Production build and TypeScript check
pnpm preview     # Preview the built application
pnpm deploy      # Build and deploy to Cloudflare Workers
pnpm cf-typegen  # Regenerate Worker environment types
```

## Troubleshooting

### Azure reports a redirect URI mismatch

Check that the Azure platform type is **Single-page application** and that protocol, host, port, path, and trailing slash exactly match the read-only value in the workbench. Do not append a query string or fragment after `/callback`.

### AADSTS90023 / Origin required

SPA apps must carry an Origin when refreshing tokens. Browsers do this automatically; when calling `/refresh_token` from a script, send an `Origin` header or an `origin` field in the body.

### The page keeps waiting for a callback

The callback page and the workbench must share the same origin. The callback page closes itself after storing the result; if the browser blocks `window.close()` (tab not opened by script), close it manually — result pickup is unaffected.

### The popup did not open

Allow popups for this site and retry, or open the authorization URL from the workbench log manually.

### No refresh token was returned

Keep `offline_access` selected and verify that the app registration and tenant policy permit refresh tokens.

### /refresh_token returns invalid_grant

The refresh_token has been invalidated (rotated, expired, or issued to a different app). It cannot be recovered; treat it as a dead account.

## Development and Verification

```bash
pnpm test
pnpm build
```

Tests cover callback parameter bounds and token request body construction.

## Project Layout

```text
src/lib/pkce.ts             PKCE and state generation
src/lib/ms-oauth.ts         Microsoft authorize URL and token exchange (SPA)
src/lib/oauth-types.ts      Callback parsing and OAuth types
src/lib/callback-store.ts   localStorage callback store (store/pop/prune)
src/routes/index.tsx        Workbench UI and browser authorization flow
src/routes/callback.tsx     Callback page: store write, auto close, security headers
src/routes/__root.tsx       Root middleware mounting the openapi routes
src/server/graph.ts         Microsoft Graph / token endpoint wrappers (8 endpoints)
openapi.yaml                OpenAPI 3.1 specification
API.md                      API documentation (human-readable)
wrangler.jsonc              Cloudflare Worker configuration, without storage bindings
```
