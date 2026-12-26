// Add or edit a customer. Only name and mobile are required; the rest sits
// under "More details". Used by the Customers pages and by the POS.
import React,{useRef,useState} from 'react';
import {UserPlus,UserCog,Check,X,AlertTriangle,Info} from 'lucide-react';
import {Btn,Modal,money} from './kit';
import {CATEGORIES} from './customer-model';
import type {Command,RecordData,Workspace} from './types';
import './customers.css';

const digits=(s:string)=>String(s||'').replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'');
const rupeeInput=(paise:any)=>paise==null?'':String(paise/100);
const toPaise=(v:string)=>v.trim()===''?null:Math.round(Number(v)*100);

export function CustomerForm({w,command,record,onSaved,onClose}:{w:Workspace;command:Command;record?:RecordData|null;onSaved?:(c:RecordData)=>void;onClose:()=>void}){
 const r=record||null;
 const [f,setF]=useState<Record<string,any>>(()=>({name:r?.name||'',phone:r?.phone||'',category:r?.category||'',area:r?.area||'',person:r?.person||'',address:r?.address||'',gst:r?.gst||'',
  creditLimit:rupeeInput(r?.creditLimit),terms:r?.terms==null?'':String(r.terms),interval:r?.interval==null?'':String(r.interval),consent:!!r?.consent,paused:r?r.paused!==false&&!!r.paused:false,notes:r?.notes||''}));
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const key=useRef(crypto.randomUUID());
 const set=(k:string,v:any)=>{setF(x=>({...x,[k]:v}));setError('')};
 const areas=[...new Set<string>(w.customers.map((c:RecordData)=>String(c.area||'').trim()).filter(Boolean))].sort();
 const phone=digits(f.phone);
 const twin=phone.length>=10?w.customers.find((c:RecordData)=>c.id!==r?.id&&c.phone===phone):null;
 const ready=f.name.trim()&&phone.length>=10&&phone.length<=15&&!twin;
 const detailsUsed=!!(f.person||f.address||f.gst||f.creditLimit||f.terms||f.interval||f.consent||f.notes);
 async function save(e:React.FormEvent){
  e.preventDefault();
  if(!ready||busy)return;
  const creditLimit=toPaise(f.creditLimit);
  if(creditLimit!=null&&(!Number.isFinite(creditLimit)||creditLimit<0)){setError('Credit limit must be a positive amount, or left empty for no limit');return}
  setBusy(true);
  const res=await command('customer',{id:r?.id,version:r?.version,name:f.name.trim(),phone,category:f.category,area:f.area.trim(),person:f.person.trim(),address:f.address.trim(),gst:f.gst.trim(),
   creditLimit,terms:f.terms===''?null:Number(f.terms),interval:f.interval===''?null:Number(f.interval),scheduleMode:r?.scheduleMode||'Manual',consent:f.consent,paused:f.paused,notes:f.notes},key.current);
  setBusy(false);
  if(res?.failed){setError(res.error);return}
  // Close first, so a caller that opens the saved customer is not closed again.
  onClose();onSaved?.(res);
 }
 return <Modal title={r?'Edit customer':'Add customer'} Icon={r?UserCog:UserPlus} desc={r?<span>{r.code||''}{r.code?' · ':''}Changes apply to new orders and bills</span>:'Name and mobile number are enough to start selling'} onClose={onClose}
  actions={<><Btn icon={X} onClick={onClose}>Cancel</Btn><Btn primary icon={Check} type="submit" form="customer-form" disabled={!ready||busy}>{busy?'Saving…':r?'Save changes':'Add customer'}</Btn></>}>
  <form id="customer-form" className="cu-form" onSubmit={save}>
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   <div className="cu-form-grid">
    <label>Customer / shop name *<input autoFocus value={f.name} maxLength={120} onChange={e=>set('name',e.target.value)} placeholder="e.g. Murugan Stores"/></label>
    <label>Mobile number *<input value={f.phone} inputMode="tel" maxLength={20} onChange={e=>set('phone',e.target.value)} placeholder="10-digit mobile"/>
     {twin&&<small className="cu-warn">Already saved as {twin.name}{twin.code?' ('+twin.code+')':''}</small>}</label>
    <label>Category<select value={f.category} onChange={e=>set('category',e.target.value)}><option value="">Choose category</option>{CATEGORIES.map(c=><option key={c}>{c}</option>)}{f.category&&!CATEGORIES.includes(f.category)&&<option>{f.category}</option>}</select></label>
    <label>Area<input value={f.area} list="cu-areas" maxLength={100} onChange={e=>set('area',e.target.value)} placeholder="e.g. Madhavaram"/><datalist id="cu-areas">{areas.map(a=><option key={a} value={a}/>)}</datalist></label>
   </div>
   {r?.legacy&&<div className="iv-note"><Info/>Earlier records: {r.legacy.totalOrders||0} orders worth {money(Math.round(Number(r.legacy.orderAmount||0)*100))} before this CRM. They stay on the profile.</div>}
   <details className="iv-box cu-more" open={detailsUsed}>
    <summary><b>More details</b><span>Contact person, address, GST, credit, reorder, WhatsApp, notes</span></summary>
    <div className="cu-form-grid">
     <label>Contact person<input value={f.person} maxLength={120} onChange={e=>set('person',e.target.value)}/></label>
     <label>GST number<input value={f.gst} maxLength={30} onChange={e=>set('gst',e.target.value.toUpperCase())}/></label>
     <label className="wide">Address<input value={f.address} maxLength={300} onChange={e=>set('address',e.target.value)}/></label>
     <label>Credit limit (₹)<input type="number" min="0" step="1" value={f.creditLimit} onChange={e=>set('creditLimit',e.target.value)} placeholder="Empty = no limit"/></label>
     <label>Pays within (days)<input type="number" min="0" max="365" value={f.terms} onChange={e=>set('terms',e.target.value)} placeholder="Empty = same day"/></label>
     <label>Usually orders every (days)<input type="number" min="1" max="365" value={f.interval} onChange={e=>set('interval',e.target.value)} placeholder="For reorder reminders"/></label>
     <div className="cu-checks">
      <label className="iv-check"><input type="checkbox" checked={f.consent} onChange={e=>set('consent',e.target.checked)}/>Agreed to WhatsApp messages</label>
      <label className="iv-check"><input type="checkbox" checked={f.paused} onChange={e=>set('paused',e.target.checked)}/>Pause automatic reminders</label>
     </div>
     <label className="wide">Notes<textarea rows={2} maxLength={2000} value={f.notes} onChange={e=>set('notes',e.target.value)}/></label>
    </div>
   </details>
  </form>
 </Modal>;
}
