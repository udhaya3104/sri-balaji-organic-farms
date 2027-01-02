// WhatsApp: one Head Office number for every outlet (backend/whatsapp.ts). This file holds the section's router,
// Settings (Head Office's owner: what to give Meta, what to paste from Meta, the connection check) and
// Failed & logs. The inbox, templates, bulk messages and usage have files of their own.
import React,{useEffect,useState} from 'react';
import {Settings2,Copy,Check,RefreshCw,KeyRound,Link2,ShieldCheck,Send,AlertTriangle,Info,PlugZap,Store,IndianRupee,PauseCircle,
 ListChecks,XCircle,CheckCircle2,Clock,BellRing,Webhook,Smartphone,Eye,EyeOff} from 'lucide-react';
import {type Props} from './pages';
import {Btn,Hero,Tabs,Empty} from './kit';
import {wa,copyText,stamp,type Item} from './wa-api';
import './finance.css';
import './team-page.css';
import './franchises.css';
import './whatsapp.css';

const Inbox=React.lazy(()=>import('./wa-inbox').then(m=>({default:m.WaInbox})));
const Usage=React.lazy(()=>import('./wa-usage').then(m=>({default:m.WaUsage})));
const Automations=React.lazy(()=>import('./wa-automations').then(m=>({default:m.WaAutomations})));
const Bulk=React.lazy(()=>import('./wa-bulk').then(m=>({default:m.WaBulk})));
const Templates=React.lazy(()=>import('./wa-templates').then(m=>({default:m.WaTemplates})));

export const whatsappPaths=['whatsapp/inbox','whatsapp/templates','whatsapp/campaigns','whatsapp/automations','whatsapp/usage','whatsapp/logs','whatsapp/settings','settings/whatsapp'];
export function WhatsApp(p:Props){
 const path=p.item.path;
 const View:React.ComponentType<Props>=path==='whatsapp/inbox'?Inbox:path==='whatsapp/templates'?Templates:path==='whatsapp/campaigns'?Bulk:path==='whatsapp/automations'?Automations:path==='whatsapp/usage'?Usage:path==='whatsapp/logs'?Logs:Settings;
 return <div className="iv pu cu fin tm fr wa"><React.Suspense fallback={<p role="status">Loading WhatsApp…</p>}><View {...p}/></React.Suspense></div>;
}

function useLoad<T>(load:()=>Promise<T>,deps:unknown[]=[]):[T|null,string,()=>void,(v:T)=>void]{
 const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[tick,setTick]=useState(0);
 useEffect(()=>{let live=true;load().then(d=>{if(live){setData(d);setError('')}},e=>{if(live)setError((e as Error).message)});return()=>{live=false}},[tick,...deps]);// eslint-disable-line react-hooks/exhaustive-deps
 return [data,error,()=>setTick(t=>t+1),setData];
}
export {useLoad};

function CopyRow({label,value,hint,extra}:{label:string;value:string;hint?:React.ReactNode;extra?:React.ReactNode}){
 const [done,setDone]=useState(false);
 return <div className="wa-copy">
  <span className="wa-copy-label">{label}</span>
  <div className="wa-copy-line"><input readOnly value={value} aria-label={label} onFocus={e=>e.target.select()} spellCheck={false}/>
   <button type="button" className={'iv-btn solid'+(done?' wa-done':'')} onClick={async()=>{if(await copyText(value)){setDone(true);setTimeout(()=>setDone(false),1800)}}}>{done?<><Check size={18}/> Copied</>:<><Copy size={18}/> Copy</>}</button>{extra}</div>
  {hint&&<small>{hint}</small>}
 </div>;
}
function Secret({label,saved,value,set,hint,placeholder}:{label:string;saved:Item;value:string;set:(v:string)=>void;hint:React.ReactNode;placeholder:string}){
 const [replace,setReplace]=useState(false),[show,setShow]=useState(false);
 const editing=!saved.saved||replace||value;
 return <label className="wa-field">{label}
  {editing?<span className="wa-secret"><input type={show?'text':'password'} autoComplete="off" spellCheck={false} value={value} placeholder={placeholder} onChange={e=>set(e.target.value.trim())}/>
    <button type="button" aria-label={show?'Hide':'Show'} onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></span>
   :<span className="wa-saved"><ShieldCheck size={18}/><b>Saved</b> · ends with <code>…{saved.hint}</code>{saved.at&&<em>{stamp(saved.at)}</em>}<button type="button" className="fin-link" onClick={()=>setReplace(true)}>Replace</button></span>}
  {saved.saved&&saved.readable===false&&<small className="wa-bad">This server cannot read the saved one (its key changed). Paste it again.</small>}
  <small>{hint}</small>
 </label>;
}
const yes=(ok:boolean,text:string,no:string)=><span className={'wa-state '+(ok?'ok':'wait')}>{ok?<CheckCircle2 size={17}/>:<Clock size={17}/>}{ok?text:no}</span>;

