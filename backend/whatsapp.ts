// WhatsApp Cloud API (Meta): one Head Office number for every outlet.
//
// Head Office connects one WhatsApp number in WhatsApp → Settings. Every outlet (Head Office and each franchise)
// sends from that number; a message names the outlet and its phone, never a number of its own. Meta calls one
// webhook (/api/whatsapp/webhook) with customers' messages, delivery ticks and template decisions. A chat belongs
// to the outlet the customer last dealt with (the last bill, or where they last bought), so each outlet's inbox
// shows its own customers and Head Office's owner sees every chat. All WhatsApp records live in Head Office's
// database, whichever outlet they belong to. See docs/WHATSAPP.md.
import express from 'express';
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {type Store,DomainError,requireThat,today,type Row} from './db.ts';
import {HQ,type Tenants} from './franchise.ts';
import {putObject,getObject,type Bucket} from './object-store.ts';

export const GRAPH_VERSION='v26.0';
/** Meta's India rates per delivered message, in rupees × 10,000, before GST (reported Dec 2026). Editable in Settings. */
export const DEFAULT_RATES={marketing:8631,utility:1150,authentication:1150,service:0};
const DAY=86400000,now=()=>new Date().toISOString();

// ───────────────────────── Secrets ─────────────────────────
// The access token and App Secret are kept encrypted (AES-256-GCM). The key comes from WHATSAPP_SECRET_KEY, or else
// from DATABASE_URL, which only the server knows: a copied backup alone cannot reveal them. They never reach the browser.
export const keySource=()=>process.env.WHATSAPP_SECRET_KEY?'WHATSAPP_SECRET_KEY':process.env.DATABASE_URL?'DATABASE_URL':'development';
const secretKey=()=>createHash('sha256').update('sai-balaji/whatsapp/'+(process.env.WHATSAPP_SECRET_KEY||process.env.DATABASE_URL||'development:'+(process.env.DATABASE_PATH||''))).digest();
export function seal(plain:string){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',secretKey(),iv);
 const body=Buffer.concat([c.update(plain,'utf8'),c.final()]);
 return 'v1.'+Buffer.concat([iv,c.getAuthTag(),body]).toString('base64');
}
export function unseal(sealed:string){
 const raw=Buffer.from(String(sealed).slice(3),'base64');
 const d=createDecipheriv('aes-256-gcm',secretKey(),raw.subarray(0,12));d.setAuthTag(raw.subarray(12,28));
 return Buffer.concat([d.update(raw.subarray(28)),d.final()]).toString('utf8');
}
const readable=(sealed:string)=>{try{unseal(sealed);return true}catch{return false}};
const same=(a:string,b:string)=>{const x=createHash('sha256').update(a).digest(),y=createHash('sha256').update(b).digest();return a.length>0&&timingSafeEqual(x,y)};

// ───────────────────────── Settings ─────────────────────────
const CONFIG='main';
const newVerifyToken=()=>'sbof-'+randomBytes(18).toString('base64url');
export function waConfig(s:Store):Row{
 try{return s.get('wa_config',CONFIG)}
 catch{return s.add('wa_config',{id:CONFIG,verifyToken:newVerifyToken(),wabaId:'',phoneNumberId:'',appId:'',graphVersion:GRAPH_VERSION,rates:DEFAULT_RATES,gst:18,sending:true})}
}
/** Everything the credentials need to send: IDs, a readable token and the App Secret. */
export const ready=(c:Row)=>!!(c.wabaId&&c.phoneNumberId&&c.token&&c.appSecret&&readable(c.token)&&readable(c.appSecret));
/** What the Settings page shows. Secrets appear only as "saved, ends with …". */
export function configView(s:Store,base:string){
 const c=waConfig(s);
 return {webhookUrl:base.replace(/\/$/,'')+'/api/whatsapp/webhook',verifyToken:c.verifyToken,
  wabaId:c.wabaId||'',phoneNumberId:c.phoneNumberId||'',appId:c.appId||'',graphVersion:c.graphVersion||GRAPH_VERSION,
  token:c.token?{saved:true,hint:c.tokenHint||'',at:c.tokenSavedAt||'',readable:readable(c.token)}:{saved:false},
  appSecret:c.appSecret?{saved:true,hint:c.secretHint||'',at:c.secretSavedAt||'',readable:readable(c.appSecret)}:{saved:false},
  keySource:keySource(),ready:ready(c),sending:c.sending!==false,
  verifiedAt:c.verifiedAt||'',lastEventAt:c.lastEventAt||'',subscribedAt:c.subscribedAt||'',lastCheck:c.lastCheck||null,quality:c.quality||null,
  rates:{...DEFAULT_RATES,...(c.rates||{})},gst:c.gst??18,templatesSyncedAt:c.templatesSyncedAt||'',
  signature:c.signature||'',replySignature:c.replySignature===true,quietStart:c.quietStart??21,quietEnd:c.quietEnd??8,
  updatedAt:c.updatedAt||''};
}
const metaId=(v:any,label:string)=>{const x=String(v??'').trim();requireThat(!x||/^\d{5,25}$/.test(x),`${label}: paste the number from Meta (digits only)`);return x};
export function saveConfig(s:Store,p:Record<string,any>){
 const c=waConfig(s),patch:Record<string,any>={};
 if('wabaId' in p)patch.wabaId=metaId(p.wabaId,'WhatsApp Business Account ID');
 if('phoneNumberId' in p)patch.phoneNumberId=metaId(p.phoneNumberId,'Phone number ID');
 if('appId' in p)patch.appId=metaId(p.appId,'App ID');
 if(p.accessToken){
  const t=String(p.accessToken).trim();
  requireThat(/^\S{40,2000}$/.test(t),'The access token looks incomplete: copy the whole token from Meta (it usually starts with EAA)');
  Object.assign(patch,{token:seal(t),tokenHint:t.slice(-4),tokenSavedAt:now()});
 }
 if(p.appSecret){
  const t=String(p.appSecret).trim();
  requireThat(/^[a-f0-9]{32}$/i.test(t),'The App Secret is 32 letters and numbers: Meta → App settings → Basic → App secret → Show');
  Object.assign(patch,{appSecret:seal(t),secretHint:t.slice(-4),secretSavedAt:now()});
 }
 if('graphVersion' in p){const v=String(p.graphVersion||GRAPH_VERSION).trim();requireThat(/^v\d{2}\.0$/.test(v),'The API version looks like v26.0');patch.graphVersion=v}
 if(p.rates&&typeof p.rates==='object'){
  const rates:Record<string,number>={...DEFAULT_RATES,...(c.rates||{})};
  for(const k of Object.keys(DEFAULT_RATES))if(k in p.rates){const n=Math.round(Number(p.rates[k])*10000);requireThat(Number.isSafeInteger(n)&&n>=0&&n<=1000000,'A message rate is in rupees, for example 0.8631');rates[k]=n}
  patch.rates=rates;
 }
 if('gst' in p){const g=Number(p.gst);requireThat(Number.isFinite(g)&&g>=0&&g<=50,'GST is a percentage, for example 18');patch.gst=g}
 if('sending' in p)patch.sending=p.sending!==false;
 if('signature' in p){const v=String(p.signature||'').trim();requireThat(v.length<=60,'Keep the signature under 60 characters');patch.signature=v}
 if('replySignature' in p)patch.replySignature=p.replySignature===true;
 for(const k of ['quietStart','quietEnd'])if(k in p){const h=Number(p[k]);requireThat(Number.isInteger(h)&&h>=0&&h<=23,'Quiet hours are whole hours from 0 to 23');patch[k]=h}
 if((patch.wabaId!==undefined&&patch.wabaId!==c.wabaId)||(patch.phoneNumberId!==undefined&&patch.phoneNumberId!==c.phoneNumberId))Object.assign(patch,{lastCheck:null,subscribedAt:''});
 requireThat(Object.keys(patch).length,'Nothing to save');
 return s.update('wa_config',CONFIG,patch);
}
export function renewVerifyToken(s:Store){waConfig(s);return s.update('wa_config',CONFIG,{verifyToken:newVerifyToken(),verifiedAt:''})}

