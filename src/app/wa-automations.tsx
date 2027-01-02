// WhatsApp → Automations: which automatic messages go, with which approved template, and what fills each blank.
// Head Office's owner sets them once for every outlet; each message goes from the outlet where it happened.
import React,{useState} from 'react';
import {ReceiptText,ClipboardCheck,Truck,PackageCheck,Wallet,XCircle,BellRing,RefreshCw,Settings2,AlertTriangle,Info,Check,LayoutTemplate,Clock} from 'lucide-react';
import {type Props} from './pages';
import {Btn,Modal} from './kit';
import {wa,type Item} from './wa-api';
import {useLoad} from './whatsapp';
import {TemplateForm,TemplatePreview,templateReady,type TemplateValue} from './wa-template-form';

const ICONS:Record<string,React.ComponentType<any>>={bill:ReceiptText,orderConfirmed:ClipboardCheck,outForDelivery:Truck,delivered:PackageCheck,paymentReceived:Wallet,orderCancelled:XCircle,paymentReminder:BellRing,reorderReminder:RefreshCw};
const hourName=(h:number)=>`${h%12||12} ${h<12?'am':'pm'}`;

export function WaAutomations({w}:Props){
 void w;
 const [d,error,,setD]=useLoad<Item>(()=>wa('automations'),[]);
 const [edit,setEdit]=useState<Item|null>(null),[busy,setBusy]=useState(''),[note,setNote]=useState('');
 const save=async(body:Item)=>{setBusy(body.key||'reminders');setNote('');try{setD(await wa('automations',{method:'POST',body}))}catch(e){setNote((e as Error).message)}finally{setBusy('')}};
 if(error)return <div className="iv-error" role="alert"><AlertTriangle/>{error}</div>;
 if(!d)return <p role="status">Loading…</p>;
 const can=!!d.canEdit,templates:Item[]=d.templates||[];
 return <div className="wa-autos">
  {!d.connected&&<p className="iv-note"><Info/><span>Connect WhatsApp in <b>WhatsApp → Settings</b> first.</span></p>}
  <div className="wa-auto-rules"><Info size={18}/><span>Automatic messages go only to customers who <b>agreed to WhatsApp messages</b>, from the outlet where the sale or delivery happened. Reminders also skip customers whose <b>automatic reminders are paused</b>.</span></div>
  <div className="wa-auto-settings"><Clock size={18}/><b>Daily reminders</b>
   <label>at<select disabled={!can||busy==='reminders'} value={d.reminders.hour} onChange={e=>save({reminderHour:Number(e.target.value)})}>{Array.from({length:14},(_,i)=>i+7).map(h=><option key={h} value={h}>{hourName(h)}</option>)}</select></label>
   <label>payment pending after<select disabled={!can||busy==='reminders'} value={d.reminders.overdueDays} onChange={e=>save({overdueDays:Number(e.target.value)})}>{[3,7,15,30].map(n=><option key={n} value={n}>{n} days</option>)}</select></label>
  </div>
  {note&&<p className="wa-bad" role="alert"><AlertTriangle size={16}/>{note}</p>}
  <div className="wa-auto-grid">{d.automations.map((a:Item)=>{const Icon=ICONS[a.key]||Settings2,c=a.config||{},t=templates.find(x=>x.id===c.templateId),ready=!!t;
   return <article key={a.key} className={'wa-auto'+(c.on&&ready?' on':'')}>
    <header><span className="wa-auto-icon"><Icon/></span><div><b>{a.title}</b><span>{a.when}</span></div>
     <button type="button" role="switch" aria-checked={!!(c.on&&ready)} aria-label={`${a.title}: ${c.on?'on':'off'}`} className="wa-switch" disabled={!can||busy===a.key||!d.connected}
      onClick={()=>{if(!ready){setEdit(a);return}save({key:a.key,on:!c.on,templateId:c.templateId,input:c.input})}}><i/></button></header>
    {t?<><TemplatePreview t={t} input={c.input||{}} auto={Object.fromEntries(a.fields)}/>
      <footer><span className="wa-muted"><LayoutTemplate size={14}/><code>{t.name}</code> · {a.category==='MARKETING'?'Marketing':'Utility'}</span>{can&&<Btn icon={Settings2} onClick={()=>setEdit(a)}>Change</Btn>}</footer></>
    :<div className="wa-auto-empty">{c.templateId&&<p className="wa-bad"><AlertTriangle size={15}/>Its template is no longer approved.</p>}
      <span className="wa-muted">{a.suggested?`Ready: the approved "${templates.find(x=>x.id===a.suggested.templateId)?.name}" template fits.`:a.starter?`Make the ready-made "${a.starter}" template in Message Templates; once Meta approves it, choose it here.`:'Make a template for this in Message Templates.'}</span>
      {can&&<Btn primary={!!a.suggested} icon={Settings2} disabled={!templates.length} onClick={()=>setEdit(a)}>Set up</Btn>}</div>}
   </article>})}</div>
  {edit&&<AutoEditor a={edit} templates={templates} close={()=>setEdit(null)} saved={v=>{setD(v);setEdit(null)}}/>}
 </div>;
}

function AutoEditor({a,templates,close,saved}:{a:Item;templates:Item[];close:()=>void;saved:(d:Item)=>void}){
 const c=a.config||{};
 const [value,setValue]=useState<TemplateValue>(c.templateId&&templates.some(t=>t.id===c.templateId)?{templateId:c.templateId,input:c.input||{}}:a.suggested||{templateId:'',input:{}});
 const [on,setOn]=useState(c.on||!c.templateId),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const save=async()=>{setBusy(true);setError('');try{saved(await wa('automations',{method:'POST',body:{key:a.key,on,templateId:value.templateId,input:value.input}}))}catch(e){setError((e as Error).message);setBusy(false)}};
 return <Modal wide title={a.title} Icon={ICONS[a.key]||Settings2} light onClose={close} desc={a.when}
  actions={<><label className="iv-check wa-why"><input type="checkbox" checked={on} onChange={e=>setOn(e.target.checked)}/>Send automatically</label><Btn onClick={close} icon={null}>Close</Btn>
   <Btn primary icon={Check} disabled={busy||!templateReady(templates,value)} onClick={save}>{busy?'Saving…':'Save'}</Btn></>}>
  <div className="wa-auto-form"><TemplateForm templates={templates} value={value} change={setValue} auto fields={a.fields} category={a.category}/></div>
  {a.category!=='MARKETING'&&<p className="wa-muted wa-small">Only Utility templates are listed: this message is about the customer's own order or bill.</p>}
  {error&&<p className="wa-bad" role="alert"><AlertTriangle size={16}/>{error}</p>}
 </Modal>;
}
