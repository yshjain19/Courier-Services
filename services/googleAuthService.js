const crypto = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const auth = require('./authService');

function siteUrl() {
  return (process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000').replace(/\/$/, '');
}

function callbackUrl() {
  return (process.env.GOOGLE_CALLBACK_URL || '').trim() || `${siteUrl()}/auth/google/callback`;
}

function configured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && callbackUrl());
}

function isSecureCookie() {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER_EXTERNAL_URL);
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookie(),
    path: '/'
  };
}

function client() {
  return new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    callbackUrl()
  );
}

function readCookie(req, name) {
  const prefix = `${name}=`;
  const pair = (req.headers.cookie || '')
    .split(';')
    .map(part => part.trim())
    .find(part => part.startsWith(prefix));
  if (!pair) return '';
  try {
    return decodeURIComponent(pair.slice(prefix.length));
  } catch {
    return '';
  }
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function start(res) {
  const state = crypto.randomBytes(24).toString('hex');
  res.cookie('oauth_state', `${state}.${auth.sign(state)}`, {
    ...cookieOptions(),
    maxAge: 600000
  });
  return client().generateAuthUrl({
    access_type: 'online',
    scope: ['openid', 'email', 'profile'],
    state,
    prompt: 'select_account'
  });
}

async function finish(req) {
  if (req.query.error) {
    const err = req.query.error === 'access_denied'
      ? 'Google sign-in was cancelled.'
      : 'Google sign-in could not be completed. Please try again.';
    const error = new Error(err);
    error.publicMessage = err;
    throw error;
  }

  const raw = readCookie(req, 'oauth_state');
  const dotIndex = raw.indexOf('.');
  const state = dotIndex > 0 ? raw.slice(0, dotIndex) : '';
  const sig = dotIndex > 0 ? raw.slice(dotIndex + 1) : '';
  const queryState = typeof req.query.state === 'string' ? req.query.state : '';

  if (!state || !safeEqual(state, queryState) || !safeEqual(auth.sign(state), sig)) {
    const error = new Error('Invalid OAuth state');
    error.publicMessage = 'Your sign-in session expired or could not be verified. Please try again.';
    throw error;
  }

  const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
  if (!code) {
    const error = new Error('Missing OAuth authorization code');
    error.publicMessage = 'Google did not return an authorization code. Please try again.';
    throw error;
  }

  const c = client();
  const { tokens } = await c.getToken(code);
  if (!tokens?.id_token) {
    const error = new Error('Missing Google ID token');
    error.publicMessage = 'Google identity token was missing. Please try again.';
    throw error;
  }

  const ticket = await c.verifyIdToken({
    idToken: tokens.id_token,
    audience: process.env.GOOGLE_CLIENT_ID
  });
  const payload = ticket.getPayload();
  if (!payload?.sub || !payload?.email || !payload?.email_verified) {
    const error = new Error('Google identity could not be verified');
    error.publicMessage = 'Your Google email address could not be verified.';
    throw error;
  }

  return {
    googleSub: payload.sub,
    email: payload.email.toLowerCase(),
    name: payload.name || payload.email,
    picture: payload.picture || ''
  };
}

module.exports = { callbackUrl, configured, cookieOptions, start, finish };