// ───────────────────────── Meta calls ─────────────────────────
export class MetaError extends DomainError{
 code:number;details:string;
 constructor(message:string,status:number,code=0,details=''){super(message,status>=500?502:400);this.code=code;this.details=details}
}
// Plain words for the errors people meet most. Meta's own text is kept as the detail.
const EXPLAIN:Record<number,string>={
 190:'The access token is not valid or has expired. Make a permanent token (System user) in Meta Business settings and paste it again.',
 10:'The access token does not have permission for this. Give the System user the whatsapp_business_messaging and whatsapp_business_management permissions.',
 200:'The access token does not have permission for this. Give the System user the whatsapp_business_messaging and whatsapp_business_management permissions.',
 100:'Meta did not accept one of the details sent. Check the IDs in Settings.',
 131030:'This number is not on the app\'s test list. While the Meta app is in test mode, add the number in Meta → WhatsApp → API Setup.',
 131047:'More than 24 hours have passed since this customer last wrote. Send an approved template instead.',
 131026:'WhatsApp could not deliver to this number: it may not be on WhatsApp, or it uses an old WhatsApp version.',
 131021:'You cannot send a message to your own business number.',
 131042:'Meta could not charge for this message. Add or fix the payment method in WhatsApp Manager.',
 131048:'Meta limited sending because too many customers blocked or reported the number. Send fewer offers for a while.',
 131049:'Meta held back this marketing message to keep customers from getting too many. Try again later, or send it as a utility message if it is a bill or update.',
 131050:'The customer has stopped marketing messages from this business.',
 131051:'WhatsApp does not support this kind of message.',
 131052:'Meta could not download this media file.',
 131053:'Meta could not use this media file. Check its type and size.',
 131056:'Too many messages to this customer in a short time. It will be tried again shortly.',
 130429:'Sending too fast for the number\'s limit. It will be tried again shortly.',
 131031:'The WhatsApp account is locked by Meta. Open WhatsApp Manager to see why.',
 131009:'One of the message details is not valid.',
 131008:'A required part of the message is missing.',
 132000:'The number of template variables does not match the template.',
 132001:'This template does not exist in this language, or it is not approved yet.',
 132005:'The template text is too long after filling in the variables.',
 132007:'The template breaks a Meta rule for its text.',
 132012:'A template variable is in the wrong format.',
 132015:'This template is paused by Meta because of low quality.',
 132016:'This template is disabled by Meta because of low quality.',
 133010:'The phone number is not registered on the WhatsApp Cloud API yet. Register it in Meta first.',
 133004:'Meta\'s servers are busy. It will be tried again shortly.',
 368:'Meta has temporarily blocked this account for breaking a policy.',
 80007:'Sending too fast for Meta\'s limit. It will be tried again shortly.',
 4:'Sending too fast for Meta\'s limit. It will be tried again shortly.',
 131000:'Something went wrong at Meta. It will be tried again shortly.',
};
const RETRY=new Set([1,2,4,80007,130429,131000,131056,133004]);
export const explain=(e:any)=>(e&&(EXPLAIN[Number(e.code)]||e.error_user_msg||e.message||e.title))||'Meta did not accept the request';
let http:typeof fetch=(input,init)=>fetch(input,init);
/** Tests replace the network. */
export function useNetwork(f:typeof fetch){http=f}
async function graph(c:Row,path:string,init:{method?:string;json?:any;form?:FormData}={}):Promise<any>{
 requireThat(c.token,'Save the access token first');
 let token='';try{token=unseal(c.token)}catch{throw new DomainError('The saved access token cannot be read on this server. Paste it again in WhatsApp → Settings.')}
 let res:Response;
 try{res=await http(`https://graph.facebook.com/${c.graphVersion||GRAPH_VERSION}/${path}`,{method:init.method||'GET',
  headers:{Authorization:'Bearer '+token,...(init.json?{'Content-Type':'application/json'}:{})},
  body:init.form||(init.json!==undefined?JSON.stringify(init.json):undefined),signal:AbortSignal.timeout(30000)})}
 catch(e){throw new MetaError('Could not reach Meta: '+(e as Error).message,503,1)}
 const data:any=await res.json().catch(()=>({}));
 if(!res.ok||data?.error){const e=data?.error||{};throw new MetaError(explain(e),res.status,Number(e.code)||0,[e.message,e.error_data?.details].filter(Boolean).join(' · '))}
 return data;
}
/** Asks for the fields; if Meta refuses one (an older API version), asks again for the basic ones. */
async function fields(c:Row,node:string,want:string,basic:string){
 try{return await graph(c,`${node}?fields=${want}`)}catch(e){if(e instanceof MetaError&&e.code===100)return graph(c,`${node}?fields=${basic}`);throw e}
}

// ───────────────────────── Numbers ─────────────────────────
const digits=(v:any)=>String(v??'').replace(/\D/g,'');
/** A number as WhatsApp wants it: country code and number, digits only. A 10-digit Indian mobile gets 91. */
export function waNumber(v:any){
 let d=digits(v);
 if(/^0[6-9]\d{9}$/.test(d))d=d.slice(1);
 if(/^[6-9]\d{9}$/.test(d))d='91'+d;
 requireThat(/^\d{8,15}$/.test(d),'Enter the WhatsApp number with its country code, for example 91 98765 43210');
 return d;
}
/** The 10-digit mobile the customer records use, for an Indian WhatsApp number. */
export const localMobile=(waId:string)=>/^91[6-9]\d{9}$/.test(waId)?waId.slice(2):waId;
export const showNumber=(waId:string)=>/^91\d{10}$/.test(waId)?`+91 ${waId.slice(2,7)} ${waId.slice(7)}`:'+'+waId;

// ───────────────────────── Outlets and chats ─────────────────────────
export type Outlet={id:string;name:string;phone:string;address:string;kind:'hq'|'franchise';status?:string};
function outletInfo(s:Store,fallback:Record<string,any>={}):{name:string;phone:string;address:string}{let b:Row={id:''};try{b=s.get('settings','business')}catch{/* new store */}
 return {name:b.name||fallback.name||'',phone:b.phone||fallback.phone||'',address:b.address||fallback.address||fallback.area||''}}
