const crypto=require('node:crypto');const store=require('../models/store');
// A rotating one-way visitor key gives approximate uniques without retaining raw IPs.
function visitorKey(req){const day=new Date().toISOString().slice(0,10),secret=process.env.ANALYTICS_SECRET||process.env.SESSION_SECRET||'local-analytics';return crypto.createHmac('sha256',`${secret}:${day}`).update(`${req.ip}|${req.get('user-agent')||''}`).digest('hex').slice(0,20);}
function trackPage(req){return store.add('analytics',{id:store.id('visit'),type:'pageview',path:req.path,visitor:visitorKey(req),at:new Date().toISOString()});}
function trackClick(req,target){return store.add('analytics',{id:store.id('click'),type:'click',target,path:req.get('referer')||'',visitor:visitorKey(req),at:new Date().toISOString()});}
function summary(db,days){const since=Date.now()-days*86400000,events=db.analytics.filter(x=>new Date(x.at).getTime()>=since),pages=events.filter(x=>x.type==='pageview');return{days,pageviews:pages.length,approxVisitors:new Set(pages.map(x=>`${x.at.slice(0,10)}:${x.visitor}`)).size,whatsappClicks:events.filter(x=>x.type==='click'&&x.target==='whatsapp').length,reviewClicks:events.filter(x=>x.type==='click'&&x.target==='review').length,enquiries:db.leads.filter(x=>new Date(x.createdAt).getTime()>=since).length};}
module.exports={trackPage,trackClick,summary};
