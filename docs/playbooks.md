# Playbooks

A playbook is an n8n workflow plus the data contract. JSON under `n8n/workflows/` is importable and **inactive**. n8n strips credentials on export; these files use `$env` instead of stored credentials. Set the variables in `.env.example` before you activate a workflow.

**Every webhook needs the token.** Add `?token=WEBHOOK_TOKEN` to the URL, or send an `x-aperture-token` header. Without it nothing runs. Otherwise anyone who found the URL could send SMS on your Twilio account.

**Phone numbers** without a country code get `DEFAULT_COUNTRY_CODE` (`1` US, `92` Pakistan, `971` UAE).

**Mautic and Chatwoot steps are skipped** when `MAUTIC_BASIC` or `CHATWOOT_TOKEN` is empty. Any other failure turns the n8n execution red.

| # | File | Webhook | What it does |
| --- | --- | --- | --- |
| 1 | `01-form-to-crm` | `aperture-lead` | Finds the person in Twenty by email or creates them, then Mautic and Chatwoot |
| 2 | `02-speed-to-lead` | `aperture-sms` | Sends one SMS: `{ "to", "body" }` |
| 3 | `03-booking` | `aperture-booking` | Creates a deal at the Meeting stage. Rescheduling replaces it, cancelling removes it |
| 4 | `04-inbox-context` | `aperture-reply` | Adds a private note in Chatwoot: `{ "conversationId", "body" }` |
| 5 | `05-missed-call-text-back` | `aperture-missed-call` | Texts a caller you missed |
| 6 | `06-lead-follow-up-sequence` | `aperture-lead-followup` | SMS now, SMS after `FOLLOW_UP_MINUTES`, plus CRM and nurture segment |
| 7 | `07-appointment-reminder` | `aperture-reminder` | SMS `REMINDER_HOURS` before, only if the deal from playbook 3 still exists |
| 8 | `08-review-request` | `aperture-booking-done` | After `REVIEW_DELAY_HOURS`, asks for a Google review and tags the contact |
| 9 | `09-chatwoot-crm-sync` | `aperture-chatwoot-sync` | Links new inbox conversations to the right person in Twenty |

Lead body for 1 and 6:

```json
{ "email": "ada@example.com", "name": "Ada Lovelace", "phone": "+923001234567", "source": "site:home" }
```

## Where to paste the URLs

`https://glue.DOMAIN/webhook/<name>?token=WEBHOOK_TOKEN`

- **Twilio (5):** your number → Voice → Call status changes
- **Bookings (3, 7, 8):** see [booking.md](booking.md). Turn on 3 whenever you use 7
- **Chatwoot (9):** Settings → Integrations → Webhooks → Conversation Created

Keep the token out of browser code. A public website form should post to your own server or WordPress, which then calls the webhook.

## Import

1. Fill the tokens in `.env` (`TWENTY_TOKEN` comes from Twenty → Settings → APIs), then `docker compose --profile core up -d`
2. n8n → **Import from file**, one file at a time
3. Test it, then publish it

## Test

```bash
N8N_BIN=$(which n8n) node tests/workflows.test.mjs
```

This runs all nine in a real n8n against fake Twenty, Chatwoot, Mautic and Twilio servers. Run it before you send a pull request.

## Known limits

- No quiet hours: an SMS goes out at 3 a.m. if a lead arrives at 3 a.m. Check the SMS consent rules for your country
- The follow-up in 6 is sent even if the lead has already replied
- 9 matches phone-only contacts on the last nine digits
- Twenty finds people by their primary email only
