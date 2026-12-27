const crypto = require('node:crypto');
const { parse } = require('csv-parse/sync');
const store = require('../models/store');
const auth = require('../services/authService');
const whatsapp = require('../services/whatsappService');
const analytics = require('../services/analyticsService');

const previews = new Map();
const safeEqual = (a, b, n) => crypto.timingSafeEqual(
  Buffer.from(String(a).padEnd(n).slice(0, n)),
  Buffer.from(String(b).padEnd(n).slice(0, n))
);

exports.loginPage = (req, res) => {
  if (auth.ownerSession(req)) return res.redirect('/owner');
  res.render('owner-login', { title: 'Admin sign in', description: '', error: null });
};

exports.login = async (req, res) => {
  const ok = safeEqual(req.body.username || '', process.env.OWNER_USERNAME || 'owner', 64)
    && safeEqual(req.body.password || '', process.env.OWNER_PASSWORD || 'local-demo-only-change-me', 128);
  if (!ok) {
    return res.status(401).render('owner-login', {
      title: 'Admin sign in',
      description: '',
      error: 'Incorrect username or password.'
    });
  }
  await store.audit('owner.login', { user: process.env.OWNER_USERNAME || 'owner' });
  auth.set(res);
  res.redirect('/owner');
};

exports.logout = (req, res) => {
  auth.clear(res);
  res.redirect('/owner/login');
};

exports.dashboard = async (req, res) => {
  const db = await store.read();
  const statusFilter = ['all', 'new', 'contacted', 'closed'].includes(req.query.status) ? req.query.status : 'all';
  const searchQuery = String(req.query.q || '').trim().slice(0, 60);
  const needle = searchQuery.toLowerCase();

  const filteredLeads = db.leads.filter(lead => {
    if (statusFilter !== 'all' && lead.status !== statusFilter) return false;
    if (!needle) return true;
    const haystack = [lead.name, lead.mobile, lead.destinationPincode, lead.source, lead.service]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });

  const leadCounts = {
    all: db.leads.length,
    new: db.leads.filter(l => l.status === 'new').length,
    contacted: db.leads.filter(l => l.status === 'contacted').length,
    closed: db.leads.filter(l => l.status === 'closed').length
  };

  const customersWithFlags = db.customers.map(c => ({
    ...c,
    isAdminAccount: Boolean(c.email && auth.isGoogleOwner(c.email))
  }));

  res.render('owner', {
    title: 'Admin dashboard',
    description: '',
    adminLabel: req.ownerLabel || 'owner',
    db,
    customers: customersWithFlags,
    filteredLeads,
    leadCounts,
    statusFilter,
    searchQuery,
    stats7: analytics.summary(db, 7),
    stats30: analytics.summary(db, 30),
    recentCampaigns: (db.campaigns || []).slice(0, 5),
    recentAudit: (db.audit || []).slice(0, 10),
    liveConfigured: whatsapp.configured(),
    imported: req.query.imported,
    campaign: req.query.campaign,
    updated: req.query.updated,
    reset: req.query.reset
  });
};

exports.leadStatus = async (req, res) => {
  const nextStatus = ['new', 'contacted', 'closed'].includes(req.body.status) ? req.body.status : null;
  if (nextStatus) {
    await store.mutate(db => {
      const lead = db.leads.find(x => x.id === req.params.id);
      if (lead) lead.status = nextStatus;
    });
    await store.audit('lead.status_updated', { id: req.params.id, status: nextStatus, by: req.ownerLabel || 'owner' });
  }
  res.redirect('/owner?updated=1');
};

exports.importPreview = (req, res) => {
  if (!req.file) return res.status(400).send('CSV file required');
  let rows;
  try {
    rows = parse(req.file.buffer, { columns: true, skip_empty_lines: true, trim: true, bom: true }).slice(0, 2000);
  } catch {
    return res.status(400).send('CSV could not be parsed');
  }
  const normalized = rows.map((r, i) => ({
    row: i + 2,
    name: String(r.name || '').slice(0, 80),
    phone: String(r.phone || r.mobile || '').replace(/\D/g, '').slice(-12),
    whatsappOptIn: /^(yes|true|1)$/i.test(r.whatsapp_opt_in || ''),
    optInAt: String(r.opt_in_at || ''),
    optInSource: String(r.opt_in_source || '').slice(0, 100),
    optedOut: /^(yes|true|1)$/i.test(r.opted_out || '')
  }));
  const token = crypto.randomBytes(16).toString('hex');
  previews.set(token, { rows: normalized, expires: Date.now() + 1800000 });
  res.render('import-preview', { title: 'Import preview', description: '', rows: normalized, token });
};