/** Head Office and every franchise, with the name and phone a customer sees in a message. */
export function outlets(t:Tenants):Outlet[]{
 return [{id:HQ,kind:'hq',...outletInfo(t.hq)},...t.list().map(f=>{let info={name:f.name,phone:f.phone||'',address:f.address||f.area||''};try{info=outletInfo(t.store(f.id),f)}catch{/* unreadable franchise */}
  return {id:f.id,kind:'franchise' as const,status:f.status,...info}})];
}
const outletName=(t:Tenants,id:string)=>{if(id===HQ)return outletInfo(t.hq).name||'Head Office';try{return t.get(id).name}catch{return 'Removed franchise'}};
const phoneColumn=(s:Store)=>s.dialect==='postgres'?"data->>'phone'":"json_extract(data,'$.phone')";
function customerByPhone(s:Store,phone:string):Row|null{
 const r=s.db.prepare(`SELECT data FROM customers WHERE ${phoneColumn(s)}=?`).get(phone) as any;return r?JSON.parse(r.data):null;
}
function lastOrderDate(s:Store,customerId:string){const r=s.db.prepare(`SELECT data FROM orders WHERE customer_id=? ORDER BY ${s.order} DESC LIMIT 1`).get(customerId) as any;return r?String(JSON.parse(r.data).date||''):''}
/** Which outlet a new number belongs to: where the customer last bought; Head Office when nobody knows them. */
export function routeNumber(t:Tenants,waId:string):{outlet:string;customer:Row|null}{
 const phone=localMobile(waId);let best:{outlet:string;customer:Row|null;date:string}={outlet:HQ,customer:null,date:''};
 for(const [id,s] of [[HQ,t.hq] as [string,Store],...t.list().map(f=>[f.id,null] as [string,Store|null])]){
  try{const st=s||t.store(id),c=customerByPhone(st,phone);if(!c)continue;const date=lastOrderDate(st,c.id)||'0';
   if(!best.customer||date>best.date)best={outlet:id,customer:c,date}}catch{/* skip an unreadable franchise */}
 }
 return {outlet:best.outlet,customer:best.customer};
}
function customerIn(t:Tenants,outlet:string,waId:string){try{return customerByPhone(t.store(outlet),localMobile(waId))}catch{return null}}
export function chatOf(s:Store,waId:string):Row|null{try{return s.get('wa_contacts',waId)}catch{return null}}
/** The chat for a number, made on first contact. With an outlet given (a bill from that outlet), the chat moves there. */
export function ensureChat(s:Store,t:Tenants,waId:string,{name='',outlet='',claim=false}:{name?:string;outlet?:string;claim?:boolean}={}):Row{
 let c=chatOf(s,waId);
 if(!c){
  const found=outlet?{outlet,customer:customerIn(t,outlet,waId)}:routeNumber(t,waId);
  return s.add('wa_contacts',{id:waId,phone:localMobile(waId),profileName:name,name:found.customer?.name||name||'',outlet:found.outlet,
   customerId:found.customer?.id||'',newEnquiry:!found.customer,unread:0,status:'open',lastAt:now()});
 }
 const patch:Record<string,any>={};
 if(name&&name!==c.profileName){patch.profileName=name;if(!c.customerId&&!c.name)patch.name=name}
 if(claim&&outlet&&outlet!==c.outlet){const cu=customerIn(t,outlet,waId);Object.assign(patch,{outlet,customerId:cu?.id||'',name:cu?.name||c.name,newEnquiry:false,movedAt:now()})}
 return Object.keys(patch).length?s.update('wa_contacts',c.id,patch):c;
}
export const windowOpen=(c:Row|null)=>!!c?.lastInboundAt&&Date.now()-Date.parse(c.lastInboundAt)<DAY-60000;
const byWamid=(s:Store,wamid:string):Row|null=>{if(!wamid)return null;const r=s.db.prepare('SELECT data FROM wa_messages WHERE wamid=?').get(String(wamid)) as any;return r?JSON.parse(r.data):null};
const preview=(m:Row)=>{const label:Record<string,string>={image:'📷 Photo',video:'🎥 Video',audio:m.media?.voice?'🎤 Voice note':'🎵 Audio',document:'📄 '+(m.media?.name||'Document'),sticker:'Sticker',location:'📍 Location',contacts:'👤 Contact',template:'Template'};
 return String(m.body||label[m.type]||m.type||'').replace(/\s+/g,' ').slice(0,120)};

// ───────────────────────── Logs and usage ─────────────────────────
/** The log behind WhatsApp → Failed & logs. An error stays "new" (red count for the owner) until someone opens it. */
export function logEvent(s:Store,level:'error'|'warn'|'info',kind:string,title:string,detail='',extra:Record<string,any>={}){
 return s.add('wa_events',{at:now(),level,kind,title:String(title).slice(0,300),detail:String(detail||'').slice(0,2000),seen:level!=='error',...extra});
}
const quiet=new Map<string,number>();
/** The same warning at most once in a while (a wrong verify token tried again and again, a missing App Secret). */
function logOnce(s:Store,key:string,ms:number,level:'error'|'warn'|'info',kind:string,title:string,detail=''){const last=quiet.get(key)||0;if(Date.now()-last<ms)return;quiet.set(key,Date.now());logEvent(s,level,kind,title,detail)}
const category=(m:Row)=>m.template?.category?String(m.template.category).toLowerCase():m.direction==='in'?'received':'service';
/** Counts per day, outlet and kind of message: what Usage & Billing shows and what Meta is likely to charge. */
export function countUsage(s:Store,m:Row,field:'sent'|'delivered'|'read'|'failed'|'received'|'billable'|'free',cost=0){
 const day=today(new Date(m.at||Date.now())),cat=field==='received'?'received':(m.pricing?.category||category(m)),id=`${day}|${m.outlet||HQ}|${cat}`;
 let u:Row;try{u=s.get('wa_usage',id)}catch{u=s.add('wa_usage',{id,day,month:day.slice(0,7),outlet:m.outlet||HQ,category:cat,sent:0,delivered:0,read:0,failed:0,received:0,billable:0,free:0,cost:0})}
 s.update('wa_usage',id,{[field]:(u[field]||0)+1,cost:(u.cost||0)+cost});
}

