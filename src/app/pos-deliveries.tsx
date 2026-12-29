// POS → Deliveries. An order to deliver moves To dispatch → Dispatched (date, time, vehicle) → Delivered.
// Counter sales (handed over at the till) never appear here. Stock Head Office sends a franchise shows up already Dispatched,
// with the store it left, the franchise it goes to and the courier and LR, so it can be followed and marked Delivered like any order.
import React,{useState} from 'react';
import {Truck,PackageCheck,Clock,Phone,MessageCircle,Search,Check,X,MapPin,Wallet,AlertTriangle,CalendarClock,HandCoins,Store,ArrowRight,Building2} from 'lucide-react';
import {Btn,Modal,Tabs,Hero,Empty,money,tag,usePersist} from './kit';
import {waNumber} from './customer-model';
import {dateLabel,type Command,type RecordData,type Workspace} from './types';
import './checkout.css';
import {VehiclesButton,Vehicles,activeVehicles} from './vehicles';
import {PAY_STATES,PAY_METHODS,payState,payMatch,invoiceMethods} from './pay-filter';

const STAGES=['To dispatch','Dispatched','Delivered'];
export function stageOf(o:RecordData){
 if(o.delivery?.status==='Delivered'||['Delivered','Closed (partial cancellation)'].includes(o.status)&&o.delivery)return 'Delivered';
 if(o.delivery?.status==='Dispatched'||['Dispatched','Partially dispatched','Partially delivered'].includes(o.status))return 'Dispatched';
 if(o.status==='Confirmed')return 'To dispatch';
 return '';
}
// India time for the date-and-time fields: YYYY-MM-DDTHH:mm.
const nowIST=()=>new Date(Date.now()+330*60_000).toISOString().slice(0,16);
const when=(iso?:string)=>iso?new Date(iso).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'}):'';

