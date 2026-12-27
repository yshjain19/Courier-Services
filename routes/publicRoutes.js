const express = require('express');
const { rateLimit } = require('express-rate-limit');
const controller = require('../controllers/publicController');
const analytics = require('../services/analyticsService');
const { couriers } = require('../models/couriers');
const router = express.Router();

router.get('/', controller.home);
router.get('/madhur-courier', controller.madhur);
for (const courier of couriers) {
  if (courier.path !== '/madhur-courier') {
    router.get(courier.path, controller.courier(courier));
  }
}
router.get('/privacy', controller.privacy);

router.get('/go/whatsapp', async (req, res) => {
  if (!res.app.locals.publicPreview) await analytics.trackClick(req, 'whatsapp').catch(() => console.warn('Analytics write failed'));
  res.redirect(res.locals.rawWa);
});
router.get('/go/review', async (req, res) => {
  if (!res.app.locals.publicPreview) await analytics.trackClick(req, 'review').catch(() => console.warn('Analytics write failed'));
  res.redirect(process.env.GOOGLE_REVIEW_URL || 'https://maps.app.goo.gl/fgYxejKryHKUWdYM7');
});

router.post('/enquiry', rateLimit({ windowMs: 900000, limit: 8 }), (req, res) => {
  if (res.app.locals.publicPreview) return res.status(503).send('Online enquiries are paused. Please call or WhatsApp the counter.');
  return controller.enquiry(req, res);
});

router.get('/robots.txt', (req, res) => res.type('text/plain').send(
  `User-agent: *\nAllow: /\nDisallow: /owner/\nDisallow: /webhooks/\nSitemap: ${res.locals.siteUrl}/sitemap.xml\n`
));
router.get('/sitemap.xml', (req, res) => {
  const origin = res.locals.siteUrl;
  const urls = ['/', ...couriers.map(item => item.path), '/privacy']
    .map(p => `  <url><loc>${origin}${p}</loc></url>`)
    .join('\n');
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  );
});
module.exports = router;
