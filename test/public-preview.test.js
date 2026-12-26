const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { once } = require('node:events');

test('unconfigured production starts a read-only public preview', async () => {
  const temporary = mkdtempSync(join(tmpdir(), 'courier-preview-'));
  const dataPath = join(temporary, 'store.json');
  Object.assign(process.env, {
    NODE_ENV: 'production',
    OWNER_PASSWORD: '',
    SESSION_SECRET: '',
    DATA_PATH: dataPath,
    SITE_URL: 'https://courier-preview.example',
    LIVE_MESSAGING_ENABLED: 'false'
  });
  const app = require('../app');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(origin);
    assert.equal(home.status, 200);
    assert.equal(home.headers.get('x-robots-tag'), 'noindex');
    const html = await home.text();
    assert.match(html, /Online callback requests are paused/);
    assert.doesNotMatch(html, /action="\/enquiry"/);
    for (const path of ['/owner/login', '/account', '/webhooks/whatsapp']) {
      assert.equal((await fetch(origin + path)).status, 404);
    }
    assert.equal((await fetch(origin + '/enquiry', { method: 'POST' })).status, 503);
    assert.equal((await fetch(origin + '/go/whatsapp', { redirect: 'manual' })).status, 302);
    assert.deepEqual(await (await fetch(origin + '/health')).json(),
      { ok: true, storage: 'disabled', liveMessaging: false, publicPreview: true });
    assert.equal(existsSync(dataPath), false);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (!existsSync(dataPath)) rmdirSync(temporary);
  }
});
