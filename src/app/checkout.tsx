// POS checkout: customer, items, delivery, extras and payment in one popup.
// Saving makes the bill and records the money in one step: paid in full, paid in part
// (the rest goes on the customer's account) or all on credit.
import React,{useMemo,useRef,useState} from 'react';
import {ShoppingCart,Store,Search,Plus,Truck,ShoppingBag,Banknote,Smartphone,Landmark,NotebookPen,Check,AlertTriangle,
 MessageCircle,ReceiptText,Pencil,Info} from 'lucide-react';
import {Btn,Modal,money} from './kit';
import {Thumb,PackTag,displayUnit} from './catalogue';
import {waNumber} from './customer-model';
import {PrintBill} from './print-bill';
import {WaBill} from './wa-bill';
import {dateLabel,type Command,type RecordData,type Workspace} from './types';
import './checkout.css';

export type CheckoutLine={v:RecordData;qty:number;rate:number};
const METHODS=[['Cash',Banknote],['UPI',Smartphone],['Bank',Landmark],['Credit',NotebookPen]] as const;
const toPaise=(v:string)=>{const n=Number(String(v).replace(/,/g,''));return v.trim()===''||!Number.isFinite(n)||n<0?null:Math.round(n*100)};
const rupeeText=(paise:number)=>String(Math.round(paise)/100);
const initials=(s:string)=>String(s||'?').split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();