exports.importConfirm = async (req, res) => {
  const preview = previews.get(req.body.token);
  if (!preview || preview.expires < Date.now()) return res.status(400).send('Preview expired. Upload again.');
  const rows = preview.rows.filter(r => r.name && /^\d{10,12}$/.test(r.phone));
  await store.mutate(db => {
    for (const r of rows) {
      const old = db.customers.find(c => c.phone === r.phone);
      const customer = { ...r, id: old?.id || store.id('customer'), importedAt: new Date().toISOString() };
      old ? Object.assign(old, customer) : db.customers.push(customer);
    }
    db.audit.unshift({
      id: store.id('audit'),
      action: 'customers.imported',
      details: { count: rows.length, by: req.ownerLabel || 'owner' },
      at: new Date().toISOString()
    });
  });
  previews.delete(req.body.token);
  res.redirect(`/owner?imported=${rows.length}`);
};

exports.optOut = async (req, res) => {
  await store.mutate(db => {
    const c = db.customers.find(x => x.id === req.params.id);
    if (c) {
      c.optedOut = true;
      c.whatsappOptIn = false;
      c.optedOutAt = new Date().toISOString();
      c.nextFollowupAt = null;
    }
  });
  await store.audit('customer.opted_out', { id: req.params.id, by: req.ownerLabel || 'owner' });
  res.redirect('/owner');
};

exports.campaign = async (req, res) => {
  const mode = req.body.mode === 'live' ? 'live' : 'dry-run';
  const purpose = ['service_update', 'review_request'].includes(req.body.purpose) ? req.body.purpose : 'service_update';
  const template = String(req.body.template || '').trim();
  const db = await store.read();
  const eligible = db.customers.filter(c =>
    c.whatsappOptIn && c.optInAt && c.optInSource && !c.optedOut && /^\d{10,12}$/.test(c.phone)
  );
  if (!template) return res.status(400).send('Approved Meta template name is required.');
  if (purpose === 'review_request' && req.body.actualCustomers !== 'yes') {
    return res.status(400).send('Confirm recipients are actual customers.');
  }
  if (mode === 'live' && req.body.authorize !== 'SEND') {
    return res.status(400).send('Explicit SEND authorization is required.');
  }
  if (mode === 'live' && !whatsapp.configured()) {
    return res.status(400).send('Live messaging is disabled or credentials are missing.');
  }
  const campaign = {
    id: store.id('campaign'),
    mode,
    purpose,
    template,
    language: req.body.language || 'en_US',
    eligible: eligible.length,
    sent: 0,
    failed: 0,
    createdAt: new Date().toISOString(),
    by: req.ownerLabel || 'owner',
    results: []
  };
  if (mode === 'live') {
    for (const c of eligible) {
      try {
        const x = await whatsapp.sendTemplate({ to: c.phone, template, language: campaign.language });
        campaign.sent++;
        campaign.results.push({ customerId: c.id, messageId: x.messages?.[0]?.id });
      } catch (e) {
        campaign.failed++;
        campaign.results.push({ customerId: c.id, error: e.message });
      }
    }
  }
  await store.add('campaigns', campaign);
  await store.audit('campaign.created', { id: campaign.id, mode, eligible: eligible.length, by: req.ownerLabel || 'owner' });
  res.redirect(`/owner?campaign=${encodeURIComponent(`${mode}:${eligible.length}`)}`);
};

exports.resetData = async (req, res) => {
  if (req.body.confirmCheck !== 'yes' || String(req.body.confirmText || '').trim() !== 'RESET') {
    return res.status(400).render('message', {
      title: 'Confirmation required',
      eyebrow: 'Admin dashboard',
      description: '',
      message: 'Check the confirmation box and type RESET exactly to clear all test enquiries, signups, campaigns and analytics.',
      back: '/owner'
    });
  }
  await store.mutate(db => {
    db.leads = [];
    db.customers = [];
    db.campaigns = [];
    db.analytics = [];
    db.audit = [{
      id: store.id('audit'),
      action: 'admin.data_reset',
      details: { by: req.ownerLabel || 'owner' },
      at: new Date().toISOString()
    }];
  });
  res.redirect('/owner?reset=1');
};