export function PosDeliveries({w,command,form}:{w:Workspace;command:Command;form:(f:any)=>void}){
 const [f,set]=usePersist('pos-deliveries-'+w.user.id,{tab:'To dispatch',q:'',pay:'',method:'',kind:''});
 const [open,setOpen]=useState<{type:'dispatch'|'deliver';order:RecordData}|null>(null);
 const writable=w.permissions.write.includes('deliveries');
 const people=new Map<string,RecordData>(w.customers.map((c:RecordData)=>[c.id,c]));
 const items=(w.order_items||[]) as RecordData[];
 const bills=new Map<string,RecordData>((w.invoices||[]).map((i:RecordData)=>[i.orderId,i])),paidBy=invoiceMethods(w);
 const places=new Map<string,string>((w.warehouses||[]).map((x:RecordData)=>[x.id,x.name]));
 const rows=(w.orders as RecordData[]).filter(o=>o.delivery?.status!=='Handed over'&&stageOf(o)).map((o):RecordData=>{
  const c:RecordData=people.get(o.customerId)||({} as RecordData);
  const lines=items.filter(i=>i.orderId===o.id);
  const bill=bills.get(o.id);
  const franchise=!!(o.franchiseId||o.delivery?.franchiseId);
  return {...o,stage:stageOf(o),franchise,customer:franchise&&o.delivery?.to||c.name||'Customer',from:o.delivery?.from||places.get(lines[0]?.warehouseId)||'',phone:c.phone||'',where:o.delivery?.address||o.address||c.address||'',day:o.delivery?.date||o.deliveryDate,
   what:lines.map(i=>`${i.qty-(i.cancelled||0)} × ${i.productName}`).join(', '),balance:bill?bill.balance||0:null,
   pay:bill?payState(bill.paid||0,bill.balance||0):'Not paid',methods:bill?paidBy.get(bill.id)||[]:[]};
 }).sort((a,b)=>a.stage==='Delivered'?String(b.delivery?.deliveredAt||'').localeCompare(String(a.delivery?.deliveredAt||'')):String(a.day||'').localeCompare(String(b.day||''))||a.number.localeCompare(b.number));
 const q=f.q.trim().toLowerCase();
 const paying=rows.filter(r=>payMatch(r.pay,r.methods,f)&&(!f.kind||(f.kind==='franchises')===r.franchise));
 const shown=paying.filter(r=>r.stage===f.tab&&(!q||[r.customer,r.phone,r.number,r.where,r.from,r.delivery?.vehicle,r.delivery?.driver,r.delivery?.driverPhone,
  r.delivery?.courier,r.delivery?.tracking,r.delivery?.stockRequest].join(' ').toLowerCase().includes(q))).slice(0,80);
 const franchises=rows.some(r=>r.franchise);
 const late=rows.filter(r=>r.stage==='To dispatch'&&r.day&&r.day<w.today).length;
 const today=rows.filter(r=>r.stage==='Delivered'&&r.delivery?.deliveredAt&&new Date(r.delivery.deliveredAt).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})===w.today).length;
 const due=rows.filter(r=>r.stage!=='Delivered').reduce((n,r)=>n+(r.balance||0),0);
 const count=(s:string)=>paying.filter(r=>r.stage===s).length,total=(s:string)=>rows.filter(r=>r.stage===s).length;
 const tabs=STAGES.map(s=>`${s} (${count(s)})`);
 return <div className="iv pu cu dl">
  <Hero stats={[
   ['To dispatch',total('To dispatch'),PackageCheck,late?`${late} late`:'Ready to send'],
   ['On the way',total('Dispatched'),Truck,'Dispatched, not yet delivered'],
   ['Delivered today',today,Check,total('Delivered')+' delivered in all'],
   ...(w.permissions.view.includes('payments')?[['To collect on these',money(due),Wallet,'Bills not yet delivered']]:[])]}/>
  <div className="dl-bar">
   <label className="co-search"><Search size={18}/><input value={f.q} onChange={e=>set({...f,q:e.target.value})} placeholder={franchises?'Search customer, franchise, order, SR, courier, LR or vehicle':'Search customer, order, address, vehicle or driver'} aria-label="Search deliveries"/></label>
   {franchises&&<label className="dl-select"><Building2 size={17}/><select aria-label="Deliveries to" value={f.kind||''} onChange={e=>set({...f,kind:e.target.value})}>
    <option value="">All deliveries</option><option value="customers">To customers</option><option value="franchises">Stock to franchises</option></select></label>}
   <label className="dl-select"><Wallet size={17}/><select aria-label="Payment" value={f.pay||''} onChange={e=>set({...f,pay:e.target.value})}>
    <option value="">Paid or not</option>{PAY_STATES.map(x=><option key={x}>{x}</option>)}</select></label>
   <label className="dl-select"><HandCoins size={17}/><select aria-label="Paid by" value={f.method||''} onChange={e=>set({...f,method:e.target.value})}>
    <option value="">Any method</option>{PAY_METHODS.map(x=><option key={x} value={x}>Paid by {x}</option>)}</select></label>
   <Tabs choices={tabs} current={tabs.find(t=>t.startsWith(f.tab+' ('))} change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
   <VehiclesButton w={w} command={command}/>
  </div>
  {shown.length?<ul className="dl-list">{shown.map(r=><li key={r.id}>
   <div className="dl-who"><b>{r.customer}</b><small>{r.franchise&&r.delivery?.stockRequest?r.delivery.stockRequest+' · ':''}{r.number} · {dateLabel(r.date)}</small>
    {r.franchise&&<span className="dl-kind"><Building2 size={14}/>Stock to franchise</span>}
    {r.phone&&<span className="dl-contact"><a href={'tel:'+r.phone} aria-label={'Call '+r.customer}><Phone size={16}/></a><a href={'https://wa.me/'+waNumber(r.phone)} target="_blank" rel="noreferrer" aria-label={'WhatsApp '+r.customer}><MessageCircle size={16}/></a>{r.phone}</span>}</div>
   <div className="dl-where">{r.from&&<span className="dl-route"><Store size={16}/>{r.from}<ArrowRight size={14} aria-label="to"/>{r.franchise?r.customer:'Customer'}</span>}<span><MapPin size={16}/>{r.where||'No address'}</span>
    <small><CalendarClock size={14}/>Deliver {r.day===w.today?'today':dateLabel(r.day)}{r.stage==='To dispatch'&&r.day<w.today&&<> {tag('Late')}</>}</small></div>
   <div className="dl-what"><span>{r.what}</span><small>{money(r.amount)}{r.balance!=null&&<> · {r.balance>0?<em>{money(r.balance)} to collect</em>:'Paid'}</>}</small></div>
   <ol className="dl-steps">
    <li className="done"><Check/><span>Placed<small>{when(r.createdAt)||dateLabel(r.date)}</small></span></li>
    <li className={r.stage!=='To dispatch'?'done':''}><Truck/><span>Dispatched<small>{r.delivery?.dispatchedAt?[when(r.delivery.dispatchedAt),r.delivery.courier,r.delivery.tracking&&'LR '+r.delivery.tracking.replace(/^LR\s*/i,''),r.delivery.vehicle,r.delivery.driver,r.delivery.driverPhone].filter(Boolean).join(' · '):'—'}</small></span></li>
    <li className={r.stage==='Delivered'?'done':''}><PackageCheck/><span>Delivered<small>{r.delivery?.deliveredAt?when(r.delivery.deliveredAt):'—'}</small></span></li>
   </ol>
   <div className="dl-act">
    {writable&&r.stage==='To dispatch'&&<Btn primary icon={Truck} onClick={()=>setOpen({type:'dispatch',order:r})}>Dispatch</Btn>}
    {writable&&r.stage==='Dispatched'&&r.delivery?.status==='Dispatched'&&<Btn primary icon={Check} onClick={()=>setOpen({type:'deliver',order:r})}>Delivered</Btn>}
    {r.stage==='Delivered'&&tag('Delivered')}
   </div>
  </li>)}</ul>
  :<Empty icon={Truck} title={f.q||f.kind?'No matching deliveries':f.tab==='To dispatch'?'Nothing waiting to dispatch':f.tab==='Dispatched'?'Nothing on the way':'No deliveries yet'}
    text={f.tab==='To dispatch'?'Orders billed with “Deliver to customer” appear here.':''}/>}
  {open?.type==='dispatch'&&<DispatchForm w={w} command={command} order={open.order} onClose={()=>setOpen(null)}/>}
  {open?.type==='deliver'&&<DeliverForm w={w} command={command} form={form} order={open.order} onClose={()=>setOpen(null)}/>}
 </div>;
}

