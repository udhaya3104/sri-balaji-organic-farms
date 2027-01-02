// The signed-in side of WhatsApp: settings (Head Office's owner), the inbox of each outlet, templates, bulk sends,
// usage and the failure log. Meta's webhook itself is in backend/whatsapp.ts (webhookRoutes).
import express from 'express';
import {type Store,requireThat,today,type Row} from './db.ts';
import {HQ,type Tenants} from './franchise.ts';
import {can} from './service.ts';
import {type Bucket} from './object-store.ts';
import {AUTOMATIONS,autoConfig,reminderConfig,saveAutomation,guessInput,sendBill,billStatus,startAutomations} from './whatsapp-auto.ts';
import {audience,estimate,startBulk,bulkAction,bulkList,agreeAll,type Audience} from './whatsapp-bulk.ts';
import {configView,saveConfig,renewVerifyToken,checkConnection,syncTemplates,outlets,publicBase,enqueue,pump,waConfig,ready,
 windowOpen,showNumber,chatOf,ensureChat,waNumber,keepMedia,readMedia,logEvent,MEDIA_LIMIT,DEFAULT_RATES,buildTemplate,templateNeeds,createTemplate,deleteTemplate,TEMPLATE_LANGUAGES,type Outgoing} from './whatsapp.ts';

type Scope={all:boolean;outlets:string[];write:boolean;home:string;owner:boolean};
/** Who sees which chats: Head Office's owner every outlet, other Head Office staff Head Office's, a franchise its own. */
function scopeOf(req:any):Scope{
 const {ctx,actor}=req;
 requireThat(can(actor,'whatsapp'),'You do not have WhatsApp access',403);
 const write=!ctx.viewing&&can(actor,'whatsapp',true);
 if(ctx.tenant!==HQ)return {all:false,outlets:[ctx.tenant],write,home:ctx.tenant,owner:actor.role==='Owner'};
 const owner=ctx.homeUser.role==='Owner';
 return {all:owner,outlets:[HQ],write,home:HQ,owner};
}
const sees=(sc:Scope,outlet:string)=>sc.all||sc.outlets.includes(outlet);
function hqOwner(req:any,change=false){
 const {ctx}=req;
 requireThat(ctx.tenant===HQ&&ctx.homeUser.role==='Owner'&&(!change||!ctx.viewing),'Only Head Office\'s owner can do this',403);
}
const clean=(m:Row)=>{const {counted,queue,key,...rest}=m;return rest};
const who=(req:any)=>({sentBy:req.actor.id,sentByName:req.actor.name||''});

