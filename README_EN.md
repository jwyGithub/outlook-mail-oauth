# Relay · OAuth Redirect Workbench

[简体中文](./README.md)

A Microsoft OAuth 2.0 authorization workbench deployed on Cloudflare Workers. It uses browser PKCE and same-origin callback messaging for the authorization-code flow, with the goal of **not persisting authorization codes, tokens, or client secrets in the application**.

## Scope

- Microsoft Entra ID v2.0 authorization-code flow with PKCE S256.
- Two Azure application platform modes: `Public · SPA` and `Confidential · Web`.
- The `/callback` page delivers the result to the original workbench tab through same-origin `BroadcastChannel` messaging.
- No Cloudflare KV, database, `localStorage`, or `sessionStorage` is used for OAuth data.
- Tokens exist only in the current workbench page memory and disappear when the original page is refreshed or closed.
- This is an authorization-flow tool, not a token store, refresh service, or business API proxy.

## Requirements

- A Node.js runtime compatible with the project dependencies
- pnpm 10, pinned through the `packageManager` field
- A Cloudflare account and Wrangler deployment permission, only for deployment
- An existing Microsoft Entra ID app registration

## Quick Start

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000`. Register this exact redirect URI for the matching Azure platform type:

```text
http://localhost:3000/callback
```

## Azure App Registration

1. Open the [Azure portal](https://portal.azure.com/) and create or select an app registration.
2. Under **Authentication**, add a platform and redirect URI matching the mode selected in the workbench:

| Workbench mode       | Azure platform type     | Local redirect URI               |
| -------------------- | ----------------------- | -------------------------------- |
| `Public · SPA`       | Single-page application | `http://localhost:3000/callback` |
| `Confidential · Web` | Web                     | `http://localhost:3000/callback` |

3. Copy the **Application (client) ID** from **Overview** into the workbench.
4. Under **API permissions**, grant the delegated permissions your use case requires. The UI offers `offline_access`, `User.Read`, `Mail.ReadWrite`, and optional `Mail.Send`.
5. Only for `Confidential · Web`, create a Client Secret under **Certificates & secrets** and paste it into the workbench only when needed.

After deployment, replace the local URI with your real Worker URL, for example:

```text
https://<worker-name>.<account-subdomain>.workers.dev/callback
```

The redirect URI must match Azure registration character-for-character. The workbench locks it to `/callback` on the current origin so an authorization code cannot be sent to an arbitrary address.

## Usage

1. Select the client mode that matches the Azure platform type.
2. Enter the Application (client) ID. In Confidential mode, also enter the Client Secret.
3. Select the Microsoft Graph scopes you need. At least one scope is required.
4. Confirm that the read-only Redirect URI is registered in Azure.
5. Click **Run OAuth Job**, then complete Microsoft sign-in and consent in the new tab.
6. The callback page sends the result to the original page, which displays either the token result or an error.

The workbench writes the authorization URL to its log as a fallback. If the browser does not open the consent tab, allow popups for the site or open that URL manually.

## Authorization Flow

```text
Original workbench tab
  ├─ Generates state, code_verifier, and S256 code_challenge in memory
  ├─ Opens Microsoft authorization
  └─ Waits for a same-origin BroadcastChannel message for up to 10 minutes
                 │
Microsoft sign-in and consent
                 │
                 ▼
/callback?code=...&state=...
  └─ Validates callback parameters and sends them to the original tab
                 │
                 ▼
Public · SPA: browser calls the Microsoft token endpoint directly
Confidential · Web: Worker forwards one stateless token request
                 │
                 ▼
Tokens remain only in the current page memory
```

## Client Modes

| Item                    | `Public · SPA`                   | `Confidential · Web`                             |
| ----------------------- | -------------------------------- | ------------------------------------------------ |
| Azure platform          | Single-page application          | Web                                              |
| Client Secret           | Not needed and never sent        | Required; sent only with one exchange request    |
| Token exchange          | Browser calls Microsoft directly | Stateless Worker request to Microsoft            |
| Application persistence | None                             | None                                             |
| Intended use            | SPA / native public clients      | Authorization debugging for server-side web apps |

