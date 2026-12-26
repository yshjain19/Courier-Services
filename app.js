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
const app = express();
const siteUrl = (process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
const isLocal = /localhost|127\.0\.0\.1/.test(siteUrl);
if(process.env.NODE_ENV==='production'&&(!process.env.OWNER_PASSWORD||!process.env.SESSION_SECRET))throw new Error('Production requires OWNER_PASSWORD and SESSION_SECRET.');
app.set('view engine', 'ejs'); app.set('views', path.join(__dirname, 'views')); app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { "script-src": ["'self'"], "style-src": ["'self'", "'unsafe-inline'"], "img-src": ["'self'", 'data:'] } } }));
app.use(express.urlencoded({ extended: false, limit: '150kb' })); app.use(express.json({ limit: '250kb' })); app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d' }));
// Shared template values keep contact details and canonical URLs consistent.
app.use((req, res, next) => { const phone=(process.env.OWNER_PHONE||'919977153076').replace(/\D/g,''); res.locals.business=process.env.BUSINESS_NAME||'All Courier Services';res.locals.owner=process.env.OWNER_NAME||'Nitish Jain';res.locals.phoneDisplay='+91 99771 53076';res.locals.waLink='/go/whatsapp';res.locals.mapsUrl='/go/review';res.locals.siteUrl=siteUrl;res.locals.path=req.path;res.locals.noindex=isLocal||req.path.startsWith('/owner');res.locals.schemaMaps=process.env.GOOGLE_REVIEW_URL||'https://maps.app.goo.gl/fgYxejKryHKUWdYM7';res.locals.rawWa=`https://wa.me/${phone}?text=${encodeURIComponent('Namaste Nitish ji, mujhe courier booking ke baare mein jaankari chahiye.')}`;next();});
app.use((req,res,next)=>{if(req.method==='GET'&&['/','/madhur-courier','/privacy'].includes(req.path))analytics.trackPage(req);next();});
app.use('/', accountRoutes); app.use('/', publicRoutes); app.use('/owner', ownerRoutes); app.use('/webhooks/whatsapp', webhookRoutes);
app.get('/health',(req,res)=>res.json({ok:true,storage:process.env.DATA_PATH?'configured':'local',liveMessaging:whatsapp.configured()}));
app.use((req,res)=>res.status(404).render('message',{title:'Page not found',description:'',message:'The page you requested does not exist.',back:'/'}));
app.use((err,req,res,next)=>{console.error(err);res.status(500).render('message',{title:'Something went wrong',description:'',message:'Please try again shortly.',back:'/'});});
if(require.main===module){app.listen(process.env.PORT||3000,process.env.HOST||'0.0.0.0',()=>console.log(`${process.env.BUSINESS_NAME||'All Courier Services'} running at ${siteUrl}\nOwner login: ${siteUrl}/owner/login`));followups.start();}
module.exports=app;
