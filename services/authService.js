const crypto = require('node:crypto');

const COOKIE = 'owner_session';
const CUSTOMER_COOKIE = 'customer_session';
const DEFAULT_ADMIN_EMAILS = 'yshjain19@gmail.com,nitishj932@gmail.com';

const secret = () => process.env.SESSION_SECRET || 'local-dev-secret-change-before-production';
const sign = value => crypto.createHmac('sha256', secret()).update(value).digest('base64url');
const isSecure = () => process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER_EXTERNAL_URL);

function token(payload, hours = 8) {
  const encoded = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + hours * 3600000 })).toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

function cookies(req) {
  const result = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const rawVal = trimmed.slice(eq + 1);
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = '';
    }
  }
  return result;
}

function valid(raw) {
  if (!raw) return false;
  const dot = raw.indexOf('.');
  if (dot <= 0) return false;
  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!encoded || !sig) return false;
  const expected = sign(encoded);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url'));
    return payload.exp > Date.now() ? payload : false;
  } catch {
    return false;
  }
}

function adminEmailList() {
  const raw = process.env.OWNER_GOOGLE_EMAILS;
  const source = raw === undefined ? DEFAULT_ADMIN_EMAILS : raw;
  return source
    .split(',')
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
}

// Only Google-verified identities reach setGoogleOwner. Re-check the allowlist on every owner request.
function isGoogleOwner(email) {
  if (typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  return Boolean(normalized) && adminEmailList().includes(normalized);
}

function ownerCookieOptions(sameSite = 'lax') {
  return {
    httpOnly: true,
    sameSite,
    secure: isSecure(),
    path: '/'
  };
}

function setGoogleOwner(res, email) {
  if (!isGoogleOwner(email)) return false;
  const normalized = email.trim().toLowerCase();
  res.cookie(COOKIE, token({ role: 'owner', googleEmail: normalized }), {
    ...ownerCookieOptions('lax'),
    maxAge: 28800000
  });
  return true;
}

function ownerSession(req) {
  const session = valid(cookies(req)[COOKIE]);
  if (session?.role !== 'owner') return false;
  if (session.googleEmail && !isGoogleOwner(session.googleEmail)) return false;
  return session;
}

function requireOwner(req, res, next) {
  const session = ownerSession(req);
  if (!session) return res.redirect('/owner/login');
  req.ownerSession = session;
  req.ownerLabel = session.googleEmail || session.user || 'owner';
  next();
}

function set(res) {
  res.cookie(COOKIE, token({ role: 'owner', user: process.env.OWNER_USERNAME || 'owner' }), {
    ...ownerCookieOptions('strict'),
    maxAge: 28800000
  });
}

function clear(res) {
  res.clearCookie(COOKIE, ownerCookieOptions('lax'));
}

function setCustomer(res, id) {
  res.cookie(CUSTOMER_COOKIE, token({ role: 'customer', customerId: id }, 168), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(),
    path: '/',
    maxAge: 604800000
  });
}

function customer(req) {
  const session = valid(cookies(req)[CUSTOMER_COOKIE]);
  return session?.role === 'customer' ? session : false;
}

function requireCustomer(req, res, next) {
  const session = customer(req);
  if (!session) return res.redirect('/auth/google');
  req.customerId = session.customerId;
  next();
}

function clearCustomer(res) {
  res.clearCookie(CUSTOMER_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(),
    path: '/'
  });
}

module.exports = {
  isGoogleOwner,
  ownerSession,
  requireOwner,
  setGoogleOwner,
  set,
  clear,
  setCustomer,
  customer,
  requireCustomer,
  clearCustomer,
  sign
};
