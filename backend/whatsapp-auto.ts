// Automatic WhatsApp messages: the bill after a sale, order and delivery updates, payment received, and two daily
// reminders (payment pending, time to order again). Each is an approved template chosen in WhatsApp → Automations,
// sent from the outlet where it happened (that outlet's name and phone fill the blanks), only to customers who
// agreed to WhatsApp messages. Reminders also skip customers whose automatic reminders are paused.
import {type Store,type Row,requireThat,today} from './db.ts';
import {HQ,type Tenants} from './franchise.ts';
import {onCustomerEvent,type Business} from './service.ts';
import {outlets,waNumber,chatOf,enqueue,buildTemplate,waConfig,ready,logEvent,type TemplateInput} from './whatsapp.ts';

export type AutoKey='bill'|'orderConfirmed'|'outForDelivery'|'delivered'|'paymentReceived'|'orderCancelled'|'paymentReminder'|'reorderReminder';
type Facts=Record<string,string>;
const COMMON:[string,string][]=[['@name','Customer\'s name'],['@person','Contact person'],['@outlet','Outlet name'],['@outletPhone','Outlet phone'],['@area','Customer\'s area']];
const ORDER:[string,string][]=[['@orderNo','Order number'],['@billNo','Bill number'],['@amount','Bill amount'],['@items','Items'],['@deliveryDate','Delivery day']];
/** What each automatic message is, when it goes, and which details can fill its blanks. */
export const AUTOMATIONS:{key:AutoKey;title:string;when:string;category:'UTILITY'|'MARKETING';starter:string;fields:[string,string][]}[]=[
 {key:'bill',title:'Bill after a sale',when:'As soon as a bill is saved at the counter (POS).',category:'UTILITY',starter:'bill_ready',fields:[...COMMON,...ORDER,['@paid','Paid now'],['@owes','Still owes']]},
 {key:'orderConfirmed',title:'Order confirmed',when:'When an order for delivery is saved.',category:'UTILITY',starter:'order_confirmed',fields:[...COMMON,...ORDER]},
 {key:'outForDelivery',title:'Out for delivery',when:'When the order leaves for delivery.',category:'UTILITY',starter:'out_for_delivery',fields:[...COMMON,...ORDER,['@vehicle','Vehicle number']]},
 {key:'delivered',title:'Delivered',when:'When the delivery is marked done.',category:'UTILITY',starter:'order_delivered',fields:[...COMMON,...ORDER]},
 {key:'paymentReceived',title:'Payment received',when:'When a payment is recorded (not for a bill paid at the counter; the bill says it).',category:'UTILITY',starter:'payment_received',fields:[...COMMON,['@amount','Amount paid'],['@billNo','Bill number'],['@reference','Payment reference'],['@owes','Still owes']]},
 {key:'orderCancelled',title:'Order cancelled',when:'When an order is cancelled.',category:'UTILITY',starter:'',fields:[...COMMON,...ORDER]},
 {key:'paymentReminder',title:'Payment pending (daily)',when:'Once a day at the chosen hour, to customers with a bill unpaid for the chosen days; at most once a week each.',category:'UTILITY',starter:'payment_reminder',fields:[...COMMON,['@amount','Amount pending'],['@billNo','Oldest unpaid bill']]},
 {key:'reorderReminder',title:'Time to order again (daily)',when:'Once a day at the chosen hour, to customers due to order again by their usual gap; skips anyone with an open order.',category:'MARKETING',starter:'reorder_reminder',fields:COMMON},
];
const BY_NAME:Record<string,string>={customer_name:'@name',name:'@name',contact_person:'@person',outlet_name:'@outlet',outlet:'@outlet',outlet_phone:'@outletPhone',area:'@area',
 order_no:'@orderNo',bill_no:'@billNo',amount:'@amount',items:'@items',delivery_date:'@deliveryDate',vehicle:'@vehicle',reference:'@reference',paid:'@paid',owes:'@owes'};
/** A first guess at the blanks of a template, from the blank names used by the ready-made templates. */
export function guessInput(vars:string[],fields:[string,string][]):TemplateInput{
 const ok=new Set(fields.map(f=>f[0]));return {body:Object.fromEntries(vars.filter(v=>ok.has(BY_NAME[v])).map(v=>[v,BY_NAME[v]]))};
}

