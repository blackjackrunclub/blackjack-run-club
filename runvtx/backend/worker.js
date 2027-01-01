const ORIGINS = new Set(['https://blackjackrunclub.com','https://www.blackjackrunclub.com','https://runvtx.blackjackrunclub.com','https://run-vtx-rewards.josetcano.workers.dev']);
const APP_HOST='runvtx.blackjackrunclub.com';
const APP_DEV_HOST='run-vtx-rewards.josetcano.workers.dev';
const APP_FILES=new Set(['/runvtx/','/runvtx/index.html','/runvtx/manifest.json','/runvtx/sw.js','/runvtx/offline.html','/runvtx/icon-192.png','/runvtx/icon-512.png','/runvtx/apple-touch-icon.png','/runvtx/routes/run-vtx-1-mile.gpx','/runvtx/routes/run-vtx-1-5-mile.gpx']);
async function serveApp(req,url){
 if(![APP_HOST,APP_DEV_HOST].includes(url.hostname)||!['GET','HEAD'].includes(req.method))return null;
 if((url.hostname===APP_HOST&&url.pathname==='/')||url.pathname==='/runvtx')return Response.redirect('https://'+url.hostname+'/runvtx/',302);
 if(!APP_FILES.has(url.pathname))return null;
 const upstream=await fetch('https://blackjackrunclub.com'+url.pathname,{method:req.method,redirect:'manual',headers:{'Cache-Control':'no-cache'}});
 if(!upstream.ok)return new Response('RUN VTX is temporarily unavailable. Please try again.',{status:502,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
 const headers=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 for(const name of ['Content-Type','Content-Disposition']){const value=upstream.headers.get(name);if(value)headers.set(name,value)}
 return new Response(upstream.body,{status:upstream.status,headers});
}
const SIZES=['XS','S','M','L','XL','2XL'];
const TYPES=['shirt','tank'];
const LAUNCH='2027-01-21';
const PLAZA={lat:28.79973,lon:-97.00642,radius:150};
const uuid=()=>crypto.randomUUID();
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
const hash=async value=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
const token=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
function windowAt(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 const date=p.year+'-'+p.month+'-'+p.day, minutes=Number(p.hour)*60+Number(p.minute);
 return {date,allowed:date>=LAUNCH&&p.weekday==='Thu'&&minutes>=1050&&minutes<=1170};
}
function nearPlaza(b){
 const {latitude,longitude,accuracy}=b;
 if(![latitude,longitude,accuracy].every(Number.isFinite)||Math.abs(latitude)>90||Math.abs(longitude)>180||accuracy<0||accuracy>100)return false;
 const rad=x=>x*Math.PI/180, dl=rad(latitude-PLAZA.lat), dg=rad(longitude-PLAZA.lon);
 const a=Math.sin(dl/2)**2+Math.cos(rad(PLAZA.lat))*Math.cos(rad(latitude))*Math.sin(dg/2)**2;
 return 2*6371000*Math.asin(Math.sqrt(Math.min(1,a)))<=PLAZA.radius;
}
function credential(req){return req.headers.get('X-Device-Token')||((req.headers.get('Authorization')||'').startsWith('Bearer ')?req.headers.get('Authorization').slice(7):'')}
async function getRunner(req,env){
 const key=credential(req);if(!/^[0-9a-f]{64}$/.test(key))return null;
 return env.DB.prepare('SELECT r.id,r.name,r.email FROM device_sessions s JOIN runners r ON r.id=s.runner_id WHERE s.token_hash=? AND s.revoked_at IS NULL').bind(await hash(key)).first();
}
async function isAdmin(req,env){
 const supplied=req.headers.get('X-Admin-Token');
 if(!env.ADMIN_TOKEN||!supplied)return false;
 const a=await hash(supplied),b=await hash(env.ADMIN_TOKEN);let diff=0;
 for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
 return diff===0;
}
async function progress(env,r){
 const count=await env.DB.prepare('SELECT COUNT(*) AS total FROM checkins WHERE runner_id=?').bind(r.id).first();
 const rewards=await env.DB.prepare('SELECT milestone,reward_type,size,status,earned_at,updated_at,fulfilled_at FROM rewards WHERE runner_id=? ORDER BY milestone').bind(r.id).all();
 const history=await env.DB.prepare('SELECT run_date FROM checkins WHERE runner_id=? ORDER BY run_date DESC LIMIT 100').bind(r.id).all();
 return {name:r.name,total_checkins:count.total,rewards:rewards.results,history:history.results};
}
async function inventory(env){
 const rows=(await env.DB.prepare('SELECT item_type,size,quantity FROM inventory ORDER BY item_type,size').all()).results;
 const total=rows.reduce((sum,r)=>sum+r.quantity,0);
 const reserve=(await env.DB.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM inventory_reservations').first()).n;
 return {total_stock:total,team_reserved:reserve,available_for_rewards:Math.max(0,total-reserve),sizes:rows};
}
const read=async request=>{const b=await request.json().catch(()=>null);return b&&typeof b==='object'&&!Array.isArray(b)?b:{}};
export default {async fetch(req,env){
 const origin=req.headers.get('Origin'),allowed=!origin||ORIGINS.has(origin);
 const cors={'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Device-Token, X-Admin-Token, Authorization','Vary':'Origin'};
 if(origin&&allowed)cors['Access-Control-Allow-Origin']=origin;
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});
 const err=(message,status=400)=>json({error:message},status);
 try{
 if(!allowed)return err('Origin not allowed.',403);
 const url=new URL(req.url),path=url.pathname,method=req.method;
 const app=await serveApp(req,url);if(app)return app;
 if(method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(path==='/api/health'&&method==='GET'){await inventory(env);return json({ok:true,environment:'production',launch:LAUNCH});}
 if(path==='/api/inventory'&&method==='GET'){
  const inv=await inventory(env);return json({sizes:inv.sizes.map(x=>({item_type:x.item_type,size:x.size,available:x.quantity>0&&inv.available_for_rewards>0}))});
 }
 if(path==='/api/register'&&method==='POST'){
  const b=await read(req),name=String(b.name||'').trim(),email=String(b.email||'').trim().toLowerCase();
  if(name.length<2||name.length>100||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email.split('@').length!==2)return err('Enter a valid name and email.');
  if(await env.DB.prepare('SELECT id FROM runners WHERE email=?').bind(email).first())return err('Email already registered. Ask a RUN VTX organizer for help restoring access.',409);
  const id=uuid(),key=token();
  try{await env.DB.batch([env.DB.prepare('INSERT INTO runners(id,name,email) VALUES(?,?,?)').bind(id,name,email),env.DB.prepare('INSERT INTO device_sessions(id,runner_id,token_hash) VALUES(?,?,?)').bind(uuid(),id,await hash(key))]);}
  catch(e){if(await env.DB.prepare('SELECT id FROM runners WHERE email=?').bind(email).first())return err('Email already registered. Ask an organizer for help.',409);throw e}
  return json({ok:true,token:key},201);
 }
 if(path==='/api/recover'&&method==='POST'){
  const b=await read(req),email=String(b.email||'').trim().toLowerCase(),code=String(b.code||'').trim().toLowerCase();
  if(email.length>254||!email.includes('@')||!/^[a-f0-9]{32}$/.test(code))return err('Invalid or expired recovery code.',400);
  const digest=await hash(code),id=uuid(),key=token(),keyHash=await hash(key);
  const result=await env.DB.batch([
   env.DB.prepare("INSERT INTO device_sessions(id,runner_id,token_hash) SELECT ?,r.id,? FROM login_tokens t JOIN runners r ON r.email=t.email WHERE t.email=? AND t.token_hash=? AND t.used_at IS NULL AND datetime(t.expires_at)>CURRENT_TIMESTAMP").bind(id,keyHash,email,digest),
   env.DB.prepare("UPDATE device_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE runner_id=(SELECT runner_id FROM device_sessions WHERE id=?) AND id<>? AND revoked_at IS NULL").bind(id,id),
   env.DB.prepare("UPDATE login_tokens SET used_at=CURRENT_TIMESTAMP WHERE email=? AND token_hash=? AND used_at IS NULL AND EXISTS(SELECT 1 FROM device_sessions WHERE id=?)").bind(email,digest,id)
  ]);
  if(!result[0].meta.changes)return err('Invalid or expired recovery code.',400);
  return json({ok:true,token:key});
 }
 if(path.startsWith('/api/admin/')){
  if(!env.ADMIN_TOKEN)return err('Organizer access is not configured.',503);
  if(!await isAdmin(req,env))return err('Organizer access required.',403);
  if(path==='/api/admin/attendance'&&method==='GET'){
   const today=windowAt().date,latest=new Date(today+'T12:00:00Z');
   latest.setUTCDate(latest.getUTCDate()-((latest.getUTCDay()+3)%7));
   const defaultDate=latest.toISOString().slice(0,10)<LAUNCH?LAUNCH:latest.toISOString().slice(0,10);
   const date=new URL(req.url).searchParams.get('date')||defaultDate;
   const d=new Date(date+'T12:00:00Z');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date||d.getUTCDay()!==4||date<LAUNCH)return err('Select a Thursday on or after launch.');
   const rows=(await env.DB.prepare("SELECT r.id AS runner_id,r.name,r.email,COUNT(c.id) AS total_checkins,COALESCE(MAX(CASE WHEN c.run_date=? THEN 1 ELSE 0 END),0) AS attended FROM runners r LEFT JOIN checkins c ON c.runner_id=r.id GROUP BY r.id,r.name,r.email ORDER BY r.name COLLATE NOCASE,r.email").bind(date).all()).results;
   const weekly=(await env.DB.prepare('SELECT run_date,COUNT(*) AS total FROM checkins GROUP BY run_date ORDER BY run_date DESC LIMIT 12').all()).results;
   return json({date,registered:rows.length,attended:rows.reduce((n,r)=>n+r.attended,0),total_checkins:rows.reduce((n,r)=>n+r.total_checkins,0),runners:rows,weekly});
  }
  if(path==='/api/admin/recovery'&&method==='POST'){
   const b=await read(req);
   if(typeof b.runner_id!=='string'||b.runner_id.length>100)return err('Select a registered runner.');
   const r=await env.DB.prepare('SELECT email FROM runners WHERE id=?').bind(b.runner_id).first();
   if(!r)return err('Runner not found.',404);
   const code=hex(crypto.getRandomValues(new Uint8Array(16)));
   await env.DB.batch([
    env.DB.prepare('UPDATE login_tokens SET used_at=CURRENT_TIMESTAMP WHERE email=? AND used_at IS NULL').bind(r.email),
    env.DB.prepare("INSERT INTO login_tokens(id,email,token_hash,expires_at) VALUES(?,?,?,datetime('now','+15 minutes'))").bind(uuid(),r.email,await hash(code))
   ]);
   return json({code,expires_in_minutes:15});
  }
  if(path==='/api/admin/rewards'&&method==='GET'){
   const rows=await env.DB.prepare('SELECT r.id AS runner_id,r.name,w.milestone,w.reward_type,w.size,w.status,w.earned_at,w.fulfilled_at FROM rewards w JOIN runners r ON r.id=w.runner_id ORDER BY w.milestone,r.name').all();
   return json({rewards:rows.results,inventory:await inventory(env)});
  }
  if(path==='/api/admin/inventory'&&method==='POST'){
   const b=await read(req),item=b.reward_type,size=b.size,q=b.quantity;
   if(!TYPES.includes(item)||!SIZES.includes(size)||!Number.isInteger(q)||q<0||q>100000)return err('Invalid inventory adjustment.');
   const result=await env.DB.prepare('UPDATE inventory SET quantity=? WHERE item_type=? AND size=? AND (SELECT COALESCE(SUM(quantity),0) FROM inventory)-quantity+?>=(SELECT COALESCE(SUM(quantity),0) FROM inventory_reservations)').bind(q,item,size,q).run();
   if(!result.meta.changes)return err('Inventory cannot be reduced below the team reservation.',409);
   return json({ok:true,inventory:await inventory(env)});
  }
  if(path==='/api/admin/fulfill'&&method==='POST'){
   const b=await read(req),milestone=b.milestone;
   if(typeof b.runner_id!=='string'||!Number.isInteger(milestone))return err('Invalid reward.');
   try{
    const r=await env.DB.prepare("UPDATE rewards SET status='fulfilled',fulfilled_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE runner_id=? AND milestone=? AND status='claimed' AND reward_type IS NOT NULL AND size IS NOT NULL").bind(b.runner_id,milestone).run();
    if(!r.meta.changes)return err('Reward must be selected and not yet fulfilled.',409);
   }catch(e){if(String(e).includes('VTX_STOCK_UNAVAILABLE'))return err('Selected size or reward stock is unavailable.',409);throw e;}
   return json({ok:true,inventory:await inventory(env)});
  }
  return err('Not found.',404);
 }
 if(!['/api/me','/api/checkin','/api/rewards/claim','/api/auth/logout'].includes(path))return err('Not found.',404);
 const runner=await getRunner(req,env);if(!runner)return err('Not registered on this device.',401);
 if(path==='/api/me'&&method==='GET')return json(await progress(env,runner));
 if(path==='/api/checkin'&&method==='POST'){
  const w=windowAt();if(!w.allowed)return err('Check-in opens Thursdays 5:30–7:30 PM Central starting January 21, 2027.',403);
  if(!nearPlaza(await read(req)))return err('Check in near DeLeon Plaza with location accuracy of 100 meters or better.',403);
  const results=await env.DB.batch([
   env.DB.prepare('INSERT OR IGNORE INTO checkins(id,runner_id,run_date) VALUES(?,?,?)').bind(uuid(),runner.id,w.date),
   env.DB.prepare('INSERT OR IGNORE INTO rewards(id,runner_id,milestone) SELECT ?,?,COUNT(*) FROM checkins WHERE runner_id=? HAVING COUNT(*)>0 AND COUNT(*)%10=0').bind(uuid(),runner.id,runner.id)
  ]);
  if(!results[0].meta.changes)return err('You have already checked in this Thursday.',409);
  return json({ok:true,message:'Thursday check-in recorded.',...await progress(env,runner)});
 }
 if(path==='/api/rewards/claim'&&method==='POST'){
  const b=await read(req),m=b.milestone,item=b.reward_type,size=b.size;
  if(!Number.isInteger(m)||m<10||m%10!==0||!TYPES.includes(item)||!SIZES.includes(size))return err('Invalid reward selection.');
  const result=await env.DB.prepare("UPDATE rewards SET reward_type=?,size=?,status='claimed',updated_at=CURRENT_TIMESTAMP WHERE runner_id=? AND milestone=? AND status IN ('available','claimed') AND EXISTS(SELECT 1 FROM inventory WHERE item_type=? AND size=? AND quantity>0) AND (SELECT COALESCE(SUM(quantity),0) FROM inventory)>(SELECT COALESCE(SUM(quantity),0) FROM inventory_reservations)").bind(item,size,runner.id,m,item,size).run();
  if(!result.meta.changes)return err('This reward or selected size is not available.',409);
  return json({ok:true,...await progress(env,runner)});
 }
 if(path==='/api/auth/logout'&&method==='POST'){await env.DB.prepare('UPDATE device_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=?').bind(await hash(credential(req))).run();return json({ok:true});}
 return err('Not found.',404);
 }catch(e){console.error('RUN VTX request failed',String(e).slice(0,180));return err('Service temporarily unavailable.',500);}
}};
