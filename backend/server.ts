import {inventoryFiles} from './stock-files.ts';
import express from 'express';
import {createServer} from 'vite';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {verifyLogin,endSessions,endedMessage,deviceName,ensureOwnerLogin,SESSION_MS} from './auth.ts';

import path from 'node:path';
import {readFileSync} from 'node:fs';
import {bucketFromEnv,type Bucket} from './object-store.ts';
import {runBackup,backupHistory,restore,unpack,type BackupResult} from './backup.ts';
import {createHash} from 'node:crypto';
import {Store,DomainError,requireThat,today,type Row} from './db.ts';
import {Business,can,modules,validDate} from './service.ts';
import {initialize,importRecords,readProducts} from './import-client.ts';
type Options={demo?:boolean;origins?:string[];ipHeader?:string;apiOnly?:boolean;files?:Bucket|null;backup?:()=>Promise<BackupResult>;restoreToken?:string};
const printScript=readFileSync(new URL('../public/print.js',import.meta.url),'utf8');
export function createApp(store:Store,{demo=true,origins=[],ipHeader='',apiOnly=false,files=null,backup,restoreToken=''}:Options={}){
 const app=express(),b=new Business(store),limits=new Map<string,{count:number;until:number}>();app.disable('x-powered-by');
 // Behind Cloudflare every request arrives from the proxy, so the visitor's address comes from its header.
 const clientIp=(req:any)=>String(ipHeader&&req.headers[ipHeader]||req.ip||'local').split(',')[0].trim();
 const allowed=(origin:string)=>origins.includes(origin);
 app.use((req,res,next)=>{
  res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':apiOnly?'DENY':'SAMEORIGIN','Cache-Control':'no-store'});
  if(apiOnly)res.set({'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'Strict-Transport-Security':'max-age=31536000'});
  // The web app lives on its own subdomain: only the listed origins may call the API with the session cookie.
  const origin=String(req.headers.origin||'');
  if(origin&&allowed(origin)){
   res.set({'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Vary':'Origin'});
   if(req.method==='OPTIONS'){res.set({'Access-Control-Allow-Methods':'GET, POST, PUT, DELETE','Access-Control-Allow-Headers':'Content-Type, X-CSRF-Token, Idempotency-Key','Access-Control-Max-Age':'600'});return res.sendStatus(204)}
  }
  next();
 });
 app.get('/health',(req,res)=>{try{store.db.prepare('SELECT 1 AS ok').get();res.json({ok:true})}catch{res.status(503).json({ok:false})}});
 app.get('/print.js',(req,res)=>res.type('text/javascript').set('Cache-Control','public, max-age=3600').send(printScript));
 app.use((req,res,next)=>{const key=clientIp(req);const now=Date.now();let bucket=limits.get(key);if(!bucket||bucket.until<now){bucket={count:0,until:now+60000};limits.set(key,bucket)}if(++bucket.count>400)return res.status(429).json({error:'Too many requests. Please wait a minute.'});if(limits.size>1000)for(const [k,v] of limits)if(v.until<now)limits.delete(k);next()});
 app.use(express.json({limit:'512kb'}));
 // First data load and disaster recovery: only with RESTORE_TOKEN set, and only into a database
 // that holds nothing but first-start defaults. The backup travels over HTTPS, never an open database port.
 app.post('/api/system/restore',express.raw({type:'application/gzip',limit:'50mb'}),(req,res,next)=>{try{
  const hash=(v:string)=>createHash('sha256').update(v).digest();
  const given=String(req.headers.authorization||'').replace(/^Bearer /,'');
  requireThat(restoreToken.length>=32&&timingSafeEqual(hash(given),hash(restoreToken)),'Restore is not allowed',403);
  requireThat(Buffer.isBuffer(req.body)&&req.body.length,'Send a backup file');
  let dump;try{dump=unpack(req.body)}catch{throw new DomainError('Not a Sai Balaji backup file')}
  let result;try{result=restore(store,dump,{replaceDefaults:true})}catch(e){throw new DomainError((e as Error).message,409)}
  console.log(JSON.stringify({event:'restore',...result}));res.json(result);
 }catch(e){next(e)}});
 // One login, one device: the server checks the session token on every request, so a
 // device that was signed out (login moved elsewhere, password changed) really stops working.
 function session(req:any){const token=(req.headers.cookie||'').split(';').map((x:string)=>x.trim()).find((x:string)=>x.startsWith('crm_session='))?.slice(12);if(!token)return null;const row=store.db.prepare('SELECT * FROM sessions WHERE id=?').get(token) as any;if(row&&row.expires>Date.now())return row;if(row?.ended)req.ended=row.ended;return null}
 const cookie=(res:any,id:string)=>res.cookie('crm_session',id,{httpOnly:true,sameSite:'strict',secure:process.env.COOKIE_SECURE==='true',maxAge:SESSION_MS,path:'/'});
 function createSession(req:any,res:any,userId:string){const id=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex'),now=Date.now();store.db.prepare('INSERT INTO sessions(id,user_id,csrf,expires,device,ip,created) VALUES(?,?,?,?,?,?,?)').run(id,userId,csrf,now+SESSION_MS,deviceName(req.headers['user-agent']),clientIp(req),now);cookie(res,id);return {id,user_id:userId,csrf}}
 const signedOut=(req:any)=>endedMessage[req.ended]||'Session expired. Please sign in again';
 function safeOrigin(req:any){const origin=req.headers.origin;if(origin)requireThat(allowed(origin)||new URL(origin).host===req.headers.host,'Cross-origin request blocked',403)}
 // Sign in with a mobile number or email and password. Throttled per address and per login.
 const loginAttempts=new Map<string,{count:number;until:number}>(),failures=new Map<string,{count:number;until:number}>();
 app.post('/api/login',(req:any,res,next)=>{try{
  const key=clientIp(req),now=Date.now();let bucket=loginAttempts.get(key);if(!bucket||bucket.until<now){bucket={count:0,until:now+60000};loginAttempts.set(key,bucket)}requireThat(++bucket.count<=10,'Too many sign-in attempts. Try again in a minute.',429);
  safeOrigin(req);
  const login=String(req.body?.login||'').trim().toLowerCase(),password=String(req.body?.password||'');
  requireThat(login&&password,'Enter your mobile number or email, and your password');
  // Count failures per account, however the number is typed (+91, spaces).
  const account=login.includes('@')?login:login.replace(/\D/g,'').slice(-10);
  const failed=failures.get(account);requireThat(!failed||failed.until<now||failed.count<8,'Too many wrong passwords for this login. Try again in 15 minutes.',429);
  const user=verifyLogin(store,login,password);
  if(!user){const f=failed&&failed.until>=now?failed:{count:0,until:now+15*60000};f.count++;failures.set(account,f);if(failures.size>1000)for(const [k,v] of failures)if(v.until<now)failures.delete(k);throw new DomainError('Mobile number, email or password is incorrect',401)}
  failures.delete(account);
  requireThat(user.active!==false,'This account has been switched off. Ask the owner.',403);
  const current=session(req);
  const other=store.db.prepare('SELECT device,ip,created FROM sessions WHERE user_id=? AND expires>? AND id<>? ORDER BY created DESC').get(user.id,now,current?.id||'') as any;
  // Already open elsewhere: ask first, then sign the other device out.
  if(other&&req.body.force!==true){res.status(409).json({error:'This login is already open on another device',device:other.device||'Another device',since:other.created||null,confirm:true});return}
  store.tx(()=>{if(current)store.db.prepare('DELETE FROM sessions WHERE id=?').run(current.id);endSessions(store,user.id,'moved')});
  const sess=createSession(req,res,user.id);
  b.audit(user,other?'Signed in (other device signed out)':'Signed in',{id:user.id,device:deviceName(req.headers['user-agent']),ip:key});
  res.json({ok:true,csrf:sess.csrf});
 }catch(e){next(e)}});
 app.get('/api/bootstrap',(req:any,res,next)=>{try{let sess=session(req);if(!sess){requireThat(demo,req.ended?signedOut(req):'Sign in to continue',401);sess=createSession(req,res,'owner')}const user=store.get('users',sess.user_id);requireThat(user.active,'Account is inactive',403);res.json({user,csrf:sess.csrf,demo,users:demo?store.all('users').filter(u=>u.active).map(({id,name,role})=>({id,name,role})):[],permissions:modules.filter(m=>can(user,m))})}catch(e){next(e)}});
 app.use('/api',(req:any,res,next)=>{try{const sess=session(req);requireThat(sess,signedOut(req),401);const actor=store.get('users',sess.user_id);requireThat(actor.active,'This account has been switched off. Ask the owner.',403);req.actor=actor;req.session=sess;
  // Sessions last 12 hours from the last use, renewed at most every 10 minutes.
  if(sess.expires-Date.now()<SESSION_MS-600000){store.db.prepare('UPDATE sessions SET expires=? WHERE id=?').run(Date.now()+SESSION_MS,sess.id);cookie(res,sess.id)}
  if(req.method!=='GET'){safeOrigin(req);requireThat(req.headers['x-csrf-token']===sess.csrf,'Security token invalid. Reload and try again',403)}next()}catch(e){next(e)}});
 app.post('/api/demo/switch',(req:any,res,next)=>{try{requireThat(demo,'Demo switching is disabled',403);const user=store.get('users',req.body.userId);requireThat(user.active,'Account inactive');store.db.prepare('UPDATE sessions SET user_id=? WHERE id=?').run(user.id,req.session.id);b.audit(req.actor,'Demo role switch',user);res.json({ok:true})}catch(e){next(e)}});
 app.post('/api/logout',(req:any,res)=>{store.db.prepare('DELETE FROM sessions WHERE id=?').run(req.session.id);res.clearCookie('crm_session');res.json({ok:true})});
 app.get('/api/workspace',(req:any,res,next)=>{try{const page=String(req.query.page||'dashboard');requireThat(modules.includes(page)&&can(req.actor,page),'Access denied',403);const from=String(req.query.from||'0000-01-01'),to=String(req.query.to||'9999-12-31');validDate(from);validDate(to);requireThat(from<=to,'Start date must be before end date');res.json(b.snapshot(req.actor,from,to))}catch(e){next(e)}});
 inventoryFiles(app,store,files);
 // Owner-only view of the nightly backup → R2 → restore check, and a way to run it now.
 app.get('/api/system/backups',(req:any,res,next)=>{try{requireThat(req.actor.role==='Owner','Owner only',403);res.json({runs:backupHistory(store)})}catch(e){next(e)}});
 app.post('/api/system/backups',async(req:any,res,next)=>{try{requireThat(req.actor.role==='Owner','Owner only',403);requireThat(backup,'Backups are not configured',404);res.json(await backup!())}catch(e){next(e)}});
 // Per-user saved views: filters and the open cart resume after a refresh or on another day.
 app.put('/api/views/:key',(req:any,res,next)=>{try{
   const key=String(req.params.key),value=req.body?.value;
   requireThat(['billing','catalogue','cart'].includes(key),'Unknown view',404);
   requireThat(value===null||(typeof value==='object'&&!Array.isArray(value)),'Invalid view');
   requireThat(JSON.stringify(value).length<=20000,'Saved view is too large');
   const views={...(store.get('users',req.actor.id).views||{})};
   if(value===null)delete views[key];else views[key]=value;
   store.update('users',req.actor.id,{views});res.json({ok:true});
 }catch(e){next(e)}});
 app.post('/api/products/import',express.raw({type:'application/octet-stream',limit:'2mb'}),async(req:any,res,next)=>{
   try{
     requireThat(can(req.actor,'settings',true),'Product management permission required',403);
     requireThat(Buffer.isBuffer(req.body),'Select an Excel workbook');
     const rows=await readProducts(req.body);
     const report=store.tx(()=>importRecords(store,rows));
     res.json(report);
   }catch(err){next(err instanceof DomainError?err:new DomainError('Cannot read STOCK REPORT. Check the Excel file.'))}
 });
 app.post('/api/commands',(req:any,res,next)=>{try{const {action,payload}=req.body;requireThat(payload&&typeof payload==='object','Invalid command payload');requireThat(!['stock','transfer','receive'].includes(action)||b.settings().mode!=='Client records','Use the inventory document workflow');
 const result=b.command(req.actor,action,payload,String(req.headers['idempotency-key']||''));res.json({ok:true,result:action==='inventoryDoc'?{id:result.id,status:result.status}:result})}catch(e){next(e)}});
 app.get('/api/export',(req:any,res,next)=>{try{const kind=String(req.query.kind||'orders');const map:Record<string,string>={orders:'orders',customers:'customers',suppliers:'suppliers',purchases:'purchases',payments:'payments',expenses:'expenses',movements:'inventory',audits:'staff',bills:'suppliers'};requireThat(kind in map&&can(req.actor,map[kind]),'Export access denied',403);const from=String(req.query.from||'0000-01-01'),to=String(req.query.to||'9999-12-31'),q=String(req.query.q||'').toLowerCase(),status=String(req.query.status||'');const snap=b.snapshot(req.actor,from,to);const ids=typeof req.query.ids==='string'?new Set(req.query.ids.split(',')):null;const rows=snap[kind].filter((r:Row)=>(!ids||ids.has(r.id))&&(!r.date||(r.date>=from&&r.date<=to))&&(!status||r.status===status)&&JSON.stringify(r).toLowerCase().includes(q));const cols=[...new Set<string>(rows.flatMap((r:Row)=>Object.keys(r)))].filter(k=>!rows.some((r:Row)=>typeof r[k]==='object'));const esc=(v:any)=>'"'+String(v??'').replace(/^[=+@\-]/,"'$&").replaceAll('"','""')+'"';const csv='\uFEFF'+[cols.map(esc).join(','),...rows.map((r:Row)=>cols.map(k=>esc(r[k])).join(','))].join('\r\n');res.set({'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="sri-balaji-${kind}.csv"`}).send(csv)}catch(e){next(e)}});
 app.get('/api/invoices/:id/print',(req:any,res,next)=>{try{requireThat(can(req.actor,'orders')||can(req.actor,'payments'),'Access denied',403);const i=store.get('invoices',req.params.id);requireThat(req.actor.role!=='Franchise Admin'||i.items?.length&&i.items.every(x=>x.warehouseId===req.actor.warehouseId),'Access denied',403);const esc=(v:any)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));const amt=(v:number)=>'₹'+(v/100).toLocaleString('en-IN',{minimumFractionDigits:2});res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(i.number)}</title><style>body{font:14px system-ui;color:#261e19;max-width:850px;margin:60px auto;padding:25px}h1{font-size:28px}header{display:flex;justify-content:space-between;border-bottom:2px solid #9e6840;padding-bottom:25px}table{width:100%;border-collapse:collapse;margin-top:35px}td,th{padding:13px;text-align:left;border-bottom:1px solid #ddd}.total{text-align:right;font-size:20px}small{color:#888}@media print{button{display:none}}</style></head><body><button id="print-invoice">Print / Save as PDF</button><script src="/print.js" defer></script><header><div><h1>${esc(i.businessName)}</h1><p>FINALIZED INVOICE · ${esc(i.number)}</p></div><div>Date ${esc(i.date)}<br>Due ${esc(i.due)}</div></header><h3>${esc(i.customerName)}</h3><p>${esc(i.customerAddress)}</p><table><thead><tr><th>Product</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${i.items.map((it:Row)=>`<tr><td>${esc(it.productName||store.get('products',it.productId).name)}</td><td>${it.qty} ${esc(it.sellingUnit||'eggs')}</td><td>${amt(it.rate)}</td><td>${amt(it.qty*it.rate)}</td></tr>`).join('')}</tbody></table><p class="total">Subtotal ${amt(i.subtotal)}<br>Discount ${amt(i.discount)}<br>Charges ${amt(i.charges)} · Tax ${amt(i.tax)}<br><strong>Invoice total ${amt(i.amount)}</strong><br>Credits ${amt(i.credit||0)}<br>Allocated payments ${amt(b.invoicePaid(i.id))}<br>Balance ${amt(b.invoiceBalance(i))}</p><p><small>Thank you for choosing fresh.</small></p></body></html>`)}catch(e){next(e)}});
 app.use('/api',(req,res)=>res.status(404).json({error:'API endpoint not found'}));
 app.use((err:any,req:any,res:any,next:any)=>{const status=err instanceof DomainError?err.status:err.type==='entity.parse.failed'?400:500;console.error(JSON.stringify({level:status>=500?'error':'info',event:'request_failed',path:req.path,status,message:err.message}));res.status(status).json({error:status===500?'Unable to complete operation. No transaction was committed.':err.message})});return app;
}
if(process.env.NODE_ENV!=='test'){
 const demo=process.env.DEMO_MODE!=='false';
 const store=new Store(process.env.DATABASE_URL||process.env.DATABASE_PATH||'data/client.sqlite');initialize(store);
 // The owner's sign-in comes from ADMIN_MOBILE and ADMIN_PASSWORD on the first start only; after that it is managed in Team members.
 const owner=ensureOwnerLogin(store,{phone:process.env.ADMIN_MOBILE,password:process.env.ADMIN_PASSWORD,reset:process.env.ADMIN_RESET==='true'});
 console.log(JSON.stringify({event:'owner_login',status:owner}));
 if(!demo&&owner==='missing')throw new Error('Set ADMIN_MOBILE and ADMIN_PASSWORD (8+ characters) for the first start');
 const apiOnly=process.env.API_ONLY==='true',origins=(process.env.FRONTEND_ORIGIN||'').split(',').map(s=>s.trim().replace(/\/$/,'')).filter(Boolean);
 let backingUp=false;
 async function backup(){
  requireThat(!backingUp,'A backup is already running',409);backingUp=true;
  try{const r=await runBackup(store,{bucket:bucketFromEnv('R2_BACKUP_BUCKET'),url:process.env.DATABASE_URL});console.log(JSON.stringify({event:'backup',...r}));return r}
  finally{backingUp=false}
 }
 const app=createApp(store,{demo,origins,ipHeader:(process.env.CLIENT_IP_HEADER||'').toLowerCase(),apiOnly,files:bucketFromEnv('R2_BUCKET'),backup,restoreToken:process.env.RESTORE_TOKEN||''});
 if(apiOnly)app.use((req,res)=>res.status(404).json({error:'Not found'}));
 else if(process.env.NODE_ENV==='production'){app.use((req,res,next)=>{res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; frame-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'");next()});app.use(express.static('dist'));app.use((req,res)=>res.sendFile(path.resolve('dist/index.html')))}else app.use((await createServer({server:{middlewareMode:true,fs:{deny:['.env','.env.*','**/*.{crt,pem,sqlite,sqlite-*,db}','**/.git/**','**/data/**']}},appType:'spa'})).middlewares);
 const port=Number(process.env.PORT||3000);const server=app.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(JSON.stringify({event:'server_ready',url:`http://localhost:${port}`,demo})));
 // Nightly backup at BACKUP_TIME (India time); runs late if the server was down then.
 const backupAt=process.env.BACKUP_TIME||'02:30';
 const nightly=()=>{if(process.env.BACKUP_DISABLED==='true'||backingUp)return;const now=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()),day=today();if(now<backupAt||backupHistory(store,5).some(r=>r.ok&&today(new Date(r.at))===day))return;backup().catch(e=>console.error(JSON.stringify({event:'backup_failed',message:e.message})))};
 const timer=setInterval(()=>{try{nightly()}catch(e){console.error(JSON.stringify({event:'backup_schedule_failed',message:(e as Error).message}))}try{store.db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now()-86400000);const b=new Business(store);store.tx(()=>{const owner=store.get('users','owner');if(store.get('settings','business').automations.reorder)b.generateFollowups(owner);for(const c of b.all('campaigns').filter(c=>c.status==='Scheduled'&&c.scheduledAt&&new Date(c.scheduledAt).getTime()<=Date.now())){const result=b.execute(owner,'campaignRun',{id:c.id});b.audit(owner,'Scheduled campaign simulation',result)}})}catch(e){console.error(JSON.stringify({event:'scheduler_failed',message:(e as Error).message}))}},60000);timer.unref();
 for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{clearInterval(timer);server.close(()=>{store.close();process.exit(0)})});
}
