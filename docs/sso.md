# Single sign-on with Authelia

Authelia adds one login screen in front of every Aperture service. Instead of managing five separate logins (Twenty, Chatwoot, Mautic, Cal.com, n8n), your team authenticates once and the session is shared across all subdomains.

## How it works

Caddy uses `forward_auth` to check every request against Authelia before forwarding it upstream. If the browser has a valid Authelia session cookie, the request goes through. If not, the browser is redirected to `auth.{DOMAIN}` to log in.

Staff screens need a login. These stay public because customers or other services use them: n8n production webhooks (protected by `WEBHOOK_TOKEN`), booking pages, the website, Mautic tracking and unsubscribe links, and Chatwoot's widget and channel callbacks. Each app also keeps its own login.

## Prerequisites

- Core layer is running and DNS is configured
- `auth.{DOMAIN}` resolves to your server
- `dash.{DOMAIN}` resolves to your server (for the control panel)

## 1. Set the SSO secrets

`bash setup.sh` already generated three Authelia secrets in `.env`:

```
AUTHELIA_JWT_SECRET=...
AUTHELIA_SESSION_SECRET=...
AUTHELIA_STORAGE_ENCRYPTION_KEY=...
```

These are set. No action needed.

## 2. Create your login

There is no default account.

```bash
bash ops/sso-user.sh admin you@example.com
```

To add more users, copy the block in `authelia/users_database.yml` with a new name and hash.

## 3. Switch the proxy config

In `.env`:

```
CADDYFILE=Caddyfile.sso
```

## 4. Start the SSO profile

```bash
docker compose --profile core --profile sso up -d
```

Check that Authelia is running:

```bash
docker compose ps authelia
# Should show: Up
```

## 5. Test

Open `https://crm.{DOMAIN}` in a browser. You should be redirected to `https://auth.{DOMAIN}` for login. After logging in with `admin` / your password, you are redirected back to Twenty.

The session persists for 8 hours (configurable in `authelia/configuration.yml` under `session.expiration`).

## Troubleshooting

**Redirect loop:** Authelia is not reachable from Caddy. Check `docker compose logs authelia`.

**Cookie domain mismatch:** `DOMAIN` in `.env` must be your root domain (e.g. `myagency.com`, not `www.myagency.com`).

**Webhook returns 401:** n8n webhook paths should bypass SSO. Verify `Caddyfile.sso` has the `@public` path matcher in the `glue.{DOMAIN}` block.

## Going further

- **2FA:** Set `default_policy: two_factor` in `authelia/configuration.yml`
- **Email notifications:** Replace `notifier.filesystem` with `notifier.smtp` to send password-reset emails
- **More users:** Add entries under `users:` in `authelia/users_database.yml`