// ───────────────────────── Webhook: what Meta sends ─────────────────────────
const STOP=new Set(['STOP','UNSUBSCRIBE','STOP ALL','OPT OUT','OPTOUT']),OFFERS_OFF=new Set(['STOP OFFERS','STOP PROMOTIONS','NO OFFERS']),START=new Set(['START','SUBSCRIBE','UNSTOP','OPT IN']);
const MEDIA=['image','video','audio','document','sticker'];
function content(m:any):Record<string,any>{
 const type=String(m.type||'unsupported'),x=m[type]||{};
 if(type==='text')return {type,body:String(x.body||'').slice(0,4096)};
 if(MEDIA.includes(type))return {type,body:String(x.caption||'').slice(0,1024),media:{metaId:String(x.id||''),mime:String(x.mime_type||''),name:String(x.filename||'').slice(0,200),voice:!!x.voice,animated:!!x.animated}};
 if(type==='location')return {type,body:[x.name,x.address].filter(Boolean).join(', '),location:{lat:Number(x.latitude),lng:Number(x.longitude),name:x.name||'',address:x.address||'',url:x.url||''}};
 if(type==='contacts')return {type,body:(m.contacts||[]).map((c:any)=>[c.name?.formatted_name,...(c.phones||[]).map((p:any)=>p.phone)].filter(Boolean).join(' ')).join('; ').slice(0,1000),cards:m.contacts||[]};
 if(type==='button')return {type,body:String(x.text||''),payload:String(x.payload||'')};
 if(type==='interactive'){const r=x.button_reply||x.list_reply||{};return {type,body:String(r.title||x.nfm_reply?.body||'Form reply'),payload:String(r.id||''),detail:r.description||''}}
 if(type==='order')return {type,body:`Order from the catalogue: ${(x.product_items||[]).length} items`,order:x};
 if(type==='system')return {type,body:String(x.body||'')};
 return {type:'unsupported',body:'A kind of message this app cannot show yet. Open WhatsApp on the phone to see it.',errors:m.errors||[]};
}
const when=(ts:any)=>ts?new Date(Number(ts)*1000).toISOString():now();
function inbound(s:Store,t:Tenants,m:any,name:string):string|null{
 const waId=digits(m.from);if(!waId||!m.id)return null;
 if(m.type==='reaction'){const target=byWamid(s,m.reaction?.message_id);if(target)s.update('wa_messages',target.id,{reaction:String(m.reaction?.emoji||'')});return null}
 if(byWamid(s,m.id))return null;// Meta sends again when we were slow to answer
 const c=ensureChat(s,t,waId,{name}),at=when(m.timestamp),body=content(m);
 const msg=s.add('wa_messages',{waId,wamid:m.id,outlet:c.outlet,direction:'in',at,status:'received',...body,contextId:m.context?.id||'',forwarded:!!(m.context?.forwarded||m.context?.frequently_forwarded),
  referral:m.referral?{headline:m.referral.headline||'',source:m.referral.source_url||''}:undefined});
 const word=String(body.body||'').trim().toUpperCase(),patch:Record<string,any>={lastInboundAt:at,lastAt:at,preview:preview(msg),unread:(c.unread||0)+1,status:'open',lastDirection:'in'};
 if(STOP.has(word)&&!c.optedOut){Object.assign(patch,{optedOut:true,optedOutAt:at});logEvent(s,'warn','consent',`${c.name||showNumber(waId)} sent ${word}. No more messages go to this number until they send START.`,'',{waId,outlet:c.outlet})}
 // "Stop offers" turns off marketing only: bills and order updates still go.
 if(OFFERS_OFF.has(word)&&!c.offersOff){Object.assign(patch,{offersOff:true,offersOffAt:at});logEvent(s,'info','consent',`${c.name||showNumber(waId)} turned off offers. Bills and order updates still go; marketing templates do not.`,'',{waId,outlet:c.outlet})}
 if(START.has(word)&&c.offersOff)Object.assign(patch,{offersOff:false});
 if(START.has(word)&&c.optedOut){Object.assign(patch,{optedOut:false,optedInAt:at});logEvent(s,'info','consent',`${c.name||showNumber(waId)} sent ${word}. Messages are on again.`,'',{waId,outlet:c.outlet})}
 s.update('wa_contacts',c.id,patch);countUsage(s,msg,'received');
 return msg.media?.metaId?msg.id:null;
}
/** Messages typed on the phone's WhatsApp Business app (same number, "coexistence") show in the chat too. */
function echo(s:Store,t:Tenants,m:any){
 const waId=digits(m.to);if(!waId||!m.id||byWamid(s,m.id))return null;
 const c=ensureChat(s,t,waId),at=when(m.timestamp),msg=s.add('wa_messages',{waId,wamid:m.id,outlet:c.outlet,direction:'out',at,status:'sent',source:'phone',sentByName:'Phone app',...content(m)});
 s.update('wa_contacts',c.id,{lastAt:at,preview:preview(msg),lastDirection:'out'});
 return msg.media?.metaId?msg.id:null;
}
const RANK:Record<string,number>={queued:0,accepted:1,sent:2,delivered:3,read:4};
/** One failed message is an alert. In a bulk send, numbers not on WhatsApp are normal: one note per send and reason. */
function failLog(s:Store,m:Row,c:Row|null,detail:string,code:number){
 if(m.bulkId){let name='';try{name=s.get('wa_bulk',m.bulkId).name}catch{/* gone */}
  logOnce(s,`bulk:${m.bulkId}:${code}`,3600000,'warn','bulk',`Bulk message "${name}": some messages failed`,detail+' The Bulk messages page shows how many.');return}
 logEvent(s,'error','send',`Message to ${c?.name||showNumber(m.waId)} failed`,detail,{messageId:m.id,waId:m.waId,outlet:m.outlet,code});
}
function statusUpdate(s:Store,st:any){
 const m=byWamid(s,st.id);
 if(!m){if(st.status==='failed')logEvent(s,'error','send',`A message to ${showNumber(digits(st.recipient_id))} failed`,explain(st.errors?.[0]));return}
 const kind=String(st.status),at=when(st.timestamp),patch:Record<string,any>={},counted={...(m.counted||{})};
 if(kind==='failed'){const e=st.errors?.[0]||{};Object.assign(patch,{status:'failed',failedAt:at,queue:null,error:{code:Number(e.code)||0,title:explain(e),details:[e.message,e.error_data?.details].filter(Boolean).join(' · ')}})}
 else if(kind in RANK&&m.status!=='failed'&&RANK[kind]>(RANK[m.status]??-1))patch.status=kind;
 if(kind in RANK||kind==='failed')patch[kind+'At']=m[kind+'At']||at;
 if(st.pricing)patch.pricing={billable:st.pricing.billable!==false,category:String(st.pricing.category||'').toLowerCase(),model:st.pricing.pricing_model||'',type:st.pricing.type||''};
 const next={...m,...patch};
 for(const f of ['sent','delivered','read'] as const)if(!counted[f]&&(RANK[next.status]??-1)>=RANK[f]&&next.status!=='failed'){counted[f]=1;countUsage(s,next,f)}
 if(kind==='failed'&&!counted.failed){counted.failed=1;countUsage(s,next,'failed')}
 if(next.pricing&&!counted.billed&&kind!=='failed'){counted.billed=1;const cfg=waConfig(s),rate=next.pricing.billable?Number({...DEFAULT_RATES,...(cfg.rates||{})}[next.pricing.category as keyof typeof DEFAULT_RATES]??0):0;
  countUsage(s,next,next.pricing.billable?'billable':'free',rate);patch.cost=rate}
 patch.counted=counted;
 s.update('wa_messages',m.id,patch);
 if(kind==='failed')failLog(s,m,chatOf(s,m.waId),patch.error.title+(patch.error.details?` (${patch.error.details})`:''),patch.error.code);
}
function templateUpdate(s:Store,field:string,v:any){
 const id=String(v.message_template_id||''),name=String(v.message_template_name||'');if(!id&&!name)return;
 let row:Row|null=null;try{row=s.get('wa_templates',id)}catch{row=s.all('wa_templates').find(x=>x.name===name&&(!v.message_template_language||x.language===v.message_template_language))||null}
 const patch:Record<string,any>={};
 if(field==='message_template_status_update'){patch.status=String(v.event||'').toUpperCase();patch.reason=v.reason&&v.reason!=='NONE'?String(v.reason):'';patch.decidedAt=now()}
 if(field==='message_template_quality_update')patch.quality=String(v.new_quality_score||'');
 if(field==='template_category_update')patch.category=String(v.new_category||'').toUpperCase();
 row=row?s.update('wa_templates',row.id,patch):s.add('wa_templates',{id:id||randomUUID(),name,language:v.message_template_language||'',components:[],...patch});
 if(field==='message_template_status_update'){
  const bad=['REJECTED','DISABLED','PAUSED','FLAGGED'].includes(patch.status);
  logEvent(s,bad?'error':'info','template',`Template "${name}" is ${patch.status.toLowerCase()} by Meta`,patch.reason?`Reason: ${patch.reason}`:'',{templateId:row.id});
 }
}
/** Reads one webhook call. Each message is saved on its own, so one bad part never loses the rest. */
export function ingest(s:Store,t:Tenants,body:any){
 const media:string[]=[];
 if(body?.object!=='whatsapp_business_account')return {media};
 const cfg=waConfig(s);
 for(const entry of body.entry||[])for(const ch of entry.changes||[]){
  const v=ch.value||{},field=String(ch.field||'');
  try{
   if(field==='messages'){
    if(cfg.phoneNumberId&&v.metadata?.phone_number_id&&String(v.metadata.phone_number_id)!==cfg.phoneNumberId){logOnce(s,'other-number',3600000,'info','webhook','Meta sent an update for another number in this WhatsApp account. It was left out.');continue}
    const names=new Map<string,string>((v.contacts||[]).map((c:any)=>[digits(c.wa_id),String(c.profile?.name||'')]));
    for(const m of v.messages||[])s.tx(()=>{const id=inbound(s,t,m,names.get(digits(m.from))||'');if(id)media.push(id)});
    for(const st of v.statuses||[])s.tx(()=>statusUpdate(s,st));
    for(const e of v.errors||[])logEvent(s,'error','webhook',explain(e),e.message||'');
   }else if(field==='smb_message_echoes'){for(const m of v.message_echoes||[])s.tx(()=>{const id=echo(s,t,m);if(id)media.push(id)})}
   else if(['message_template_status_update','message_template_quality_update','template_category_update'].includes(field))s.tx(()=>templateUpdate(s,field,v));
   else if(field==='phone_number_quality_update'){
    s.update('wa_config',CONFIG,{quality:{event:String(v.event||''),limit:String(v.current_limit||v.messaging_limit_tier||''),at:now()}});
    const bad=['FLAGGED','DOWNGRADE'].includes(String(v.event));
    logEvent(s,bad?'error':'info','number',bad?`Meta marked the number's quality down (${v.event}). Send fewer offers and answer customers quickly.`:`Number update from Meta: ${v.event}${v.current_limit?` · limit ${v.current_limit}`:''}`);
   }
   else if(field==='phone_number_name_update')logEvent(s,v.decision==='APPROVED'?'info':'error','number',`Display name "${v.requested_verified_name||''}" ${String(v.decision||'').toLowerCase()} by Meta`,v.rejection_reason||'');
   else if(['account_update','account_review_update','account_alerts','business_capability_update','security'].includes(field)){
    const text=[v.event,v.decision,v.alert_info?.alert_description,v.ban_info?.waba_ban_state].filter(Boolean).join(' · ');
    logEvent(s,/ban|disable|reject|restrict|locked/i.test(text)?'error':'info','account',`Account update from Meta (${field.replaceAll('_',' ')})`,text);
   }
   else if(field)logEvent(s,'info','webhook',`Meta sent "${field.replaceAll('_',' ')}"`,'');
  }catch(e){logEvent(s,'error','webhook','Part of an update from Meta could not be saved',(e as Error).message)}
 }
 s.update('wa_config',CONFIG,{lastEventAt:now()});
 return {media};
}

