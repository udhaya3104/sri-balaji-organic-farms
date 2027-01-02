// Bulk messages: one approved template to many customers of Head Office and the franchises, from the one number.
// Each customer gets it from their own outlet (its name and phone fill the blanks), only if they agreed to WhatsApp
// messages, never after STOP, and marketing never after "Stop offers". Sending goes through the normal queue.
import {randomUUID} from 'node:crypto';
import {type Store,type Row,requireThat} from './db.ts';
import {HQ,type Tenants} from './franchise.ts';
import {outlets,waNumber,chatOf,enqueue,buildTemplate,waConfig,ready,logEvent,DEFAULT_RATES,type TemplateInput} from './whatsapp.ts';

export type Audience={outlets?:string[];areas?:string[];categories?:string[]};
export type Who={all:boolean;outlets:string[]};
type Person={waId:string;outlet:string;outletName:string;outletPhone:string;name:string;person:string;area:string;customerId:string};
const AUTO:Record<string,(p:Person)=>string>={'@name':p=>p.name,'@person':p=>p.person||p.name,'@outlet':p=>p.outletName,'@outletPhone':p=>p.outletPhone,'@area':p=>p.area||'your area'};
export const areaKey=(v:any)=>String(v||'').split(',')[0].trim();
const now=()=>new Date().toISOString();

/** Who would get it, and who is left out and why. */
export function audience(s:Store,t:Tenants,who:Who,a:Audience,category:string){
 const marketing=category.toUpperCase()==='MARKETING',seen=new Set<string>(),people:Person[]=[];
 const skipped={notAgreed:0,stopped:0,offersOff:0,noNumber:0,twice:0};
 const byOutlet:{id:string;name:string;count:number}[]=[],areas=new Map<string,number>(),categories=new Map<string,number>();
 for(const o of outlets(t)){
  if(!(who.all||who.outlets.includes(o.id))||o.status==='Paused')continue;
  let customers:Row[]=[];try{customers=(o.id===HQ?t.hq:t.store(o.id)).all('customers').filter(c=>c.active!==false)}catch{continue}
  if(a.outlets?.length&&!a.outlets.includes(o.id)){continue}
  let count=0;
  for(const c of customers){
   const area=areaKey(c.area),cat=String(c.category||'');
   areas.set(area,(areas.get(area)||0)+1);categories.set(cat,(categories.get(cat)||0)+1);
   if(a.areas?.length&&!a.areas.includes(area))continue;
   if(a.categories?.length&&!a.categories.includes(cat))continue;
   const waId=waNumber(c.phone);
   if(!waId){skipped.noNumber++;continue}
   if(!c.consent){skipped.notAgreed++;continue}
   const chat=chatOf(s,waId);
   if(chat?.optedOut){skipped.stopped++;continue}
   if(marketing&&chat?.offersOff){skipped.offersOff++;continue}
   if(seen.has(waId)){skipped.twice++;continue}
   seen.add(waId);count++;
   people.push({waId,outlet:o.id,outletName:o.name,outletPhone:o.phone,name:String(c.name||''),person:String(c.person||''),area,customerId:String(c.id)});
  }
  byOutlet.push({id:o.id,name:o.name,count});
 }
 const list=(m:Map<string,number>)=>[...m].filter(([k])=>k).sort((x,y)=>y[1]-x[1]).map(([name,count])=>({name,count}));
 return {people,skipped,byOutlet,areas:list(areas),categories:list(categories)};
}
/** The charge Meta is likely to make, in rupees × 10,000, before GST. */
export function estimate(s:Store,category:string,count:number){
 const cfg=waConfig(s),rates={...DEFAULT_RATES,...(cfg.rates||{})} as Record<string,number>;
 const each=rates[category.toLowerCase()]??0;
 return {each,total:each*count,gst:cfg.gst??18};
}
/** Moves a time out of the quiet hours (India time) to the morning. */
export function afterQuiet(s:Store,iso:string){
 const cfg=waConfig(s),start=Number(cfg.quietStart??21),end=Number(cfg.quietEnd??8);if(start===end)return iso;
 const at=new Date(iso),ist=new Date(at.getTime()+330*60000),h=ist.getUTCHours();
 const quiet=start>end?h>=start||h<end:h>=start&&h<end;if(!quiet)return iso;
 const morning=new Date(Date.UTC(ist.getUTCFullYear(),ist.getUTCMonth(),ist.getUTCDate(),end,0,0)-330*60000);
 if(morning.getTime()<=at.getTime())morning.setUTCDate(morning.getUTCDate()+1);
 return morning.toISOString();
}
const fillFor=(input:TemplateInput,p:Person):TemplateInput=>{
 const put=(vals?:Record<string,string>)=>vals&&Object.fromEntries(Object.entries(vals).map(([k,v])=>[k,AUTO[v]?AUTO[v](p):v]));
 return {...input,body:put(input.body),buttons:put(input.buttons),header:input.header&&{...input.header,text:put(input.header.text)}};
};

