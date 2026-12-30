# Backups, restore and upgrades

## Back up

```bash
KEEP_DAYS=14 bash backup.sh
```

This saves every database, every file volume and `.env` to `backups/<date>/`. `.env` matters: it holds the key that decrypts stored mailbox tokens. **Copy the folder off the server.** To run it nightly:

```cron
15 2 * * *  cd /opt/open-agency-os && KEEP_DAYS=14 bash backup.sh && rclone copy backups remote:aperture-backups
```

## Restore on a fresh server

```bash
cp backups/<date>/env .env
docker compose --profile core up -d --wait postgres
gunzip -c backups/<date>/postgres.sql.gz | docker compose exec -T postgres psql -U aperture -d postgres
# for each .tar.gz, for example n8n_data:
docker run --rm -i -v aperture_n8n_data:/data alpine:3 tar xz -C /data < backups/<date>/n8n_data.tar.gz
# marketing or pages:
docker compose --profile marketing up -d --wait mariadb
gunzip -c backups/<date>/mariadb.sql.gz | docker compose exec -T mariadb sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mariadb -u root'
docker compose --profile core --profile crm up -d
```

`psql` reports that the role `aperture` already exists or cannot be dropped. That is expected. Practise a restore before you need one.

## Upgrade

Versions are pinned at the bottom of `.env`. Back up, change **one**, then run `up -d` again and check that app.

## Moving from a version of this repo before January 2027

Three changes need care if you already have data. Run the old version's `docker compose exec postgres pg_dumpall -U aperture > old.sql` **before** you pull.

- **Postgres image.** It moved from `postgres:16-alpine` to `pgvector/pgvector:pg16`, because Chatwoot cannot migrate without pgvector. The old volume has different file ownership and sorting, so do not reuse it: remove `aperture_postgres_data`, start Postgres, then load `old.sql`.
- **Mautic volumes.** `mautic_data` was split into `mautic_config`, `mautic_logs` and `mautic_media`. Copy `config/` and `docroot/media/` across. Its database name is unchanged.
- **Webhooks.** Every playbook now needs `?token=WEBHOOK_TOKEN` on its URL.

Keep `TWENTY_APP_SECRET` the same, or connected mailboxes stop working.
