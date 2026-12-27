const store = require('../models/store');
const google = require('../services/googleAuthService');
const auth = require('../services/authService');

exports.googleStart = (req, res) => {
  if (!google.configured()) {
    return res.status(503).render('message', {
      title: 'Google sign-in not configured',
      eyebrow: 'Customer account',
      description: '',
      message: 'Guest enquiry and WhatsApp are still available. Add Google OAuth credentials to enable customer accounts.',
      back: '/'
    });
  }
  res.redirect(google.start(res));
};

exports.googleCallback = async (req, res) => {
  if (!google.configured()) {
    res.clearCookie('oauth_state', google.cookieOptions());
    return res.status(503).render('message', {
      title: 'Google sign-in not configured',
      eyebrow: 'Customer account',
      description: '',
      message: 'Guest enquiry and WhatsApp are still available. Add Google OAuth credentials to enable customer accounts.',
      back: '/'
    });
  }
  try {
    const profile = await google.finish(req);
    let customer;
    await store.mutate(db => {
      const now = new Date().toISOString();
      customer = db.customers.find(c =>
        c.googleSub === profile.googleSub ||
        (!c.googleSub && c.email && c.email.toLowerCase() === profile.email)
      );
      if (customer) {
        Object.assign(customer, profile, {
          accountCreatedAt: customer.accountCreatedAt || now,
          accountLastLogin: now
        });
      } else {
        customer = {
          id: store.id('customer'),
          ...profile,
          accountCreatedAt: now,
          accountLastLogin: now,
          whatsappOptIn: false,
          optedOut: false
        };
        db.customers.push(customer);
      }
    });
    auth.setCustomer(res, customer.id);
    res.clearCookie('oauth_state', google.cookieOptions());
    if (auth.setGoogleOwner(res, profile.email)) {
      await store.audit('admin.google_login', { email: profile.email });
      return res.redirect('/owner');
    }
    res.redirect('/account');
  } catch (e) {
    console.warn('Google sign-in callback failed:', e.message);
    res.clearCookie('oauth_state', google.cookieOptions());
    res.status(400).render('message', {
      title: 'Sign-in failed',
      eyebrow: 'Customer account',
      description: '',
      message: e.publicMessage || 'Google sign-in could not be completed. Please try again.',
      back: '/'
    });
  }
};

exports.account = async (req, res) => {
  const c = (await store.read()).customers.find(x => x.id === req.customerId);
  if (!c) return res.redirect('/auth/google');
  res.render('account', {
    title: 'My courier account',
    description: 'Manage your contact and WhatsApp consent.',
    customer: c,
    updated: req.query.updated === '1',
    optedout: req.query.optedout === '1'
  });
};

exports.consent = async (req, res) => {
  const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-12);
  if (!/^\d{10,12}$/.test(phone) || req.body.purposeConsent !== 'yes') {
    return res.status(400).render('message', {
      title: 'Consent details needed',
      description: '',
      message: 'A valid phone and explicit follow-up consent are required.',
      back: '/account'
    });
  }
  await store.mutate(db => {
    const c = db.customers.find(x => x.id === req.customerId);
    if (c) {
      c.phone = phone;
      c.whatsappOptIn = true;
      c.optedOut = false;
      c.optInAt = new Date().toISOString();
      c.optInSource = 'customer-account-purpose-consent';
      c.followupStep = 0;
      c.nextFollowupAt = new Date(Date.now() + Number(process.env.FOLLOWUP_INTERVAL_HOURS || 72) * 3600000).toISOString();
    }
  });
  res.redirect('/account?updated=1');
};

exports.optout = async (req, res) => {
  await store.mutate(db => {
    const c = db.customers.find(x => x.id === req.customerId);
    if (c) {
      c.optedOut = true;
      c.whatsappOptIn = false;
      c.optedOutAt = new Date().toISOString();
      c.nextFollowupAt = null;
    }
  });
  res.redirect('/account?optedout=1');
};

exports.logout = (req, res) => {
  const currentOwner = auth.ownerSession(req);
  if (currentOwner?.googleEmail) auth.clear(res);
  auth.clearCustomer(res);
  res.redirect('/');
};