/** What a file is, from its first bytes (not from its name), and how WhatsApp sends it. */
export function sniff(b:Buffer,name=''):{mime:string;type:'image'|'video'|'audio'|'document'|'sticker'}|null{
 const hex=b.subarray(0,12).toString('hex'),head=b.subarray(0,12).toString('latin1'),ext=name.toLowerCase().split('.').pop()||'';
 if(hex.startsWith('ffd8ff'))return {mime:'image/jpeg',type:'image'};
 if(hex.startsWith('89504e470d0a1a0a'))return {mime:'image/png',type:'image'};
 if(head.startsWith('RIFF')&&head.slice(8,12)==='WEBP')return {mime:'image/webp',type:'sticker'};
 if(head.startsWith('OggS'))return {mime:'audio/ogg',type:'audio'};
 if(head.startsWith('#!AMR'))return {mime:'audio/amr',type:'audio'};
 if(head.startsWith('ID3')||hex.startsWith('fffb')||hex.startsWith('fff3')||hex.startsWith('fff2'))return {mime:'audio/mpeg',type:'audio'};
 if(hex.startsWith('fff1')||hex.startsWith('fff9'))return {mime:'audio/aac',type:'audio'};
 if(head.slice(4,8)==='ftyp'){const brand=head.slice(8,12);if(/^M4A|^M4B/.test(brand))return {mime:'audio/mp4',type:'audio'};if(/^3gp/.test(brand))return {mime:'video/3gpp',type:'video'};return {mime:'video/mp4',type:'video'}}
 if(head.startsWith('%PDF-'))return {mime:'application/pdf',type:'document'};
 if(hex.startsWith('504b0304')){const map:Record<string,string>={docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'};return map[ext]?{mime:map[ext],type:'document'}:null}
 if(hex.startsWith('d0cf11e0')){const map:Record<string,string>={doc:'application/msword',xls:'application/vnd.ms-excel',ppt:'application/vnd.ms-powerpoint'};return map[ext]?{mime:map[ext],type:'document'}:null}
 if(ext==='txt'&&!b.subarray(0,4096).includes(0))return {mime:'text/plain',type:'document'};
 if(ext==='csv'&&!b.subarray(0,4096).includes(0))return {mime:'text/csv',type:'document'};
 return null;
}
const LIMITS:Record<string,number>={image:5*1024*1024,sticker:500*1024,audio:16*1024*1024,video:16*1024*1024,document:MEDIA_LIMIT};

export function whatsappRoutes(app:express.Express,store:Store,tenants:Tenants,files:Bucket|null){
 const b=()=>tenants.business(HQ);
 const send=()=>{pump(store,files).catch(e=>console.error(JSON.stringify({event:'whatsapp_pump_failed',message:(e as Error).message})))};
 const route=(method:'get'|'post'|'delete',path:string,fn:(req:any,res:any)=>any,...mw:any[])=>app[method](path,...mw,async(req:any,res:any,next:any)=>{try{const out=await fn(req,res);if(out!==undefined&&!res.headersSent)res.json(out)}catch(e){next(e)}});
 const name=(id:string)=>outlets(tenants).find(o=>o.id===id)?.name||'Removed franchise';

 // ── Settings (Head Office's owner) ──
 const view=(req:any)=>({...configView(store,publicBase(req)),outlets:outlets(tenants)});
 route('get','/api/whatsapp/config',req=>{hqOwner(req);return view(req)});
 route('post','/api/whatsapp/config',req=>{hqOwner(req,true);const body=req.body||{};saveConfig(store,body);
  b().audit(req.actor,'WhatsApp settings changed',{id:'whatsapp',changed:Object.keys(body).filter(k=>body[k]!==''&&body[k]!=null)});return view(req)});
 route('post','/api/whatsapp/config/verify-token',req=>{hqOwner(req,true);renewVerifyToken(store);b().audit(req.actor,'WhatsApp verify token renewed',{id:'whatsapp'});return view(req)});
 route('post','/api/whatsapp/config/check',async req=>{hqOwner(req,true);const result=await checkConnection(store);send();return {...view(req),result}});
 route('post','/api/whatsapp/config/test',async req=>{hqOwner(req,true);
  const cfg=waConfig(store);requireThat(ready(cfg),'Save the IDs, the access token and the App Secret first');
  const kind=req.body?.kind==='text'?'text':'template',waId=waNumber(req.body?.to);
  const msg=enqueue(store,tenants,kind==='text'?{waId,outlet:HQ,type:'text',body:String(req.body?.body||'Test message from Sai Balaji Organic Farms'),source:'test',...who(req)}
   :{waId,outlet:HQ,type:'template',template:{name:'hello_world',language:'en_US',category:'UTILITY',components:[],preview:'Hello World (Meta\'s sample template)'},source:'test',...who(req)});
  await pump(store,files);
  return {message:clean(store.get('wa_messages',msg.id))};
 });

 // ── Counts for the red badges ──
 route('get','/api/whatsapp/summary',req=>{
  const sc=scopeOf(req),chats=store.all('wa_contacts').filter(c=>sees(sc,c.outlet));
  const unread=chats.reduce((n,c)=>n+(c.unread||0),0),waiting=chats.filter(c=>c.unread>0).length;
  const latest=chats.reduce((m,c)=>c.unread>0&&c.lastInboundAt>m?c.lastInboundAt:m,'');
  const alerts=sc.owner&&sc.all?store.recent('wa_events',300).filter(e=>e.level==='error'&&!e.seen).length:0;
  return {unread,waiting,latest,alerts,connected:ready(waConfig(store))};
 });

 // ── Inbox ──
 const chatView=(c:Row)=>({...c,number:showNumber(c.id),outletName:name(c.outlet),window:windowOpen(c),windowEnds:c.lastInboundAt?new Date(Date.parse(c.lastInboundAt)+86400000).toISOString():''});
 function chatFor(req:any){const sc=scopeOf(req),c=chatOf(store,String(req.params.id));requireThat(c&&sees(sc,c.outlet),'Chat not found',404);return {sc,c}}
 route('get','/api/whatsapp/chats',req=>{
  const sc=scopeOf(req),q=String(req.query.q||'').toLowerCase().trim(),outlet=String(req.query.outlet||''),filter=String(req.query.filter||'all');
  const rows=store.all('wa_contacts').filter(c=>sees(sc,c.outlet)&&(!outlet||c.outlet===outlet)
   &&(filter==='all'||filter==='unread'&&c.unread>0||filter==='open'&&c.status!=='done'||filter==='done'&&c.status==='done'||filter==='new'&&c.newEnquiry)
   &&(!q||[c.name,c.profileName,c.id,c.phone,c.preview].join(' ').toLowerCase().includes(q)))
   .sort((a,b)=>String(b.lastAt||'').localeCompare(String(a.lastAt||''))).slice(0,400).map(chatView);
  return {chats:rows,outlets:sc.all?outlets(tenants).map(o=>({id:o.id,name:o.name})):[],scope:{all:sc.all,write:sc.write,home:sc.home}};
 });
 route('get','/api/whatsapp/chats/:id',req=>{
  const {sc,c}=chatFor(req);
  const rows=(store.db.prepare(`SELECT data FROM wa_messages WHERE wa_id=? ORDER BY ${store.order} DESC LIMIT 400`).all(c.id) as any[]).map(r=>clean(JSON.parse(r.data))).reverse();
  return {chat:chatView(c),messages:rows,write:sc.write};
 });
 route('post','/api/whatsapp/chats/:id/read',req=>{const {c}=chatFor(req);if(c.unread)store.update('wa_contacts',c.id,{unread:0,readAt:new Date().toISOString()});return {ok:true}});
 route('post','/api/whatsapp/chats/:id/status',req=>{const {sc,c}=chatFor(req);requireThat(sc.write,'Read only',403);const status=req.body?.status==='done'?'done':'open';return chatView(store.update('wa_contacts',c.id,{status,unread:status==='done'?0:c.unread}))});
 route('post','/api/whatsapp/chats/:id/move',req=>{hqOwner(req,true);const {c}=chatFor(req),to=String(req.body?.outlet||'');requireThat(outlets(tenants).some(o=>o.id===to),'Choose an outlet');
  const moved=ensureChat(store,tenants,c.id,{outlet:to,claim:true});logEvent(store,'info','inbox',`Chat with ${c.name||showNumber(c.id)} moved to ${name(to)}`,`By ${req.actor.name||'owner'}`,{waId:c.id,outlet:to});return chatView(moved)});
 route('post','/api/whatsapp/chats/:id/send',req=>{
  const {sc,c}=chatFor(req);requireThat(sc.write,'Read only',403);
  const cfg=waConfig(store);let body=String(req.body?.body||'').trim();
  if(cfg.replySignature&&cfg.signature)body+=`\n\n— ${cfg.signature.replace('{outlet}',name(c.outlet))}`;
  const msg=enqueue(store,tenants,{waId:c.id,type:'text',body,contextId:String(req.body?.replyTo||''),source:'inbox',...who(req)});send();return {message:clean(msg)};
 });
 route('post','/api/whatsapp/chats/:id/media',async req=>{
  const {sc,c}=chatFor(req);requireThat(sc.write,'Read only',403);
  const bytes:Buffer=Buffer.isBuffer(req.body)?req.body:Buffer.alloc(0);requireThat(bytes.length,'Choose a file');
  const fileName=String(req.query.name||'file').replace(/[\\/\r\n"]/g,'').slice(0,120)||'file',kind=sniff(bytes,fileName);
  requireThat(kind,'WhatsApp can send photos (JPG, PNG), videos (MP4), audio (MP3, M4A, OGG, AAC, AMR) and documents (PDF, Word, Excel, PowerPoint, TXT, CSV)');
  const type=kind!.type==='sticker'&&req.query.as!=='sticker'?'image':kind!.type;
  requireThat(type!=='image'||kind!.mime!=='image/webp','Send the photo as JPG or PNG');
  requireThat(bytes.length<=LIMITS[type],`This ${type} is too big for WhatsApp (largest ${Math.round(LIMITS[type]/1048576)} MB)`);
  const localId=await keepMedia(store,files,{bytes,mime:kind!.mime,name:fileName});
  const msg=enqueue(store,tenants,{waId:c.id,type,body:String(req.query.caption||'').slice(0,1024),media:{localId,mime:kind!.mime,name:fileName,voice:req.query.voice==='1'},contextId:String(req.query.replyTo||''),source:'inbox',...who(req)});
  send();return {message:clean(msg)};
 },express.raw({type:'application/octet-stream',limit:'17mb'}));
 route('get','/api/whatsapp/media/:id',async(req,res)=>{
  const sc=scopeOf(req),m=store.get('wa_messages',String(req.params.id));requireThat(sees(sc,m.outlet)||sees(sc,chatOf(store,m.waId)?.outlet||''),'File not found',404);
  requireThat(m.media?.localId,m.media?.tooBig?'This file is too big to keep here. Open it on the phone.':'The file is still downloading from Meta. Try again in a moment.',404);
  const f=await readMedia(store,files,m.media.localId);
  res.set({'Content-Type':f.mime,'Content-Disposition':`${m.type==='document'?'attachment':'inline'}; filename="${encodeURIComponent(f.name||'file')}"`,'Cache-Control':'private, max-age=86400'}).send(f.bytes);
 });
 route('post','/api/whatsapp/messages/:id/retry',req=>{const sc=scopeOf(req);requireThat(sc.write,'Read only',403);const m=store.get('wa_messages',String(req.params.id));requireThat(sees(sc,m.outlet),'Message not found',404);
  requireThat(m.direction==='out'&&m.status==='failed','Only a failed message can be sent again');
  if(m.type!=='template')requireThat(windowOpen(chatOf(store,m.waId)),'More than 24 hours have passed since this customer last wrote: send an approved template instead',409);
  store.update('wa_messages',m.id,{status:'queued',queue:new Date().toISOString(),error:null,attempts:0,retriedBy:req.actor.id});send();return {ok:true}});

 // A chat with a number nobody has written from yet (it opens with a template).
 route('post','/api/whatsapp/chats',req=>{const sc=scopeOf(req);requireThat(sc.write,'Read only',403);
  const waId=waNumber(req.body?.number),outlet=sc.all&&req.body?.outlet?String(req.body.outlet):sc.home;
  requireThat(outlets(tenants).some(o=>o.id===outlet),'Choose an outlet');
  const had=chatOf(store,waId);if(had){requireThat(sees(sc,had.outlet),`This number's chat belongs to ${name(had.outlet)}`,409);return chatView(had)}
  const c=ensureChat(store,tenants,waId,{outlet,name:String(req.body?.name||'').trim().slice(0,80)});return chatView(c)});
 route('post','/api/whatsapp/chats/:id/template',req=>{
  const {sc,c}=chatFor(req);requireThat(sc.write,'Read only',403);
  const t=store.get('wa_templates',String(req.body?.templateId||''));
  const msg=enqueue(store,tenants,{waId:c.id,type:'template',template:buildTemplate(t,req.body?.input||{}),source:'inbox',...who(req)});send();return {message:clean(msg)};
 });
 // A photo, video or document for the top of a template (inbox, bulk messages).
 route('post','/api/whatsapp/files',async req=>{const sc=scopeOf(req);requireThat(sc.write,'Read only',403);
  const bytes:Buffer=Buffer.isBuffer(req.body)?req.body:Buffer.alloc(0);requireThat(bytes.length,'Choose a file');
  const fileName=String(req.query.name||'file').replace(/[\\/\r\n"]/g,'').slice(0,120)||'file',kind=sniff(bytes,fileName);
  requireThat(kind&&['image','video','document'].includes(kind.type==='sticker'?'':kind.type),'Use a JPG or PNG photo, an MP4 video or a PDF');
  requireThat(bytes.length<=LIMITS[kind!.type],`Too big for WhatsApp (largest ${Math.round(LIMITS[kind!.type]/1048576)} MB)`);
  return {localId:await keepMedia(store,files,{bytes,mime:kind!.mime,name:fileName}),type:kind!.type,mime:kind!.mime,name:fileName};
 },express.raw({type:'application/octet-stream',limit:'17mb'}));
 route('get','/api/whatsapp/files/:id',async(req,res)=>{scopeOf(req);const f=await readMedia(store,files,String(req.params.id));res.set({'Content-Type':f.mime,'Cache-Control':'private, max-age=86400'}).send(f.bytes)});

 // ── Failed messages and the log ──
 route('get','/api/whatsapp/events',req=>{const sc=scopeOf(req);requireThat(sc.owner,'Owner only',403);
  const level=String(req.query.level||''),kind=String(req.query.kind||'');
  return {events:store.recent('wa_events',500).filter(e=>(sc.all||sees(sc,e.outlet||''))&&(!level||e.level===level)&&(!kind||e.kind===kind)).map(e=>({...e,outletName:e.outlet?name(e.outlet):''}))}});
 route('post','/api/whatsapp/events/seen',req=>{hqOwner(req,true);store.tx(()=>{for(const e of store.recent('wa_events',500))if(!e.seen)store.update('wa_events',e.id,{seen:true,seenBy:req.actor.id})});return {ok:true}});

 // ── Usage & billing ──
 route('get','/api/whatsapp/usage',req=>{const sc=scopeOf(req);requireThat(sc.owner,'Owner only',403);
  const from=String(req.query.from||today().slice(0,8)+'01'),to=String(req.query.to||today());
  const cfg=waConfig(store),rows=store.all('wa_usage').filter(u=>u.day>=from&&u.day<=to&&(sc.all||sees(sc,u.outlet)));
  return {from,to,rows,outlets:outlets(tenants).filter(o=>sc.all||sees(sc,o.id)).map(o=>({id:o.id,name:o.name})),rates:{...DEFAULT_RATES,...(cfg.rates||{})},gst:cfg.gst??18};
 });

 // ── Bulk messages: Head Office's owner to any outlet's customers, anyone else to their own outlet's ──
 const whoOf=(sc:Scope)=>({all:sc.all,outlets:sc.outlets});
 const audienceOf=(req:any)=>{const a=req.body?.audience||{},list=(v:any)=>Array.isArray(v)?v.map(String).slice(0,500):[];return {outlets:list(a.outlets),areas:list(a.areas),categories:list(a.categories)} as Audience};
 route('post','/api/whatsapp/bulk/preview',req=>{const sc=scopeOf(req);let category=String(req.body?.category||'');
  if(req.body?.templateId){try{category=String(store.get('wa_templates',String(req.body.templateId)).category||'')}catch{/* template gone */}}
  const r=audience(store,tenants,whoOf(sc),audienceOf(req),category),cost=estimate(store,category||'utility',r.people.length);
  return {count:r.people.length,skipped:r.skipped,byOutlet:r.byOutlet,areas:r.areas,categories:r.categories,estimate:cost,names:r.people.slice(0,6).map(p=>p.name)}});
 route('post','/api/whatsapp/bulk/agree',req=>{const sc=scopeOf(req);requireThat(sc.write&&sc.owner,'Only an owner can mark customers as agreed',403);
  const n=agreeAll(tenants,whoOf(sc),audienceOf(req),{id:req.actor.id,name:req.actor.name});
  tenants.business(sc.home).audit(req.actor,'Customers marked as agreed to WhatsApp messages',{id:'whatsapp-consent',count:n});return {changed:n}});
 route('get','/api/whatsapp/bulk',req=>{const sc=scopeOf(req);return {bulk:bulkList(store,whoOf(sc)),outlets:outlets(tenants).filter(o=>sees(sc,o.id)).map(o=>({id:o.id,name:o.name})),scope:{all:sc.all,write:sc.write&&can(req.actor,'campaigns',true),owner:sc.owner}}});
 route('post','/api/whatsapp/bulk',req=>{const sc=scopeOf(req);requireThat(sc.write,'Read only',403);requireThat(can(req.actor,'campaigns',true),'You do not have access to bulk messages',403);
  const bulk=startBulk(store,tenants,whoOf(sc),{...req.body,audience:audienceOf(req)},{id:req.actor.id,name:req.actor.name});
  store.update('wa_bulk',bulk.id,{home:sc.home});tenants.business(sc.home).audit(req.actor,'WhatsApp bulk message',{id:bulk.id,name:bulk.name,total:bulk.total});send();return {bulk}});
 route('post','/api/whatsapp/bulk/:id/:action',req=>{const sc=scopeOf(req);requireThat(sc.write&&can(req.actor,'campaigns',true),'Read only',403);const b=store.get('wa_bulk',String(req.params.id));
  requireThat(sc.all||b.home===sc.home,'Not yours',403);const r=bulkAction(store,b.id,String(req.params.action));send();return {bulk:r}});

 // ── Automatic messages (Head Office's owner sets them for every outlet) ──
 startAutomations(store,tenants,send);
 const autoView=(req:any)=>{const cfg=autoConfig(store),approved:Row[]=store.all('wa_templates').filter(t=>t.status==='APPROVED').map(t=>({...t,needs:templateNeeds(t)}));
  return {automations:AUTOMATIONS.map(a=>({...a,config:cfg[a.key]||{on:false,templateId:'',input:{}},
   suggested:(()=>{const t=approved.find(x=>x.name===a.starter)||null;return t?{templateId:t.id,input:guessInput(t.needs.body.vars,a.fields)}:null})()})),
   reminders:reminderConfig(store),templates:approved,canEdit:req.ctx.tenant===HQ&&req.ctx.homeUser.role==='Owner'&&!req.ctx.viewing,connected:ready(waConfig(store))}};
 route('get','/api/whatsapp/automations',req=>{scopeOf(req);return autoView(req)});
 route('post','/api/whatsapp/automations',req=>{hqOwner(req,true);saveAutomation(store,req.body||{});
  b().audit(req.actor,'WhatsApp automatic message changed',{id:'whatsapp-auto',key:String(req.body?.key||'reminders'),on:req.body?.on===true});return autoView(req)});
 // The bill of one sale: its WhatsApp status, and the cashier's "Send on WhatsApp".
 route('get','/api/whatsapp/bill/:orderId',req=>{scopeOf(req);return billStatus(store,req.ctx.tenant,String(req.params.orderId))});
 route('post','/api/whatsapp/bill/:orderId',req=>{const sc=scopeOf(req);requireThat(sc.write,'Read only',403);
  const m=sendBill(store,tenants,tenants.business(req.ctx.tenant),req.ctx.tenant,String(req.params.orderId));send();return {...billStatus(store,req.ctx.tenant,String(req.params.orderId)),queued:m.id}});

 // ── Templates ──
 route('get','/api/whatsapp/templates',req=>{const sc=scopeOf(req);const cfg=waConfig(store);
  return {templates:store.all('wa_templates').filter(t=>t.status!=='DELETED').sort((a,b)=>String(b.createdAt||b.syncedAt||'').localeCompare(String(a.createdAt||a.syncedAt||''))).map(t=>({...t,needs:templateNeeds(t)})),
   syncedAt:cfg.templatesSyncedAt||'',languages:TEMPLATE_LANGUAGES,canMake:sc.home===HQ&&sc.owner&&sc.write,appId:!!cfg.appId,connected:ready(cfg)}});
 route('post','/api/whatsapp/templates',async req=>{hqOwner(req,true);const t=await createTemplate(store,files,req.body||{},{id:req.actor.id,name:req.actor.name});
  b().audit(req.actor,'WhatsApp template sent for approval',{id:t.id,name:t.name});return {template:{...t,needs:templateNeeds(t)}}});
 route('delete','/api/whatsapp/templates/:id',async req=>{hqOwner(req,true);const t=await deleteTemplate(store,String(req.params.id));b().audit(req.actor,'WhatsApp template deleted',{id:t.id,name:t.name});return {ok:true}});
 route('post','/api/whatsapp/templates/sync',async req=>{hqOwner(req,true);const n=await syncTemplates(store);return {count:n,templates:store.all('wa_templates').filter(t=>t.status!=='DELETED')}});
}
export type {Outgoing};