function DispatchForm({w,command,order:o,onClose}:{w:Workspace;command:Command;order:RecordData;onClose:()=>void}){
 const vehicles=activeVehicles(w);
 const first=vehicles.length===1?vehicles[0]:null;
 const [at,setAt]=useState(nowIST()),[pick,setPick]=useState(first?.id||'');
 const [vehicle,setVehicle]=useState(first?.vehicle||''),[driver,setDriver]=useState(first?.name||''),[phone,setPhone]=useState(first?.phone||'');
 const [adding,setAdding]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const key=React.useRef(crypto.randomUUID());
 const digits=phone.replace(/\D/g,'').replace(/^(91|0)(?=\d{10}$)/,'');
 const problem=!vehicle.trim()?'Choose or type the vehicle number':!driver.trim()?'Enter the driver name':digits.length!==10?'Enter the driver mobile (10 digits)':'';
 function choose(v:RecordData){setPick(v.id);setVehicle(v.vehicle);setDriver(v.name);setPhone(v.phone);setError('')}
 async function save(){
  if(problem||busy)return;
  setBusy(true);setError('');
  const chosen=vehicles.find(v=>v.id===pick);
  const res=await command('dispatchOrder',{id:o.id,at,vehicle:vehicle.trim(),driver:driver.trim(),driverPhone:digits,driverId:chosen&&chosen.vehicle===vehicle.trim()?chosen.id:undefined},key.current);
  setBusy(false);
  if(res?.failed){setError(res.error);return}
  onClose();
 }
 return <Modal title="Dispatch order" Icon={Truck} desc={`${o.number} · ${o.customer}`} onClose={onClose}
  actions={<><Btn icon={X} onClick={onClose}>Cancel</Btn><Btn primary icon={Truck} disabled={!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':'Dispatch'}</Btn></>}>
  <div className="co co-narrow">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/><span>{error}</span></div>}
   <p className="dl-summary"><MapPin size={16}/>{o.where||'No address'}<br/><span>{o.what}</span></p>
   <div className="co-grid">
    <div className="dl-vehicle-pick" role="group" aria-label="Vehicle">
     {vehicles.map(v=><button type="button" key={v.id} aria-pressed={pick===v.id} onClick={()=>choose(v)}><b>{v.vehicle}</b><small>{v.name} · {v.phone}</small></button>)}
     {w.permissions.write.includes('deliveries')&&<button type="button" className="vh-add" onClick={()=>setAdding(true)}>+ {vehicles.length?'Add vehicle':'Add your vehicles'}</button>}
    </div>
    <label>Vehicle number *<input value={vehicle} maxLength={20} onChange={e=>{setVehicle(e.target.value.toUpperCase());setPick('')}} placeholder="e.g. TN 05 AB 1234"/></label>
    <label>Dispatch date and time<input type="datetime-local" value={at} max={nowIST()} onChange={e=>setAt(e.target.value)}/></label>
    <label>Driver name *<input value={driver} maxLength={80} onChange={e=>setDriver(e.target.value)}/></label>
    <label>Driver mobile *<input inputMode="tel" value={phone} maxLength={16} onChange={e=>setPhone(e.target.value)} placeholder="10 digits"/></label>
   </div>
  </div>
  {adding&&<Vehicles w={w} command={command} startAdding close={()=>setAdding(false)}/>}
 </Modal>;
}

function DeliverForm({w,command,form,order:o,onClose}:{w:Workspace;command:Command;form:(f:any)=>void;order:RecordData;onClose:()=>void}){
 const [at,setAt]=useState(nowIST()),[note,setNote]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const key=React.useRef(crypto.randomUUID());
 const bill=(w.invoices||[]).find((i:RecordData)=>i.orderId===o.id);
 async function save(){
  if(busy)return;
  setBusy(true);setError('');
  const res=await command('deliverOrder',{id:o.id,at,note:note.trim()},key.current);
  setBusy(false);
  if(res?.failed){setError(res.error);return}
  onClose();
 }
 return <Modal title="Mark delivered" Icon={PackageCheck} desc={`${o.number} · ${o.customer}`} onClose={onClose}
  actions={<><Btn icon={X} onClick={onClose}>Cancel</Btn><Btn primary icon={Check} disabled={busy} onClick={save}>{busy?'Saving…':'Delivered'}</Btn></>}>
  <div className="co co-narrow">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/><span>{error}</span></div>}
   <p className="dl-summary"><Truck size={16}/>Dispatched {[when(o.delivery?.dispatchedAt),o.delivery?.courier,o.delivery?.tracking,o.delivery?.vehicle,o.delivery?.driver].filter(Boolean).join(' · ')}{o.from&&<><br/>{o.from} → {o.franchise?o.customer:o.where}</>}<br/><span>{o.what}</span></p>
   <div className="co-grid">
    <label>Delivered at<input type="datetime-local" value={at} max={nowIST()} onChange={e=>setAt(e.target.value)}/></label>
    <label>Note<input value={note} maxLength={200} onChange={e=>setNote(e.target.value)} placeholder="Optional, e.g. received by the owner"/></label>
   </div>
   {bill?.balance>0&&<div className="iv-note"><Clock/><span>{money(bill.balance)} of this bill is still to collect.
    {w.permissions.write.includes('payments')&&<> <button type="button" className="co-link" onClick={()=>{onClose();form({type:'payment',customerId:o.customerId,invoiceId:bill.id})}}>Record payment</button></>}</span></div>}
  </div>
 </Modal>;
}