function Settings({w}:Props){
 const [c,error,reload,setC]=useLoad<Item>(()=>wa('config'));
 const [f,setF]=useState<Item>({}),[busy,setBusy]=useState(''),[note,setNote]=useState(''),[fail,setFail]=useState('');
 const [to,setTo]=useState(''),[test,setTest]=useState<Item|null>(null),[rates,setRates]=useState<Item|null>(null);
 useEffect(()=>{if(c&&!rates)setRates({...Object.fromEntries(Object.entries(c.rates).map(([k,v])=>[k,String(Number(v)/10000)])),gst:String(c.gst)})},[c]);// eslint-disable-line react-hooks/exhaustive-deps
 if(error)return <div className="iv-error" role="alert"><AlertTriangle/>{error}</div>;
 if(!c)return <p role="status">Loading WhatsApp settings…</p>;
 const val=(k:string)=>f[k]!==undefined?f[k]:c[k]||'';
 const changed=['wabaId','phoneNumberId','appId','accessToken','appSecret'].some(k=>f[k]!==undefined&&f[k]!==(c[k]||''));
 async function run(key:string,fn:()=>Promise<Item|void>,ok:string){
  setBusy(key);setFail('');setNote('');
  try{const d=await fn();if(d&&d.webhookUrl)setC(d);setNote(ok)}catch(e){setFail((e as Error).message)}finally{setBusy('')}
 }
 const save=()=>run('save',async()=>{const body:Item={};for(const k of ['wabaId','phoneNumberId','appId','accessToken','appSecret'])if(f[k]!==undefined&&f[k]!==(c[k]||''))body[k]=f[k];const d=await wa('config',{method:'POST',body});setF({});return d},'Saved. Now click Check connection.');
 const check=()=>run('check',async()=>{const d=await wa('config/check',{method:'POST'});return d},'');
 const renew=()=>{if(confirm('Make a new Verify token? You must then paste the new one in Meta and click Verify and save again.'))run('renew',()=>wa('config/verify-token',{method:'POST'}),'New Verify token made. Paste it in Meta and click Verify and save.')};
 const sendTest=()=>run('test',async()=>{const d=await wa('config/test',{method:'POST',body:{to}});setTest(d.message);reload()},'');
 const saveRates=()=>run('rates',async()=>wa('config',{method:'POST',body:{rates:Object.fromEntries(['marketing','utility','authentication','service'].map(k=>[k,Number(rates![k])])),gst:Number(rates!.gst)}}),'Rates saved. Usage & Billing uses them from now on.');
 const last=c.lastCheck;
 const https=c.webhookUrl.startsWith('https://');
 return <>
  <Hero stats={[['Connection',c.ready&&last?.ok?'Connected':c.ready?'Not checked':'Not set',PlugZap,last?.at?'Checked '+stamp(last.at):c.ready?'Click Check connection':'Fill in step 2'],
    ['Webhook',c.verifiedAt?'Verified':'Waiting',Webhook,c.verifiedAt?'Meta checked it '+stamp(c.verifiedAt):'Do step 1 in Meta'],
    ['Number',last?.number||'—',Smartphone,last?.name||'Shows after the check'],
    ['From Meta',c.lastEventAt?stamp(c.lastEventAt):'Nothing yet',BellRing,c.lastEventAt?'Last update received':'After steps 1 and 2']]}/>
  {fail&&<div className="iv-error" role="alert"><AlertTriangle/>{fail}</div>}
  {note&&<div className="iv-note fr-ok" role="status"><Check/><span>{note}</span></div>}
  <div className="wa-steps">
   <section className="iv-box wa-step"><h2><span className="wa-num">1</span>Give these to Meta</h2>
    <p className="fin-muted">In <b>Meta for Developers</b> → your app → <b>WhatsApp</b> → <b>Configuration</b> → <b>Webhook</b> → <b>Edit</b>, paste these two, then click <b>Verify and save</b>.</p>
    <CopyRow label="Callback URL" value={c.webhookUrl} hint={!https&&<span className="wa-bad">Meta needs an https address. This works on the live site (api-saibalaji.socialmm.in), not on a computer.</span>}/>
    <CopyRow label="Verify token" value={c.verifyToken} extra={<Btn icon={RefreshCw} disabled={!!busy} onClick={renew}>New token</Btn>}/>
    <div className="wa-status-line">{yes(!!c.verifiedAt,'Meta verified the webhook '+stamp(c.verifiedAt),'Waiting for Meta to verify')}</div>
    <div className="wa-after"><b>Then, on the same page, under Webhook fields, click Subscribe next to:</b>
     <ul><li><code>messages</code> <span>customers' messages, and sent / delivered / read ticks</span></li>
      <li><code>message_template_status_update</code> <span>templates approved or rejected</span></li>
      <li><code>phone_number_quality_update</code> <span>quality and limit changes</span></li>
      <li><code>account_update</code> <span>account warnings</span></li>
      <li><code>smb_message_echoes</code> <span>only if the number also stays on the WhatsApp Business app on a phone</span></li></ul></div>
   </section>
   <section className="iv-box wa-step"><h2><span className="wa-num">2</span>Paste these from Meta</h2>
    <p className="fin-muted">Found in <b>WhatsApp</b> → <b>API Setup</b>, and <b>App settings</b> → <b>Basic</b>. The token and the App Secret are kept encrypted on the server and never shown again.</p>
    <div className="wa-form">
     <label className="wa-field">WhatsApp Business Account ID<input inputMode="numeric" value={val('wabaId')} placeholder="For example 102938475610293" onChange={e=>setF({...f,wabaId:e.target.value.trim()})}/><small>API Setup → "WhatsApp Business Account ID"</small></label>
     <label className="wa-field">Phone number ID<input inputMode="numeric" value={val('phoneNumberId')} placeholder="For example 109876543210987" onChange={e=>setF({...f,phoneNumberId:e.target.value.trim()})}/><small>API Setup → under the number: "Phone number ID" (not the phone number itself)</small></label>
     <Secret label="Access token" saved={c.token} value={f.accessToken||''} set={v=>setF({...f,accessToken:v})} placeholder="EAA…"
      hint={<>Use a <b>permanent</b> token: Business settings → Users → System users → Generate token, with <code>whatsapp_business_messaging</code> and <code>whatsapp_business_management</code>. The API Setup token stops working after 24 hours.</>}/>
     <Secret label="App Secret" saved={c.appSecret} value={f.appSecret||''} set={v=>setF({...f,appSecret:v})} placeholder="32 letters and numbers"
      hint="App settings → Basic → App secret → Show. It proves each update really comes from Meta."/>
     <label className="wa-field">App ID <em>(needed to make templates with a photo)</em><input inputMode="numeric" value={val('appId')} placeholder="For example 1234567890123456" onChange={e=>setF({...f,appId:e.target.value.trim()})}/><small>App settings → Basic → "App ID"</small></label>
    </div>
    <div className="wa-actions"><Btn primary icon={Check} disabled={!changed||!!busy} onClick={save}>{busy==='save'?'Saving…':'Save'}</Btn>{changed&&<Btn icon={XCircle} onClick={()=>setF({})}>Undo</Btn>}</div>
   </section>
   <section className="iv-box wa-step"><h2><span className="wa-num">3</span>Check the connection</h2>
    <p className="fin-muted">Asks Meta whether the IDs and token work, switches on updates for this app, and reads your templates.</p>
    <div className="wa-actions"><Btn primary icon={ListChecks} disabled={!c.ready||!!busy} onClick={check}>{busy==='check'?'Checking with Meta…':'Check connection'}</Btn>
     {!c.ready&&<span className="fin-muted">Save the two IDs, the token and the App Secret first.</span>}</div>
    {last&&<div className={'wa-check '+(last.ok?'ok':'bad')}>
     <ul>{(last.steps||[]).map((s:Item,i:number)=><li key={i} className={s.ok?'ok':'bad'}>{s.ok?<CheckCircle2 size={18}/>:<XCircle size={18}/>}<b>{s.name}</b>{s.detail&&<span>{s.detail}</span>}</li>)}</ul>
     {last.ok&&<dl>{[['Number',last.number],['Name on WhatsApp',last.name],['Name approval',last.nameStatus],['Quality',last.quality],['Daily limit',last.limit],['Business verification',last.verification],['Account review',last.review]].filter(([,v])=>v).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
     {!last.ok&&last.error&&<p className="wa-bad"><AlertTriangle size={17}/>{last.error}{last.details&&<small> ({last.details})</small>}</p>}
     <small className="fin-muted">Checked {stamp(last.at)}</small></div>}
   </section>
   <section className="iv-box wa-step"><h2><Send/>Send a test message</h2>
    <p className="fin-muted">Sends Meta's ready-made <code>hello_world</code> template from the connected number. While the Meta app is in test mode, the number must be on its test list.</p>
    <div className="wa-actions"><label className="wa-field wa-inline">WhatsApp number<input inputMode="tel" value={to} placeholder="98765 43210" onChange={e=>setTo(e.target.value)}/></label>
     <Btn primary icon={Send} disabled={!c.ready||!to.trim()||!!busy} onClick={sendTest}>{busy==='test'?'Sending…':'Send test'}</Btn></div>
    {test&&<p className={test.status==='failed'?'wa-bad':'wa-good'}>{test.status==='failed'?<><AlertTriangle size={17}/>{test.error?.title}</>:<><CheckCircle2 size={17}/>Meta accepted it. The ticks (delivered, read) show in Failed & logs and in the inbox.</>}</p>}
   </section>
   <section className="iv-box wa-step fr-wide"><h2><Store/>What customers see for each outlet</h2>
    <p className="fin-muted">Every outlet sends from this one number. Messages name the outlet and give its phone, so customers know who to call. Change these in each outlet's Settings → Company Profile.</p>
    <div className="wa-outlets">{c.outlets.map((o:Item)=><div key={o.id} className={o.status&&o.status!=='Active'?'off':''}><b>{o.name||'—'}</b><span>{o.kind==='hq'?'Head Office':'Franchise'}{o.status&&o.status!=='Active'?' · '+o.status:''}</span>
     <span className={o.phone?'':'wa-bad'}>{o.phone?'Phone '+o.phone:'No phone yet'}</span>{o.address&&<small>{o.address}</small>}</div>)}</div>
   </section>
   <section className="iv-box wa-step"><h2><IndianRupee/>Message charges</h2>
    <p className="fin-muted">Meta's price per delivered message, before GST, used to work out Usage & Billing. Check Meta's pricing page now and then and update these.</p>
    {rates&&<div className="wa-rates">{[['marketing','Marketing (offers)'],['utility','Utility (bills, updates)'],['authentication','Authentication (codes)'],['service','Service (replies in 24 hours)'],['gst','GST %']].map(([k,l])=>
     <label key={k} className="wa-field">{l}<span className="wa-money">{k!=='gst'&&<i>₹</i>}<input inputMode="decimal" value={rates[k]} onChange={e=>setRates({...rates,[k]:e.target.value})}/></span></label>)}</div>}
    <div className="wa-actions"><Btn icon={Check} disabled={!!busy} onClick={saveRates}>{busy==='rates'?'Saving…':'Save rates'}</Btn></div>
   </section>
   <section className="iv-box wa-step"><h2><PauseCircle/>Sending</h2>
    <label className="fr-switch"><input type="checkbox" checked={c.sending} disabled={!!busy} onChange={e=>run('sending',()=>wa('config',{method:'POST',body:{sending:e.target.checked}}),e.target.checked?'Sending is on.':'Sending is paused. Messages wait in line until you switch it on.')}/><span>Send messages</span><em>{c.sending?'On':'Paused'}</em></label>
    <p className="fin-muted">Pause stops everything going out (bills, replies, bulk messages) without losing them. Customers' messages still arrive.</p>
    <p className="fin-muted"><KeyRound size={15}/> Secrets are protected with the server's {c.keySource==='WHATSAPP_SECRET_KEY'?'WhatsApp key':c.keySource==='DATABASE_URL'?'database key':'development key (this computer only)'}.</p>
   </section>
  </div>
  <p className="fin-muted wa-foot"><Info size={15}/> Signed in as {w.user?.name||'owner'}. Only Head Office's owner sees this page.</p>
 </>;
}

// ── Failed & logs ──
const LEVELS=['Problems','Everything'];
function Logs({w}:Props){
 const [tab,setTab]=useState('Problems');
 const [d,error,reload]=useLoad<Item>(()=>wa('events'+(tab==='Problems'?'?level=error':'')),[tab]);
 const owner=w.user?.role==='Owner'&&(w as Item).tenant?.kind!=='franchise';
 useEffect(()=>{if(d&&owner&&d.events.some((e:Item)=>!e.seen))wa('events/seen',{method:'POST',body:{}}).then(()=>window.dispatchEvent(new Event('crm:wa-refresh'))).catch(()=>{})},[d]);// eslint-disable-line react-hooks/exhaustive-deps
 const retry=async(id:string)=>{try{await wa('messages/'+id+'/retry',{method:'POST'});reload()}catch(e){alert((e as Error).message)}};
 const icon=(l:string)=>l==='error'?<XCircle/>:l==='warn'?<AlertTriangle/>:<Info/>;
 return <>
  <div className="wa-bar"><Tabs choices={LEVELS} current={tab} change={setTab}/><Btn icon={RefreshCw} onClick={reload}>Refresh</Btn></div>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {!d?<p role="status">Loading…</p>:!d.events.length?<Empty icon={CheckCircle2} title={tab==='Problems'?'No problems':'Nothing yet'} text={tab==='Problems'?'Failed messages, refused updates and Meta warnings show here, and a red count appears on the WhatsApp menu.':'Everything that happens with WhatsApp: connection checks, Meta\'s updates, templates and failures.'}/>
  :<ol className="wa-log">{d.events.map((e:Item)=><li key={e.id} className={e.level+(e.seen?'':' fresh')}>{icon(e.level)}<div><b>{e.title}</b>{e.detail&&<span>{e.detail}</span>}
    <small>{stamp(e.at)} · {e.kind}{e.outletName?' · '+e.outletName:''}</small></div>{e.messageId&&e.kind==='send'&&e.level==='error'&&<Btn icon={RefreshCw} onClick={()=>retry(e.messageId)}>Send again</Btn>}</li>)}</ol>}
 </>;
}
