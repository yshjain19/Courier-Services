const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { couriers } = require('../models/couriers');
const auth = require('../services/authService');

let child, base, tmp;

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'courier-seo-'));
  const port = 3218;
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['app.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      SITE_URL: 'https://courierservice.bitbros.in',
      NODE_ENV: 'production',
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

test('homepage removes DTDC and GMS, uses Express B and Nandan Courier, renders wordmark logo, and links all couriers', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.doesNotMatch(html, /\bDTDC\b/i);
  assert.doesNotMatch(html, /\bGMS\b/i);
  assert.match(html, /Express B/);
  assert.match(html, /Nandan Courier/);
  assert.match(html, /Amazon/);
  assert.match(html, /all-courier-services-logo\.png/);
  assert.match(html, /courier-logo\.webp/);
  assert.match(html, /google-site-verification/);
  assert.match(html, /hasOfferCatalog/);
  assert.match(html, /"@type":"WebSite"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /All Courier Service/);
  assert.match(html, /index,follow,max-image-preview:large,max-snippet:-1/);
  for (const item of couriers) {
    assert.ok(html.includes(`href="${item.path}"`), `missing link to ${item.path}`);
  }
});

test('all 6 courier SEO pages return 200 with unique canonicals and Service/FAQ schema', async () => {
  const titles = new Set();
  assert.equal(couriers.length, 6);
  for (const item of couriers) {
    const res = await fetch(`${base}${item.path}`);
    assert.equal(res.status, 200, `${item.path} should return 200`);
    const html = await res.text();
    assert.doesNotMatch(html, /\bDTDC\b/i);
    assert.doesNotMatch(html, /\bGMS\b/i);
    assert.match(html, /Independent/);
    assert.ok(html.includes(`rel="canonical" href="https://courierservice.bitbros.in${item.path}"`));
    assert.match(html, /"@type":"Service"/);
    assert.match(html, /"@type":"BreadcrumbList"/);
    assert.match(html, /"@type":"FAQPage"/);
    const titleMatch = html.match(/<title>([^<]+)<\/title>/);
    assert.ok(titleMatch, `missing title on ${item.path}`);
    assert.ok(!titles.has(titleMatch[1]), `duplicate title on ${item.path}`);
    titles.add(titleMatch[1]);
  }
  assert.equal((await fetch(`${base}/gms-courier`)).status, 404);
});

test('sitemap.xml lists homepage images, privacy, and all 6 courier pages on custom domain', async () => {
  const xml = await (await fetch(`${base}/sitemap.xml`)).text();
  assert.ok(xml.includes('<loc>https://courierservice.bitbros.in/</loc>'));
  assert.ok(xml.includes('<loc>https://courierservice.bitbros.in/privacy</loc>'));
  assert.ok(xml.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'));
  assert.ok(xml.includes('<image:loc>https://courierservice.bitbros.in/images/madhur-storefront-person-removed.jpg</image:loc>'));
  assert.doesNotMatch(xml, /dtdc|gms/i);
  for (const item of couriers) {
    assert.ok(xml.includes(`<loc>https://courierservice.bitbros.in${item.path}</loc>`));
  }
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  assert.ok(robots.includes('Disallow: /auth/'));
  assert.ok(robots.includes('Disallow: /account'));
  assert.ok(robots.includes('Sitemap: https://courierservice.bitbros.in/sitemap.xml'));
});

test('logo and favicon assets are served cleanly', async () => {
  const wordmark = await fetch(`${base}/images/all-courier-services-logo.png`);
  assert.equal(wordmark.status, 200);
  assert.match(wordmark.headers.get('content-type') || '', /image\/png/);

  const icon = await fetch(`${base}/images/courier-logo.webp`);
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get('content-type') || '', /image\/webp/);
});

test('Google owner allowlist grants owner cookie only to configured emails', () => {
  const prev = process.env.OWNER_GOOGLE_EMAILS;
  process.env.OWNER_GOOGLE_EMAILS = 'owner1@example.com,owner2@example.com';
  try {
    let cookieSet = false;
    const res = { cookie() { cookieSet = true; } };
    assert.equal(auth.setGoogleOwner(res, 'random@example.com'), false);
    assert.equal(cookieSet, false);
    assert.equal(auth.setGoogleOwner(res, 'OWNER1@example.com'), true);
    assert.equal(cookieSet, true);
  } finally {
    if (prev === undefined) delete process.env.OWNER_GOOGLE_EMAILS;
    else process.env.OWNER_GOOGLE_EMAILS = prev;
  }
});
