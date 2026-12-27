const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const auth = require('../services/authService');

let child, base, tmp;

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'courier-admin-'));
  const port = 3219;
  base = `http://127.0.0.1:${port}`;
  const seeded = {
    leads: [
      { id: 'lead_1', name: 'Rohan Sharma', mobile: '9876543210', destinationPincode: '452001', status: 'new', source: 'xpressbees', createdAt: new Date().toISOString() },
      { id: 'lead_2', name: 'Priya Verma', mobile: '9123456789', destinationPincode: '452010', status: 'contacted', source: 'nandan-courier', createdAt: new Date().toISOString() }
    ],
    customers: [
      { id: 'cust_yash', name: 'Yash Jain', email: 'yshjain19@gmail.com', googleSub: 'sub_1', accountCreatedAt: new Date().toISOString(), accountLastLogin: new Date().toISOString(), whatsappOptIn: false, optedOut: false },
      { id: 'cust_nitish', name: 'Nitish Jain', email: 'nitishj932@gmail.com', googleSub: 'sub_2', accountCreatedAt: new Date().toISOString(), accountLastLogin: new Date().toISOString(), whatsappOptIn: false, optedOut: false },
      { id: 'cust_user', name: 'Guest User', email: 'guest@example.com', googleSub: 'sub_3', accountCreatedAt: new Date().toISOString(), accountLastLogin: new Date().toISOString(), whatsappOptIn: false, optedOut: false }
    ],
    campaigns: [
      { id: 'camp_1', mode: 'dry-run', purpose: 'service_update', template: 'status_check', eligible: 0, createdAt: new Date().toISOString() }
    ],
    analytics: [],
    audit: [
      { id: 'aud_1', action: 'admin.google_login', details: { email: 'yshjain19@gmail.com' }, at: new Date().toISOString() }
    ]
  };
  fs.writeFileSync(path.join(tmp, 'store.json'), JSON.stringify(seeded, null, 2));
  child = spawn(process.execPath, ['app.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      SITE_URL: base,
      DATA_PATH: path.join(tmp, 'store.json'),
      OWNER_PASSWORD: 'test-owner-password',
      SESSION_SECRET: 'test-secret-32-characters-long-value',
      LIVE_MESSAGING_ENABLED: 'false',
      FOLLOWUP_LIVE_ENABLED: 'false'
    },
    stdio: 'ignore'
  });
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

test.after(() => {
  child?.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('both configured admin emails are allowlisted by default and non-admins rejected', () => {
  const prev = process.env.OWNER_GOOGLE_EMAILS;
  delete process.env.OWNER_GOOGLE_EMAILS;
  try {
    assert.equal(auth.isGoogleOwner('yshjain19@gmail.com'), true);
    assert.equal(auth.isGoogleOwner('YSHJAIN19@GMAIL.COM'), true);
    assert.equal(auth.isGoogleOwner('nitishj932@gmail.com'), true);
    assert.equal(auth.isGoogleOwner('random@gmail.com'), false);
    assert.equal(auth.isGoogleOwner(''), false);
  } finally {
    if (prev !== undefined) process.env.OWNER_GOOGLE_EMAILS = prev;
  }
});

test('admin alias routes redirect cleanly and robots.txt disallows /admin/', async () => {
  const adminRes = await fetch(`${base}/admin`, { redirect: 'manual' });
  assert.equal(adminRes.status, 302);
  assert.equal(adminRes.headers.get('location'), '/owner');

  const loginRes = await fetch(`${base}/admin/login`, { redirect: 'manual' });
  assert.equal(loginRes.status, 302);
  assert.equal(loginRes.headers.get('location'), '/owner/login');

  const robots = await (await fetch(`${base}/robots.txt`)).text();
  assert.ok(robots.includes('Disallow: /admin/'));
});

test('admin dashboard renders KPIs, lead filters, Call/WhatsApp links, admin badges, and audit log', async () => {
  const prevSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'test-secret-32-characters-long-value';
  try {
    let cookieHeader = '';
    const fakeRes = { cookie(name, val) { cookieHeader = `${name}=${encodeURIComponent(val)}`; } };
    assert.equal(auth.setGoogleOwner(fakeRes, 'yshjain19@gmail.com'), true);

    const dash = await (await fetch(`${base}/owner`, { headers: { cookie: cookieHeader } })).text();
    assert.match(dash, /Admin dashboard/);
    assert.match(dash, /yshjain19@gmail\.com/);
    assert.match(dash, /nitishj932@gmail\.com/);
    assert.match(dash, /pill-admin/);
    assert.match(dash, /Rohan Sharma/);
    assert.match(dash, /Priya Verma/);
    assert.match(dash, /https:\/\/wa\.me\/919876543210/);
    assert.match(dash, /tel:\+919876543210/);
    assert.match(dash, /status_check/);
    assert.match(dash, /admin\.google_login/);

    const onlyNew = await (await fetch(`${base}/owner?status=new`, { headers: { cookie: cookieHeader } })).text();
    assert.match(onlyNew, /Rohan Sharma/);
    assert.doesNotMatch(onlyNew, /Priya Verma/);

    const searched = await (await fetch(`${base}/owner?q=nandan`, { headers: { cookie: cookieHeader } })).text();
    assert.match(searched, /Priya Verma/);
    assert.doesNotMatch(searched, /Rohan Sharma/);

    const updateRes = await fetch(`${base}/owner/leads/lead_1/status`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ status: 'closed' }),
      redirect: 'manual'
    });
    assert.equal(updateRes.status, 302);
    const db = JSON.parse(fs.readFileSync(path.join(tmp, 'store.json'), 'utf8'));
    assert.equal(db.leads.find(l => l.id === 'lead_1').status, 'closed');
    assert.ok(db.audit.some(a => a.action === 'lead.status_updated' && a.details.by === 'yshjain19@gmail.com'));

    const home = await (await fetch(`${base}/`, { headers: { cookie: cookieHeader } })).text();
    assert.match(home, /href="\/owner">Admin<\/a>/);

    const badReset = await fetch(`${base}/owner/reset`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ confirmCheck: 'yes', confirmText: 'NOPE' })
    });
    assert.equal(badReset.status, 400);
    const stillThere = JSON.parse(fs.readFileSync(path.join(tmp, 'store.json'), 'utf8'));
    assert.equal(stillThere.leads.length, 2);

    const unauthReset = await fetch(`${base}/owner/reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ confirmCheck: 'yes', confirmText: 'RESET' }),
      redirect: 'manual'
    });
    assert.equal(unauthReset.status, 302);
    assert.equal(unauthReset.headers.get('location'), '/owner/login');

    const goodReset = await fetch(`${base}/owner/reset`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ confirmCheck: 'yes', confirmText: 'RESET' }),
      redirect: 'manual'
    });
    assert.equal(goodReset.status, 302);
    assert.equal(goodReset.headers.get('location'), '/owner?reset=1');

    const cleared = JSON.parse(fs.readFileSync(path.join(tmp, 'store.json'), 'utf8'));
    assert.equal(cleared.leads.length, 0);
    assert.equal(cleared.customers.length, 0);
    assert.equal(cleared.campaigns.length, 0);
    assert.equal(cleared.analytics.length, 0);
    assert.equal(cleared.audit[0].action, 'admin.data_reset');
  } finally {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
  }
});