// ───────────────────────── Media files ─────────────────────────
// Photos, voice notes, videos and documents are kept in the project's R2 bucket when one is set, otherwise in
// Head Office's database (wa_media), so they still show after Meta's copy expires. The nightly backup leaves them out.
export const MEDIA_LIMIT=16*1024*1024;
export function keepMedia(s:Store,files:Bucket|null,{bytes,mime,name}:{bytes:Buffer;mime:string;name:string}){
 const id=randomUUID();
 return (async()=>{
  if(files)await putObject(files,'whatsapp/'+id,bytes,mime);
  s.db.prepare('INSERT INTO wa_media(id,mime,name,size,bytes,location,created) VALUES(?,?,?,?,?,?,?)').run(id,mime,name.slice(0,200),bytes.length,files?new Uint8Array(0):bytes,files?'r2:whatsapp/'+id:null,now());
  return id;
 })();
}
export async function readMedia(s:Store,files:Bucket|null,id:string){
 const f=s.db.prepare('SELECT id,mime,name,size,bytes,location FROM wa_media WHERE id=?').get(String(id)) as any;
 requireThat(f,'File not found',404);
 const remote=String(f.location||'').startsWith('r2:');requireThat(!remote||files,'File storage is not configured',503);
 return {mime:String(f.mime),name:String(f.name),bytes:remote?await getObject(files!,f.location.slice(3)):Buffer.from(f.bytes)};
}
/** Downloads a customer's photo, voice note, video or document from Meta (its link works for a short time only). */
export async function fetchMedia(s:Store,files:Bucket|null,messageId:string){
 let m:Row;try{m=s.get('wa_messages',messageId)}catch{return}
 if(!m.media?.metaId||m.media.localId)return;
 const cfg=waConfig(s);if(!cfg.token)return;
 try{
  const info=await graph(cfg,m.media.metaId);
  if(Number(info.file_size)>MEDIA_LIMIT){s.update('wa_messages',m.id,{media:{...m.media,size:Number(info.file_size),tooBig:true}});return}
  const res=await http(String(info.url),{headers:{Authorization:'Bearer '+unseal(cfg.token)},signal:AbortSignal.timeout(60000)});
  requireThat(res.ok,`Meta answered ${res.status}`);
  const bytes=Buffer.from(await res.arrayBuffer()),mime=String(info.mime_type||m.media.mime||'application/octet-stream').split(';')[0];
  const localId=await keepMedia(s,files,{bytes,mime,name:m.media.name||m.type});
  s.update('wa_messages',m.id,{media:{...s.get('wa_messages',m.id).media,localId,size:bytes.length,mime:m.media.mime||mime}});
 }catch(e){logEvent(s,'warn','media','A photo or file from a customer could not be downloaded',(e as Error).message,{messageId:m.id,waId:m.waId,outlet:m.outlet})}
}
async function uploadToMeta(s:Store,files:Bucket|null,cfg:Row,localId:string){
 const f=await readMedia(s,files,localId),form=new FormData();
 form.append('messaging_product','whatsapp');form.append('type',f.mime);form.append('file',new Blob([new Uint8Array(f.bytes)],{type:f.mime}),f.name||'file');
 return String((await graph(cfg,`${cfg.phoneNumberId}/media`,{method:'POST',form})).id);
}

// ───────────────────────── Sending ─────────────────────────
export type Outgoing={waId:string;outlet?:string;claim?:boolean;type:'text'|'image'|'video'|'audio'|'document'|'sticker'|'template';
 body?:string;media?:{localId?:string;link?:string;mime?:string;name?:string;voice?:boolean};
 template?:{name:string;language:string;category?:string;components:any[];preview?:string;header?:Record<string,any>|null;buttons?:string[]};
 contextId?:string;source:string;sentBy?:string;sentByName?:string;key?:string;due?:string;bulkId?:string;ref?:Record<string,string>};
