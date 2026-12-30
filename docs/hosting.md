# Hosting this for paying clients

`hosting/client.sh` gives each client a separate CRM on your server: their own Twenty, worker, database, Redis, files and encryption key. Clients share Caddy and nothing else.

```bash
docker compose --profile core up -d
bash hosting/client.sh add acme crm.acme.com
bash hosting/client.sh list
bash hosting/client.sh backup acme
bash hosting/client.sh upgrade acme v2.77.0     # backs up first
bash hosting/client.sh restore acme backups/clients/acme/<date>
bash hosting/client.sh delete acme
```

After `add`, point the client's DNS at the server and **create the first account immediately**. Whoever signs up first is the administrator.

## What you may sell

This is a reading of the licences in December 2026, not legal advice. Check the current text before you sign a client.

| Part | Host it for clients? | Conditions |
| --- | --- | --- |
| Twenty | Yes | AGPL-3.0. Run it unmodified and link clients to its source. If you modify it, you must offer them your modified source. Files marked `@license Enterprise` need a paid licence. |
| Chatwoot | Yes | MIT for the `-ce` image used here. The enterprise folder is separate. |
| Mautic, WordPress | Yes | GPL. |
| n8n | **Only behind the scenes** | You may run automations for clients on your instance and charge for the work. Clients must not log in to it or build workflows, directly or through your product. Otherwise you need n8n's agreement: license@n8n.io |
| Cal.com | **No** | Closed source since April 2026. See [booking.md](booking.md). |

**Names.** Twenty's trademark policy lets you say "we host Twenty for our clients". You may not put "Twenty" in your product, company or domain name, use its logo as yours, or suggest that you are official.

## Capacity

Each client is capped at about 3.75 GB of RAM (`CRM_MEMORY` and `WORKER_MEMORY` in `hosting/clients/<name>/.env`). Twenty asks for at least 2 GB. Plan two clients on an 8 GB server and measure with `docker stats` before adding a third.

## Before the first paying client

- [ ] Backups copied to another provider every night, and one restore practised
- [ ] Uptime alerts on every client URL
- [ ] SSH by key only, firewall open on 22, 80 and 443 only
- [ ] A written agreement: price, support hours, what happens to their data when they leave
- [ ] A privacy policy, and a data processing agreement if they ask
- [ ] A plan for the day the server dies: who restores it, and how fast

## Not built

No self-service sign-up, no billing, no usage metering. You add clients by hand and invoice them yourself. That is enough for the first ten.
