// Runs every playbook in a real n8n against fake Twenty, Chatwoot, Mautic and
// Twilio servers, then checks exactly what each one was sent.
//
//   N8N_BIN=/path/to/n8n node tests/workflows.test.mjs
//
// The fake Twenty copies the response shapes and rules of the real REST API:
// { data: { people: [...] } }, unique emails, no unknown fields.
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const N8N = process.env.N8N_BIN || 'n8n';
const root = path.resolve(import.meta.dirname, '..');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-'));
const TOKEN = 'test-token';
let calls = [], people = [], deals = [], notes = 0, id = 0;

const FIELDS = {
  people: ['name', 'emails', 'phones'],
  opportunities: ['name', 'stage', 'pointOfContactId', 'closeDate'],
  notes: ['title', 'bodyV2'],
  noteTargets: ['noteId', 'targetPersonId'],
};
const STAGES = ['NEW', 'SCREENING', 'MEETING', 'PROPOSAL', 'CUSTOMER'];

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    const [, app, ...rest] = url.pathname.split('/');
    const form = (req.headers['content-type'] || '').includes('urlencoded');
    const body = raw ? (form ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw)) : {};
    const send = (code, data) => {
      calls.push({ app, method: req.method, path: rest.join('/'), body, code });
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (app === 'twenty') {
      if (req.headers.authorization !== 'Bearer tw') return send(401, {});
      const [, kind, key] = rest;
      if (!FIELDS[kind]) return send(400, { error: 'unknown object' });
      if (req.method === 'GET') {
        const m = /^([\w.]+)\[(eq|ilike|endsWith)\]:"(.+)"$/.exec(url.searchParams.get('filter') || '');
        if (!m) return send(400, { error: 'bad filter' });
        const list = kind === 'people' ? people : deals;
        const val = (r) => m[1].split('.').reduce((o, k) => o?.[k], r) || '';
        const hit = list.filter((r) => m[2] === 'eq' ? val(r) === m[3]
          : m[2] === 'endsWith' ? val(r).endsWith(m[3]) : val(r).includes(m[3].replace(/%/g, '')));
        return send(200, { data: { [kind]: hit }, totalCount: hit.length });
      }
      if (req.method === 'DELETE') { deals = deals.filter((d) => d.id !== key); return send(200, { data: {} }); }
      const bad = Object.keys(body).find((k) => !FIELDS[kind].includes(k));
      if (bad) return send(400, { error: `unknown field ${bad}` });
      if (body.stage && !STAGES.includes(body.stage)) return send(400, { error: 'bad stage' });
      const row = { ...body, id: `id-${++id}` };
      if (kind === 'people') {
        if (body.emails && people.some((p) => p.emails?.primaryEmail === body.emails.primaryEmail)) return send(400, { error: 'duplicate email' });
        if (body.phones) row.phones = { primaryPhoneNumber: body.phones.primaryPhoneNumber.replace(/^\+(1|92|971)/, '') };
        people.push(row); return send(201, { data: { createPerson: row } });
      }
      if (kind === 'opportunities') { deals.push(row); return send(201, { data: { createOpportunity: row } }); }
      if (kind === 'notes') { notes++; return send(201, { data: { createNote: row } }); }
      return send(201, { data: { createNoteTarget: row } });
    }
    if (app === 'mautic') return send(201, { contact: { id: 77 } });
    if (app === 'chatwoot') return send(body.email === 'dupe@example.com' ? 422 : 200, { payload: {} });
    if (app === 'twilio') return send(body.To?.startsWith('+') && body.Body && body.From ? 201 : 400, {});
    send(404, {});
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const mock = `http://127.0.0.1:${server.address().port}`;
// A free port, so a leftover n8n can never answer in place of this one
const PORT = await new Promise((r) => { const t = http.createServer().listen(0, '127.0.0.1', () => { const { port } = t.address(); t.close(() => r(port)); }); });
const env = {
  ...process.env, N8N_USER_FOLDER: home, N8N_PORT: String(PORT), N8N_LISTEN_ADDRESS: '127.0.0.1',
  N8N_BLOCK_ENV_ACCESS_IN_NODE: 'false', N8N_DIAGNOSTICS_ENABLED: 'false', N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
  N8N_TEMPLATES_ENABLED: 'false', DB_TYPE: 'sqlite', N8N_RUNNERS_BROKER_PORT: String(PORT + 1 > 65535 ? PORT - 1 : PORT + 1), WEBHOOK_TOKEN: TOKEN,
  TWENTY_URL: `${mock}/twenty`, TWENTY_TOKEN: 'tw', MAUTIC_URL: `${mock}/mautic`, MAUTIC_BASIC: 'm', MAUTIC_NURTURE_SEGMENT_ID: '3',
  CHATWOOT_URL: `${mock}/chatwoot`, CHATWOOT_ACCOUNT_ID: '1', CHATWOOT_TOKEN: 'c',
  TWILIO_API_URL: `${mock}/twilio`, TWILIO_ACCOUNT_SID: 'AC1', TWILIO_BASIC: 'b', TWILIO_FROM: '+15550001111',
  DEFAULT_COUNTRY_CODE: '92', FOLLOW_UP_MINUTES: '0.05', REMINDER_HOURS: '24', REVIEW_DELAY_HOURS: '0.001',
  BRAND_NAME: 'Acme', BOOKING_PAGE_URL: 'https://book.test', GOOGLE_REVIEW_URL: 'https://review.test',
};
const cli = (...a) => execFileSync(N8N, a, { env, stdio: 'pipe' });
cli('import:workflow', '--separate', `--input=${root}/n8n/workflows`);
for (const f of fs.readdirSync(`${root}/n8n/workflows`)) {
  cli('publish:workflow', `--id=${JSON.parse(fs.readFileSync(`${root}/n8n/workflows/${f}`)).id}`);
}
let log = '';
const n8n = spawn(N8N, ['start'], { env, detached: true });
n8n.stdout.on('data', (d) => (log += d)); n8n.stderr.on('data', (d) => (log += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stop = () => { try { process.kill(-n8n.pid); } catch {} server.close(); };

const base = `http://127.0.0.1:${PORT}/webhook`;
const post = (hook, body, { token = TOKEN, form } = {}) => fetch(`${base}/${hook}${token ? `?token=${token}` : ''}`, {
  method: 'POST',
  headers: { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
  body: form ? new URLSearchParams(body) : JSON.stringify(body),
});
const run = async (hook, body, opt, wait = 2500) => { calls = []; const r = await post(hook, body, opt); assert.equal(r.status, 200, hook); await sleep(wait); return calls; };
const of = (app, method) => calls.filter((c) => c.app === app && (!method || c.method === method));
const allOk = () => assert.deepEqual(calls.filter((c) => c.code >= 400 && c.code !== 422), []);
const booking = (triggerEvent, extra = {}) => ({ triggerEvent, payload: { uid: 'bk1', title: 'Intro call', startTime: new Date(Date.now() + 24 * 3600e3 + 6000).toISOString(),
  attendees: [{ name: 'Sara Khan', email: 'sara@example.com', phoneNumber: '+923001112222', timeZone: 'Asia/Karachi' }], ...extra } });

const tests = {
  'webhooks without the token do nothing': async () => {
    for (const token of ['', 'wrong']) { await run('aperture-sms', { to: '+15551112222', body: 'spam' }, { token }, 1200); assert.equal(calls.length, 0); }
  },
  '01 new lead is saved everywhere, once': async () => {
    await run('aperture-lead', { email: ' Ada@Example.com ', name: 'Ada King Lovelace', phone: '0300 1234567' }); allOk();
    assert.equal(people.length, 1);
    assert.deepEqual(people[0].name, { firstName: 'Ada', lastName: 'King Lovelace' });
    assert.equal(of('twenty', 'POST')[0].body.phones.primaryPhoneNumber, '+923001234567');
    assert.equal(of('mautic')[0].body.email, 'ada@example.com');
    assert.equal(of('chatwoot')[0].body.phone_number, '+923001234567');
    await run('aperture-lead', { email: 'ada@example.com', name: 'Ada' }); allOk();
    assert.equal(people.length, 1, 'second submit must not duplicate');
  },
  '01 a contact Chatwoot already has is not an error; no phone is fine': async () => {
    await run('aperture-lead', { email: 'dupe@example.com' }); allOk();
    assert.equal(of('chatwoot')[0].code, 422); assert.ok(!('phone_number' in of('chatwoot')[0].body));
  },
  '02 sends the SMS': async () => {
    await run('aperture-sms', { to: '+971501234567', body: 'Hello' }); allOk();
    assert.deepEqual(of('twilio')[0].body, { To: '+971501234567', From: '+15550001111', Body: 'Hello' });
    assert.match(of('twilio')[0].path, /Accounts\/AC1\/Messages\.json$/);
  },
  '03 + 07 booking makes a deal and one reminder': async () => {
    const b = booking('BOOKING_CREATED');
    calls = []; await post('aperture-booking', b); await post('aperture-reminder', b); await sleep(2500);
    assert.equal(deals.length, 1); assert.equal(deals[0].stage, 'MEETING'); assert.ok(deals[0].pointOfContactId);
    assert.equal(of('twilio').length, 0, 'not yet'); await sleep(12000); allOk();
    assert.equal(of('twilio').length, 1); assert.match(of('twilio')[0].body.Body, /Sara.*Intro call.*GMT\+5/);
  },
  '03 + 07 rescheduling moves the deal, and only the new time is reminded': async () => {
    const old = booking('BOOKING_CREATED', { uid: 'old' });
    calls = []; await post('aperture-booking', old); await post('aperture-reminder', old); await sleep(1500);
    await post('aperture-booking', booking('BOOKING_RESCHEDULED', { uid: 'new', rescheduleUid: 'old' })); await sleep(13000); allOk();
    assert.equal(deals.filter((d) => d.name.includes('[old]')).length, 0); assert.equal(deals.filter((d) => d.name.includes('[new]')).length, 1);
    assert.equal(of('twilio').length, 0, 'the old time must not be reminded');
  },
  '03 cancelling removes the deal': async () => {
    await run('aperture-booking', booking('BOOKING_CANCELLED')); allOk();
    assert.equal(deals.filter((d) => d.name.includes('[bk1]')).length, 0);
  },
  '04 adds a private note': async () => {
    await run('aperture-reply', { conversationId: 12, body: 'VIP' }); allOk();
    assert.match(calls[0].path, /conversations\/12\/messages$/); assert.deepEqual(calls[0].body, { content: 'VIP', private: true });
  },
  '05 texts back a missed call only': async () => {
    const c = { CallStatus: 'no-answer', Direction: 'inbound', From: '+15559876543', To: '+15551234567' };
    await run('aperture-missed-call', c, { form: true }); allOk(); assert.equal(of('twilio').length, 1); assert.equal(of('chatwoot').length, 1);
    for (const x of [{ CallStatus: 'completed' }, { Direction: 'outbound-api' }, { From: 'anonymous' }]) { await run('aperture-missed-call', { ...c, ...x }, { form: true }, 1200); assert.equal(calls.length, 0); }
  },
  '06 follows up, and skips SMS without a phone': async () => {
    await run('aperture-lead-followup', { email: 'omar@example.com', name: 'Omar', phone: '03009998888' }, {}, 11000); allOk();
    assert.equal(of('twilio').length, 2); assert.ok(calls.some((c) => c.path.endsWith('segments/3/contact/77/add')));
    await run('aperture-lead-followup', { email: 'nophone@example.com' }); allOk(); assert.equal(of('twilio').length, 0); assert.equal(of('mautic').length, 2);
  },
  '08 asks for a review and tags the contact': async () => {
    const { payload } = booking('x');
    await run('aperture-booking-done', { triggerEvent: 'MEETING_ENDED', ...payload }, {}, 11000); allOk();
    assert.match(of('twilio')[0].body.Body, /Sara.*review\.test/); assert.deepEqual(of('mautic')[0].body.tags, ['appointment-complete', 'review-requested']);
  },
  '09 inbox conversation lands on the right person': async () => {
    const n = people.length, msg = (sender) => ({ event: 'conversation_created', id: 5, meta: { sender } });
    await run('aperture-chatwoot-sync', msg({ name: 'Ada', email: 'ada@example.com' })); allOk();
    assert.equal(people.length, n, 'known email must not duplicate'); const ada = people.find((p) => p.emails?.primaryEmail === 'ada@example.com');
    assert.equal(of('twenty', 'POST').at(-1).body.targetPersonId, ada.id);
    await run('aperture-chatwoot-sync', msg({ name: 'Ada', phone_number: '+923001234567' })); allOk();
    assert.equal(people.length, n, 'known phone must not duplicate');
    await run('aperture-chatwoot-sync', msg({ name: 'New Person', phone_number: '+14155550123' })); allOk(); assert.equal(people.length, n + 1);
  },
};

let failed = 0;
try {
  for (let i = 0; ; i++) {
    if ((await post('aperture-sms', {}).catch(() => 0))?.status === 200) break;
    if (i > 120) throw new Error('n8n did not start\n' + log.slice(-3000));
    await sleep(1000);
  }
  for (const [name, fn] of Object.entries(tests)) {
    try { await fn(); console.log(`ok    ${name}`); }
    catch (e) { failed++; console.log(`FAIL  ${name}\n${e.message}\n${JSON.stringify(calls).slice(0, 1500)}`); }
  }
} catch (e) { failed++; console.error(e.message); } finally { stop(); fs.rmSync(home, { recursive: true, force: true }); }
if (failed) console.log(log.slice(-2500));
process.exit(failed ? 1 : 0);
