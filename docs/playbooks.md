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

## The playbooks in detail

Settings are in `.env`. Every playbook needs `WEBHOOK_TOKEN`. "CRM" means `TWENTY_URL` and `TWENTY_TOKEN`. "SMS" means `TWILIO_ACCOUNT_SID`, `TWILIO_BASIC` and `TWILIO_FROM`.

### 1. Form to CRM

**File.** `n8n/workflows/01-form-to-crm.json`

**Trigger.** `POST /webhook/aperture-lead`

**What the graph does.**
1. Checks the token, rejects a missing or invalid `email`, converts the phone to E.164, and splits `name` into first and last name (or uses `firstName` and `lastName`)
2. `GET $env.TWENTY_URL/rest/people` looks for the person by email
3. Not found: `POST $env.TWENTY_URL/rest/people` creates them. Found: the existing record is left as it is
4. `POST $env.MAUTIC_URL/api/contacts/new`, if Mautic is set up
5. `POST $env.CHATWOOT_URL/api/v1/accounts/.../contacts`, if Chatwoot is set up. "Already exists" counts as success

**Settings.** CRM. Optional: `MAUTIC_BASIC`, `CHATWOOT_TOKEN`, `CHATWOOT_ACCOUNT_ID`.

**Not yet:** updating an existing person with new details, storing `source` in Twenty, Mautic segment enrolment (playbook 6 does that).

### 2. Speed to lead

**File.** `n8n/workflows/02-speed-to-lead.json`

**Trigger.** `POST /webhook/aperture-sms`

```json
{ "to": "+923001234567", "body": "Thanks for your message!" }
```

**What the graph does.** Checks the token, the number and that the text is not empty, then sends one SMS. Useful as a building block for other systems.

**Settings.** SMS.

**Not yet:** quiet hours, write-back to the CRM.

### 3. Booking to pipeline

**File.** `n8n/workflows/03-booking.json`

**Trigger.** `POST /webhook/aperture-booking`, sent by your scheduler for created, rescheduled and cancelled bookings. See [booking.md](booking.md).

**What the graph does.**
1. Reads the attendee, title, start time and booking `uid`
2. **Created:** finds or creates the person, then creates a deal at the `MEETING` stage with the person as contact. The deal name ends in `[uid]`; leave that part alone, because playbooks 3 and 7 search for it
3. **Rescheduled:** deletes the deal of the old booking and creates one for the new time
4. **Cancelled:** deletes the deal

**Settings.** CRM.

**Not yet:** Mautic enrolment, marking a cancelled deal as lost instead of deleting it.

### 4. Inbox note

**File.** `n8n/workflows/04-inbox-context.json`

**Trigger.** `POST /webhook/aperture-reply`

```json
{ "conversationId": 12, "body": "VIP customer, call back today" }
```

**What the graph does.** Adds a private note to an existing Chatwoot conversation. Customers do not see it.

**Settings.** `CHATWOOT_TOKEN`, `CHATWOOT_ACCOUNT_ID`.

**Not yet:** Twenty lookup, lead creation when the contact is unknown.

### 5. Missed call text back ⭐ GHL parity

**File.** `n8n/workflows/05-missed-call-text-back.json`

**Trigger.** `POST /webhook/aperture-missed-call`, sent by Twilio when a call's status changes.

**What the graph does.**
1. Receives the Twilio call status event
2. Continues only for **inbound** calls that ended as `no-answer`, `busy` or `failed`, from a real number. Withheld numbers are skipped
3. SMS to the caller: "Hey! Sorry I missed your call. How can I help? Reply here or book a time: `{BOOKING_PAGE_URL}`"
4. Creates a Chatwoot contact for the number, if Chatwoot is set up

**Body from Twilio (sent automatically, form-urlencoded):**
```
CallStatus=no-answer&From=+15559876543&To=+15551234567&Direction=inbound&CallSid=CA...
```

**Settings.** SMS, `BOOKING_PAGE_URL`. Optional: `CHATWOOT_TOKEN`.

**Not yet:** quiet hours, one text per caller per day. Someone who calls five times gets five texts.

### 6. Lead follow-up sequence ⭐ GHL parity

**File.** `n8n/workflows/06-lead-follow-up-sequence.json`

**Trigger.** `POST /webhook/aperture-lead-followup`, with the same body as playbook 1.

**What the graph does.**
1. Checks and cleans the lead, as in playbook 1
2. Finds or creates the person in Twenty
3. Saves the contact in Mautic and adds them to the nurture segment, if Mautic is set up
4. If there is a phone number: sends an **immediate SMS** with the booking link
5. **Waits** `FOLLOW_UP_MINUTES` (default 10). n8n resumes by itself
6. Sends the **follow-up SMS**: "still here if you have questions!"

