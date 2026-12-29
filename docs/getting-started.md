# Getting started

Aperture is a compose project. You bring a Linux VPS, a domain, and patience. You do not bring a HighLevel export on day one.

## Sizing

| Profile | What runs | RAM |
| --- | --- | --- |
| `core` | Caddy, Postgres 16, Redis, n8n | 8 GB comfortable |
| `core` + `crm` | plus Twenty | 16 GB |
| `core` + `inbox` | plus Chatwoot web + worker | 16 GB |
| `marketing` | MariaDB + Mautic | add 4 GB |
| `pages` | WordPress on the same MariaDB | add 1–2 GB |
| `booking` | Cal.com | add 2 GB |

Do not enable every profile on a laptop. Start with `core`, prove webhooks, then add CRM.

## DNS

Point these A records at your VPS IP before Caddy can issue TLS certificates:

| Subdomain | Routes to |
| --- | --- |
| `glue.example.com` | n8n (workflow automation) |
| `crm.example.com` | Twenty (CRM) |
| `inbox.example.com` | Chatwoot (conversations) |
| `book.example.com` | Cal.com (booking) |
| `go.example.com` | Mautic (marketing) |
| `pages.example.com` | WordPress (sites) |

Replace `example.com` with your actual domain. These match the `Caddyfile` defaults. Edit `Caddyfile` to customise subdomains.

## First boot

```bash
git clone https://github.com/SahibYar/open-agency-os.git
cd open-agency-os
bash setup.sh myagency.com ops@myagency.com
```

The script writes `.env` with every secret and URL. Set `DEFAULT_COUNTRY_CODE` there if your leads are not in the US.

If you prefer manual setup, copy and fill `.env.example` by hand. Set at minimum:

- `DOMAIN` and `CADDY_EMAIL`
- `POSTGRES_PASSWORD`
- `TWENTY_APP_SECRET` if you will start CRM (32+ random bytes)
- `CHATWOOT_SECRET` if you will start inbox
- `WEBHOOK_TOKEN` (any long random string)
- `CALCOM_NEXTAUTH_SECRET` and `CALCOM_ENCRYPTION_KEY` if you will start booking
- `MYSQL_ROOT_PASSWORD`, `MAUTIC_DB_PASSWORD`, and `WORDPRESS_DB_PASSWORD` if you will start marketing or pages

> **WordPress note.** WordPress and Mautic share one MariaDB instance but each gets its own database and DB user. `WORDPRESS_DB_PASSWORD` controls the `wordpress` user; `MAUTIC_DB_PASSWORD` controls the `mautic` user. These must both be set before you start the `pages` or `marketing` profiles.

```bash
docker compose --profile core up -d
docker compose ps
```

Open n8n. Create the owner user. Import `n8n/workflows/01-form-to-crm.json` only after Twenty credentials exist. Until then the file is a map, not a finished credentialed workflow.

## Order of layers

1. Core. Confirm n8n can receive a webhook from the public internet.
2. CRM. Create one person by hand. Create an API key or GraphQL token for n8n.
3. One playbook. Form to CRM. See `docs/playbooks.md`.
4. Inbox or booking. Not both on the same afternoon.
5. Marketing last. Mautic wants its own mail transport (SES, Postmark, Mailgun). Do not send from the VPS IP.

## Backups and upgrades

`bash backup.sh`, then copy the result off the server. Versions are pinned in `.env`. See [upgrading.md](upgrading.md).

## Email in the CRM

Connect a mailbox in Twenty: [email-sync.md](email-sync.md).
