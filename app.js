require('node:fs').existsSync(require('node:path').join(__dirname, '.env')) && process.loadEnvFile(require('node:path').join(__dirname, '.env'));
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const publicRoutes = require('./routes/publicRoutes');
const ownerRoutes = require('./routes/ownerRoutes');
const webhookRoutes = require('./routes/webhookRoutes');
const accountRoutes = require('./routes/accountRoutes');
const followups = require('./services/followupScheduler');
const whatsapp = require('./services/whatsappService');
const analytics = require('./services/analyticsService');
const google = require('./services/googleAuthService');
const auth = require('./services/authService');
const { couriers, byPath } = require('./models/couriers');
const store = require('./models/store');
const app = express();
const defaultPublicUrl = 'https://courierservice.bitbros.in';
const production = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER_EXTERNAL_URL);
const siteUrl = (process.env.SITE_URL || (production ? defaultPublicUrl : 'http://localhost:3000')).replace(/\/$/, '');
const isLocal = /localhost|127\.0\.0\.1/.test(siteUrl);
// A fresh deployment can serve the brochure without storing customer data or exposing private routes.
const publicPreview = production && (!process.env.OWNER_PASSWORD || !process.env.SESSION_SECRET ||
  (Boolean(process.env.RENDER_EXTERNAL_URL) && !process.env.DATA_PATH && !store.usesPostgres));
app.locals.publicPreview = publicPreview;
app.set('view engine', 'ejs'); app.set('views', path.join(__dirname, 'views')); app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { "script-src": ["'self'"], "style-src": ["'self'", "'unsafe-inline'"], "img-src": ["'self'", 'data:'] } } }));
app.use(express.urlencoded({ extended: false, limit: '150kb' })); app.use(express.json({ limit: '250kb' })); app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d' }));
// Shared template values keep contact details and canonical URLs consistent.
app.use((req, res, next) => { const phone=(process.env.OWNER_PHONE||'919977153076').replace(/\D/g,''); res.locals.business=process.env.BUSINESS_NAME||'All Courier Services';res.locals.owner=process.env.OWNER_NAME||'Nitish Jain';res.locals.phoneDisplay='+91 99771 53076';res.locals.waLink='/go/whatsapp';res.locals.mapsUrl='/go/review';res.locals.siteUrl=siteUrl;res.locals.path=req.path;res.locals.noindex=isLocal||req.path.startsWith('/owner')||req.path.startsWith('/admin')||req.path.startsWith('/account');res.locals.schemaMaps=process.env.GOOGLE_REVIEW_URL||'https://maps.app.goo.gl/fgYxejKryHKUWdYM7';res.locals.rawWa=`https://wa.me/${phone}?text=${encodeURIComponent('Namaste Nitish ji, mujhe courier booking ke baare mein jaankari chahiye.')}`;res.locals.couriers=couriers;res.locals.googleConfigured=!publicPreview&&google.configured();res.locals.signedInCustomer=!publicPreview&&Boolean(auth.customer(req));res.locals.isAdmin=!publicPreview&&Boolean(auth.ownerSession(req));next();});
if (publicPreview) {
  app.use((req, res, next) => {
    res.locals.noindex = true;
    res.set('X-Robots-Tag', 'noindex');
    next();
  });
} else {
  app.use(async (req, res, next) => {
    if (req.method === 'GET' && (['/', '/privacy'].includes(req.path) || byPath.has(req.path))) {
      await analytics.trackPage(req).catch(() => console.warn('Analytics write failed'));
    }
    next();
  });
  app.use('/', accountRoutes);
  app.use('/owner', ownerRoutes);
  app.get('/admin/login', (req, res) => res.redirect('/owner/login'));
  app.get('/admin', (req, res) => res.redirect('/owner'));
  if (!production) app.use('/webhooks/whatsapp', webhookRoutes);
}
app.use('/', publicRoutes);
app.get('/health', async (req, res) => {
  if (!publicPreview && store.usesPostgres) {
    try {
      await store.ready();
      await store.read();
    } catch {
      return res.status(503).json({ ok: false, storage: 'unavailable' });
    }
  }
  res.json({
    ok: true,
    storage: publicPreview ? 'disabled' : store.usesPostgres ? 'postgres' : process.env.DATA_PATH ? 'configured' : 'local',
    liveMessaging: !publicPreview && whatsapp.configured(),
    publicPreview
  });
});
app.use((req,res)=>res.status(404).render('message',{title:'Page not found',description:'',message:'The page you requested does not exist.',back:'/'}));
app.use((err,req,res,next)=>{console.error(err);res.status(500).render('message',{title:'Something went wrong',description:'',message:'Please try again shortly.',back:'/'});});
if (require.main === module) {
  app.listen(process.env.PORT || 3000, process.env.HOST || '0.0.0.0', () => {
    console.log(`All Courier Services running at ${siteUrl} (${publicPreview ? 'public preview' : 'full mode'})`);
  });
  if (!publicPreview) followups.start();
}
module.exports=app;