/** Puts a message in the sending line. The line sends in order and tries again after a network hiccup. */
export function enqueue(s:Store,t:Tenants,o:Outgoing):Row{
 const waId=waNumber(o.waId),c=ensureChat(s,t,waId,{outlet:o.outlet,claim:o.claim});
 if(o.key){const dup=(s.db.prepare('SELECT data FROM wa_messages WHERE wa_id=?').all(waId) as any[]).map(r=>JSON.parse(r.data)).find(m=>m.key===o.key);if(dup)return dup}
 requireThat(!c.optedOut||o.source==='test','This customer sent STOP. Messages to them are off until they send START.',409);
 requireThat(!(c.offersOff&&o.type==='template'&&String(o.template?.category||'').toLowerCase()==='marketing'),'This customer turned off offers. Marketing templates do not go to them; bills and updates still do.',409);
 if(o.type!=='template')requireThat(windowOpen(c),'More than 24 hours have passed since this customer last wrote, so WhatsApp allows only an approved template now.',409);
 if(o.type==='text')requireThat(String(o.body||'').trim()&&String(o.body).length<=4096,'Type a message (up to 4,096 characters)');
 if(o.contextId)requireThat(byWamid(s,o.contextId)?.waId===waId,'The message you are replying to is not in this chat');
 const at=now(),msg=s.add('wa_messages',{waId,wamid:null,outlet:c.outlet,direction:'out',type:o.type,body:o.type==='template'?(o.template?.preview||''):String(o.body||'').slice(0,4096),
  media:o.media,template:o.template,contextId:o.contextId||'',source:o.source,sentBy:o.sentBy||'',sentByName:o.sentByName||'',key:o.key||'',bulkId:o.bulkId||'',ref:o.ref,
  status:'queued',queue:o.due&&o.due>at?o.due:at,attempts:0,at});
 s.update('wa_contacts',c.id,{lastAt:at,preview:preview(msg),lastDirection:'out',...(o.source==='inbox'?{unread:0}:{})});
 return msg;
}
function payload(m:Row){
 const base:Record<string,any>={messaging_product:'whatsapp',recipient_type:'individual',to:m.waId};
 if(m.contextId)base.context={message_id:m.contextId};
 if(m.type==='text')return {...base,type:'text',text:{body:m.body,preview_url:/https?:\/\//.test(m.body)}};
 if(m.type==='template'){
  const h=m.template.header,components=[...(m.template.components||[])];
  if(h&&['image','video','document'].includes(h.type))components.unshift({type:'header',parameters:[{type:h.type,[h.type]:{...(h.metaId?{id:h.metaId}:{link:h.link}),...(h.type==='document'?{filename:h.name||'document.pdf'}:{})}}]});
  return {...base,type:'template',template:{name:m.template.name,language:{code:m.template.language},...(components.length?{components}:{})}};
 }
 const media:Record<string,any>=m.media?.metaId?{id:m.media.metaId}:{link:m.media?.link};
 if(m.body&&!['audio','sticker'].includes(m.type))media.caption=m.body;
 if(m.type==='document')media.filename=m.media?.name||'document.pdf';
 return {...base,type:m.type,[m.type]:media};
}
let running:Promise<void>|null=null,again=false;
/** Sends what is due, oldest first, about ten a second. Called after each new message and every few seconds;
 *  a call while it is sending waits for that run, which then looks again for anything added meanwhile. */
export function pump(s:Store,files:Bucket|null=null):Promise<void>{
 if(running){again=true;return running}
 running=(async()=>{try{do{again=false;await drain(s,files)}while(again)}finally{running=null}})();
 return running;
}
async function drain(s:Store,files:Bucket|null){
 for(let round=0;round<200;round++){
  const cfg=waConfig(s);if(!ready(cfg)||cfg.sending===false)return;
  const due=(s.db.prepare('SELECT data FROM wa_messages WHERE queue IS NOT NULL AND queue<=? ORDER BY queue LIMIT 20').all(now()) as any[]).map(r=>JSON.parse(r.data));
  if(!due.length)return;
  for(const m of due){await sendOne(s,files,cfg,m);await new Promise(r=>setTimeout(r,100))}
 }
}
async function sendOne(s:Store,files:Bucket|null,cfg:Row,m:Row){
 const c=chatOf(s,m.waId);
 if(c?.optedOut&&m.source!=='test'){s.update('wa_messages',m.id,{status:'failed',queue:null,failedAt:now(),error:{code:0,title:'Not sent: the customer sent STOP.',details:''}});return}
 if(c?.offersOff&&m.template?.category==='marketing'){s.update('wa_messages',m.id,{status:'failed',queue:null,failedAt:now(),error:{code:0,title:'Not sent: the customer turned off offers.',details:''}});return}
 try{
  if(m.media?.localId&&!m.media.metaId)m=s.update('wa_messages',m.id,{media:{...m.media,metaId:await uploadToMeta(s,files,cfg,m.media.localId)}});
  if(m.template?.header?.localId&&!m.template.header.metaId)m=s.update('wa_messages',m.id,{template:{...m.template,header:{...m.template.header,metaId:await uploadToMeta(s,files,cfg,m.template.header.localId)}}});
  const res=await graph(cfg,`${cfg.phoneNumberId}/messages`,{method:'POST',json:payload(m)});
  s.update('wa_messages',m.id,{wamid:String(res.messages?.[0]?.id||'')||null,status:'accepted',acceptedAt:now(),queue:null,attempts:(m.attempts||0)+1,lastError:null});
 }catch(e){
  const err=e as MetaError,attempts=(m.attempts||0)+1,again=(!(e instanceof MetaError)||err.status>=500||RETRY.has(err.code))&&attempts<5;
  if(again){s.update('wa_messages',m.id,{attempts,queue:new Date(Date.now()+[30,120,600,1800][attempts-1]*1000).toISOString(),lastError:err.message});return}
  const failed=s.update('wa_messages',m.id,{status:'failed',queue:null,failedAt:now(),attempts,error:{code:err.code||0,title:err.message,details:err.details||''},counted:{...(m.counted||{}),failed:1}});
  countUsage(s,failed,'failed');
  failLog(s,m,c,err.message+(err.details?` (${err.details})`:''),err.code||0);
 }
}

// ───────────────────────── Filling in a template ─────────────────────────
const part=(t:Row,type:string)=>(t.components||[]).find((c:any)=>String(c.type).toUpperCase()===type);
const varsIn=(text:string,named:boolean)=>[...new Set([...String(text||'').matchAll(named?/{{\s*([a-z_][a-z0-9_]*)\s*}}/g:/{{\s*(\d+)\s*}}/g)].map(m=>m[1]))].sort((a,b)=>named?0:Number(a)-Number(b));
/** What a template asks for: header text or media, body variables and button variables. */
export function templateNeeds(t:Row){
 const named=String(t.format||'').toUpperCase()==='NAMED',header=part(t,'HEADER'),body=part(t,'BODY'),buttons=part(t,'BUTTONS');
 return {named,header:header?{format:String(header.format||'TEXT').toUpperCase(),text:header.text||'',vars:header.format&&String(header.format).toUpperCase()!=='TEXT'?[]:varsIn(header.text,named),example:header.example?.header_text?.[0]||''}:null,
  body:{text:body?.text||'',vars:varsIn(body?.text,named),examples:named?Object.fromEntries((body?.example?.body_text_named_params||[]).map((x:any)=>[x.param_name,x.example])):Object.fromEntries((body?.example?.body_text?.[0]||[]).map((x:string,i:number)=>[String(i+1),x]))},footer:part(t,'FOOTER')?.text||'',
  buttons:(buttons?.buttons||[]).map((b:any,index:number)=>({index,type:String(b.type||'').toUpperCase(),text:b.text||'',url:b.url||'',phone:b.phone_number||'',vars:String(b.type).toUpperCase()==='URL'?varsIn(b.url,named):[]}))};
}
const fill=(text:string,values:Record<string,string>)=>String(text||'').replace(/{{\s*([a-z0-9_]+)\s*}}/gi,(_,k)=>values[k]??`{{${k}}}`);
export type TemplateInput={header?:{text?:Record<string,string>;localId?:string;link?:string;name?:string};body?:Record<string,string>;buttons?:Record<string,string>};
/** Builds what Meta needs to send the template, and the text the chat shows. Every variable must have a value. */
export function buildTemplate(t:Row,input:TemplateInput){
 requireThat(t.status==='APPROVED','This template is not approved by Meta yet');
 const need=templateNeeds(t),components:any[]=[],body=input.body||{},param=(k:string,v:string)=>({type:'text',text:v,...(need.named?{parameter_name:k}:{})});
 const value=(k:string,v:any,where:string)=>{const x=String(v??'').trim();requireThat(x,`Fill in ${where} {{${k}}}`);requireThat(x.length<=1024&&!/\n{3,}|\t| {5,}/.test(x),`${where} {{${k}}} is too long or has too many spaces or new lines`);return x};
 let header:Record<string,any>|null=null;
 if(need.header){
  if(need.header.format==='TEXT'){if(need.header.vars.length){const vals=Object.fromEntries(need.header.vars.map(k=>[k,value(k,input.header?.text?.[k],'the heading')]));components.push({type:'header',parameters:need.header.vars.map(k=>param(k,vals[k]))});header={type:'text',text:fill(need.header.text,vals)}}else header={type:'text',text:need.header.text}}
  else if(['IMAGE','VIDEO','DOCUMENT'].includes(need.header.format)){const own=!input.header?.localId&&!input.header?.link&&t.sampleLocalId;requireThat(input.header?.localId||input.header?.link||own,`Add the ${need.header.format.toLowerCase()} for the top of this template`);header={type:need.header.format.toLowerCase(),localId:input.header?.localId||(own?t.sampleLocalId:''),link:input.header?.link||'',name:input.header?.name||(own?t.sampleName||'':'')}}
 }
 const vals=Object.fromEntries(need.body.vars.map(k=>[k,value(k,body[k],'the message')]));
 if(need.body.vars.length)components.push({type:'body',parameters:need.body.vars.map(k=>param(k,vals[k]))});
 for(const b of need.buttons)if(b.vars.length){const v=value(b.vars[0],input.buttons?.[String(b.index)],`the "${b.text}" button`);components.push({type:'button',sub_type:'url',index:String(b.index),parameters:[{type:'text',text:v}]})}
 const preview=[header?.type==='text'?'*'+header.text+'*':'',fill(need.body.text,vals),need.footer?'_'+need.footer+'_':''].filter(Boolean).join('\n\n');
 return {name:t.name,language:t.language,category:String(t.category||'').toLowerCase(),components,header:header&&header.type!=='text'?header:null,preview,buttons:need.buttons.map(b=>b.text).filter(Boolean)};
}

// ───────────────────────── Connection check and templates ─────────────────────────
/** Checks the IDs and token with Meta, subscribes this app to the account's updates and reads the templates. */
export async function checkConnection(s:Store){
 const c=waConfig(s);
 requireThat(c.wabaId&&c.phoneNumberId&&c.token,'Enter the WhatsApp Business Account ID, the Phone number ID and the access token first');
 const result:Record<string,any>={at:now(),ok:false,steps:[]};
 const step=(name:string,ok:boolean,detail='')=>result.steps.push({name,ok,detail});
 try{
  const n=await fields(c,c.phoneNumberId,'display_phone_number,verified_name,quality_rating,code_verification_status,name_status,platform_type,throughput,status,messaging_limit_tier','display_phone_number,verified_name,quality_rating');
  Object.assign(result,{number:n.display_phone_number||'',name:n.verified_name||'',quality:n.quality_rating||'',nameStatus:n.name_status||'',verification:n.code_verification_status||'',
   platform:n.platform_type||'',throughput:n.throughput?.level||'',numberStatus:n.status||'',limit:n.messaging_limit_tier||''});
  step('Phone number found',true,`${n.display_phone_number||''} · ${n.verified_name||''}`);
  const w=await fields(c,c.wabaId,'name,currency,timezone_id,account_review_status,business_verification_status','name');
  Object.assign(result,{account:w.name||'',review:w.account_review_status||'',verification:w.business_verification_status||result.verification,currency:w.currency||''});
  step('WhatsApp Business Account found',true,w.name||'');
  const list=await graph(c,`${c.wabaId}/phone_numbers?fields=id,display_phone_number&limit=100`);
  const mine=(list.data||[]).some((x:any)=>String(x.id)===c.phoneNumberId);
  step('The number belongs to this account',mine,mine?'':'This Phone number ID is not in this WhatsApp Business Account. Check both IDs.');
  requireThat(mine,'This Phone number ID is not in this WhatsApp Business Account. Check both IDs.');
  await graph(c,`${c.wabaId}/subscribed_apps`,{method:'POST'});step('Updates switched on for this app',true);
  s.update('wa_config',CONFIG,{subscribedAt:now()});
  const templates=await syncTemplates(s);step('Templates read',true,`${templates} templates`);
  result.ok=true;
 }catch(e){result.error=(e as Error).message;result.details=(e as MetaError).details||'';step('Stopped',false,result.error)}
 s.update('wa_config',CONFIG,{lastCheck:result});
 logEvent(s,result.ok?'info':'error','config',result.ok?`Connected: ${result.number} (${result.name})`:'Connection check failed',result.ok?'':result.error+(result.details?` (${result.details})`:''));
 return result;
}
export async function syncTemplates(s:Store){
 const c=waConfig(s);let next=`${c.wabaId}/message_templates?fields=name,language,status,category,components,rejected_reason,quality_score,parameter_format&limit=100`,n=0;const seen=new Set<string>();
 for(let page=0;next&&page<20;page++){
  const r=await graph(c,next);
  s.tx(()=>{for(const x of r.data||[]){const id=String(x.id);seen.add(id);n++;
   const row={name:x.name,language:x.language,status:String(x.status||'').toUpperCase(),category:String(x.category||'').toUpperCase(),components:x.components||[],reason:x.rejected_reason&&x.rejected_reason!=='NONE'?x.rejected_reason:'',quality:x.quality_score?.score||'',format:x.parameter_format||'POSITIONAL',syncedAt:now()};
   try{s.get('wa_templates',id);s.update('wa_templates',id,row)}catch{s.add('wa_templates',{id,...row})}}});
  const after=r.paging?.cursors?.after;next=r.paging?.next&&after?`${c.wabaId}/message_templates?fields=name,language,status,category,components,rejected_reason,quality_score,parameter_format&limit=100&after=${after}`:'';
 }
 s.tx(()=>{for(const x of s.all('wa_templates'))if(!seen.has(x.id)&&!x.draft)s.update('wa_templates',x.id,{status:'DELETED',syncedAt:now()})});
 s.update('wa_config',CONFIG,{templatesSyncedAt:now()});
 return n;
}

// ───────────────────────── Making templates ─────────────────────────
export const TEMPLATE_LANGUAGES:[string,string][]=[['en','English'],['en_US','English (US)'],['en_GB','English (UK)'],['ta','Tamil'],['hi','Hindi'],['te','Telugu'],['kn','Kannada'],['ml','Malayalam']];
export type NewTemplate={name:string;language:string;category:string;header?:{format?:string;text?:string;example?:string;localId?:string};
 body:string;examples?:Record<string,string>;footer?:string;buttons?:{type:string;text:string;url?:string;phone?:string}[]};
const HEADER_MIME:Record<string,string[]>={IMAGE:['image/jpeg','image/png'],VIDEO:['video/mp4'],DOCUMENT:['application/pdf']};
/** Checks a new template the way Meta does, with plain words, and builds what Meta needs. */
export function templateRequest(s:Store,p:NewTemplate){
 const name=String(p.name||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,512);
 requireThat(name,'Give the template a name, for example bill_ready');
 const language=String(p.language||'en');requireThat(TEMPLATE_LANGUAGES.some(([code])=>code===language),'Choose a language');
 const category=String(p.category||'').toUpperCase();requireThat(['MARKETING','UTILITY'].includes(category),'Choose Utility (bills and order updates) or Marketing (offers and news)');
 requireThat(!s.all('wa_templates').some(t=>t.name===name&&t.language===language&&t.status!=='DELETED'),`A template called ${name} in this language exists already. Use another name.`);
 const body=String(p.body||'').replace(/\r/g,'').trim();
 requireThat(body,'Write the message');requireThat(body.length<=1024,'The message can have at most 1024 letters');
 const blanks=[...body.matchAll(/{{(.*?)}}/g)].map(m=>m[1].trim());
 const named=blanks.some(b=>!/^\d+$/.test(b));
 for(const b of blanks)requireThat(named?/^[a-z][a-z0-9_]*$/.test(b):/^\d+$/.test(b),`Blanks look like {{customer_name}}: small letters, numbers and _ only. Fix {{${b}}}.`);
 const vars=[...new Set(blanks)];
 if(!named)requireThat(vars.map(Number).sort((a,b)=>a-b).every((n,i)=>n===i+1),'Number the blanks {{1}}, {{2}}, {{3}} in order');
 requireThat(!/^{{/.test(body)&&!/}}$/.test(body),'Meta refuses a message that starts or ends with a blank. Add a word before or after it.');
 requireThat(!/}}\s*{{/.test(body),'Put at least one word between two blanks');
 requireThat(body.replace(/{{.*?}}/g,'').replace(/\s+/g,' ').trim().split(' ').length>=vars.length*2+1,'Too many blanks for a short message. Meta refuses these; add more words.');
 const examples=p.examples||{},example=(k:string)=>{const x=String(examples[k]??'').trim();requireThat(x,`Give an example for {{${k}}} (Meta reads it to approve the template)`);requireThat(!/[\n\t]/.test(x)&&x.length<=200,`The example for {{${k}}} must be one short line`);return x};
 const components:any[]=[];let sampleLocalId='';
 const hf=String(p.header?.format||'NONE').toUpperCase();
 if(hf==='TEXT'){
  const text=String(p.header?.text||'').trim();requireThat(text&&text.length<=60,'The heading must be 1 to 60 letters');
  const hv=[...text.matchAll(/{{(.*?)}}/g)].map(m=>m[1].trim());requireThat(hv.length<=1,'The heading can have at most one blank');
  const h:any={type:'HEADER',format:'TEXT',text};
  if(hv.length){const k=hv[0];requireThat(named?/^[a-z][a-z0-9_]*$/.test(k):k==='1','The heading\'s blank must look like the message\'s blanks');const ex=String(p.header?.example||examples[k]||'').trim();requireThat(ex,`Give an example for the heading's {{${k}}}`);
   h.example=named?{header_text_named_params:[{param_name:k,example:ex}]}:{header_text:[ex]}}
  components.push(h);
 }else if(HEADER_MIME[hf]){
  sampleLocalId=String(p.header?.localId||'');requireThat(sampleLocalId,`Add a sample ${hf==='IMAGE'?'photo':hf.toLowerCase()} for the top (Meta looks at it to approve)`);
  components.push({type:'HEADER',format:hf,example:{header_handle:['']}});
 }else requireThat(hf==='NONE','Choose what goes at the top');
 components.push({type:'BODY',text:body,...(vars.length?{example:named?{body_text_named_params:vars.map(k=>({param_name:k,example:example(k)}))}:{body_text:[vars.map(k=>example(k))]}}:{})});
 const footer=String(p.footer||'').trim();
 if(footer){requireThat(footer.length<=60,'The small line at the bottom can have at most 60 letters');requireThat(!/{{/.test(footer),'The small line at the bottom cannot have blanks');components.push({type:'FOOTER',text:footer})}
 const buttons=(p.buttons||[]).filter(b=>String(b?.text||'').trim());
 requireThat(buttons.length<=10,'At most 10 buttons');
 const out:any[]=[];let urls=0,phones=0;
 for(const b of buttons){const text=String(b.text).trim(),type=String(b.type).toUpperCase();requireThat(text.length<=25,`Button "${text}" is too long (at most 25 letters)`);
  if(type==='QUICK_REPLY')out.push({type,text});
  else if(type==='URL'){urls++;const url=String(b.url||'').trim();requireThat(/^https:\/\/[^\s{}]+$/.test(url),`Button "${text}": the link must start with https:// and have no spaces`);out.push({type,text,url})}
  else if(type==='PHONE_NUMBER'){phones++;const phone=waNumber(b.phone);requireThat(phone,`Button "${text}": give a phone number`);out.push({type,text,phone_number:'+'+phone})}
  else requireThat(false,'Unknown button');
 }
 requireThat(urls<=2,'At most two website buttons');requireThat(phones<=1,'At most one call button');
 if(out.length)components.push({type:'BUTTONS',buttons:[...out.filter(b=>b.type==='QUICK_REPLY'),...out.filter(b=>b.type!=='QUICK_REPLY')]});
 return {request:{name,language,category,parameter_format:named?'NAMED':'POSITIONAL',components},sampleLocalId,headerFormat:hf};
}
/** Meta's resumable upload: the sample file for a photo, video or document template. Needs the App ID. */
async function sampleHandle(s:Store,files:Bucket|null,c:Row,localId:string,format:string){
 requireThat(c.appId,'Paste the App ID in WhatsApp → Settings first. Meta needs it to take the sample file.');
 const f=await readMedia(s,files,localId);requireThat(HEADER_MIME[format].includes(f.mime),format==='IMAGE'?'Use a JPG or PNG photo':format==='VIDEO'?'Use an MP4 video':'Use a PDF');
 const start=await graph(c,`${c.appId}/uploads?file_name=${encodeURIComponent(f.name||'sample')}&file_length=${f.bytes.length}&file_type=${encodeURIComponent(f.mime)}`,{method:'POST'});
 let res:Response;
 try{res=await http(`https://graph.facebook.com/${c.graphVersion||GRAPH_VERSION}/${start.id}`,{method:'POST',headers:{Authorization:'OAuth '+unseal(c.token),file_offset:'0'},body:new Uint8Array(f.bytes),signal:AbortSignal.timeout(60000)})}
 catch(e){throw new MetaError('Could not reach Meta: '+(e as Error).message,503,1)}
 const data:any=await res.json().catch(()=>({}));
 if(!res.ok||data?.error||!data?.h){const e=data?.error||{};throw new MetaError(explain(e),res.status||502,Number(e.code)||0,e.message||'')}
 return {handle:String(data.h),name:f.name||''};
}
/** Sends a new template to Meta. Meta answers PENDING; the webhook later says APPROVED or REJECTED. */
export async function createTemplate(s:Store,files:Bucket|null,p:NewTemplate,by:{id:string;name?:string}){
 const c=waConfig(s);requireThat(ready(c),'Connect WhatsApp in Settings first');
 const {request,sampleLocalId,headerFormat}=templateRequest(s,p);let sampleName='';
 if(sampleLocalId){const up=await sampleHandle(s,files,c,sampleLocalId,headerFormat);request.components[0].example={header_handle:[up.handle]};sampleName=up.name}
 const r=await graph(c,`${c.wabaId}/message_templates`,{method:'POST',json:request});
 const id=String(r.id);
 const row={name:request.name,language:request.language,category:String(r.category||request.category).toUpperCase(),status:String(r.status||'PENDING').toUpperCase(),components:request.components,
  format:request.parameter_format,reason:'',quality:'',sampleLocalId,sampleName,createdBy:by.id,createdByName:by.name||'',createdAt:now(),syncedAt:now()};
 let saved:Row;try{s.get('wa_templates',id);saved=s.update('wa_templates',id,row)}catch{saved=s.add('wa_templates',{id,...row})}
 logEvent(s,'info','template',`Template "${request.name}" sent to Meta for approval`,row.category!==request.category?`Meta placed it under ${row.category.toLowerCase()}.`:'',{templateId:id});
 return saved;
}
/** Deletes one language of a template at Meta, then here. */
export async function deleteTemplate(s:Store,id:string){
 const c=waConfig(s),t=s.get('wa_templates',id);requireThat(ready(c),'Connect WhatsApp in Settings first');
 try{await graph(c,`${c.wabaId}/message_templates?name=${encodeURIComponent(t.name)}&hsm_id=${encodeURIComponent(id)}`,{method:'DELETE'})}
 catch(e){if(!(e instanceof MetaError&&e.code===100))throw e}
 logEvent(s,'info','template',`Template "${t.name}" deleted`,'',{templateId:id});
 return s.update('wa_templates',id,{status:'DELETED',deletedAt:now()});
}

// ───────────────────────── Routes ─────────────────────────
/** Meta's webhook. It is public (Meta cannot sign in); a POST must carry Meta's signature made with the App Secret. */
export function webhookRoutes(app:express.Express,store:Store,tenants:Tenants,files:Bucket|null){
 const hits=new Map<string,{n:number;until:number}>();
 const limit=(req:any,res:any,next:any)=>{const k=String(req.headers['cf-connecting-ip']||req.ip||''),t=Date.now();let b=hits.get(k);if(!b||b.until<t){b={n:0,until:t+60000};hits.set(k,b)}if(++b.n>3000)return res.sendStatus(429);if(hits.size>2000)hits.clear();next()};
 app.get('/api/whatsapp/webhook',limit,(req,res)=>{
  const cfg=waConfig(store),q=req.query as Record<string,string>;
  if(q['hub.mode']==='subscribe'&&same(String(q['hub.verify_token']||''),cfg.verifyToken)){
   store.update('wa_config',CONFIG,{verifiedAt:now()});logEvent(store,'info','webhook','Meta checked the webhook: Callback URL and Verify token accepted');
   return res.type('text/plain').send(String(q['hub.challenge']||''));
  }
  if(q['hub.mode'])logOnce(store,'bad-verify',60000,'warn','webhook','A webhook check used a wrong Verify token','Copy the Verify token again from WhatsApp → Settings.');
  res.sendStatus(403);
 });
 app.post('/api/whatsapp/webhook',limit,express.raw({type:()=>true,limit:'3mb'}),(req:any,res)=>{
  const cfg=waConfig(store);let secret='';
  try{secret=cfg.appSecret?unseal(cfg.appSecret):''}catch{/* key changed */}
  if(!secret){logOnce(store,'no-secret',600000,'error','webhook','Meta sent an update, but the App Secret is not saved yet','Meta will send it again. Paste the App Secret in WhatsApp → Settings.');return res.sendStatus(503)}
  const body=Buffer.isBuffer(req.body)?req.body:Buffer.alloc(0),sig=String(req.headers['x-hub-signature-256']||'');
  if(!same(sig,'sha256='+createHmac('sha256',secret).update(body).digest('hex'))){logOnce(store,'bad-signature',300000,'error','webhook','An update was refused: its signature did not match the App Secret','Check the App Secret in WhatsApp → Settings (Meta → App settings → Basic).');return res.sendStatus(401)}
  let data:any;try{data=JSON.parse(body.toString('utf8'))}catch{return res.sendStatus(400)}
  let work={media:[] as string[]};
  try{work=ingest(store,tenants,data)}catch(e){logEvent(store,'error','webhook','An update from Meta could not be saved',(e as Error).message);return res.sendStatus(500)}
  res.sendStatus(200);
  (async()=>{for(const id of work.media)await fetchMedia(store,files,id)})().catch(()=>{});
 });
}
/** The address Meta must call, as this server is reached from the internet. */
export const publicBase=(req:any)=>process.env.PUBLIC_API_URL||`${process.env.NODE_ENV==='production'?'https':String(req.headers['x-forwarded-proto']||req.protocol||'http').split(',')[0]}://${req.headers['x-forwarded-host']||req.headers.host}`;