/** Makes the bulk send and puts every message in the queue (at the chosen time). */
export function startBulk(s:Store,t:Tenants,who:Who,p:{name?:string;templateId:string;input?:TemplateInput;audience?:Audience;due?:string},by:{id:string;name?:string}){
 requireThat(ready(waConfig(s)),'Connect WhatsApp in Settings first');
 const tpl=s.get('wa_templates',String(p.templateId||''));requireThat(tpl.status==='APPROVED','Choose an approved template');
 const input=p.input||{},{people,skipped}=audience(s,t,who,p.audience||{},String(tpl.category||''));
 requireThat(people.length,'Nobody to send to. Only customers who agreed to WhatsApp messages get bulk messages.');
 const sample=buildTemplate(tpl,fillFor(input,people[0]));// checks every blank once, before anything is queued
 let due=now();
 if(p.due){const d=new Date(String(p.due));requireThat(!Number.isNaN(d.getTime()),'Choose a proper date and time');requireThat(d.getTime()<Date.now()+30*86400000,'Schedule within the next 30 days');if(d.getTime()>Date.now())due=d.toISOString()}
 const marketing=String(tpl.category).toUpperCase()==='MARKETING';
 if(marketing)due=afterQuiet(s,due);
 const id=randomUUID(),cost=estimate(s,String(tpl.category||''),people.length);
 const bulk=s.add('wa_bulk',{id,name:String(p.name||'').trim().slice(0,80)||`${tpl.name} · ${new Date().toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'Asia/Kolkata'})}`,
  templateId:tpl.id,templateName:tpl.name,category:String(tpl.category||'').toLowerCase(),preview:sample.preview,input,audience:p.audience||{},
  total:people.length,skipped,estimate:cost.total,status:due>now()?'scheduled':'sending',due,createdBy:by.id,createdByName:by.name||'',createdAt:now()});
 let failed=0;
 s.tx(()=>{for(const person of people){
  try{enqueue(s,t,{waId:person.waId,outlet:person.outlet,type:'template',template:buildTemplate(tpl,fillFor(input,person)),source:'bulk',bulkId:id,key:`bulk:${id}:${person.waId}`,due,sentBy:by.id,sentByName:by.name||''})}
  catch{failed++}
 }});
 if(failed)logEvent(s,'warn','bulk',`Bulk message "${bulk.name}": ${failed} customer${failed===1?'':'s'} could not be added`,'Their details did not fill the template.',{bulkId:id});
 return s.update('wa_bulk',id,{queuedCount:people.length-failed});
}
const bulkColumn=(s:Store)=>s.dialect==='postgres'?"data->>'bulkId'":"json_extract(data,'$.bulkId')";
/** Pause (queued messages wait), resume, or cancel (queued messages are dropped). Sent ones stay sent. */
export function bulkAction(s:Store,id:string,action:string){
 const b=s.get('wa_bulk',id);requireThat(['scheduled','sending','paused'].includes(b.status),'This bulk message is finished');
 const rows=(s.db.prepare(`SELECT data FROM wa_messages WHERE ${bulkColumn(s)}=?`).all(id) as any[]).map(r=>JSON.parse(r.data)).filter(m=>m.status==='queued');
 s.tx(()=>{
  if(action==='pause'){for(const m of rows)s.update('wa_messages',m.id,{queue:null,paused:true});s.update('wa_bulk',id,{status:'paused',pausedAt:now()})}
  else if(action==='resume'){const at=b.due>now()?b.due:now();for(const m of rows)s.update('wa_messages',m.id,{queue:at,paused:false});s.update('wa_bulk',id,{status:b.due>now()?'scheduled':'sending'})}
  else if(action==='cancel'){for(const m of rows)s.update('wa_messages',m.id,{queue:null,status:'cancelled'});s.update('wa_bulk',id,{status:'cancelled',cancelledAt:now()})}
  else requireThat(false,'Unknown action');
 });
 return s.get('wa_bulk',id);
}
/** Progress of the latest bulk sends, counted from their messages. */
export function bulkList(s:Store,who:Who,limit=60){
 const list=s.recent('wa_bulk',limit);if(!list.length)return [];
 const ids=list.map(b=>b.id),counts=new Map<string,Record<string,number>>(),outletsOf=new Map<string,Set<string>>();
 const rows=s.db.prepare(`SELECT data FROM wa_messages WHERE ${bulkColumn(s)} IN (${ids.map(()=>'?').join(',')})`).all(...ids) as any[];
 for(const r of rows){const m=JSON.parse(r.data),c=counts.get(m.bulkId)||{};c[m.status]=(c[m.status]||0)+1;counts.set(m.bulkId,c);
  if(!outletsOf.has(m.bulkId))outletsOf.set(m.bulkId,new Set());outletsOf.get(m.bulkId)!.add(m.outlet)}
 const out:Row[]=[];
 for(const b of list){
  const mine=[...(outletsOf.get(b.id)||[])];if(!who.all&&!mine.some(o=>who.outlets.includes(o)))continue;
  const c=counts.get(b.id)||{},waiting=c.queued||0;
  let status=b.status;if(['sending','scheduled'].includes(status)&&!waiting)status='done';else if(status==='scheduled'&&b.due<=now())status='sending';
  if(status!==b.status&&status==='done')s.update('wa_bulk',b.id,{status:'done',doneAt:now()});
  out.push({...b,status,counts:{queued:waiting,sent:(c.sent||0)+(c.accepted||0),delivered:c.delivered||0,read:c.read||0,failed:c.failed||0,cancelled:c.cancelled||0}});
 }
 return out;
}
/** Marks the chosen customers as "Agreed to WhatsApp messages" (they agreed in the shop, on paper or by phone). */
export function agreeAll(t:Tenants,who:Who,a:Audience,by:{id:string;name?:string}){
 let changed=0;const at=now();
 for(const o of outlets(t)){
  if(!(who.all||who.outlets.includes(o.id))||(a.outlets?.length&&!a.outlets.includes(o.id)))continue;
  let store:Store;try{store=o.id===HQ?t.hq:t.store(o.id)}catch{continue}
  const todo=store.all('customers').filter(c=>c.active!==false&&!c.consent&&waNumber(c.phone)&&(!a.areas?.length||a.areas.includes(areaKey(c.area)))&&(!a.categories?.length||a.categories.includes(String(c.category||''))));
  store.tx(()=>{for(const c of todo)store.update('customers',c.id,{consent:true,consentAt:at,consentBy:by.name||by.id,consentHow:'Marked in Bulk messages',version:(c.version||0)+1})});
  changed+=todo.length;
 }
 return changed;
}
