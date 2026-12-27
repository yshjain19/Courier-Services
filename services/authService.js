const crypto=require('node:crypto');const COOKIE='owner_session',CUSTOMER_COOKIE='customer_session',secret=()=>process.env.SESSION_SECRET||'local-dev-secret-change-before-production',sign=v=>crypto.createHmac('sha256',secret()).update(v).digest('base64url');
function token(payload,hours=8){const v=Buffer.from(JSON.stringify({...payload,exp:Date.now()+hours*3600000})).toString('base64url');return`${v}.${sign(v)}`;}function cookies(req){return Object.fromEntries((req.headers.cookie||'').split(';').filter(Boolean).map(v=>v.trim().split(/=(.*)/s).slice(0,2).map(decodeURIComponent)));}function valid(raw){if(!raw)return false;const[v,s]=raw.split('.');if(!v||!s)return false;const x=sign(v);if(s.length!==x.length||!crypto.timingSafeEqual(Buffer.from(s),Buffer.from(x)))return false;try{const p=JSON.parse(Buffer.from(v,'base64url'));return p.exp>Date.now()?p:false;}catch{return false;}}// Only Google-verified identities reach setGoogleOwner. Check the allowlist again on every owner request.
function isGoogleOwner(email) {
  const configuredEmails = process.env.OWNER_GOOGLE_EMAILS ?? 'yshjain19@gmail.com,nitishj932@gmail.com';
  return typeof email === 'string' && configuredEmails.split(',').map(value => value.trim().toLowerCase()).includes(email.toLowerCase());
}

function setGoogleOwner(res, email) {
  if (!isGoogleOwner(email)) return false;
  res.cookie(COOKIE, token({ role: 'owner', googleEmail: email }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER_EXTERNAL_URL),
    maxAge: 28800000
  });
  return true;
}

function requireOwner(req,res,next){const session=valid(cookies(req)[COOKIE]);if(session?.role!=='owner'||(session.googleEmail&&!isGoogleOwner(session.googleEmail)))return res.redirect('/owner/login');next();}function set(res){res.cookie(COOKIE,token({role:'owner',user:process.env.OWNER_USERNAME||'owner'}),{httpOnly:true,sameSite:'strict',secure:(process.env.NODE_ENV==='production'||Boolean(process.env.RENDER_EXTERNAL_URL)),maxAge:28800000});}function clear(res){res.clearCookie(COOKIE);}function setCustomer(res,id){res.cookie(CUSTOMER_COOKIE,token({role:'customer',customerId:id},168),{httpOnly:true,sameSite:'lax',secure:(process.env.NODE_ENV==='production'||Boolean(process.env.RENDER_EXTERNAL_URL)),maxAge:604800000});}function customer(req){const session=valid(cookies(req)[CUSTOMER_COOKIE]);return session?.role==='customer'?session:false;}function requireCustomer(req,res,next){const p=customer(req);if(!p)return res.redirect('/auth/google');req.customerId=p.customerId;next();}function clearCustomer(res){res.clearCookie(CUSTOMER_COOKIE);}module.exports={requireOwner,setGoogleOwner,set,clear,setCustomer,customer,requireCustomer,clearCustomer,sign};