Do not register an SPA as a Web app and paste a secret into a browser merely to make it “more secure.” A browser cannot protect a secret. Select the mode that matches the Azure app platform.

## Privacy and Security

### What the application does not retain

The project code does not write authorization codes, Client Secrets, or tokens to KV, a database, browser persistent storage, or application logs. `state`, the PKCE verifier, the Client Secret, and tokens exist only in memory or in the request needed for a single flow.

| Data | Location | Lifetime |
| --- | --- | --- |
| `state`, PKCE verifier, scopes | Original workbench tab memory | Cleared on completion, timeout, refresh, or page close |
| Authorization code | Callback URL and `BroadcastChannel` message | Used only for the current exchange; never stored |
| Public mode tokens | Original workbench tab memory | Cleared on refresh or page close |
| Confidential mode secret | Original workbench tab memory and one Worker request | Cleared on completion, timeout, refresh, or page close |
| Confidential mode tokens | One Worker response and original workbench tab memory | Cleared on refresh or page close |

### Important limits

- The `/callback` request still passes through Cloudflare and Microsoft. No application persistence does not mean a cloud provider, browser extension, enterprise network, or endpoint security product can never record request metadata.
- This project does not replace organizational privacy review, log retention policy, secret management, or compliance controls. Review the policies of Cloudflare, Microsoft Entra ID, and your network before public deployment.
- Anyone able to inspect the current page, browser developer tools, or injected scripts may read tokens in page memory. Use only on trusted devices and trusted origins.
- In `Confidential · Web` mode, the Client Secret and authorization code pass through one Worker request. Prefer `Public · SPA` when minimizing that exposure is the priority.

### Implemented safeguards

- A 256-bit `state` is generated with `crypto.getRandomValues` and validated on callback.
- PKCE `S256` is always used; Public mode does not include a Client Secret.
- Confidential mode accepts only the current-origin `/callback` redirect URI and validates client ID, verifier, scopes, and input lengths.
- Callback responses set `Cache-Control: no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`.
- Callback errors are rendered by React as text, never injected as HTML.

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

4. Copy the Worker URL printed by Wrangler and register this path in Azure:

    ```text
    https://<your-domain>/callback
    ```

The current `wrangler.jsonc` has no KV, D1, R2, or secret bindings. Do not put a Client Secret in Worker configuration, environment variables, or the repository. Enter it temporarily in the Confidential-mode page only.

## Commands

```bash
pnpm test        # OAuth parameter and stateless-boundary tests
pnpm dev         # Local development server, default http://localhost:3000
pnpm build       # Production build and TypeScript check
pnpm preview     # Preview the built application
pnpm deploy      # Build and deploy to Cloudflare Workers
pnpm cf-typegen  # Regenerate Worker environment types
```

## Troubleshooting

### Azure reports a redirect URI mismatch

Check that the Azure platform type, protocol, host, port, path, and trailing slash exactly match the read-only value in the workbench. Do not append a query string or fragment after `/callback`.

### The page keeps waiting for a callback

The callback page and original workbench page must have the same origin: protocol, host, and port. The browser must support `BroadcastChannel`, and authorization must finish within 10 minutes.

### The popup did not open

If no consent tab appears, allow popups for this site and retry, or open the authorization URL from the workbench log manually.

### No refresh token was returned

Keep `offline_access` selected and verify that the app registration and tenant policy permit refresh tokens. Microsoft Entra ID decides whether a token is issued.

## Development and Verification

```bash
pnpm test
pnpm build
```

The tests cover callback parameter bounds, the difference between Public and Confidential token bodies, and same-origin redirect validation for Confidential exchanges.

## Project Layout

```text
src/lib/pkce.ts          PKCE and state generation
src/lib/ms-oauth.ts      Microsoft authorize URL and token exchange
src/lib/oauth-types.ts   Callback parsing and OAuth types
src/routes/index.tsx     Workbench UI and browser authorization flow
src/routes/callback.tsx  Callback page, message delivery, security headers
src/server/oauth.ts      Stateless Confidential-mode exchange endpoint
wrangler.jsonc           Cloudflare Worker configuration, without storage bindings
```
