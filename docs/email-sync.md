# Email sync in Twenty

Emails appear on people, companies and deals automatically once a mailbox is connected. The `twenty-worker` container does the syncing, so check it first if nothing arrives:

```bash
docker compose ps twenty-worker
docker compose logs --tail 50 twenty-worker
```

## Option 1: IMAP and an app password

Nothing to set in `.env`. Works with Gmail and most other providers.

1. Gmail only: turn on 2-Step Verification, then create an app password in your Google Account.
2. In Twenty, open **Settings → Accounts** and add an account over IMAP/SMTP.
3. For Gmail use `imap.gmail.com` port `993` and `smtp.gmail.com` port `465`, with the app password.

Some Google Workspace admins disable app passwords. Use option 2 there.

## Option 2: "Connect with Google"

Adds Google Calendar too.

1. In Google Cloud Console create a project and enable the **Gmail API**, **Google Calendar API** and **People API**.
2. Create an OAuth client of type **Web application** with these redirect URIs:
   - `https://crm.YOURDOMAIN/auth/google/redirect`
   - `https://crm.YOURDOMAIN/auth/google-apis/get-access-token`
3. In `.env` set `TWENTY_GMAIL_ENABLED=true`, `TWENTY_GOOGLE_CLIENT_ID` and `TWENTY_GOOGLE_CLIENT_SECRET`.
4. `docker compose --profile core --profile crm up -d`

Reading Gmail is a restricted scope. For your own Workspace, set the consent screen to **Internal**. Offering it to clients outside your Workspace means going through Google's app verification, so start hosted clients on option 1.