**Settings.** CRM, SMS, `BRAND_NAME`, `BOOKING_PAGE_URL`, `FOLLOW_UP_MINUTES`. Optional: `MAUTIC_BASIC`, `MAUTIC_NURTURE_SEGMENT_ID` (see [email-deliverability.md](email-deliverability.md)).

**Not yet:** checking whether the lead has already replied before the second SMS.

### 7. Appointment reminder ⭐ GHL parity

**File.** `n8n/workflows/07-appointment-reminder.json`

**Trigger.** `POST /webhook/aperture-reminder`, sent by your scheduler for created and rescheduled bookings.

**What the graph does.**
1. Works out the reminder time: `REMINDER_HOURS` before the start (default 24). Bookings made later than that, or without a phone number, get no reminder
2. Waits until then
3. Checks in Twenty that the deal from playbook 3 still exists. Cancelled or moved bookings stop here
4. SMS with the title and the time in the **guest's own time zone**

**Needs playbook 3 running.** Without it there is no deal to find, so no reminder is sent.

**Settings.** CRM, SMS, `BOOKING_PAGE_URL`, `REMINDER_HOURS`.

**Not yet:** a second reminder one hour before, email reminders through Mautic.

### 8. Post-appointment review request ⭐ GHL parity

**File.** `n8n/workflows/08-review-request.json`

**Trigger.** `POST /webhook/aperture-booking-done`, sent by your scheduler when a meeting ends. Another workflow can also call it with:

```json
{ "name": "Sara Khan", "email": "sara@example.com", "phone": "+923001112222" }
```

**What the graph does.**
1. Reads the attendee's name, email and phone
2. Waits `REVIEW_DELAY_HOURS` (default 2)
3. With a phone number and `GOOGLE_REVIEW_URL` set: SMS asking for a Google review
4. With an email and Mautic set up: tags the contact `appointment-complete` and `review-requested`

**Settings.** SMS, `BRAND_NAME`, `GOOGLE_REVIEW_URL`, `REVIEW_DELAY_HOURS`. Optional: `MAUTIC_BASIC`.

**Not yet:** an email fallback when there is no phone number, and a check that the same person is not asked twice.

### 9. Chatwoot conversation → Twenty CRM sync

**File.** `n8n/workflows/09-chatwoot-crm-sync.json`

**Trigger.** `POST /webhook/aperture-chatwoot-sync`, sent by Chatwoot for `Conversation Created`.

**What the graph does.**
1. Reads the sender's name, email and phone. Conversations with neither email nor phone are skipped
2. Looks for the person in Twenty by email, or by phone when there is no email
3. Not found: creates them
4. Adds a note to the person: "New inbox conversation", with the Chatwoot conversation number

This keeps Twenty as the source of truth: identifiable conversations land on a person in the CRM.

**Settings.** CRM.

**Not yet:** writing the Twenty id back to the Chatwoot contact.

## Where to paste the URLs

`https://glue.DOMAIN/webhook/<name>?token=WEBHOOK_TOKEN`

- **Twilio (5):** your number → Voice → Call status changes
- **Bookings (3, 7, 8):** see [booking.md](booking.md). Turn on 3 whenever you use 7
- **Chatwoot (9):** Settings → Integrations → Webhooks → Conversation Created

Keep the token out of browser code. A public website form should post to your own server or WordPress, which then calls the webhook.

## Import

1. Fill the tokens in `.env` (`TWENTY_TOKEN` comes from Twenty → Settings → APIs), then `docker compose --profile core up -d`
2. n8n → **Import from file**, one file at a time
3. Each workflow arrives unpublished. Open it and use **Execute workflow** for a manual test
4. Publish it only after that test succeeds

**Testing tip:** the webhook node also shows a *test* URL. Use it to send a sample payload before you connect a real service. Behind SSO the test URL needs your login, so test from the editor or with the production URL.

After changing `.env` later, run `docker compose --profile core up -d` again. `docker compose restart` does not load new values.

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

## Contributing a playbook

1. Build and test the workflow in your own n8n
2. Start it with a token check, as the existing playbooks do
3. Export it without credentials, and name it `NN-short-slug.json` with the next number
4. Give the JSON a unique `id`, and add a test to `tests/workflows.test.mjs`
5. Add a row to the table and a section to this file: trigger, what the graph does, settings, what is missing
6. Do not commit API keys, real phone numbers or webhook tokens
