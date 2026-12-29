// Vehicles with their usual driver, entered once. Dispatch picks a vehicle and fills the driver's name and mobile.
// Each vehicle shows its trips and the expenses booked under its number (e.g. Diesel & fuel → TN 05 AB 1234).
import React,{useState} from 'react';
import {Truck,Plus,Pencil,Trash2,X,Check,AlertTriangle,Phone,Info,Fuel} from 'lucide-react';
import {Btn,Modal,money} from './kit';
import {dateLabel,type Command,type RecordData,type Workspace} from './types';
import './vehicles.css';

export const plate=(v:any)=>String(v||'').toUpperCase().replace(/\s+/g,'');
export const activeVehicles=(w:Workspace)=>((w.drivers||[]) as RecordData[]).filter(d=>d.active!==false).sort((a,b)=>String(a.vehicle).localeCompare(String(b.vehicle)));
const phoneText=(p:string)=>p&&p.length===10?p.slice(0,5)+' '+p.slice(5):p||'';
const monthStart=(today:string)=>today.slice(0,8)+'01';

export function vehicleTrips(w:Workspace,v:RecordData){
 return ((w.orders||[]) as RecordData[]).filter(o=>o.delivery?.dispatchedAt&&(o.delivery.driverId===v.id||plate(o.delivery.vehicle)===plate(v.vehicle)))
  .sort((a,b)=>String(b.delivery.dispatchedAt).localeCompare(String(a.delivery.dispatchedAt)));
}
export function vehicleExpenses(w:Workspace,v:RecordData){
 return ((w.expenses||[]) as RecordData[]).filter(e=>e.status!=='Void'&&!e.stockDocId&&plate(e.subcategory)===plate(v.vehicle))
  .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}

export function VehiclesButton({w,command}:{w:Workspace;command:Command}){
 const [open,setOpen]=useState(false);
 return <>
  <Btn icon={Truck} onClick={()=>setOpen(true)}>Vehicles ({activeVehicles(w).length})</Btn>
  {open&&<Vehicles w={w} command={command} close={()=>setOpen(false)}/>}
 </>;
}