const rupee=(paise:number)=>{const r=Math.round(Number(paise)||0)/100;return r.toLocaleString('en-IN',{minimumFractionDigits:r%1?2:0,maximumFractionDigits:2})};
const day=(d:string)=>d?new Date(d+'T00:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'UTC'}):'';
function itemsOf(b:Business,orderId:string){
 const rows=b.all('order_items').filter((i:Row)=>i.orderId===orderId&&!i.cancelled);
 const parts=rows.map((i:Row)=>{let name='';try{name=b.get('products',i.productId).name}catch{name='item'}return `${i.qty} × ${name}`});
 let text='';for(let k=0;k<parts.length;k++){const next=(text?text+', ':'')+parts[k];if(next.length>180){text+=` and ${parts.length-k} more`;break}text=next}
 return text||'your order';
}
function orderFacts(b:Business,o:Row):Facts{
 const inv=b.all('invoices').find((i:Row)=>i.orderId===o.id);
 return {'@orderNo':String(o.number||''),'@billNo':String(inv?.number||o.number||''),'@amount':rupee(o.amount),'@items':itemsOf(b,o.id),'@deliveryDate':day(o.deliveryDate)||'today',
  '@paid':rupee(o.paidNow||0),'@owes':rupee(b.exposure(o.customerId)),'@vehicle':String(o.delivery?.vehicle||o.vehicle||'')};
}
const personFacts=(c:Row,outlet:{name:string;phone:string}):Facts=>({'@name':String(c.name||''),'@person':String(c.person||c.name||''),'@outlet':outlet.name,'@outletPhone':outlet.phone,'@area':String(c.area||'').split(',')[0].trim()||'your area'});
const fill=(input:TemplateInput,facts:Facts):TemplateInput=>{
 const put=(vals?:Record<string,string>)=>vals&&Object.fromEntries(Object.entries(vals).map(([k,v])=>[k,String(v).startsWith('@')?(facts[v]||'-'):v]));
 return {...input,body:put(input.body),buttons:put(input.buttons),header:input.header&&{...input.header,text:put(input.header.text)}};
};

export type AutoConfig={on:boolean;templateId:string;input:TemplateInput};
export const autoConfig=(s:Store):Record<string,AutoConfig>=>waConfig(s).automations||{};
export function reminderConfig(s:Store){const c=waConfig(s);return {hour:Number(c.reminderHour??10),overdueDays:Number(c.overdueDays??7)}}
/** Saves one automatic message (on/off, template, blanks) or the reminder settings. */
export function saveAutomation(s:Store,p:any){
 const cfg=waConfig(s);
 if(p.reminderHour!==undefined||p.overdueDays!==undefined){
  const patch:Record<string,number>={};
  if(p.reminderHour!==undefined){const h=Number(p.reminderHour);requireThat(Number.isInteger(h)&&h>=7&&h<=20,'Choose an hour from 7 am to 8 pm');patch.reminderHour=h}
  if(p.overdueDays!==undefined){const d=Number(p.overdueDays);requireThat([3,7,15,30].includes(d),'Choose 3, 7, 15 or 30 days');patch.overdueDays=d}
  s.update('wa_config','main',patch);
 }
 if(!p.key)return autoConfig(s);
 const def=AUTOMATIONS.find(a=>a.key===p.key);requireThat(def,'Unknown automatic message');
 const on=p.on===true,templateId=String(p.templateId||''),input=(p.input||{}) as TemplateInput;
 if(on||templateId){
  const t=s.get('wa_templates',templateId);requireThat(t.status==='APPROVED','Choose an approved template');
  requireThat(def!.category==='MARKETING'||String(t.category).toUpperCase()!=='MARKETING','Use a Utility template here: this message is about the customer\'s own order or bill');
  const sample:Facts=Object.fromEntries(def!.fields.map(([k])=>[k,'x']));buildTemplate(t,fill(input,sample));// every blank has a value or a detail
 }
 s.update('wa_config','main',{automations:{...autoConfig(s),[def!.key]:{on,templateId,input}}});
 return autoConfig(s);
}

/** Sends one automatic message, if it is switched on and the customer may get it. Returns why not, for the log. */
function fire(s:Store,t:Tenants,key:AutoKey,outlet:string,c:Row,facts:Facts,ref:string,{claim=true,due}:{claim?:boolean;due?:string}={}):string{
 const cfg=waConfig(s),a=autoConfig(s)[key];
 if(!a?.on||!ready(cfg))return 'off';
 if(!c||c.active===false||!c.consent)return 'not agreed';
 if(['paymentReminder','reorderReminder'].includes(key)&&c.paused)return 'reminders paused';
 const waId=waNumber(c.phone);if(!waId)return 'no number';
 const chat=chatOf(s,waId);if(chat?.optedOut)return 'stop';
 let tpl:Row;try{tpl=s.get('wa_templates',a.templateId)}catch{return 'template gone'}
 if(tpl.status!=='APPROVED'){logEvent(s,'error','auto',`Automatic message "${AUTOMATIONS.find(x=>x.key===key)!.title}" is not sending`,`Its template ${tpl.name} is ${String(tpl.status).toLowerCase()}. Choose another in WhatsApp → Automations.`);return 'template not approved'}
 if(String(tpl.category).toUpperCase()==='MARKETING'&&chat?.offersOff)return 'offers off';
 const o=outlets(t).find(x=>x.id===outlet)||{name:'',phone:''};
 try{enqueue(s,t,{waId,outlet,claim,type:'template',template:buildTemplate(tpl,fill(a.input||{},{...personFacts(c,o),...facts})),source:'auto',key:`auto:${key}:${outlet}:${ref}`,due,ref:{automation:key,outlet,record:ref}})}
 catch(e){logEvent(s,'warn','auto',`Automatic message to ${c.name} was not sent`,(e as Error).message,{outlet});return 'refused'}
 return 'sent';
}
const outletOf=(t:Tenants,b:Business)=>{if(b.store===t.hq)return HQ;for(const f of t.list()){try{if(t.store(f.id)===b.store)return f.id}catch{/* unreadable */}}return ''};
function orderFrom(b:Business,id:string):Row|null{try{return b.get('orders',id)}catch{try{return b.get('orders',b.get('stops',id).orderId)}catch{return null}}}

/** Reads a business event after its change is saved (a failed sale never sends anything). */
export function handleEvent(s:Store,t:Tenants,b:Business,event:string,customerId:string,key:string){
 const outlet=outletOf(t,b);if(!outlet)return;
 const [kind,id]=[key.slice(0,key.indexOf(':')),key.slice(key.indexOf(':')+1)];
 let c:Row;try{c=b.get('customers',customerId)}catch{return}
 if(event==='order'&&kind==='order'){const o=orderFrom(b,id);if(!o||['Draft','Cancelled'].includes(o.status))return;fire(s,t,o.channel==='POS'?'bill':'orderConfirmed',outlet,c,orderFacts(b,o),o.id)}
 else if(event==='order'&&kind==='cancel'){const o=orderFrom(b,id);if(o)fire(s,t,'orderCancelled',outlet,c,orderFacts(b,o),o.id)}
 else if(event==='delivery'&&(kind==='dispatch'||kind==='delivered')){const o=orderFrom(b,id);if(!o)return;if(o.channel==='POS'&&o.delivery?.status==='Handed over')return;
  fire(s,t,kind==='dispatch'?'outForDelivery':'delivered',outlet,c,{...orderFacts(b,o),...(kind==='dispatch'&&o.delivery?.vehicle?{'@vehicle':String(o.delivery.vehicle)}:{})},o.id)}
 else if(event==='payment'&&kind==='payment'){
  let pay:Row;try{pay=b.get('payments',id)}catch{return}
  const first=pay.allocations?.[0]?.invoiceId,inv=first?b.all('invoices').find((i:Row)=>i.id===first):null,o=inv?orderFrom(b,inv.orderId):null;
  if(o?.channel==='POS'&&Math.abs(Date.parse(o.createdAt||0)-Date.parse(pay.createdAt||0))<120000)return;// the bill already says it was paid
  fire(s,t,'paymentReceived',outlet,c,{'@amount':rupee(pay.amount),'@billNo':String(inv?.number||''),'@reference':String(pay.reference||''),'@owes':rupee(b.exposure(c.id))},pay.id);
 }
}
/** Sends the bill of one sale now (the cashier's button), even if the automatic bill is off. */
export function sendBill(s:Store,t:Tenants,b:Business,outlet:string,orderId:string){
 const a=autoConfig(s).bill;requireThat(a?.templateId,'Choose the bill template first in WhatsApp → Automations');
 const tpl=s.get('wa_templates',a.templateId);requireThat(tpl.status==='APPROVED','The bill template is not approved by Meta');
 const o=b.get('orders',orderId),c=b.get('customers',o.customerId),waId=waNumber(c.phone);requireThat(waId,`${c.name} has no proper mobile number`);
 const chat=chatOf(s,waId);requireThat(!chat?.optedOut,`${c.name} sent STOP`,409);
 const info=outlets(t).find(x=>x.id===outlet)||{name:'',phone:''};
 return enqueue(s,t,{waId,outlet,claim:true,type:'template',template:buildTemplate(tpl,fill(a.input||{},{...personFacts(c,info),...orderFacts(b,o)})),source:'auto',key:`auto:bill:${outlet}:${o.id}`,ref:{automation:'bill',outlet,record:o.id}});
}
export function billStatus(s:Store,outlet:string,orderId:string){
 const a=autoConfig(s).bill,key=`auto:bill:${outlet}:${orderId}`;
 const row=(s.db.prepare(`SELECT data FROM wa_messages WHERE ${s.dialect==='postgres'?"data->>'key'":"json_extract(data,'$.key')"}=? LIMIT 1`).get(key) as any);
 const m=row?JSON.parse(row.data):null;
 return {connected:ready(waConfig(s)),auto:!!a?.on,canSend:!!a?.templateId,message:m?{id:m.id,status:m.status,error:m.error?.title||''}:null};
}

/** The two daily reminders, at the chosen hour (India time). Called every few minutes; each customer once a day. */
export function dailyReminders(s:Store,t:Tenants,at=new Date()){
 const ist=new Date(at.getTime()+330*60000),{hour,overdueDays}=reminderConfig(s),cfg=waConfig(s);
 if(ist.getUTCHours()!==hour||!ready(cfg))return 0;
 const a=autoConfig(s),stamp=ist.toISOString().slice(0,10);if(cfg.remindedOn===stamp)return 0;
 s.update('wa_config','main',{remindedOn:stamp});
 if(!a.paymentReminder?.on&&!a.reorderReminder?.on)return 0;
 let sent=0;const week=Math.floor(at.getTime()/(7*86400000));
 for(const o of outlets(t)){
  if(o.status==='Paused')continue;let b:Business;try{b=t.business(o.id)}catch{continue}
  for(const c of b.all('customers').filter((x:Row)=>x.active!==false&&x.consent&&!x.paused)){
   if(a.paymentReminder?.on){
    const owed=b.all('invoices').filter((i:Row)=>i.customerId===c.id&&b.invoiceBalance(i)>0).sort((x:Row,y:Row)=>String(x.date).localeCompare(String(y.date)));
    const oldest=owed[0],cutoff=new Date(at.getTime()-overdueDays*86400000).toISOString().slice(0,10);
    if(oldest&&String(oldest.date)<=cutoff&&fire(s,t,'paymentReminder',o.id,c,{'@amount':rupee(b.exposure(c.id)),'@billNo':String(oldest.number||'')},`${c.id}:w${week}`,{claim:false})==='sent')sent++;
   }
   if(a.reorderReminder?.on&&(c.interval||c.scheduleMode==='History')){
    const orders=b.all('orders').filter((x:Row)=>x.customerId===c.id&&!['Draft','Cancelled'].includes(x.status));
    if(orders.some((x:Row)=>!['Delivered','Closed (partial cancellation)'].includes(x.status)&&x.channel!=='POS'))continue;
    const last=orders.sort((x:Row,y:Row)=>String(y.date).localeCompare(String(x.date)))[0];if(!last)continue;
    const due=new Date(Date.parse(last.date+'T00:00:00Z')+b.reorderInterval(c)*86400000).toISOString().slice(0,10);
    if(due===today()&&fire(s,t,'reorderReminder',o.id,c,{},`${c.id}:${due}`,{claim:false})==='sent')sent++;
   }
  }
 }
 if(sent)logEvent(s,'info','auto',`Daily reminders: ${sent} sent`);
 return sent;
}

/** Starts listening to business events. The message is made after the change that caused it is saved. */
export function startAutomations(s:Store,t:Tenants,send:()=>void){
 return onCustomerEvent((b,event,customerId,key)=>{setImmediate(()=>{
  try{if(!outletOf(t,b))return}catch{return}// another server's store (tests), or one that is closed
  try{if(!Object.values(autoConfig(s)).some(a=>a.on))return;handleEvent(s,t,b,event,customerId,key);send()}
  catch(e){console.error(JSON.stringify({event:'whatsapp_automation_failed',message:(e as Error).message}))}
 })});
}
