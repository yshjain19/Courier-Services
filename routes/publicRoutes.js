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
  `User-agent: *\nAllow: /\nDisallow: /owner/\nDisallow: /admin/\nDisallow: /webhooks/\nDisallow: /auth/\nDisallow: /account\nSitemap: ${res.locals.siteUrl}/sitemap.xml\n`
));
router.get('/sitemap.xml', (req, res) => {
  const origin = res.locals.siteUrl;
  const homeImages = [
    ['/images/madhur-storefront-person-removed.jpg', 'All Courier Services storefront in Rajwada, Indore'],
    ['/images/madhur-counter-interior.jpg', 'Inside All Courier Services local counter in Rajwada, Indore'],
    ['/images/madhur-direction-sign.jpg', 'Direction sign near Rajwada courier branch']
  ]
    .map(([img, title]) => `    <image:image><image:loc>${origin}${img}</image:loc><image:title>${title}</image:title></image:image>`)
    .join('\n');
  const otherUrls = [...couriers.map(item => item.path), '/privacy']
    .map(p => `  <url><loc>${origin}${p}</loc></url>`)
    .join('\n');
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n  <url>\n    <loc>${origin}/</loc>\n${homeImages}\n  </url>\n${otherUrls}\n</urlset>\n`
  );
});
module.exports = router;
