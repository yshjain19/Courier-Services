const test = require('node:test');
const assert = require('node:assert/strict');
const google = require('../services/googleAuthService');
const auth = require('../services/authService');

function withEnv(overrides, fn) {
  const prev = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const key of Object.keys(overrides)) {
        if (prev[key] === undefined) delete process.env[key];
        else process.env[key] = prev[key];
      }
    });
}

test('callbackUrl derives from SITE_URL or RENDER_EXTERNAL_URL when unset', async () => {
  await withEnv({
    GOOGLE_CALLBACK_URL: '',
    SITE_URL: 'https://courier.example.com/',
    RENDER_EXTERNAL_URL: undefined
  }, () => {
    assert.equal(google.callbackUrl(), 'https://courier.example.com/auth/google/callback');
  });

  await withEnv({
    GOOGLE_CALLBACK_URL: '',
    SITE_URL: '',
    RENDER_EXTERNAL_URL: 'https://madhur-local.onrender.com/'
  }, () => {
    assert.equal(google.callbackUrl(), 'https://madhur-local.onrender.com/auth/google/callback');
  });

  await withEnv({
    GOOGLE_CALLBACK_URL: 'https://custom.example/cb',
    SITE_URL: 'https://courier.example.com'
  }, () => {
    assert.equal(google.callbackUrl(), 'https://custom.example/cb');
  });
});

test('configured requires client id and secret', async () => {
  await withEnv({
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    GOOGLE_CALLBACK_URL: ''
  }, () => {
    assert.equal(google.configured(), false);
  });

  await withEnv({
    GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_CALLBACK_URL: ''
  }, () => {
    assert.equal(google.configured(), true);
  });
});

test('start sets signed httpOnly oauth_state cookie and builds Google auth URL', async () => {
  await withEnv({
    NODE_ENV: 'production',
    SESSION_SECRET: 'unit-test-secret-at-least-32-chars',
    GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_CALLBACK_URL: 'https://courier.example.com/auth/google/callback'
  }, () => {
    let savedCookie;
    const res = {
      cookie(name, value, options) {
        savedCookie = { name, value, options };
      }
    };
    const url = new URL(google.start(res));
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('client_id'), 'test-client-id.apps.googleusercontent.com');
    assert.equal(url.searchParams.get('redirect_uri'), 'https://courier.example.com/auth/google/callback');
    assert.equal(url.searchParams.get('scope'), 'openid email profile');
    assert.equal(url.searchParams.get('prompt'), 'select_account');
    assert.equal(savedCookie.name, 'oauth_state');
    assert.equal(savedCookie.options.httpOnly, true);
    assert.equal(savedCookie.options.sameSite, 'lax');
    assert.equal(savedCookie.options.secure, true);
    assert.equal(savedCookie.options.path, '/');
    const [state, sig] = savedCookie.value.split('.');
    assert.equal(state, url.searchParams.get('state'));
    assert.equal(sig, auth.sign(state));
  });
});

test('finish rejects cancelled, invalid state, tampered signature, and missing code', async () => {
  await withEnv({
    SESSION_SECRET: 'unit-test-secret-at-least-32-chars',
    GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_CALLBACK_URL: 'http://localhost:3000/auth/google/callback'
  }, async () => {
    await assert.rejects(
      () => google.finish({ query: { error: 'access_denied' }, headers: {} }),
      err => err.publicMessage === 'Google sign-in was cancelled.'
    );

    const state = 'abcdef123456';
    const goodSig = auth.sign(state);

    await assert.rejects(
      () => google.finish({
        query: { state: 'wrong', code: 'xyz' },
        headers: { cookie: `oauth_state=${encodeURIComponent(`${state}.${goodSig}`)}` }
      }),
      /Invalid OAuth state/
    );

    await assert.rejects(
      () => google.finish({
        query: { state, code: 'xyz' },
        headers: { cookie: `oauth_state=${encodeURIComponent(`${state}.bad-sig`)}` }
      }),
      /Invalid OAuth state/
    );

    await assert.rejects(
      () => google.finish({
        query: { state },
        headers: { cookie: `oauth_state=${encodeURIComponent(`${state}.${goodSig}`)}` }
      }),
      /Missing OAuth authorization code/
    );
  });
});