export function Checkout({w,command,form,lines,customerId,setCustomer,warehouse,replacesDraft='',onSaved,onClose}:{w:Workspace;command:Command;form:(f:any)=>void;
 lines:CheckoutLine[];customerId:string;setCustomer:(id:string)=>void;warehouse:string;replacesDraft?:string;onSaved:(order:RecordData)=>void;onClose:()=>void}){
 const customers:RecordData[]=w.customers.filter((c:RecordData)=>c.active!==false);
 const c=customers.find(x=>x.id===customerId);
 const [picking,setPicking]=useState(!c),[search,setSearch]=useState('');
 const [deliver,setDeliver]=useState(false);
 const [address,setAddress]=useState(c?.address||''),[deliveryDate,setDeliveryDate]=useState(w.today),[saveAddress,setSaveAddress]=useState(true);
 const [extra,setExtra]=useState({discount:'',discountType:'₹',charges:'',tax:'',notes:''});
 const [method,setMethod]=useState('Cash'),[paidText,setPaidText]=useState<string|null>(null),[reference,setReference]=useState('');
 const [reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const [done,setDone]=useState<{order:RecordData;lines:CheckoutLine[];customer:RecordData}|null>(null);
 const key=useRef(crypto.randomUUID());
 const owner=w.user?.role==='Owner';

 const subtotal=lines.reduce((n,l)=>n+l.qty*l.rate,0);
 const discountValue=toPaise(extra.discount)||0;
 const discount=Math.min(subtotal,extra.discountType==='%'?Math.round(subtotal*Math.min(discountValue,10000)/10000):discountValue);
 const charges=toPaise(extra.charges)||0,tax=toPaise(extra.tax)||0;
 const total=subtotal-discount+charges+tax;
 const dues=c?w.invoices.reduce((n:number,i:RecordData)=>n+(i.customerId===c.id?i.balance||0:0),0):0;
 const paid=method==='Credit'?0:paidText==null?total:(toPaise(paidText)??-1);
 const onCredit=Math.max(0,total-paid);
 const toOldDues=Math.max(0,paid-total);
 const owesAfter=dues+total-paid;
 const overLimit=!!c&&c.creditLimit!=null&&onCredit>0&&dues+onCredit>c.creditLimit;
 const minimum=overLimit?dues+onCredit-c!.creditLimit:0;
 const location=w.warehouses.find((l:RecordData)=>l.id===warehouse);

 // Stock is checked only where it is tracked (posted) at this location.
 const short=useMemo(()=>{
  const need=new Map<string,{n:number;name:string}>();
  for(const l of lines){const id=l.v.stockId||l.v.id;const x=need.get(id)||{n:0,name:l.v.family};x.n+=l.qty*(l.v.conversion||1);need.set(id,x)}
  return [...need.entries()].flatMap(([id,x])=>{
   const at=w.stock.find((s:RecordData)=>s.id===id)?.locations?.find((s:RecordData)=>s.id===warehouse);
   return at?.tracked&&(at.available||0)<x.n?[`${x.name}: ${Math.max(0,at.available||0)} in stock, this bill needs ${x.n}`]:[];
  });
 },[lines,w.stock,warehouse]);

 const matches=customers.filter(x=>[x.name,x.phone,x.code,x.area].join(' ').toLowerCase().includes(search.trim().toLowerCase())).slice(0,8);
 function pick(id:string){
  const next=customers.find(x=>x.id===id);
  setCustomer(id);setPicking(false);setSearch('');setError('');setAddress(next?.address||'');setReason('');
 }
 const problems=[
  !c&&'Choose the customer',
  !lines.length&&'The cart is empty',
  deliver&&!address.trim()&&'Enter the delivery address',
  deliver&&deliveryDate<w.today&&'Delivery date cannot be in the past',
  method!=='Credit'&&!(paid>0)&&'Enter the amount paid, or choose Credit',
  paid>total+dues&&`Amount paid is more than the bill${dues?' and old dues':''} (${money(total+dues)})`,
  extra.discountType==='%'&&discountValue>10000&&'Discount cannot be more than 100%',
  discountValue>0&&extra.discountType==='₹'&&discountValue>subtotal&&'Discount cannot be more than the bill',
  short.length&&'Not enough stock',
  overLimit&&!(owner&&reason.trim())&&`Above the credit limit. Collect at least ${money(minimum)} now`,
 ].filter(Boolean) as string[];

 async function save(){
  if(problems.length||busy||!c)return;
  setBusy(true);setError('');
  const res=await command('checkout',{customerId:c.id,warehouseId:warehouse,items:lines.map(l=>({productId:l.v.id,qty:l.qty,rate:l.rate})),
   method,paid,reference:method==='UPI'||method==='Bank'?reference.trim():'',deliver,address:deliver?address.trim():'',deliveryDate,
   saveAddress:deliver&&saveAddress&&address.trim()!==(c.address||''),discount,charges,tax,notes:extra.notes.trim(),overrideReason:overLimit?reason.trim():'',replacesDraft:replacesDraft||undefined},key.current);
  setBusy(false);
  if(res?.failed){setError(res.error||'The bill was not saved. Try again.');return}
  key.current=crypto.randomUUID();
  setDone({order:res,lines,customer:c});
  onSaved(res);
 }

 if(done)return <Success w={w} done={done} onClose={onClose}/>;

 const methodNote=method==='Credit'?<>{money(total)} goes on credit. {c?.name||'The customer'} will owe <b>{money(owesAfter)}</b>{c?.terms?` · due ${dateLabel(addDays(w.today,c.terms))}`:''}.</>
  :paid<0?'Enter the amount paid'
  :onCredit>0?<>{money(onCredit)} goes on credit. {c?.name||'The customer'} will owe <b>{money(owesAfter)}</b>.</>
  :toOldDues>0?<>{money(toOldDues)} pays old dues. {c?.name||'The customer'} will owe <b>{money(Math.max(0,owesAfter))}</b>.</>
  :<>Paid in full{dues>0?<>. Old dues of {money(dues)} stay on the account.</>:'.'}</>;

 return <Modal title="Checkout" Icon={ShoppingCart} desc="Customer, delivery and payment. Saving makes the bill." onClose={onClose}
  actions={<><Btn icon={Pencil} onClick={onClose}>Edit cart</Btn>
   <Btn primary icon={Check} disabled={!!problems.length||busy} onClick={save} title={problems[0]||''}>{busy?'Saving…':'Save bill · '+money(total)}</Btn></>}>
  <div className="co">
   <div className="co-main">
    <section className="co-box">
     <h3>Customer</h3>
     {c&&!picking?<div className="co-customer">
      <span className="co-avatar">{initials(c.name)}</span>
      <div><b>{c.name}</b><small>{[c.code,c.phone,c.area].filter(Boolean).join(' · ')}</small></div>
      <span className={'co-dues'+(dues>0?' owes':'')}>{dues>0?<>Owes<b>{money(dues)}</b></>:<>No dues</>}{c.creditLimit!=null&&<small>Limit {money(c.creditLimit)}</small>}</span>
      <Btn icon={Search} onClick={()=>setPicking(true)}>Change</Btn>
     </div>:<div className="co-pick">
      <label className="co-search"><Search size={18}/><input autoFocus value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name, mobile or code"
       onKeyDown={e=>{if(e.key==='Enter'&&matches[0]){e.preventDefault();pick(matches[0].id)}}} aria-label="Search customer"/></label>
      <div className="co-choices">
       {w.permissions.write.includes('customers')&&<button type="button" onClick={()=>form({type:'customer',onSaved:(x:RecordData)=>pick(x.id)})}><Plus size={18}/><span><b>New customer</b><small>Add name and mobile</small></span></button>}
       {matches.map(x=><button type="button" key={x.id} onClick={()=>pick(x.id)}><Store size={18}/><span><b>{x.name}</b><small>{[x.code,x.phone,x.area].filter(Boolean).join(' · ')}</small></span></button>)}
       {!matches.length&&<p>No customer matches “{search}”.</p>}
      </div>
      {c&&<button type="button" className="co-link" onClick={()=>setPicking(false)}>Keep {c.name}</button>}
     </div>}
    </section>

    <section className="co-box">
     <h3>Items <small>{lines.length} {lines.length===1?'item':'items'}</small></h3>
     <div className="co-items">{lines.map(l=><div key={l.v.id}><Thumb product={l.v}/><span><b>{l.v.family}</b><small><PackTag product={l.v} inline/></small></span>
      <span className="co-qty">{l.qty} × {money(l.rate)}</span><b>{money(l.qty*l.rate)}</b></div>)}</div>
     {short.length>0&&<div className="iv-error" role="alert"><AlertTriangle/><span>Not enough stock at {location?.name||'this location'}: {short.join('; ')}. Add stock in Inventory or lower the quantity.</span></div>}
     {warehouse==='pending'&&<div className="iv-note"><Info/>No stock location yet. This sale sets up a “Main store” location; rename it in Branch Management.</div>}
    </section>

    <section className="co-box">
     <h3>Delivery</h3>
     <div className="co-seg" role="radiogroup" aria-label="Delivery">
      <button type="button" role="radio" aria-checked={!deliver} onClick={()=>setDeliver(false)}><ShoppingBag/><span><b>Customer takes it now</b><small>Handed over at the counter</small></span></button>
      <button type="button" role="radio" aria-checked={deliver} onClick={()=>setDeliver(true)}><Truck/><span><b>Deliver to customer</b><small>Goes to Deliveries to dispatch</small></span></button>
     </div>
     {deliver&&<div className="co-grid">
      <label className="wide">Delivery address *<input value={address} maxLength={300} onChange={e=>setAddress(e.target.value)} placeholder="Shop / street / area"/></label>
      <label>Delivery date<input type="date" min={w.today} value={deliveryDate} onChange={e=>setDeliveryDate(e.target.value)}/></label>
      {c&&address.trim()&&address.trim()!==(c.address||'')&&<label className="iv-check"><input type="checkbox" checked={saveAddress} onChange={e=>setSaveAddress(e.target.checked)}/>Save as {c.name}'s address</label>}
     </div>}
    </section>

    <details className="co-box co-extra" open={!!(extra.discount||extra.charges||extra.tax||extra.notes)}>
     <summary><b>Discount, charges, tax &amp; notes</b><span>{[discount&&'Discount '+money(discount),charges&&'Charges '+money(charges),tax&&'Tax '+money(tax)].filter(Boolean).join(' · ')||'Optional'}</span></summary>
     <div className="co-grid">
      <label>Discount<span className="co-joined"><input inputMode="decimal" value={extra.discount} onChange={e=>setExtra({...extra,discount:e.target.value})} placeholder="0"/>
       <select aria-label="Discount type" value={extra.discountType} onChange={e=>setExtra({...extra,discountType:e.target.value})}><option>₹</option><option>%</option></select></span></label>
      <label>Delivery / other charges (₹)<input inputMode="decimal" value={extra.charges} onChange={e=>setExtra({...extra,charges:e.target.value})} placeholder="0"/></label>
      <label>Tax (₹)<input inputMode="decimal" value={extra.tax} onChange={e=>setExtra({...extra,tax:e.target.value})} placeholder="0"/></label>
      <label className="wide">Notes on the bill<input value={extra.notes} maxLength={500} onChange={e=>setExtra({...extra,notes:e.target.value})}/></label>
     </div>
    </details>
   </div>

   <aside className="co-side">
    <section className="co-box co-bill">
     <div>Subtotal<span>{money(subtotal)}</span></div>
     {discount>0&&<div className="co-save">Discount<span>− {money(discount)}</span></div>}
     {charges>0&&<div>Charges<span>{money(charges)}</span></div>}
     {tax>0&&<div>Tax<span>{money(tax)}</span></div>}
     <div className="co-total">Total<span>{money(total)}</span></div>
    </section>
    <section className="co-box">
     <h3>Payment</h3>
     <div className="co-methods" role="radiogroup" aria-label="Payment method">{METHODS.map(([m,Icon])=><button type="button" role="radio" key={m} aria-checked={method===m}
      onClick={()=>{setMethod(m);setError('')}}><Icon/>{m}</button>)}</div>
     {method!=='Credit'&&<div className="co-grid">
      <label className="wide">Amount paid now (₹)<input inputMode="decimal" value={paidText??rupeeText(total)} onFocus={e=>e.target.select()} onChange={e=>setPaidText(e.target.value)}/></label>
      <div className="co-quick wide">
       <button type="button" aria-pressed={paid===total} onClick={()=>setPaidText(null)}>Full bill {money(total)}</button>
       {dues>0&&<button type="button" aria-pressed={paid===total+dues} onClick={()=>setPaidText(rupeeText(total+dues))}>Bill + old dues {money(total+dues)}</button>}
      </div>
      {(method==='UPI'||method==='Bank')&&<label className="wide">{method==='UPI'?'UPI reference':'Bank reference'} (optional)<input value={reference} maxLength={80} onChange={e=>setReference(e.target.value)} placeholder="Transaction ID or last digits"/></label>}
     </div>}
     <p className={'co-result'+(method==='Credit'||onCredit>0?' credit':' paid')}>{methodNote}</p>
     {overLimit&&<div className="iv-error"><AlertTriangle/><span>{c!.name} can owe up to {money(c!.creditLimit)}. Collect at least {money(minimum)} now{owner?', or give a reason to allow it.':'.'}</span></div>}
     {overLimit&&owner&&<label className="co-reason">Reason to allow over the limit<input value={reason} maxLength={300} onChange={e=>setReason(e.target.value)} placeholder="e.g. Regular shop, pays on Friday"/></label>}
    </section>
    {error&&<div className="iv-error" role="alert"><AlertTriangle/><span>{error}</span></div>}
    {!error&&problems.length>0&&c&&lines.length>0&&<p className="co-hint"><Info size={16}/>{problems[0]}</p>}
   </aside>
  </div>
 </Modal>;
}

function addDays(date:string,days:number){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}

function Success({w,done,onClose}:{w:Workspace;done:{order:RecordData;lines:CheckoutLine[];customer:RecordData};onClose:()=>void}){
 const {order:o,customer:c}=done;
 const text=[`${w.settings.name||'Sai Balaji Organic Farms'}`,`Bill ${o.invoiceNumber} · ${dateLabel(o.date)}`,
  ...done.lines.map(l=>`${l.qty} × ${l.v.family} (${displayUnit(l.v)}) = ${money(l.qty*l.rate)}`),
  `Total ${money(o.amount)}`,o.paidNow?`Paid ${money(o.paidNow)} (${o.payMethod})`:'',o.onCredit?`On credit ${money(o.onCredit)}`:'',`Thank you!`].filter(Boolean).join('\n');
 return <Modal title="Bill saved" Icon={ReceiptText} desc={`${o.invoiceNumber} · ${o.number}`} onClose={onClose}
  actions={<><PrintBill invoiceId={o.invoiceId}/>
   <WaBill w={w} orderId={o.id} fallback={c.phone?<a className="iv-btn" href={`https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><MessageCircle size={18}/> WhatsApp</a>:null}/>
   <Btn primary icon={Plus} onClick={onClose}>New sale</Btn></>}>
  <div className="co co-done co-narrow">
   <div className="co-tick"><Check/></div>
   <h3>{money(o.amount)} billed to {c.name}</h3>
   <div className="co-bill">
    <div>Paid now{o.paidNow?` · ${o.payMethod}`:''}<span>{money(o.paidNow)}</span></div>
    {o.onCredit>0&&<div className="co-owes">On credit<span>{money(o.onCredit)}</span></div>}
    <div className="co-total">{c.name} owes now<span>{money(o.owes)}</span></div>
   </div>
   <p className="co-next">{o.delivery?.status==='To dispatch'?<><Truck size={18}/>To deliver to {o.delivery.address} on {dateLabel(o.delivery.date)}. Dispatch it from POS → Deliveries.</>
    :<><ShoppingBag size={18}/>Handed over at the counter.</>}</p>
  </div>
 </Modal>;
}

