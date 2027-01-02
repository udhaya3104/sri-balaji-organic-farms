import {inventoryFiles} from './stock-files.ts';
import express from 'express';
import {createServer} from 'vite';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {verifyLogin,endSessions,endedMessage,deviceName,ensureOwnerLogin,loginId,SESSION_MS} from './auth.ts';

import path from 'node:path';
import {readFileSync} from 'node:fs';
import {bucketFromEnv,type Bucket} from './object-store.ts';
import {runBackup,backupHistory,restore,unpack,type BackupResult,type Dump} from './backup.ts';
import {createHash} from 'node:crypto';
import {Store,DomainError,requireThat,today,type Row} from './db.ts';
import {Business,can,modules,validDate} from './service.ts';
import {initialize,importRecords,readProducts} from './import-client.ts';
import {receiptPage} from './receipt.ts';
import {purgeTrash} from './catalogue.ts';
import {Tenants,HQ,franchiseConfig,hqFranchiseData,franchiseData,hqCatalogue,activity,waiting} from './franchise.ts';
import {dailyReminders} from './whatsapp-auto.ts';
import {webhookRoutes,pump} from './whatsapp.ts';
import {whatsappRoutes} from './whatsapp-routes.ts';
type Options={demo?:boolean;origins?:string[];ipHeader?:string;apiOnly?:boolean;files?:Bucket|null;backup?:()=>Promise<BackupResult>;restoreToken?:string;tenants?:Tenants};
const printScript=readFileSync(new URL('../public/print.js',import.meta.url),'utf8');
// Head Office and every franchise sign in on the same page. A franchise's session token starts with the
// franchise id ("f1a2b3c4d5.<random>") so the server knows which business's database to look in; a Head Office
// token is just the random part. Each request then runs against that business only.
const tenantOfToken=(token:string)=>{const dot=token.indexOf('.');return dot>0?token.slice(0,dot):HQ};
export function createApp(store:Store,{demo=true,origins=[],ipHeader='',apiOnly=false,files=null,backup,restoreToken='',tenants=new Tenants(store)}:Options={}){
 const app=express(),limits=new Map<string,{count:number;until:number}>();app.disable('x-powered-by');
 // Behind Cloudflare every request arrives from the proxy, so the visitor's address comes from its header.
 const clientIp=(req:any)=>String(ipHeader&&req.headers[ipHeader]||req.ip||'local').split(',')[0].trim();
 const allowed=(origin:string)=>origins.includes(origin);
 const hqName=()=>{try{return store.get('settings','business').name||'Head Office'}catch{return 'Head Office'}};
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
 // Meta's WhatsApp webhook: public, checked by Meta's signature, and before the per-IP limit (Meta sends in bursts).
 webhookRoutes(app,store,tenants,files);
 app.use((req,res,next)=>{const key=clientIp(req);const now=Date.now();let bucket=limits.get(key);if(!bucket||bucket.until<now){bucket={count:0,until:now+60000};limits.set(key,bucket)}if(++bucket.count>400)return res.status(429).json({error:'Too many requests. Please wait a minute.'});if(limits.size>1000)for(const [k,v] of limits)if(v.until<now)limits.delete(k);next()});
 app.use(express.json({limit:'512kb'}));
 // First data load and disaster recovery: only with RESTORE_TOKEN set, and only into a database
 // that holds nothing but first-start defaults. The backup travels over HTTPS, never an open database port.
 app.post('/api/system/restore',express.raw({type:'application/gzip',limit:'50mb'}),(req,res,next)=>{try{
  const hash=(v:string)=>createHash('sha256').update(v).digest();
  const given=String(req.headers.authorization||'').replace(/^Bearer /,'');
  requireThat(restoreToken.length>=32&&timingSafeEqual(hash(given),hash(restoreToken)),'Restore is not allowed',403);
  requireThat(Buffer.isBuffer(req.body)&&req.body.length,'Send a backup file');
  let dump:Dump;try{dump=unpack(req.body)}catch{throw new DomainError('Not a Sai Balaji backup file')}
  let result:{ok:boolean;mismatches:string[];rows:number};try{
   result=restore(store,dump,{replaceDefaults:true});
   // Each franchise's records come back into its own (empty) database.
   for(const [id,d] of Object.entries(dump.franchises||{}))result.mismatches.push(...restore(tenants.store(id),d).mismatches.map(t=>id+':'+t));
   result.ok=!result.mismatches.length;tenants.index();
  }catch(e){throw new DomainError((e as Error).message,409)}
  console.log(JSON.stringify({event:'restore',...result}));res.json(result);
 }catch(e){next(e)}});
 // One login, one device: the server checks the session token on every request, so a
 // device that was signed out (login moved elsewhere, password changed) really stops working.
 function session(req:any){
  const token=(req.headers.cookie||'').split(';').map((x:string)=>x.trim()).find((x:string)=>x.startsWith('crm_session='))?.slice(12);if(!token)return null;
  const tenant=tenantOfToken(token);let s:Store;
  try{s=tenant===HQ?store:(tenants.get(tenant),tenants.store(tenant))}catch{return null}
  const row=s.db.prepare('SELECT * FROM sessions WHERE id=?').get(token) as any;
  if(row&&row.expires>Date.now())return {...row,tenant,store:s};
  if(row?.ended)req.ended=row.ended;return null;
 }
 const cookie=(res:any,id:string)=>res.cookie('crm_session',id,{httpOnly:true,sameSite:'strict',secure:process.env.COOKIE_SECURE==='true',maxAge:SESSION_MS,path:'/'});
 function createSession(req:any,res:any,userId:string,tenant:string){const s=tenant===HQ?store:tenants.store(tenant);const id=(tenant===HQ?'':tenant+'.')+randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex'),now=Date.now();s.db.prepare('INSERT INTO sessions(id,user_id,csrf,expires,device,ip,created) VALUES(?,?,?,?,?,?,?)').run(id,userId,csrf,now+SESSION_MS,deviceName(req.headers['user-agent']),clientIp(req),now);
  // The team list shows when each person last signed in.
  try{s.update('users',userId,{lastSignIn:new Date(now).toISOString()})}catch{/* a missing user cannot sign in anyway */}
  cookie(res,id);return {id,user_id:userId,csrf,tenant,store:s}}
 const signedOut=(req:any)=>endedMessage[req.ended]||'Session expired. Please sign in again';
 function safeOrigin(req:any){const origin=req.headers.origin;if(origin)requireThat(allowed(origin)||new URL(origin).host===req.headers.host,'Cross-origin request blocked',403)}
 const switcher=()=>tenants.list().map(f=>({id:f.id,name:f.name,status:f.status}));
 // Who is asking, and which business they are working in. The Head Office owner can look inside a franchise:
 // then the franchise's records are shown, read only, and Franchises itself is hidden until they switch back.
 function context(sess:any){
  const home:Store=sess.store,user=home.get('users',sess.user_id);
  requireThat(user.active!==false,'This account has been switched off. Ask the owner.',403);
  const limits=()=>['franchises',...franchiseConfig(store).off];
  if(sess.tenant!==HQ){
   const f=tenants.get(sess.tenant);
   requireThat(f.status==='Active',endedMessage.paused,401);
   return {actor:{...user,tenantOff:limits()},homeUser:user,home,tenant:f.id,store:home,b:tenants.business(f.id),viewing:false,
    info:{kind:'franchise',id:f.id,name:f.name,headOffice:hqName()}};
  }
  if(sess.viewing&&user.role==='Owner'){
   let f:Row|null=null;try{f=tenants.get(sess.viewing)}catch{/* removed: back to Head Office */}
   if(f)return {actor:{...user,tenantOff:limits(),readOnly:true,viewing:f.id},homeUser:user,home,tenant:f.id,store:tenants.store(f.id),b:tenants.business(f.id),viewing:true,
    info:{kind:'franchise',id:f.id,name:f.name,headOffice:hqName(),viewing:true,status:f.status},switcher:switcher()};
  }
  return {actor:user,homeUser:user,home,tenant:HQ,store,b:tenants.business(HQ),viewing:false,info:{kind:'hq',id:HQ,name:hqName()},
   switcher:user.role==='Owner'?switcher():undefined};
 }
 // Sign in with a mobile number or email and password. Throttled per address and per login.
 const loginAttempts=new Map<string,{count:number;until:number}>(),failures=new Map<string,{count:number;until:number}>();
 app.post('/api/login',(req:any,res,next)=>{try{
  const key=clientIp(req),now=Date.now();let bucket=loginAttempts.get(key);if(!bucket||bucket.until<now){bucket={count:0,until:now+60000};loginAttempts.set(key,bucket)}requireThat(++bucket.count<=10,'Too many sign-in attempts. Try again in a minute.',429);
  safeOrigin(req);
  const login=String(req.body?.login||'').trim().toLowerCase(),password=String(req.body?.password||'');
  requireThat(login&&password,'Enter your mobile number or email, and your password');
  // Count failures per account, however the number is typed (+91, spaces).
  const account=login.includes('@')||/[a-z]/.test(login)?login:login.replace(/\D/g,'').slice(-10);
  const failed=failures.get(account);requireThat(!failed||failed.until<now||failed.count<8,'Too many wrong passwords for this login. Try again in 15 minutes.',429);
  // Which business this login belongs to: Head Office or one franchise.
  let tenant=tenants.tenantOf(login),franchise:Row|null=null;
  if(tenant!==HQ){try{franchise=tenants.get(tenant)}catch{tenant=HQ}}
  const s=tenant===HQ?store:tenants.store(tenant);
  const user=verifyLogin(s,login,password);
  if(!user){const f=failed&&failed.until>=now?failed:{count:0,until:now+15*60000};f.count++;failures.set(account,f);if(failures.size>1000)for(const [k,v] of failures)if(v.until<now)failures.delete(k);throw new DomainError('Mobile number, email or password is incorrect',401)}
  failures.delete(account);
  requireThat(user.active!==false,'This account has been switched off. Ask the owner.',403);
  requireThat(!franchise||franchise.status==='Active',endedMessage.paused,403);
  const current=session(req);
  const other=s.db.prepare('SELECT device,ip,created FROM sessions WHERE user_id=? AND expires>? AND id<>? ORDER BY created DESC').get(user.id,now,current?.id||'') as any;
  // Already open elsewhere: ask first, then sign the other device out.
  if(other&&req.body.force!==true){res.status(409).json({error:'This login is already open on another device',device:other.device||'Another device',since:other.created||null,confirm:true});return}
  if(current)current.store.db.prepare('DELETE FROM sessions WHERE id=?').run(current.id);
  s.tx(()=>endSessions(s,user.id,'moved'));
  const sess=createSession(req,res,user.id,tenant);
  new Business(s).audit(user,other?'Signed in (other device signed out)':'Signed in',{id:user.id,device:deviceName(req.headers['user-agent']),ip:key});
  res.json({ok:true,csrf:sess.csrf});
 }catch(e){next(e)}});
 app.get('/api/bootstrap',(req:any,res,next)=>{try{let sess=session(req);if(!sess){requireThat(demo,req.ended?signedOut(req):'Sign in to continue',401);sess=createSession(req,res,'owner',HQ)}const ctx=context(sess);const user=ctx.actor;
  res.json({user,csrf:sess.csrf,demo,users:demo&&ctx.tenant===HQ?store.all('users').filter(u=>u.active).map(({id,name,role})=>({id,name,role})):[],permissions:modules.filter(m=>can(user,m)),tenant:ctx.info,franchises:ctx.switcher||[]})}catch(e){next(e)}});
 app.use('/api',(req:any,res,next)=>{try{const sess=session(req);requireThat(sess,signedOut(req),401);const ctx=context(sess);Object.assign(req,{actor:ctx.actor,session:sess,ctx,store:ctx.store,b:ctx.b});
  // Sessions last 12 hours from the last use, renewed at most every 10 minutes.
  if(sess.expires-Date.now()<SESSION_MS-600000){sess.store.db.prepare('UPDATE sessions SET expires=? WHERE id=?').run(Date.now()+SESSION_MS,sess.id);cookie(res,sess.id)}
  if(req.method!=='GET'){safeOrigin(req);requireThat(req.headers['x-csrf-token']===sess.csrf,'Security token invalid. Reload and try again',403);
   // Looking inside a franchise from Head Office changes nothing there.
   if(ctx.viewing&&!['/logout','/franchises/view'].includes(req.path)&&!req.path.startsWith('/views/'))throw new DomainError(`You are looking at ${ctx.info.name} (read only). Switch back to Head Office to make changes.`,403);
  }next()}catch(e){next(e)}});
 app.post('/api/demo/switch',(req:any,res,next)=>{try{requireThat(demo&&req.ctx.tenant===HQ&&!req.ctx.viewing,'Demo switching is disabled',403);const user=store.get('users',req.body.userId);requireThat(user.active,'Account inactive');store.db.prepare('UPDATE sessions SET user_id=? WHERE id=?').run(user.id,req.session.id);req.b.audit(req.actor,'Demo role switch',user);res.json({ok:true})}catch(e){next(e)}});
 app.post('/api/logout',(req:any,res)=>{req.session.store.db.prepare('DELETE FROM sessions WHERE id=?').run(req.session.id);res.clearCookie('crm_session');res.json({ok:true})});
 app.get('/api/workspace',(req:any,res,next)=>{try{const page=String(req.query.page||'dashboard');requireThat(modules.includes(page)&&can(req.actor,page),'Access denied',403);const from=String(req.query.from||'0000-01-01'),to=String(req.query.to||'9999-12-31');validDate(from);validDate(to);requireThat(from<=to,'Start date must be before end date');
  const data=req.b.snapshot(req.actor,from,to);
  if(req.ctx.tenant!==HQ){Object.assign(data,franchiseData(tenants,req.ctx.tenant));if(page==='inventory')data.hqCatalogue=hqCatalogue(tenants)}
  else if(page==='franchises')Object.assign(data,hqFranchiseData(tenants));
  data.tenant=req.ctx.info;
  res.json(data)}catch(e){next(e)}});
 // Head Office: switch to look inside a franchise (read only), or back.
 app.post('/api/franchises/view',(req:any,res,next)=>{try{
  const {session:sess,ctx}=req;
  requireThat(sess.tenant===HQ&&ctx.homeUser.role==='Owner','Only the Head Office owner can switch branches',403);
  const id=req.body?.id?String(req.body.id):'';
  if(id){const f=tenants.get(id);store.db.prepare('UPDATE sessions SET viewing=? WHERE id=?').run(f.id,sess.id);tenants.business(HQ).audit(ctx.homeUser,'Opened franchise view',{id:f.id,name:f.name})}
  else store.db.prepare('UPDATE sessions SET viewing=NULL WHERE id=?').run(sess.id);
  res.json({ok:true});
 }catch(e){next(e)}});
 // Head Office: what is happening right now across every branch.
 app.get('/api/franchises/activity',(req:any,res,next)=>{try{requireThat(req.ctx.tenant===HQ&&can(req.actor,'franchises'),'Access denied',403);
  res.json({items:activity(tenants,{branch:String(req.query.branch||''),limit:Number(req.query.limit)||50}),at:new Date().toISOString()})}catch(e){next(e)}});
 // Head Office's owner: stock requests waiting to be sent. The app asks every few seconds and sounds an alert for new
 // ones, also while the owner is looking inside a franchise.
 app.get('/api/franchises/waiting',(req:any,res,next)=>{try{const {session:sess,ctx}=req;
  requireThat(sess.tenant===HQ&&ctx.homeUser.role==='Owner'&&!ctx.homeUser.tenantOff?.includes('franchises'),'Access denied',403);
  res.json({items:waiting(tenants)})}catch(e){next(e)}});
 inventoryFiles(app,files);
 whatsappRoutes(app,store,tenants,files);
 // Owner-only view of the nightly backup → R2 → restore check, and a way to run it now. Head Office only:
 // the backup covers every franchise too.
 const backupOwner=(req:any)=>requireThat(req.ctx.tenant===HQ&&!req.ctx.viewing&&req.actor.role==='Owner','Owner only',403);
 app.get('/api/system/backups',(req:any,res,next)=>{try{backupOwner(req);res.json({runs:backupHistory(store)})}catch(e){next(e)}});
 app.post('/api/system/backups',async(req:any,res,next)=>{try{backupOwner(req);requireThat(backup,'Backups are not configured',404);res.json(await backup!())}catch(e){next(e)}});
 // Per-user saved views: filters and the open cart resume after a refresh or on another day.
 // They belong to the person signed in, so the Head Office owner looking at a franchise keeps their own.
 app.put('/api/views/:key',(req:any,res,next)=>{try{
   const key=String(req.params.key),value=req.body?.value;
   requireThat(['billing','catalogue','cart'].includes(key),'Unknown view',404);
   requireThat(value===null||(typeof value==='object'&&!Array.isArray(value)),'Invalid view');
   requireThat(JSON.stringify(value).length<=20000,'Saved view is too large');
   const {home,homeUser}=req.ctx;
   const views={...(home.get('users',homeUser.id).views||{})};
   if(value===null)delete views[key];else views[key]=value;
   home.update('users',homeUser.id,{views});res.json({ok:true});
 }catch(e){next(e)}});
 app.post('/api/products/import',express.raw({type:'application/octet-stream',limit:'2mb'}),async(req:any,res,next)=>{
   try{
     requireThat(can(req.actor,'settings',true),'Product management permission required',403);
     requireThat(Buffer.isBuffer(req.body),'Select an Excel workbook');
     const rows=await readProducts(req.body);
     const report=req.store.tx(()=>importRecords(req.store,rows));
     res.json(report);
   }catch(err){next(err instanceof DomainError?err:new DomainError('Cannot read STOCK REPORT. Check the Excel file.'))}
 });
 app.post('/api/commands',(req:any,res,next)=>{try{const {action,payload}=req.body;requireThat(payload&&typeof payload==='object','Invalid command payload');requireThat(!['stock','transfer','receive'].includes(action)||req.b.settings().mode!=='Client records','Use the inventory document workflow');
 // A login works in one business only: Head Office or one franchise.
 if(action==='staff'&&payload.email){const used=tenants.clash(loginId(payload.email),req.ctx.tenant);requireThat(!used,`This login is already used at ${used}. Choose another.`,409)}
 const result=req.b.command(req.actor,action,payload,String(req.headers['idempotency-key']||''));
 if(action==='staff'||action==='franchise')tenants.index();
 res.json({ok:true,result:action==='inventoryDoc'?{id:result.id,status:result.status}:result})}catch(e){next(e)}});
 app.get('/api/export',(req:any,res,next)=>{try{const kind=String(req.query.kind||'orders');const map:Record<string,string>={orders:'orders',customers:'customers',suppliers:'suppliers',purchases:'purchases',payments:'payments',expenses:'expenses',movements:'inventory',audits:'staff',bills:'suppliers'};requireThat(kind in map&&can(req.actor,map[kind]),'Export access denied',403);const from=String(req.query.from||'0000-01-01'),to=String(req.query.to||'9999-12-31'),q=String(req.query.q||'').toLowerCase(),status=String(req.query.status||'');const snap=req.b.snapshot(req.actor,from,to);const ids=typeof req.query.ids==='string'?new Set(req.query.ids.split(',')):null;const rows=snap[kind].filter((r:Row)=>(!ids||ids.has(r.id))&&(!r.date||(r.date>=from&&r.date<=to))&&(!status||r.status===status)&&JSON.stringify(r).toLowerCase().includes(q));const cols=[...new Set<string>(rows.flatMap((r:Row)=>Object.keys(r)))].filter(k=>!rows.some((r:Row)=>typeof r[k]==='object'));const esc=(v:any)=>'"'+String(v??'').replace(/^[=+@\-]/,"'$&").replaceAll('"','""')+'"';const csv='\uFEFF'+[cols.map(esc).join(','),...rows.map((r:Row)=>cols.map(k=>esc(r[k])).join(','))].join('\r\n');res.set({'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="sri-balaji-${kind}.csv"`}).send(csv)}catch(e){next(e)}});
 app.get('/api/invoices/:id/print',(req:any,res,next)=>{try{requireThat(can(req.actor,'orders')||can(req.actor,'payments'),'Access denied',403);const i=req.store.get('invoices',req.params.id);requireThat(req.actor.role!=='Franchise Admin'||i.items?.length&&i.items.every((x:Row)=>x.warehouseId===req.actor.warehouseId),'Access denied',403);
  res.type('html').send(receiptPage(req.b,req.store,i,{paper:req.query.paper==='58'?58:80,embed:req.query.embed==='1'}))}catch(e){next(e)}});
 app.use('/api',(req,res)=>res.status(404).json({error:'API endpoint not found'}));
 app.use((err:any,req:any,res:any,next:any)=>{const status=err instanceof DomainError?err.status:err.type==='entity.parse.failed'?400:500;console.error(JSON.stringify({level:status>=500?'error':'info',event:'request_failed',path:req.path,status,message:err.message}));res.status(status).json({error:status===500?'Unable to complete operation. No transaction was committed.':err.message})});return app;
}
/** The minute jobs for one business: expired sessions, the 60-day trash, reorder follow-ups and scheduled campaigns. */
export function upkeep(s:Store){
 s.db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now()-86400000);purgeTrash(s);
 const b=new Business(s);
 s.tx(()=>{const owner=s.get('users','owner');if(s.get('settings','business').automations?.reorder)b.generateFollowups(owner);for(const c of b.all('campaigns').filter(c=>c.status==='Scheduled'&&c.scheduledAt&&new Date(c.scheduledAt).getTime()<=Date.now())){const result=b.execute(owner,'campaignRun',{id:c.id});b.audit(owner,'Scheduled campaign simulation',result)}});
}
if(process.env.NODE_ENV!=='test'){
 const demo=process.env.DEMO_MODE!=='false';
 const store=new Store(process.env.DATABASE_URL||process.env.DATABASE_PATH||'data/client.sqlite');initialize(store);
 const tenants=new Tenants(store);tenants.tidy();
 // The owner's sign-in comes from ADMIN_MOBILE and ADMIN_PASSWORD on the first start only; after that it is managed in Team members.
 const owner=ensureOwnerLogin(store,{phone:process.env.ADMIN_MOBILE,password:process.env.ADMIN_PASSWORD,reset:process.env.ADMIN_RESET==='true'});
 console.log(JSON.stringify({event:'owner_login',status:owner}));
 if(!demo&&owner==='missing')throw new Error('Set ADMIN_MOBILE and ADMIN_PASSWORD (8+ characters) for the first start');
 const apiOnly=process.env.API_ONLY==='true',origins=(process.env.FRONTEND_ORIGIN||'').split(',').map(s=>s.trim().replace(/\/$/,'')).filter(Boolean);
 let backingUp=false;
 async function backup(){
  requireThat(!backingUp,'A backup is already running',409);backingUp=true;
  try{const r=await runBackup(store,{bucket:bucketFromEnv('R2_BACKUP_BUCKET'),url:process.env.DATABASE_URL,franchises:()=>tenants.list().map(f=>[f.id,tenants.store(f.id)] as [string,Store])});console.log(JSON.stringify({event:'backup',...r}));return r}
  finally{backingUp=false}
 }
 const files=bucketFromEnv('R2_BUCKET');
 const app=createApp(store,{demo,origins,ipHeader:(process.env.CLIENT_IP_HEADER||'').toLowerCase(),apiOnly,files,backup,restoreToken:process.env.RESTORE_TOKEN||'',tenants});
 if(apiOnly)app.use((req,res)=>res.status(404).json({error:'Not found'}));
 else if(process.env.NODE_ENV==='production'){app.use((req,res,next)=>{res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'");next()});app.use(express.static('dist'));app.use((req,res)=>res.sendFile(path.resolve('dist/index.html')))}else app.use((await createServer({server:{middlewareMode:true,fs:{deny:['.env','.env.*','**/*.{crt,pem,sqlite,sqlite-*,db}','**/.git/**','**/data/**']}},appType:'spa'})).middlewares);
 const port=Number(process.env.PORT||3000);const server=app.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(JSON.stringify({event:'server_ready',url:`http://localhost:${port}`,demo})));
 // Nightly backup at BACKUP_TIME (India time); runs late if the server was down then.
 const backupAt=process.env.BACKUP_TIME||'02:30';
 const nightly=()=>{if(process.env.BACKUP_DISABLED==='true'||backingUp)return;const now=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()),day=today();if(now<backupAt||backupHistory(store,5).some(r=>r.ok&&today(new Date(r.at))===day))return;backup().catch(e=>console.error(JSON.stringify({event:'backup_failed',message:e.message})))};
 const timer=setInterval(()=>{try{nightly()}catch(e){console.error(JSON.stringify({event:'backup_schedule_failed',message:(e as Error).message}))}
  for(const [id,s] of [[HQ,store] as [string,Store],...tenants.list().map(f=>[f.id,tenants.store(f.id)] as [string,Store])])
   try{upkeep(s)}catch(e){console.error(JSON.stringify({event:'scheduler_failed',branch:id,message:(e as Error).message}))}
 },60000);timer.unref();
 // WhatsApp's sending line: messages waiting (new, or to try again after a hiccup) go out every few seconds.
 const sender=setInterval(()=>{pump(store,files).catch(e=>console.error(JSON.stringify({event:'whatsapp_pump_failed',message:(e as Error).message})))},5000);sender.unref();
 const reminders=setInterval(()=>{try{if(dailyReminders(store,tenants))pump(store,files).catch(()=>{})}catch(e){console.error(JSON.stringify({event:'whatsapp_reminders_failed',message:(e as Error).message}))}},60000);reminders.unref();
 for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{clearInterval(timer);clearInterval(sender);clearInterval(reminders);server.close(()=>{tenants.close();store.close();process.exit(0)})});
}