export function Vehicles({w,command,close,startAdding=false}:{w:Workspace;command:Command;close:()=>void;startAdding?:boolean}){
 const list=activeVehicles(w);
 const [editing,setEditing]=useState<RecordData|null>(startAdding||!list.length?({} as RecordData):null);
 const [shown,setShown]=useState(list[0]?.id||'');
 const [ask,setAsk]=useState<RecordData|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const writable=w.permissions.write.includes('deliveries');
 const v=list.find(x=>x.id===shown);
 async function remove(x:RecordData){
  setBusy(true);setError('');
  const r=await command('driver',{id:x.id,active:false});
  setBusy(false);setAsk(null);
  if(r?.failed)setError(r.error);else if(shown===x.id)setShown('');
 }
 const from=monthStart(w.today);
 return <Modal wide title="Vehicles & drivers" Icon={Truck} desc="Enter each vehicle once. Dispatch picks it from a list and fills the driver." onClose={close}
  actions={<>{writable&&!editing&&<Btn icon={Plus} onClick={()=>setEditing({} as RecordData)}>Add vehicle</Btn>}<Btn primary icon={Check} onClick={close}>Done</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {editing&&<VehicleForm command={command} v={editing} onDone={saved=>{setEditing(null);if(saved)setShown(saved.id)}} canCancel={list.length>0}/>}
  {ask&&<div className="iv-box vh-ask"><span>Remove {ask.vehicle} from the list? Past trips keep it.</span>
   <Btn icon={X} onClick={()=>setAsk(null)}>Back</Btn><Btn primary icon={Trash2} disabled={busy} onClick={()=>remove(ask)}>Remove</Btn></div>}
  {list.length>0&&<div className="vh-layout">
   <ul className="vh-list">{list.map(x=>{
    const trips=vehicleTrips(w,x),month=trips.filter(o=>String(o.delivery.dispatchedAt).slice(0,10)>=from).length;
    return <li key={x.id} className={x.id===shown?'on':''}>
     <button type="button" className="vh-pick" onClick={()=>setShown(x.id)}><Truck/><span><b>{x.vehicle}</b><small>{x.name} · {phoneText(x.phone)}</small>
      <small>{month} trip{month===1?'':'s'} this month{trips[0]?' · last '+dateLabel(String(trips[0].delivery.dispatchedAt).slice(0,10)):''}</small></span></button>
     {writable&&<span className="vh-acts"><button type="button" aria-label={'Edit '+x.vehicle} onClick={()=>setEditing(x)}><Pencil size={16}/></button>
      <button type="button" aria-label={'Remove '+x.vehicle} onClick={()=>setAsk(x)}><Trash2 size={16}/></button></span>}
    </li>})}</ul>
   {v?<VehicleHistory w={w} v={v}/>:<p className="vh-empty">Choose a vehicle to see its trips and expenses.</p>}
  </div>}
 </Modal>;
}

function VehicleForm({command,v,onDone,canCancel}:{command:Command;v:RecordData;onDone:(saved?:RecordData)=>void;canCancel:boolean}){
 const [f,set]=useState({vehicle:v.vehicle||'',name:v.name||'',phone:v.phone||'',label:v.label||''});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const digits=f.phone.replace(/\D/g,'').replace(/^(91|0)(?=\d{10}$)/,'');
 const problem=!f.vehicle.trim()?'Enter the vehicle number':!f.name.trim()?'Enter the driver name':digits.length!==10?'Enter the driver mobile (10 digits)':'';
 async function save(){
  setBusy(true);setError('');
  const r=await command('driver',{id:v.id,...f,phone:digits});
  setBusy(false);
  if(r?.failed){setError(r.error);return}
  onDone(r);
 }
 return <div className="iv-box vh-form">
  <h3>{v.id?'Edit '+v.vehicle:'Add vehicle'}</h3>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="vh-grid">
   <label>Vehicle number *<input autoFocus value={f.vehicle} maxLength={20} placeholder="e.g. TN 05 AB 1234" onChange={e=>set({...f,vehicle:e.target.value.toUpperCase()})}/></label>
   <label>Driver name *<input value={f.name} maxLength={80} onChange={e=>set({...f,name:e.target.value})}/></label>
   <label>Driver mobile *<input inputMode="tel" value={f.phone} maxLength={16} placeholder="10 digits" onChange={e=>set({...f,phone:e.target.value})}/></label>
   <label>Short name<input value={f.label} maxLength={40} placeholder="Optional, e.g. Tata Ace" onChange={e=>set({...f,label:e.target.value})}/></label>
  </div>
  <div className="vh-form-foot">{canCancel&&<Btn icon={X} onClick={()=>onDone()}>Cancel</Btn>}
   <Btn primary icon={Check} disabled={!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':v.id?'Save vehicle':'Add vehicle'}</Btn></div>
 </div>;
}

function VehicleHistory({w,v}:{w:Workspace;v:RecordData}){
 const trips=vehicleTrips(w,v),spent=vehicleExpenses(w,v);
 const from=monthStart(w.today);
 const monthTrips=trips.filter(o=>String(o.delivery.dispatchedAt).slice(0,10)>=from);
 const monthSpent=spent.filter(e=>e.date>=from).reduce((n,e)=>n+e.amount,0);
 const people=new Map<string,string>(((w.customers||[]) as RecordData[]).map(c=>[c.id,c.name]));
 const canSeeExpenses=w.permissions.view.includes('expenses');
 return <section className="vh-history">
  <div className="vh-head"><div><h3>{v.vehicle}{v.label?<small> · {v.label}</small>:null}</h3>
   <a href={'tel:'+v.phone}><Phone size={15}/>{v.name} · {phoneText(v.phone)}</a></div>
   <div className="vh-figures"><span>Trips this month<b>{monthTrips.length}</b></span>
    {canSeeExpenses&&<span>Spent this month<b>{money(monthSpent)}</b></span>}
    <span>All trips<b>{trips.length}</b></span></div></div>
  <h4><Truck size={16}/>Trips</h4>
  {trips.length?<div className="vh-rows">{trips.slice(0,30).map(o=><div key={o.id}>
   <span>{new Date(o.delivery.dispatchedAt).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'})}</span>
   <span><b>{o.number}</b> {people.get(o.customerId)||''}</span><span>{o.delivery.driver||''}</span>
   <span className={o.delivery.status==='Delivered'?'vh-ok':'vh-wait'}>{o.delivery.status==='Delivered'?'Delivered':'On the way'}</span>
  </div>)}</div>:<p className="vh-empty">No trips yet. Pick this vehicle when you dispatch an order.</p>}
  {canSeeExpenses&&<><h4><Fuel size={16}/>Expenses</h4>
   {spent.length?<div className="vh-rows">{spent.slice(0,30).map(e=><div key={e.id}>
    <span>{dateLabel(e.date)}</span><span><b>{e.category}</b>{e.notes?' · '+e.notes:''}</span><span>{e.method||'Cash'}</span><span className="vh-amt">{money(e.amount)}</span>
   </div>)}</div>:<div className="iv-note"><Info/><span>Book fuel or repairs with the sub-category <b>{v.vehicle}</b> (Finance → Expenses) to see them here.</span></div>}</>}
 </section>;
}
