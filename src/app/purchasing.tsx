// Purchases workspace: orders, goods receipts, supplier bills and payments,
// purchase history, supplier statements and purchase reports.
import React,{useState,useEffect,useRef} from 'react';
import {ShoppingBag,ClipboardList,Truck,Receipt,Wallet,Users,Plus,Download,Search,SlidersHorizontal,Repeat2,X,Check,Info,AlertTriangle,FileText,Printer,MessageCircle,Phone,Undo2,Ban,Lock,CircleCheck,Clock,PackageCheck,IndianRupee,Pencil,Send,History,Warehouse,HandCoins,Scale,ChartColumn,CalendarClock,FileCheck} from 'lucide-react';
import {type Props} from './pages';
import {rupees,dateLabel,count} from './types';
import {Btn,Modal,Selector,Tabs,Hero,Grid,Thumb} from './inventory';
import {StockDialog} from './stock-dialog';
import {baseItems,match,type Item} from './stock-model';
import {stockUnits,suggestUnit,toPaise,toRupees} from './stock-sheet';
import {downloadReport} from './stock-export';
import {OPEN,PO_TABS,BILL_TABS,METHODS,AGING,orders,receipts,records,timeline,statement,supplierSummary,aging,purchaseReport,supplierPerformance,lastRate,spread,period,inRange,addDays,daysBetween,nameOf} from './purchase-model';
import './purchasing.css';

const money=(n:any)=>n==null?'—':n<0?'−'+rupees(-n):rupees(n||0);
const PERIODS=['All time','This month','Last month','Last 90 days','This year','Custom'];
const tag=(s:string)=>{
 const ok=/^(Received|Paid|Posted|Closed|Active|Applied)$/.test(s),bad=/Overdue|Cancelled|Void|Reversed|Late/.test(s),soft=/Draft|Not billed|—/.test(s);
 return <span className={'iv-tag'+(ok?' ok':bad?' bad':soft?' soft':'')}>{s}</span>;
};
/** Filters and open records survive a refresh and a return the next day. */
function usePersist<T>(key:string,initial:T):[T,(v:T)=>void]{
 const [v,setV]=useState<T>(()=>{try{return {...initial,...JSON.parse(localStorage.getItem(key)||'null')}}catch{return initial}});
 return [v,(next:T)=>{setV(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{/* storage full or blocked */}}];
}
function remember(query:string){
 const u=new URL(window.location.href);u.search=query;window.history.replaceState(window.history.state,'',u);
}
function exportRows(mode:string,title:string,cols:any[][],rows:Item[]){
 const cash=new Set(cols.filter(c=>c[3]==='money').map(c=>c[0]));
 const shaped=rows.map(r=>Object.fromEntries(cols.map(([k])=>[k,cash.has(k)?(r[k]==null?'':r[k]/100):r[k]])));
 downloadReport(mode,title,cols.map(([k,label])=>[k,label+(cash.has(k)?' (₹)':'')]),shaped,true);
}
function ExportMenu({title,cols,rows}:{title:string;cols:any[][];rows:Item[]}){
 return <details className="pu-export"><summary className="iv-btn"><Download size={18}/>Export</summary><div>
  {['Excel','CSV','Print / PDF'].map(m=><button key={m} onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;exportRows(m,title,cols,rows)}}>{m}</button>)}</div></details>;
}
const gridCols=(cols:any[][])=>cols.map(([k,label,render,kind,hidden])=>[k,label,render||(kind==='money'?(r:Item)=>money(r[k]):kind==='date'?(r:Item)=>dateLabel(r[k]):null),hidden]);

const LINKS=['order','bill','grn','payment','supplier','record'];
function fromQuery(params:URLSearchParams){
 const fresh=({order:{type:'po'},bill:{type:'bill'},payment:{type:'pay'}} as Record<string,Item>)[params.get('new')||''];
 if(fresh)return fresh;
 const k=LINKS.find(x=>params.has(x));
 return k?{type:k,id:params.get(k)}:null;
}
export function Purchasing(p:Props){
 const {w,item,params}=p;
 const role=w.user.role,owner=role==='Owner';
 const perms={buy:w.permissions.write.includes('purchases'),pay:w.permissions.write.includes('payments'),suppliers:w.permissions.write.includes('suppliers'),
  receive:w.permissions.write.includes('purchases')&&w.canCost&&role!=='Accountant',owner};
 const [dialog,setDialog]=useState<any>(()=>fromQuery(params));
 // Opening a page or a link (?order=…, ?new=bill) shows that record; leaving closes it.
 const query=params.toString();
 useEffect(()=>setDialog(fromQuery(params)),[item.path,query]);// eslint-disable-line react-hooks/exhaustive-deps
 const open=(d:any)=>{setDialog(d);remember(d?.id&&LINKS.includes(d.type)?d.type+'='+d.id:'')};
 const close=()=>open(null);
 const ctx={...p,open,close,perms};
 const page=item.path==='finance/payables'?'purchases/bills':item.path;
 const views:Record<string,any>={'purchases/orders':Orders,'purchases/receipts':Receipts,'purchases/bills':Bills,'purchases/payments':Payments,
  'purchases/history':HistoryPage,'purchases/suppliers':Suppliers,'reports/purchases':Reports,'reports/suppliers':Reports};
 const View=views[page]||Orders;
 return <div className="iv pu">
  <View {...ctx}/>
  {dialog&&<Dialogs ctx={ctx} d={dialog}/>}
 </div>;
}

function Dialogs({ctx,d}:any){
 const {w,command,form,navigate,close,open}=ctx;
 if(d.type==='po')return <OrderForm ctx={ctx} record={d.record} preset={d.preset}/>;
 if(d.type==='receive')return <StockDialog w={w} command={command} form={form} navigate={navigate} initial={d.initial} close={()=>d.back?open(d.back):close()}/>;
 if(d.type==='bill'&&!d.id)return <BillForm ctx={ctx} preset={d.preset||{}}/>;
 if(d.type==='pay')return <PayForm ctx={ctx} preset={d.preset||{}}/>;
 const find=(rows:Item[])=>rows.find(r=>r.id===d.id);
 const gone=<Modal title="Record not found" light onClose={close} actions={<Btn icon={X} onClick={close}>Close</Btn>}><p>This record is no longer available to you.</p></Modal>;
 if(d.type==='order'){const o=find(orders(w));return o?<OrderView ctx={ctx} o={o}/>:gone}
 if(d.type==='grn'){const g=find(receipts(w));return g?<ReceiptView ctx={ctx} g={g}/>:gone}
 if(d.type==='bill'){const b=find(w.bills);return b?<BillView ctx={ctx} b={b}/>:gone}
 if(d.type==='payment'){const x=find(w.supplier_payments);return x?<PaymentView ctx={ctx} x={x}/>:gone}
 if(d.type==='record'){const r=find(records(w));return r?<RecordView ctx={ctx} r={r}/>:gone}
 if(d.type==='supplier'){const s=find(supplierSummary(w));return s?<SupplierView ctx={ctx} s={s}/>:gone}
 return null;
}

// ── Shared page pieces ──────────────────────────────────────────────────────
function Head({title,children}:any){
 return <div className="iv-head"><h1>{title}</h1><span><Warehouse/>Sai Balaji Organic Farms</span><div>{children}</div></div>;
}
function FilterBar({w,f,set,fields,blank,children}:any){
 const change=(k:string,v:string)=>set({...f,[k]:v});
 const p=f.period||'All time';
 return <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
  <label className="iv-search"><Search size={17}/><input placeholder="Search number, supplier or product" aria-label="Search" value={f.q||''} onChange={e=>change('q',e.target.value)}/></label>
  {fields.includes('supplier')&&<Selector title="Supplier" options={w.suppliers} blank="All suppliers" value={f.supplier||''} onChange={e=>change('supplier',e.target.value)}/>}
  {fields.includes('product')&&<Selector title="Product" options={baseItems(w.products).filter(x=>x.status!=='ARCHIVED')} blank="All products" value={f.product||''} onChange={e=>change('product',e.target.value)}/>}
  {fields.includes('period')&&<Selector title="Period" options={PERIODS} value={p} onChange={e=>set({...f,period:e.target.value,...(e.target.value==='Custom'?{}:period(e.target.value,w.today))})}/>}
  {fields.includes('period')&&p==='Custom'&&<><label>From<input type="date" value={f.from||''} max={w.today} onChange={e=>change('from',e.target.value)}/></label><label>To<input type="date" value={f.to||''} onChange={e=>change('to',e.target.value)}/></label></>}
  {children}
  <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn>
 </div>;
}
const textMatch=(r:Item,q:string)=>!q||[r.number,r.supplier,r.items,r.invoice,r.reference,r.po,r.name,r.phone,r.area].join(' ').toLowerCase().includes(q.trim().toLowerCase());
function counted(rows:Item[],tabs:string[],key='status'){
 return tabs.map(t=>t+' ('+(t==='All'?rows.length:rows.filter(r=>r[key]===t).length)+')');
}
function Empty({icon:Icon=ClipboardList,title,text,action}:any){
 return <div className="iv-empty"><Icon/><b>{title}</b>{text&&<span>{text}</span>}{action}</div>;
}
function Setup({ctx}:any){
 const {w,perms,form,open}=ctx;
 const locations=w.warehouses.filter((h:Item)=>h.active!==false);
 if(locations.length&&w.suppliers.length)return null;
 return <div className="iv-note pu-setup"><Info/><div><b>Before the first purchase</b>
  <span>{!locations.length&&'Add the stock location where goods arrive. '}{!w.suppliers.length&&'Add your suppliers, or add one while creating an order.'}</span></div>
  {!locations.length&&perms.owner&&<Btn onClick={()=>form({type:'warehouse'})}>Add location</Btn>}
  {!w.suppliers.length&&perms.suppliers&&<Btn onClick={()=>open({type:'po'})}>Create first order</Btn>}
 </div>;
}

// ── Purchase orders ─────────────────────────────────────────────────────────
function Orders(ctx:any){
 const {w,open,perms}=ctx;
 const blank={q:'',supplier:'',period:'All time',from:'',to:'',tab:'All'};
 const [f,set]=usePersist('pu-orders-'+w.user.id,blank);
 const all=orders(w);
 const rows=all.filter((o:Item)=>textMatch(o,f.q)&&(!f.supplier||o.supplierId===f.supplier)&&inRange(o.date,f));
 const shown=rows.filter((o:Item)=>f.tab==='All'||o.status===f.tab);
 const openOrders=all.filter((o:Item)=>OPEN.includes(o.status));
 const monthStart=w.today.slice(0,8)+'01';
 const cols=[['number','PO number'],['date','Order date',null,'date'],['supplier','Supplier'],['items','Products'],['orderedQty','Ordered'],
  ['progress','Received',(r:Item)=><span className="pu-progress"><i><em style={{width:Math.min(100,r.progress)+'%'}}/></i>{r.progress}%</span>],
  ['amount','Order value',null,'money'],['expectedDate','Expected',(r:Item)=><span className={r.late?'pu-late':''}>{dateLabel(r.expectedDate)}{r.late&&' · late'}</span>],
  ['billed','Billed',null,'money',true],['location','Location',null,null,true],['createdBy','Created by',null,null,true],['status','Status',(r:Item)=>tag(r.status)]];
 return <>
  <Head title="Purchase Orders">
   {perms.receive&&<Btn icon={PackageCheck} onClick={()=>open({type:'receive',initial:{kind:'Receipt'}})}>Receive goods</Btn>}
   {perms.buy&&<Btn primary onClick={()=>open({type:'po'})}>New purchase order</Btn>}
   <ExportMenu title="Purchase orders" cols={cols} rows={shown}/>
  </Head>
  <Hero title="Purchase Orders" Icon={ClipboardList} desc="Order, receive, bill and pay — one connected record" stats={[
   ['Open orders',count(openOrders.length),ClipboardList,openOrders.filter((o:Item)=>o.status==='Partially received').length+' partly received'],
   ['Still to receive',money(openOrders.reduce((n:number,o:Item)=>n+o.pendingValue,0)),Truck],
   ['Late deliveries',count(all.filter((o:Item)=>o.late).length),CalendarClock,'Past the expected date'],
   ['Ordered this month',money(all.filter((o:Item)=>o.date>=monthStart&&o.status!=='Cancelled'&&o.status!=='Draft').reduce((n:number,o:Item)=>n+o.amount,0)),IndianRupee]]}/>
  <Setup ctx={ctx}/>
  <FilterBar w={w} f={f} set={set} blank={blank} fields={['supplier','period']}/>
  <Tabs choices={counted(rows,PO_TABS)} current={counted(rows,PO_TABS)[PO_TABS.indexOf(f.tab)]} change={(t:string)=>set({...f,tab:PO_TABS[counted(rows,PO_TABS).indexOf(t)]})}/>
  <Grid title="Purchase orders" cols={gridCols(cols)} rows={shown} open={(r:Item)=>open({type:'order',id:r.id})}
   empty={<Empty title={all.length?'No orders match these filters':'No purchase orders yet'} text={all.length?'Clear the filters to see every order.':'Create an order when you buy from a supplier. Receiving it adds the stock.'}
    action={!all.length&&perms.buy&&<Btn primary onClick={()=>open({type:'po'})}>New purchase order</Btn>}/>}/>
 </>;
}

function OrderForm({ctx,record,preset={}}:any){
 const {w,command,close,open,perms,form}=ctx;
 const locations=w.warehouses.filter((h:Item)=>h.active!==false);
 const lines:Item[]=record?.lines||[];
 const [h,setH]=useState<Item>(()=>({supplierId:record?.supplierId||preset.supplierId||'',warehouseId:record?.warehouseId||lines[0]?.warehouseId||(locations.length===1?locations[0].id:''),
  date:record?.date||w.today,expectedDate:record?.expectedDate||addDays(w.today,1),reference:record?.reference||'',notes:record?.notes||'',terms:record?.terms||''}));
 const [rows,setRows]=useState<Record<string,Item>>(()=>Object.fromEntries(lines.map(l=>[l.productId,{qty:String(l.qty),rate:toRupees(l.rate),tax:String(l.tax||0),unit:l.unit}])));
 const [cat,setCat]=useState(''),[q,setQ]=useState(''),[only,setOnly]=useState(!!record);
 const [quick,setQuick]=useState<Item|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const key=useRef(crypto.randomUUID());
 const set=(v:Item)=>{setH(x=>({...x,...v}));setError('')};
 const products=baseItems(w.products).filter(x=>!x.review&&!['ARCHIVED','INACTIVE'].includes(x.status)&&(!x.branchId||!h.warehouseId||x.branchId===h.warehouseId));
 const categories=[...new Set<string>(products.map(x=>x.category).filter(Boolean))];
 const row=(id:string)=>rows[id]||{qty:'',rate:'',tax:'0',unit:''};
 const edit=(id:string,v:Item)=>{
  const product=products.find(x=>x.id===id);
  const old=row(id);
  const next={...old,...v};
  const known=lastRate(w,id,h.supplierId);
  if(v.qty!==undefined&&!old.rate&&v.qty&&known)next.rate=toRupees(known);
  if(!next.unit)next.unit=suggestUnit(product||{})||'Piece';
  setRows(r=>({...r,[id]:next}));setError('');
 };
 const entered=products.filter(x=>Number(row(x.id).qty)>0);
 const visible=products.filter(x=>(!cat||x.category===cat)&&match(x,q)&&(!only||Number(row(x.id).qty)>0));
 const lineValue=(id:string)=>{const r=row(id),base=Math.round(Number(r.qty||0)*(toPaise(r.rate)||0));return base+Math.round(base*Number(r.tax||0)/100)};
 const totalValue=entered.reduce((n,x)=>n+lineValue(x.id),0);
 const supplier=w.suppliers.find((s:Item)=>s.id===h.supplierId);
 function problem(){
  if(!h.supplierId)return 'Choose the supplier.';
  if(!h.warehouseId)return locations.length?'Choose where the goods will arrive.':'Add a stock location first.';
  if(!entered.length)return 'Enter a quantity for at least one product.';
  const bad=entered.find(x=>!toPaise(row(x.id).rate));
  if(bad)return 'Enter the purchase rate for '+bad.name+'.';
  if(h.expectedDate<h.date)return 'Expected delivery cannot be before the order date.';
  return '';
 }
 async function save(place:boolean){
  const issue=problem();if(issue){setError(issue);return}
  setBusy(true);
  const payload={op:'save',id:record?.id,version:record?.version,place,...h,
   lines:entered.map(x=>({productId:x.id,qty:Number(row(x.id).qty),rate:toPaise(row(x.id).rate),tax:Number(row(x.id).tax||0),unit:row(x.id).unit}))};
  const r=await command('purchaseOrder',payload,key.current);
  setBusy(false);
  if(r?.failed){setError(r.error);key.current=crypto.randomUUID();return}
  open({type:'order',id:r.id});
 }
 async function addSupplier(){
  const s=quick!;
  if(!s.name?.trim()||String(s.phone||'').replace(/\D/g,'').length<10){setError('Enter the supplier name and a 10-digit phone number.');return}
  setBusy(true);
  const r=await command('supplier',{name:s.name.trim(),phone:s.phone,person:s.person?.trim()||s.name.trim(),area:s.area?.trim()||'—',terms:Number(s.terms||7),category:'Supplier'});
  setBusy(false);
  if(r?.failed){setError(r.error);return}
  set({supplierId:r.id});setQuick(null);
 }
 return <Modal title={record?'Edit '+record.number:'New purchase order'} Icon={ClipboardList} desc={record?'Change products, rates or dates before anything is received':'Choose the supplier, enter quantities and rates, then place the order'} onClose={close}
  actions={<><span className="pu-foot-total">{entered.length} products · <b>{money(totalValue)}</b></span><Btn icon={X} onClick={close}>Cancel</Btn>
   {(!record||record.status==='Draft')&&<Btn icon={FileText} disabled={busy} onClick={()=>save(false)}>Save draft</Btn>}
   <Btn primary icon={Send} disabled={busy} onClick={()=>save(true)}>{record?.status==='Ordered'?'Save changes':'Place order'}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="pu-form-grid">
   <div className="pu-supplier">
    <Selector title="Supplier *" options={w.suppliers.filter((s:Item)=>s.active!==false)} blank={w.suppliers.length?'Choose supplier':'No suppliers yet'} value={h.supplierId} onChange={e=>set({supplierId:e.target.value})}/>
    {perms.suppliers&&<button type="button" className="pu-link" onClick={()=>setQuick(quick?null:{terms:'7'})}><Plus size={15}/>New supplier</button>}
   </div>
   <Selector title="Goods arrive at *" options={locations} blank={locations.length?'Choose location':'No location yet'} value={h.warehouseId} onChange={e=>set({warehouseId:e.target.value})}/>
   <label>Order date<input type="date" value={h.date} max={w.today} onChange={e=>set({date:e.target.value})}/></label>
   <label>Expected delivery<input type="date" value={h.expectedDate} min={h.date} onChange={e=>set({expectedDate:e.target.value})}/></label>
  </div>
  {!locations.length&&<div className="iv-note"><Info/>Add the stock location where goods arrive.{perms.owner&&<Btn onClick={()=>{close();form({type:'warehouse'})}}>Add location</Btn>}</div>}
  {quick&&<div className="iv-box pu-quick"><b>New supplier</b>
   <label>Business name *<input value={quick.name||''} onChange={e=>setQuick({...quick,name:e.target.value})} autoFocus/></label>
   <label>Phone *<input inputMode="tel" value={quick.phone||''} onChange={e=>setQuick({...quick,phone:e.target.value})}/></label>
   <label>Area<input value={quick.area||''} onChange={e=>setQuick({...quick,area:e.target.value})}/></label>
   <label>Credit days<input type="number" min="0" value={quick.terms||''} onChange={e=>setQuick({...quick,terms:e.target.value})}/></label>
   <Btn primary icon={Check} disabled={busy} onClick={addSupplier}>Add supplier</Btn></div>}
  {supplier&&<div className="pu-chips"><span><Phone size={15}/>{supplier.phone}</span><span>{supplier.terms??7} days credit</span>
   {(()=>{const s=supplierSummary(w).find((x:Item)=>x.id===supplier.id);return s?<><span>Payable {money(s.payable)}</span>{s.credit>0&&<span>Credit {money(s.credit)}</span>}</>:null})()}</div>}
  <section className="iv-box pu-sheet">
   <div className="iv-row"><h2>Products</h2>
    <label className="iv-search"><Search size={17}/><input placeholder="Search product or SKU" value={q} onChange={e=>setQ(e.target.value)}/></label>
    <Selector options={categories} blank="All categories" value={cat} onChange={e=>setCat(e.target.value)}/>
    <label className="iv-check"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>Entered only ({entered.length})</label>
   </div>
   <div className="iv-table-wrap"><table className="iv-entry"><thead><tr><th>Product</th><th>Quantity</th><th>Unit</th><th>Rate (₹)</th><th>Tax %</th><th>Amount</th></tr></thead><tbody>
    {visible.map(x=>{const r=row(x.id),on=Number(r.qty)>0;return <tr key={x.id} className={on?'pu-on':''}>
     <td><div className="iv-product"><Thumb p={x}/><div>{x.name}<small>{x.category}{x.sku?' · '+x.sku:''}</small></div></div></td>
     <td><input type="number" min="0" step="any" inputMode="decimal" aria-label={'Quantity of '+x.name} value={r.qty} onChange={e=>edit(x.id,{qty:e.target.value})}/></td>
     <td>{x.baseUnit?<span className="pu-unit">{x.baseUnit}</span>:<select aria-label={'Unit of '+x.name} value={r.unit||suggestUnit(x)||'Piece'} onChange={e=>edit(x.id,{unit:e.target.value})}>{stockUnits.map(u=><option key={u}>{u}</option>)}</select>}</td>
     <td><input type="number" min="0" step="0.01" inputMode="decimal" aria-label={'Rate of '+x.name} value={r.rate} placeholder={toRupees(lastRate(w,x.id,h.supplierId))||'0.00'} onChange={e=>edit(x.id,{rate:e.target.value})}/></td>
     <td><select aria-label={'Tax of '+x.name} value={r.tax||'0'} onChange={e=>edit(x.id,{tax:e.target.value})}>{['0','5','12','18'].map(t=><option key={t} value={t}>{t}%</option>)}</select></td>
     <td>{on?money(lineValue(x.id)):'—'}</td></tr>})}
    {!visible.length&&<tr><td colSpan={6}><Empty title="No products here" text={only?'Untick “Entered only” to see every product.':'Try another search or category.'}/></td></tr>}
   </tbody></table></div>
  </section>
  <details className="iv-box iv-more"><summary>More details <small>{[h.reference&&'Ref '+h.reference,h.notes&&'Notes',h.terms&&'Terms'].filter(Boolean).join(' · ')||'Quotation number, notes, terms'}</small></summary>
   <div className="iv-fields">
    <label>Supplier quotation / reference<input value={h.reference} maxLength={100} onChange={e=>set({reference:e.target.value})}/></label>
    <label>Delivery & payment terms<input value={h.terms} maxLength={300} onChange={e=>set({terms:e.target.value})}/></label>
    <label>Notes for this order<textarea rows={2} value={h.notes} maxLength={1000} onChange={e=>set({notes:e.target.value})}/></label>
   </div></details>
 </Modal>;
}

function waText(w:Item,o:Item){
 const lines=o.lines.map((l:Item)=>'• '+l.name+' — '+l.qty+' '+l.unit+' @ ₹'+(l.rate/100)).join('\n');
 return encodeURIComponent((w.settings.name||'Sai Balaji Organic Farms')+'\nPurchase order '+o.number+' · '+dateLabel(o.date)+'\nDeliver to: '+o.location+' by '+dateLabel(o.expectedDate)+'\n\n'+lines+'\n\nTotal: '+rupees(o.amount)+(o.notes?'\n'+o.notes:''));
}
function printOrder(w:Item,o:Item,supplier:Item){
 const page=document.createElement('article');page.id='iv-print';page.className='pu-print';
 const el=(tag:string,text:string,parent:HTMLElement=page)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e};
 el('h1',(w.settings.name||'Sai Balaji Organic Farms')+' · Purchase order '+o.number);
 el('p','Supplier: '+(supplier?.name||o.supplier)+(supplier?.phone?' · '+supplier.phone:'')+(supplier?.gst?' · GST '+supplier.gst:''));
 el('p','Order date: '+dateLabel(o.date)+' · Deliver by: '+dateLabel(o.expectedDate)+' · Deliver to: '+o.location+(o.reference?' · Ref: '+o.reference:''));
 const t=document.createElement('table');page.append(t);
 for(const [i,r] of [['Product','Quantity','Unit','Rate (₹)','Tax %','Amount (₹)'],...o.lines.map((l:Item)=>[l.name,String(l.qty),l.unit,String(l.rate/100),String(l.tax||0),String((l.amount??Math.round(l.qty*l.rate))/100)])].entries()){
  const tr=t.insertRow();for(const v of r){const c=document.createElement(i?'td':'th');c.textContent=v;tr.append(c)}
 }
 el('p','Total: '+rupees(o.amount));
 if(o.terms)el('p','Terms: '+o.terms);
 if(o.notes)el('p','Notes: '+o.notes);
 document.body.append(page);
 try{window.print()}finally{page.remove()}
}

function Ask({label,confirm,onCancel,busy}:any){
 const [why,setWhy]=useState('');
 return <div className="iv-box pu-ask"><label>{label}<input autoFocus value={why} maxLength={300} onChange={e=>setWhy(e.target.value)} placeholder="Reason (required)"/></label>
  <Btn icon={X} onClick={onCancel}>Back</Btn><Btn primary icon={Check} disabled={busy||!why.trim()} onClick={()=>confirm(why.trim())}>Confirm</Btn></div>;
}

function OrderView({ctx,o}:any){
 const {w,command,close,open,perms}=ctx;
 const [ask,setAsk]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const supplier=w.suppliers.find((s:Item)=>s.id===o.supplierId);
 const touched=o.lines.some((l:Item)=>(l.received||0)+(l.rejected||0)>0);
 const unbilled=o.grns.filter((g:Item)=>!g.bill);
 const rec=records(w).find((r:Item)=>r.id===o.id);
 async function act(op:string,extra:Item={}){
  setBusy(true);setError('');
  const r=await command('purchaseOrder',{op,id:o.id,version:o.version,...extra});
  setBusy(false);setAsk('');
  if(r?.failed)setError(r.error);
 }
 const phone=String(supplier?.phone||'').replace(/\D/g,'');
 return <Modal title={o.number+' · '+o.supplier} Icon={ClipboardList} desc={<span className="pu-sub">{tag(o.status)} Ordered {dateLabel(o.date)} · expected {dateLabel(o.expectedDate)}{o.late&&<b className="pu-late"> · late</b>} · {o.location}</span>} onClose={close}
  actions={<>
   <Btn icon={Printer} onClick={()=>printOrder(w,o,supplier)}>Print</Btn>
   {phone.length>=10&&o.status!=='Cancelled'&&<a className="iv-btn" href={'https://wa.me/'+(phone.length===10?'91'+phone:phone)+'?text='+waText(w,o)} target="_blank" rel="noreferrer"><MessageCircle size={18}/>Send on WhatsApp</a>}
   {perms.buy&&['Draft','Ordered'].includes(o.status)&&!touched&&<Btn icon={Pencil} onClick={()=>open({type:'po',record:o})}>Edit</Btn>}
   {perms.buy&&['Draft','Ordered'].includes(o.status)&&!touched&&<Btn icon={Ban} onClick={()=>setAsk('cancel')}>Cancel order</Btn>}
   {perms.buy&&o.status==='Partially received'&&<Btn icon={Lock} onClick={()=>setAsk('close')}>Close short</Btn>}
   {perms.buy&&unbilled.length>0&&<Btn icon={Receipt} onClick={()=>open({type:'bill',preset:{supplierId:o.supplierId,stockDocId:unbilled[0].id}})}>Record bill</Btn>}
   {perms.buy&&o.status==='Draft'&&<Btn primary icon={Send} disabled={busy} onClick={()=>act('place')}>Place order</Btn>}
   {perms.receive&&OPEN.includes(o.status)&&<Btn primary icon={PackageCheck} onClick={()=>open({type:'receive',initial:{kind:'Receipt',itemId:o.lines.find((l:Item)=>l.left>0)?.id},back:{type:'order',id:o.id}})}>Receive goods</Btn>}
  </>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<Ask label={ask==='cancel'?'Why cancel this order?':'Why close the rest of this order?'} busy={busy} onCancel={()=>setAsk('')} confirm={(reason:string)=>act(ask,{reason})}/>}
  <div className="iv-fields pu-figures">
   {[['Order value',money(o.amount)],['Received',o.progress+'%'],['Still to receive',money(o.pendingValue)],['Billed',money(o.billed)],['Paid',money(o.paid)],['Balance due',money(o.billed-o.paid)]].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}
  </div>
  <section className="iv-box"><div className="iv-table-wrap"><table><thead><tr><th>Product</th><th>Ordered</th><th>Received</th><th>Rejected</th><th>Pending</th><th>Rate</th><th>Tax</th><th>Amount</th></tr></thead><tbody>
   {o.lines.map((l:Item)=><tr key={l.id}><td>{l.name}</td><td>{count(l.qty)} {l.unit}</td><td>{count(l.received||0)}</td><td>{count(l.rejected||0)}</td>
    <td>{l.shortClosed?<span title="Closed short">{count(l.shortClosed)} closed</span>:count(l.left)}</td><td>{money(l.rate)}</td><td>{l.tax||0}%</td><td>{money(l.amount??Math.round(l.qty*l.rate))}</td></tr>)}
  </tbody></table></div></section>
  {(o.notes||o.terms||o.reference||o.cancelReason||o.closeReason)&&<div className="iv-fields pu-figures">{[['Reference',o.reference],['Terms',o.terms],['Notes',o.notes],['Cancelled because',o.cancelReason],['Closed because',o.closeReason]].filter(([,v])=>v).map(([k,v])=><div key={k}>{k}<strong className="pu-text">{v}</strong></div>)}</div>}
  {rec&&<Timeline events={timeline(w,rec)}/>}
 </Modal>;
}

function Timeline({events}:{events:Item[]}){
 const icons:Record<string,any>={order:ClipboardList,receipt:PackageCheck,bill:Receipt,payment:HandCoins,return:Undo2};
 if(!events.length)return null;
 return <section className="iv-box"><h2>Timeline</h2><ol className="pu-timeline">{events.map((e,i)=>{const Icon=icons[e.kind]||Clock;return <li key={i} className={'pu-'+e.kind}>
  <Icon/><div><b>{e.step}</b><span>{e.detail}</span><small>{dateLabel(e.at)}{e.who?' · '+e.who:''}</small></div>{e.amount!=null&&<strong>{money(e.amount)}</strong>}</li>})}</ol></section>;
}

// ── Goods receipts ──────────────────────────────────────────────────────────
function Receipts(ctx:any){
 const {w,open,perms}=ctx;
 const blank={q:'',supplier:'',period:'All time',from:'',to:'',tab:'All'};
 const [f,set]=usePersist('pu-receipts-'+w.user.id,blank);
 const tabs=['All','Not billed','Billed','Draft'];
 const all=receipts(w).filter((d:Item)=>d.status!=='Cancelled');
 const rows=all.filter((d:Item)=>textMatch(d,f.q)&&(!f.supplier||d.supplierId===f.supplier)&&inRange(d.date,f));
 const shown=rows.filter((d:Item)=>f.tab==='All'||(f.tab==='Draft'?d.status==='Draft':f.tab==='Not billed'?d.status==='Posted'&&!d.bill:!!d.bill));
 const posted=all.filter((d:Item)=>d.status==='Posted');
 const month=w.today.slice(0,7);
 const legacy=(w.receipts||[]).filter((r:Item)=>!r.stockDocId);
 const cols=[['number','Receipt (GRN)'],['date','Date',null,'date'],['supplier','Supplier'],['invoice','Supplier invoice'],['po','Purchase order',(r:Item)=>r.po||'Direct'],
  ['items','Products'],['accepted','Accepted'],['rejected','Rejected',null,null,true],['value','Value',null,'money'],['billed','Bill',(r:Item)=>tag(r.status==='Draft'?'Draft':r.billed)]];
 return <>
  <Head title="Goods Receipts">
   {perms.receive&&<Btn primary icon={PackageCheck} onClick={()=>open({type:'receive',initial:{kind:'Receipt'}})}>Receive goods</Btn>}
   <ExportMenu title="Goods receipts" cols={cols} rows={shown}/>
  </Head>
  <Hero title="Goods Receipts" Icon={PackageCheck} desc="What arrived from suppliers, checked and added to stock" stats={[
   ['Received this month',money(posted.filter((d:Item)=>d.date.startsWith(month)).reduce((n:number,d:Item)=>n+(d.value||0),0)),PackageCheck,posted.filter((d:Item)=>d.date.startsWith(month)).length+' receipts'],
   ['Waiting for a bill',money(posted.filter((d:Item)=>!d.bill).reduce((n:number,d:Item)=>n+(d.value||0),0)),Receipt,posted.filter((d:Item)=>!d.bill).length+' receipts'],
   ['Rejected on arrival',count(posted.reduce((n:number,d:Item)=>n+(d.rejected||0),0)),Undo2,'Units refused at the gate'],
   ['Drafts',count(all.filter((d:Item)=>d.status==='Draft').length),FileText,'Started, not yet confirmed']]}/>
  <Setup ctx={ctx}/>
  <FilterBar w={w} f={f} set={set} blank={blank} fields={['supplier','period']}/>
  <Tabs choices={tabs} current={f.tab} change={(t:string)=>set({...f,tab:t})}/>
  <Grid title="Goods receipts" cols={gridCols(cols)} rows={shown} open={(r:Item)=>r.status==='Draft'?open({type:'receive',initial:r}):open({type:'grn',id:r.id})}
   empty={<Empty icon={PackageCheck} title={all.length?'No receipts match these filters':'Nothing received yet'} text="Receive goods against a purchase order, or directly from a supplier."
    action={!all.length&&perms.receive&&<Btn primary icon={PackageCheck} onClick={()=>open({type:'receive',initial:{kind:'Receipt'}})}>Receive goods</Btn>}/>}/>
  {legacy.length>0&&<Grid title="Earlier receipts" cols={[['number','Purchase order',(r:Item)=>w.purchases.find((x:Item)=>x.id===r.purchaseId)?.number],['date','Received',(r:Item)=>dateLabel(r.date)],['batch','Batch'],['accepted','Accepted'],['rejected','Rejected'],['damaged','Damaged']]} rows={legacy.slice().reverse()} open={(r:Item)=>open({type:'order',id:r.purchaseId})}/>}
 </>;
}

function ReceiptView({ctx,g}:any){
 const {w,close,open,perms,navigate}=ctx;
 const po=w.purchases.find((x:Item)=>x.id===g.purchaseId);
 const rec=records(w).find((r:Item)=>r.id===(po?po.id:g.id));
 return <Modal title={g.number+' · '+g.supplier} Icon={PackageCheck} desc={<span className="pu-sub">{tag(g.billed)} Received {dateLabel(g.date)} · invoice {g.invoice||'—'}{po?' · '+po.number:' · direct purchase'}</span>} onClose={close}
  actions={<>
   {po&&<Btn icon={ClipboardList} onClick={()=>open({type:'order',id:po.id})}>Open {po.number}</Btn>}
   {g.bill&&<Btn icon={Receipt} onClick={()=>open({type:'bill',id:g.bill.id})}>Open bill</Btn>}
   {perms.receive&&<Btn icon={Undo2} onClick={()=>{close();navigate('purchases/returns')}}>Return to supplier</Btn>}
   {perms.buy&&!g.bill&&g.status==='Posted'&&<Btn primary icon={Receipt} onClick={()=>open({type:'bill',preset:{supplierId:g.supplierId,stockDocId:g.id}})}>Record bill</Btn>}
  </>}>
  <div className="iv-fields pu-figures">{[['Accepted',g.accepted],['Rejected',count(g.rejected||0)],['Charges',money(g.charges||0)],['Receipt value',money(g.value)],['Bill',g.bill?g.bill.number+' · '+g.bill.state:'Not billed'],['Received by',g.approvedBy||g.requestedBy||'—']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <section className="iv-box"><div className="iv-table-wrap"><table><thead><tr><th>Product</th><th>Batch</th><th>Received</th><th>Accepted</th><th>Rejected</th><th>Rate</th><th>Disc.</th><th>Tax</th><th>Best before</th></tr></thead><tbody>
   {(g.lines||[]).map((l:Item,i:number)=><tr key={i}><td>{l.name}</td><td>{l.batch}</td><td>{count(l.received??l.qty)} {l.unit}</td><td>{count(l.qty)}</td><td>{count(l.rejected||0)}</td>
    <td>{money(l.purchaseCost??l.cost)}</td><td>{l.discount||0}%</td><td>{l.tax||0}%</td><td>{l.bestBefore?dateLabel(l.bestBefore):'—'}</td></tr>)}
  </tbody></table></div></section>
  {rec&&<Timeline events={timeline(w,rec)}/>}
 </Modal>;
}

// ── Supplier bills ──────────────────────────────────────────────────────────
function Bills(ctx:any){
 const {w,open,perms}=ctx;
 const blank={q:'',supplier:'',period:'All time',from:'',to:'',tab:'Unpaid'};
 const [f,set]=usePersist('pu-bills-'+w.user.id,blank);
 const all=(w.bills||[]).map((b:Item)=>({...b,supplier:nameOf(w.suppliers,b.supplierId),late:b.balance>0&&b.state!=='Void'?Math.max(0,daysBetween(b.due,w.today)):0,
  grn:(w.stock_docs||[]).find((d:Item)=>d.id===b.stockDocId)?.number||'',po:w.purchases.find((x:Item)=>x.id===b.purchaseId)?.number||''}));
 const rows=all.filter((b:Item)=>textMatch(b,f.q)&&(!f.supplier||b.supplierId===f.supplier)&&inRange(b.date,f));
 const pick=(t:string)=>t==='All'?rows:t==='Unpaid'?rows.filter((b:Item)=>b.balance>0&&b.state!=='Void'):rows.filter((b:Item)=>b.state===t);
 const open_=all.filter((b:Item)=>b.balance>0&&b.state!=='Void');
 const month=w.today.slice(0,7);
 const paidMonth=(w.supplier_allocations||[]).filter((x:Item)=>!x.void&&String(x.date||'').startsWith(month)).reduce((n:number,x:Item)=>n+x.amount,0);
 const tabs=BILL_TABS.map(t=>t+' ('+pick(t).length+')');
 const cols=[['number','Bill'],['reference','Supplier invoice'],['supplier','Supplier'],['date','Bill date',null,'date'],
  ['due','Due date',(r:Item)=><span className={r.late?'pu-late':''}>{dateLabel(r.due)}{r.late?' · '+r.late+'d late':''}</span>],
  ['amount','Amount',null,'money'],['paid','Paid',null,'money'],['balance','Balance',(r:Item)=><b>{money(r.balance)}</b>],['grn','Receipt',null,null,true],['po','Order',null,null,true],['state','Status',(r:Item)=>tag(r.state)]];
 return <>
  <Head title="Supplier Bills">
   {perms.pay&&<Btn icon={HandCoins} onClick={()=>open({type:'pay'})}>Pay supplier</Btn>}
   {perms.buy&&<Btn primary onClick={()=>open({type:'bill'})}>Record bill</Btn>}
   <ExportMenu title="Supplier bills" cols={cols} rows={pick(f.tab)}/>
  </Head>
  <Hero title="Supplier Bills" Icon={Receipt} desc="What we owe each supplier and when it is due" stats={[
   ['Total payable',money(open_.reduce((n:number,b:Item)=>n+b.balance,0)),Wallet,open_.length+' open bills'],
   ['Overdue',money(open_.filter((b:Item)=>b.late>0).reduce((n:number,b:Item)=>n+b.balance,0)),AlertTriangle,open_.filter((b:Item)=>b.late>0).length+' bills past due'],
   ['Due in 7 days',money(open_.filter((b:Item)=>!b.late&&b.due<=addDays(w.today,7)).reduce((n:number,b:Item)=>n+b.balance,0)),CalendarClock],
   ['Paid this month',money(paidMonth),CircleCheck,'Payments and debit notes']]}/>
  <FilterBar w={w} f={f} set={set} blank={blank} fields={['supplier','period']}/>
  <Tabs choices={tabs} current={tabs[BILL_TABS.indexOf(f.tab)]} change={(t:string)=>set({...f,tab:BILL_TABS[tabs.indexOf(t)]})}/>
  <Grid title="Supplier bills" cols={gridCols(cols)} rows={pick(f.tab)} open={(r:Item)=>open({type:'bill',id:r.id})}
   empty={<Empty icon={Receipt} title={all.length?'No bills in this view':'No supplier bills yet'} text="Record the supplier's invoice when it arrives, or tick “Create a supplier bill” while receiving goods."
    action={!all.length&&perms.buy&&<Btn primary onClick={()=>open({type:'bill'})}>Record bill</Btn>}/>}/>
 </>;
}

function BillForm({ctx,preset}:any){
 const {w,command,close,open}=ctx;
 const [h,setH]=useState<Item>(()=>{
  const doc=(w.stock_docs||[]).find((d:Item)=>d.id===preset.stockDocId);
  const s=w.suppliers.find((x:Item)=>x.id===(preset.supplierId||doc?.supplierId));
  const date=doc?.date||w.today;
  return {supplierId:s?.id||'',stockDocId:doc?.id||'',reference:doc?.invoice||'',date,due:addDays(date,Number(s?.terms??7)),amount:doc?.totalPaise?toRupees(doc.totalPaise):'',notes:''};
 });
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const key=useRef(crypto.randomUUID());
 const supplier=w.suppliers.find((x:Item)=>x.id===h.supplierId);
 const unbilled=receipts(w).filter((d:Item)=>d.status==='Posted'&&!d.bill&&d.supplierId===h.supplierId);
 const set=(v:Item)=>{setH(x=>{const n={...x,...v};if(v.date||v.supplierId)n.due=addDays(n.date,Number(w.suppliers.find((s:Item)=>s.id===n.supplierId)?.terms??7));return n});setError('')};
 function fromReceipt(id:string){
  const d=unbilled.find((x:Item)=>x.id===id);
  set(d?{stockDocId:id,reference:d.invoice||'',date:d.date,amount:toRupees(d.value)}:{stockDocId:''});
 }
 async function save(){
  const amount=toPaise(h.amount);
  const issue=!h.supplierId?'Choose the supplier.':!h.reference.trim()?'Enter the supplier invoice number.':!amount?'Enter the bill amount.':h.due<h.date?'Due date cannot be before the bill date.':'';
  if(issue){setError(issue);return}
  setBusy(true);
  const r=await command('bill',{supplierId:h.supplierId,stockDocId:h.stockDocId||null,reference:h.reference.trim(),date:h.date,due:h.due,amount,notes:h.notes},key.current);
  setBusy(false);
  if(r?.failed){setError(r.error);key.current=crypto.randomUUID();return}
  open({type:'bill',id:r.id});
 }
 return <Modal title="Record supplier bill" light Icon={Receipt} desc="The supplier's invoice — what we owe and when" onClose={close}
  actions={<><Btn icon={X} onClick={close}>Cancel</Btn><Btn primary icon={Check} disabled={busy} onClick={save}>Save bill</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="iv-fields">
   <Selector title="Supplier *" options={w.suppliers} blank="Choose supplier" value={h.supplierId} onChange={e=>set({supplierId:e.target.value,stockDocId:''})}/>
   <Selector title="For goods receipt" options={unbilled.map((d:Item)=>({id:d.id,name:d.number+' · '+dateLabel(d.date)+' · '+money(d.value)}))} blank={unbilled.length?'Not linked':'No unbilled receipts'} value={h.stockDocId} onChange={e=>fromReceipt(e.target.value)}/>
   <label>Supplier invoice number *<input value={h.reference} maxLength={100} onChange={e=>set({reference:e.target.value})}/></label>
   <label>Bill amount (₹) *<input type="number" min="0" step="0.01" inputMode="decimal" value={h.amount} onChange={e=>set({amount:e.target.value})}/></label>
   <label>Bill date<input type="date" value={h.date} max={w.today} onChange={e=>set({date:e.target.value})}/></label>
   <label>Due date <small>{supplier?(supplier.terms??7)+' days credit':''}</small><input type="date" value={h.due} min={h.date} onChange={e=>setH({...h,due:e.target.value})}/></label>
  </div>
  <details className="iv-box iv-more"><summary>More details <small>{h.notes?'Notes':'Notes'}</small></summary><label>Notes<textarea rows={2} maxLength={500} value={h.notes} onChange={e=>set({notes:e.target.value})}/></label></details>
  {supplier&&(()=>{const s=supplierSummary(w).find((x:Item)=>x.id===supplier.id);return s?.credit>0?<div className="iv-note"><Info/>{supplier.name} has {money(s.credit)} credit (advance or debit note). It will settle this bill automatically.</div>:null})()}
 </Modal>;
}

function BillView({ctx,b}:any){
 const {w,command,close,open,perms}=ctx;
 const [ask,setAsk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const parts=(w.supplier_allocations||[]).filter((x:Item)=>x.billId===b.id&&!x.void).map((x:Item)=>({...x,pay:(w.supplier_payments||[]).find((p:Item)=>p.id===x.paymentId)}));
 const credit=(w.supplier_payments||[]).filter((p:Item)=>p.supplierId===b.supplierId&&p.unallocated>0);
 const doc=(w.stock_docs||[]).find((d:Item)=>d.id===b.stockDocId);
 const po=w.purchases.find((x:Item)=>x.id===b.purchaseId);
 async function run(action:string,payload:Item){
  setBusy(true);setError('');
  const r=await command(action,payload);
  setBusy(false);setAsk(false);
  if(r?.failed)setError(r.error);
 }
 return <Modal title={(b.number||'Bill')+' · '+nameOf(w.suppliers,b.supplierId)} light Icon={Receipt} desc={<span className="pu-sub">{tag(b.state)} Invoice {b.reference} · dated {dateLabel(b.date)} · due {dateLabel(b.due)}</span>} onClose={close}
  actions={<>
   {po&&<Btn icon={ClipboardList} onClick={()=>open({type:'order',id:po.id})}>Open {po.number}</Btn>}
   {doc&&<Btn icon={PackageCheck} onClick={()=>open({type:'grn',id:doc.id})}>Open {doc.number}</Btn>}
   {perms.owner&&b.state!=='Void'&&!b.paid&&<Btn icon={Ban} onClick={()=>setAsk(true)}>Void bill</Btn>}
   {perms.pay&&b.balance>0&&credit.length>0&&<Btn icon={Scale} disabled={busy} onClick={()=>run('applyCredit',{paymentId:credit[0].id,billId:b.id})}>Use credit {money(Math.min(credit[0].unallocated,b.balance))}</Btn>}
   {perms.pay&&b.balance>0&&<Btn primary icon={HandCoins} onClick={()=>open({type:'pay',preset:{supplierId:b.supplierId,billId:b.id}})}>Pay this bill</Btn>}
  </>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<Ask label="Why void this bill?" busy={busy} onCancel={()=>setAsk(false)} confirm={(reason:string)=>run('voidBill',{id:b.id,reason})}/>}
  <div className="iv-fields pu-figures">{[['Bill amount',money(b.amount)],['Paid',money(b.paid)],['Balance',money(b.balance)],['Recorded by',b.createdBy||'—']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  {b.state==='Void'&&<div className="iv-note"><Ban/>Voided by {b.voidedBy} on {dateLabel(b.voidedOn)}: {b.voidReason}</div>}
  <section className="iv-box"><h2>Payments on this bill</h2>{parts.length?<div className="iv-table-wrap"><table><thead><tr><th>Date</th><th>Number</th><th>Type</th><th>Method</th><th>Reference</th><th>Applied</th></tr></thead><tbody>
   {parts.map((x:Item)=><tr key={x.id} tabIndex={0} onClick={()=>open({type:'payment',id:x.paymentId})}><td>{dateLabel(x.date||x.pay?.date)}</td><td>{x.pay?.number||'—'}</td><td>{x.pay?.kind||'Payment'}</td><td>{x.pay?.method}</td><td>{x.pay?.reference||'—'}</td><td>{money(x.amount)}</td></tr>)}
  </tbody></table></div>:<p className="pu-muted">Nothing paid yet.</p>}</section>
  {b.notes&&<div className="iv-fields"><div>Notes<strong className="pu-text">{b.notes}</strong></div></div>}
 </Modal>;
}

// ── Supplier payments ───────────────────────────────────────────────────────
function Payments(ctx:any){
 const {w,open,perms}=ctx;
 const blank={q:'',supplier:'',period:'All time',from:'',to:'',tab:'All'};
 const [f,set]=usePersist('pu-payments-'+w.user.id,blank);
 const tabs=['All','Payments','Debit notes','Credit left','Reversed'];
 const all=(w.supplier_payments||[]).map((x:Item)=>({...x,supplier:nameOf(w.suppliers,x.supplierId),applied:x.reversed?0:x.amount-(x.unallocated||0),state:x.reversed?'Reversed':x.unallocated>0?'Credit left':'Applied'}))
  .sort((a:Item,b:Item)=>b.date.localeCompare(a.date)||String(b.number).localeCompare(String(a.number)));
 const rows=all.filter((x:Item)=>textMatch(x,f.q)&&(!f.supplier||x.supplierId===f.supplier)&&inRange(x.date,f));
 const pick=(t:string)=>t==='All'?rows:t==='Payments'?rows.filter((x:Item)=>x.kind!=='Debit note'):t==='Debit notes'?rows.filter((x:Item)=>x.kind==='Debit note'):t==='Reversed'?rows.filter((x:Item)=>x.reversed):rows.filter((x:Item)=>x.unallocated>0);
 const month=w.today.slice(0,7),live=all.filter((x:Item)=>!x.reversed);
 const labels=tabs.map(t=>t+' ('+pick(t).length+')');
 const cols=[['number','Number'],['date','Date',null,'date'],['supplier','Supplier'],['kind','Type'],['method','Method'],['reference','Reference'],
  ['amount','Amount',null,'money'],['applied','Applied to bills',null,'money'],['unallocated','Credit left',null,'money'],['createdBy','Recorded by',null,null,true],['state','Status',(r:Item)=>tag(r.state)]];
 return <>
  <Head title="Supplier Payments">
   {perms.pay&&<Btn primary icon={HandCoins} onClick={()=>open({type:'pay'})}>Pay supplier</Btn>}
   <ExportMenu title="Supplier payments" cols={cols} rows={pick(f.tab)}/>
  </Head>
  <Hero title="Supplier Payments" Icon={HandCoins} desc="Money paid to suppliers, advances and debit notes" stats={[
   ['Paid this month',money(live.filter((x:Item)=>x.kind!=='Debit note'&&x.date.startsWith(month)).reduce((n:number,x:Item)=>n+x.amount,0)),HandCoins],
   ['Debit notes this month',money(live.filter((x:Item)=>x.kind==='Debit note'&&x.date.startsWith(month)).reduce((n:number,x:Item)=>n+x.amount,0)),Undo2,'From purchase returns'],
   ['Credit with suppliers',money(live.reduce((n:number,x:Item)=>n+(x.unallocated||0),0)),Scale,'Advances not yet used'],
   ['Still payable',money((w.bills||[]).reduce((n:number,b:Item)=>n+(b.balance||0),0)),Wallet]]}/>
  <FilterBar w={w} f={f} set={set} blank={blank} fields={['supplier','period']}/>
  <Tabs choices={labels} current={labels[tabs.indexOf(f.tab)]} change={(t:string)=>set({...f,tab:tabs[labels.indexOf(t)]})}/>
  <Grid title="Payments and debit notes" cols={gridCols(cols)} rows={pick(f.tab)} open={(r:Item)=>open({type:'payment',id:r.id})}
   empty={<Empty icon={HandCoins} title={all.length?'Nothing in this view':'No supplier payments yet'} text="Record each payment to a supplier. It settles their oldest bills first, and anything extra stays as an advance."
    action={!all.length&&perms.pay&&<Btn primary icon={HandCoins} onClick={()=>open({type:'pay'})}>Pay supplier</Btn>}/>}/>
 </>;
}

function PayForm({ctx,preset}:any){
 const {w,command,close,open}=ctx;
 const [h,setH]=useState<Item>({supplierId:preset.supplierId||'',amount:'',method:'UPI',date:w.today,reference:'',notes:'',advance:false});
 const [parts,setParts]=useState<Record<string,string>>({});
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const key=useRef(crypto.randomUUID());
 const bills=(w.bills||[]).filter((b:Item)=>b.supplierId===h.supplierId&&b.balance>0).sort((a:Item,b:Item)=>a.due.localeCompare(b.due));
 const s=supplierSummary(w).find((x:Item)=>x.id===h.supplierId);
 useEffect(()=>{
  if(preset.billId&&h.supplierId===preset.supplierId){const b=bills.find((x:Item)=>x.id===preset.billId);if(b){setH(x=>({...x,amount:toRupees(b.balance)}));setParts({[b.id]:toRupees(b.balance)})}}
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 function type(amount:string){
  const {plan}=spread(bills,toPaise(amount)||0);
  setH(x=>({...x,amount}));setParts(h.advance?{}:Object.fromEntries(Object.entries(plan).map(([k,v])=>[k,toRupees(v)])));setError('');
 }
 const applied=Object.values(parts).reduce((n,v)=>n+(toPaise(v)||0),0),amount=toPaise(h.amount)||0;
 async function save(){
  const issue=!h.supplierId?'Choose the supplier.':!amount?'Enter the amount paid.':applied>amount?'Bill amounts add up to more than the payment.':
   bills.find((b:Item)=>(toPaise(parts[b.id])||0)>b.balance)?'An amount is more than that bill’s balance.':'';
  if(issue){setError(issue);return}
  setBusy(true);
  const r=await command('paySupplier',{supplierId:h.supplierId,amount,method:h.method,date:h.date,reference:h.reference.trim(),notes:h.notes,
   allocations:bills.map((b:Item)=>({billId:b.id,amount:toPaise(parts[b.id])||0})).filter((x:Item)=>x.amount>0)},key.current);
  setBusy(false);
  if(r?.failed){setError(r.error);key.current=crypto.randomUUID();return}
  open({type:'payment',id:r.id});
 }
 return <Modal title="Pay supplier" light Icon={HandCoins} desc="Settles the oldest bills first; you can change the split" onClose={close}
  actions={<><span className="pu-foot-total">{applied?'Applies '+money(applied)+' to bills':''}{amount>applied?(applied?' · ':'')+money(amount-applied)+' kept as advance':''}</span>
   <Btn icon={X} onClick={close}>Cancel</Btn><Btn primary icon={Check} disabled={busy} onClick={save}>Save payment</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="iv-fields">
   <Selector title="Supplier *" options={w.suppliers} blank="Choose supplier" value={h.supplierId} onChange={e=>{setH({...h,supplierId:e.target.value,amount:''});setParts({})}}/>
   <label>Amount paid (₹) *<input type="number" min="0" step="0.01" inputMode="decimal" value={h.amount} onChange={e=>type(e.target.value)}/></label>
   <Selector title="Paid by" options={METHODS} value={h.method} onChange={e=>setH({...h,method:e.target.value})}/>
   <label>Payment date<input type="date" value={h.date} max={w.today} onChange={e=>setH({...h,date:e.target.value})}/></label>
  </div>
  {s&&<div className="pu-chips"><span>Payable {money(s.payable)}</span>{s.overdue>0&&<span className="pu-late">Overdue {money(s.overdue)}</span>}{s.credit>0&&<span>Credit {money(s.credit)}</span>}</div>}
  {h.supplierId&&<section className="iv-box"><div className="iv-row"><h2>Open bills</h2>
   <label className="iv-check"><input type="checkbox" checked={h.advance} onChange={e=>{setH({...h,advance:e.target.checked});if(e.target.checked)setParts({});else type(h.amount)}}/>Advance — not for a bill yet</label></div>
   {bills.length?<div className="iv-table-wrap"><table className="iv-entry"><thead><tr><th>Bill</th><th>Invoice</th><th>Due</th><th>Balance</th><th>Pay now (₹)</th></tr></thead><tbody>
    {bills.map((b:Item)=><tr key={b.id}><td>{b.number}</td><td>{b.reference}</td><td className={b.due<w.today?'pu-late':''}>{dateLabel(b.due)}</td><td>{money(b.balance)}</td>
     <td><input type="number" min="0" step="0.01" disabled={h.advance} aria-label={'Pay towards '+b.reference} value={parts[b.id]||''} onChange={e=>setParts({...parts,[b.id]:e.target.value})}/></td></tr>)}
   </tbody></table></div>:<p className="pu-muted">No open bills. This payment will be kept as an advance and used for the next bill.</p>}</section>}
  <details className="iv-box iv-more"><summary>More details <small>{h.reference?'Ref '+h.reference:'UTR / cheque number, notes'}</small></summary><div className="iv-fields">
   <label>UTR / cheque / reference<input value={h.reference} maxLength={100} onChange={e=>setH({...h,reference:e.target.value})}/></label>
   <label>Notes<input value={h.notes} maxLength={500} onChange={e=>setH({...h,notes:e.target.value})}/></label></div></details>
 </Modal>;
}

function PaymentView({ctx,x}:any){
 const {w,command,close,open,perms}=ctx;
 const [ask,setAsk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const parts=(w.supplier_allocations||[]).filter((a:Item)=>a.paymentId===x.id&&!a.void).map((a:Item)=>({...a,bill:(w.bills||[]).find((b:Item)=>b.id===a.billId)}));
 const open_=(w.bills||[]).filter((b:Item)=>b.supplierId===x.supplierId&&b.balance>0);
 const doc=(w.stock_docs||[]).find((d:Item)=>d.id===x.stockDocId);
 async function run(action:string,payload:Item){setBusy(true);setError('');const r=await command(action,payload);setBusy(false);setAsk(false);if(r?.failed)setError(r.error)}
 return <Modal title={(x.number||x.kind)+' · '+nameOf(w.suppliers,x.supplierId)} light Icon={x.kind==='Debit note'?Undo2:HandCoins} desc={<span className="pu-sub">{tag(x.reversed?'Reversed':x.unallocated>0?'Credit left':'Applied')} {x.kind} · {dateLabel(x.date)} · {x.method}{x.reference?' · '+x.reference:''}</span>} onClose={close}
  actions={<>
   {doc&&<Btn icon={Undo2} onClick={()=>{close();ctx.navigate('purchases/returns','doc='+doc.id)}}>Open {doc.number}</Btn>}
   {perms.owner&&!x.reversed&&x.kind!=='Debit note'&&<Btn icon={Ban} onClick={()=>setAsk(true)}>Reverse payment</Btn>}
   {perms.pay&&x.unallocated>0&&open_.length>0&&<Btn primary icon={Scale} disabled={busy} onClick={()=>run('applyCredit',{paymentId:x.id})}>Apply {money(x.unallocated)} to bills</Btn>}
  </>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<Ask label="Why reverse this payment? Its bills become unpaid again." busy={busy} onCancel={()=>setAsk(false)} confirm={(reason:string)=>run('reverseSupplierPayment',{id:x.id,reason})}/>}
  <div className="iv-fields pu-figures">{[['Amount',money(x.amount)],['Applied to bills',money(x.reversed?0:x.amount-x.unallocated)],['Credit left',money(x.unallocated)],['Recorded by',x.createdBy||'—']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  {x.reversed&&<div className="iv-note"><Ban/>Reversed by {x.reversedBy} on {dateLabel(x.reversedOn)}: {x.reverseReason}</div>}
  <section className="iv-box"><h2>Bills settled</h2>{parts.length?<div className="iv-table-wrap"><table><thead><tr><th>Bill</th><th>Invoice</th><th>Bill date</th><th>Applied</th><th>Bill balance</th></tr></thead><tbody>
   {parts.map((a:Item)=><tr key={a.id} tabIndex={0} onClick={()=>open({type:'bill',id:a.billId})}><td>{a.bill?.number}</td><td>{a.bill?.reference}</td><td>{dateLabel(a.bill?.date)}</td><td>{money(a.amount)}</td><td>{money(a.bill?.balance)}</td></tr>)}
  </tbody></table></div>:<p className="pu-muted">{x.reversed?'Reversed — no bills settled.':'Kept as an advance. It settles the next bill from this supplier automatically.'}</p>}</section>
  {x.notes&&<div className="iv-fields"><div>Notes<strong className="pu-text">{x.notes}</strong></div></div>}
 </Modal>;
}

// ── Purchase history ────────────────────────────────────────────────────────
function HistoryPage(ctx:any){
 const {w,open}=ctx;
 const blank={q:'',supplier:'',product:'',period:'This year',...period('This year',w.today),status:'',payment:''};
 const [f,set]=usePersist('pu-history-'+w.user.id,blank);
 const all=records(w);
 const rows=all.filter((r:Item)=>textMatch(r,f.q)&&(!f.supplier||r.supplierId===f.supplier)&&(!f.product||r.products.includes(f.product))&&inRange(r.date,f)
  &&(!f.status||r.status===f.status)&&(!f.payment||r.payment===f.payment));
 const live=rows.filter((r:Item)=>r.status!=='Cancelled'&&r.status!=='Draft');
 const cols=[['date','Date',null,'date'],['number','Record'],['kind','Type'],['supplier','Supplier'],['items','Products'],['qty','Quantity'],
  ['value','Purchase value',null,'money'],['billed','Billed',null,'money'],['paid','Paid',null,'money'],['balance','Balance',(r:Item)=><b>{money(r.balance)}</b>],
  ['status','Status',(r:Item)=>tag(r.status)],['payment','Payment',(r:Item)=>tag(r.payment)]];
 return <>
  <Head title="Purchase History"><ExportMenu title="Purchase history" cols={cols} rows={rows}/></Head>
  <Hero title="Purchase History" Icon={History} desc="Every purchase with its receipts, bills, payments and returns" stats={[
   ['Purchases',count(live.length),ShoppingBag,(f.period||'All time')],
   ['Purchase value',money(live.reduce((n:number,r:Item)=>n+(r.value||0),0)),IndianRupee],
   ['Paid',money(live.reduce((n:number,r:Item)=>n+r.paid,0)),CircleCheck],
   ['Outstanding',money(live.reduce((n:number,r:Item)=>n+r.balance,0)),Wallet,'Billed, not yet paid']]}/>
  <FilterBar w={w} f={f} set={set} blank={blank} fields={['supplier','product','period']}>
   <Selector title="Status" options={PO_TABS.slice(1)} blank="Any status" value={f.status} onChange={e=>set({...f,status:e.target.value})}/>
   <Selector title="Payment" options={['Not billed','Unpaid','Partially paid','Paid']} blank="Any payment" value={f.payment} onChange={e=>set({...f,payment:e.target.value})}/>
  </FilterBar>
  <Grid title="Purchase records" cols={gridCols(cols)} rows={rows} limit={15} open={(r:Item)=>open({type:'record',id:r.id})}
   empty={<Empty icon={History} title={all.length?'No purchases match these filters':'No purchases recorded yet'} text={all.length?'Try a longer period or clear the filters.':'Purchase orders and goods receipts appear here with their full history.'}/>}/>
 </>;
}

function RecordView({ctx,r}:any){
 const {w,close,open}=ctx;
 const events=timeline(w,r);
 const steps=[['Ordered',r.kind==='Purchase order'?r.status!=='Draft':null],['Received',r.received>0],['Billed',r.billed>0],['Paid',r.billed>0&&r.paid>=r.billed]];
 return <Modal title={r.number+' · '+r.supplier} Icon={History} desc={<span className="pu-sub">{tag(r.status)} {tag(r.payment)} {r.kind} · {dateLabel(r.date)}</span>} onClose={close}
  actions={<>{r.kind==='Purchase order'?<Btn icon={ClipboardList} onClick={()=>open({type:'order',id:r.id})}>Open order</Btn>:<Btn icon={PackageCheck} onClick={()=>open({type:'grn',id:r.id})}>Open receipt</Btn>}
   <Btn icon={X} onClick={close}>Close</Btn></>}>
  <div className="pu-steps">{steps.filter(([,v])=>v!==null).map(([k,v])=><span key={k as string} className={v?'done':''}>{v?<Check/>:<Clock/>}{k}</span>)}</div>
  <div className="iv-fields pu-figures">{[['Products',r.items],['Quantity',r.qty],['Purchase value',money(r.value)],['Billed',money(r.billed)],['Paid',money(r.paid)],['Balance',money(r.balance)]].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <Timeline events={events}/>
 </Modal>;
}

// ── Suppliers ───────────────────────────────────────────────────────────────
function Suppliers(ctx:any){
 const {w,open,perms,form}=ctx;
 const blank={q:'',status:'Active',balance:''};
 const [f,set]=usePersist('pu-suppliers-'+w.user.id,blank);
 const all=supplierSummary(w);
 const rows=all.filter((s:Item)=>textMatch(s,f.q)&&(!f.status||(f.status==='Active')===(s.active!==false))&&(!f.balance||(f.balance==='Payable'?s.payable>0:f.balance==='Overdue'?s.overdue>0:s.credit>0)));
 const month=w.today.slice(0,7);
 const cols=[['name','Supplier',(r:Item)=><div className="pu-name"><b>{r.name}</b><small>{r.person&&r.person!==r.name?r.person+' · ':''}{r.area}</small></div>],['phone','Phone'],['terms','Credit days'],
  ['orders','Orders'],['purchased','Purchased',null,'money'],['payable','Payable',(r:Item)=><b className={r.overdue?'pu-late':''}>{money(r.payable)}</b>],['credit','Credit',null,'money'],
  ['last','Last purchase',(r:Item)=>r.last?dateLabel(r.last):'—'],['gst','GST',null,null,true],['status','Status',(r:Item)=>tag(r.active===false?'Inactive':'Active')]];
 return <>
  <Head title="Suppliers">
   {perms.suppliers&&<Btn primary onClick={()=>form({type:'supplier'})}>Add supplier</Btn>}
   <ExportMenu title="Suppliers" cols={cols.map(c=>c[0]==='name'?['name','Supplier']:c[0]==='status'?['active','Active']:c)} rows={rows}/>
  </Head>
  <Hero title="Suppliers" Icon={Users} desc="Who we buy from, what we owe and their statements" stats={[
   ['Active suppliers',count(all.filter((s:Item)=>s.active!==false).length),Users],
   ['Total payable',money(all.reduce((n:number,s:Item)=>n+s.payable,0)),Wallet,money(all.reduce((n:number,s:Item)=>n+s.overdue,0))+' overdue'],
   ['Credit with suppliers',money(all.reduce((n:number,s:Item)=>n+s.credit,0)),Scale],
   ['Bought this month',money(receipts(w).filter((d:Item)=>d.status==='Posted'&&d.date.startsWith(month)).reduce((n:number,d:Item)=>n+(d.value||0),0)),ShoppingBag]]}/>
  <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
   <label className="iv-search"><Search size={17}/><input placeholder="Search name, phone or area" aria-label="Search suppliers" value={f.q} onChange={e=>set({...f,q:e.target.value})}/></label>
   <Selector title="Status" options={['Active','Inactive']} blank="All" value={f.status} onChange={e=>set({...f,status:e.target.value})}/>
   <Selector title="Balance" options={['Payable','Overdue','Credit']} blank="Any balance" value={f.balance} onChange={e=>set({...f,balance:e.target.value})}/>
   <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn></div>
  <Grid title="Suppliers" cols={gridCols(cols)} rows={rows} limit={15} open={(r:Item)=>open({type:'supplier',id:r.id})}
   empty={<Empty icon={Users} title={all.length?'No suppliers match':'No suppliers yet'} text="Add the farms and distributors you buy from." action={!all.length&&perms.suppliers&&<Btn primary onClick={()=>form({type:'supplier'})}>Add supplier</Btn>}/>}/>
 </>;
}

function SupplierView({ctx,s}:any){
 const {w,close,open,perms,form}=ctx;
 const [tab,setTab]=useState('Statement');
 const [range,setRange]=useState<Item>({period:'All time',from:'',to:''});
 const st=statement(w,s.id,range);
 const mine=orders(w).filter((o:Item)=>o.supplierId===s.id);
 const bills=(w.bills||[]).filter((b:Item)=>b.supplierId===s.id);
 const pays=(w.supplier_payments||[]).filter((p:Item)=>p.supplierId===s.id);
 const phone=String(s.phone||'').replace(/\D/g,'');
 const stCols=[['date','Date'],['type','Entry'],['ref','Reference'],['credit','Bill (₹ we owe)',null,'money'],['debit','Paid / credited',null,'money'],['balance','Balance',null,'money']];
 return <Modal title={s.name} Icon={Users} desc={<span className="pu-sub">{tag(s.active===false?'Inactive':'Active')} {s.phone} · {s.area} · {s.terms??7} days credit{s.gst?' · GST '+s.gst:''}</span>} onClose={close}
  actions={<>
   {phone.length>=10&&<a className="iv-btn" href={'tel:'+phone}><Phone size={18}/>Call</a>}
   {perms.suppliers&&<Btn icon={Pencil} onClick={()=>{close();form({type:'supplier',record:s})}}>Edit supplier</Btn>}
   {perms.buy&&<Btn icon={ClipboardList} onClick={()=>open({type:'po',preset:{supplierId:s.id}})}>New order</Btn>}
   {perms.pay&&<Btn primary icon={HandCoins} onClick={()=>open({type:'pay',preset:{supplierId:s.id}})}>Pay supplier</Btn>}
  </>}>
  <div className="iv-fields pu-figures">{[['Purchased',money(s.purchased)],['Payable',money(s.payable)],['Overdue',money(s.overdue)],['Credit',money(s.credit)],['Orders',count(s.orders)],['Last purchase',s.last?dateLabel(s.last):'—']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <Tabs choices={['Statement','Orders','Bills','Payments']} current={tab} change={setTab}/>
  {tab==='Statement'&&<section className="iv-box"><div className="iv-row"><h2>Account statement</h2>
   <Selector options={PERIODS.slice(0,5)} value={range.period} onChange={e=>setRange({period:e.target.value,...period(e.target.value,w.today)})}/>
   <ExportMenu title={'Statement · '+s.name} cols={stCols} rows={[{date:range.from||'',type:'Opening balance',ref:'',credit:null,debit:null,balance:st.opening},...st.rows]}/></div>
   <div className="iv-table-wrap"><table><thead><tr><th>Date</th><th>Entry</th><th>Reference</th><th>Bill</th><th>Paid / credited</th><th>Balance</th></tr></thead><tbody>
    <tr className="pu-opening"><td>{range.from?dateLabel(range.from):'—'}</td><td colSpan={4} className="pu-left">Opening balance</td><td>{money(st.opening)}</td></tr>
    {st.rows.map((e:Item,i:number)=><tr key={i}><td>{dateLabel(e.date)}</td><td>{e.type}</td><td>{e.ref}</td><td>{e.credit?money(e.credit):''}</td><td>{e.debit?money(e.debit):''}</td><td><b>{money(e.balance)}</b></td></tr>)}
    <tr className="pu-opening"><td colSpan={3}>Closing balance {st.closing<0?'(credit with supplier)':''}</td><td>{money(st.billed)}</td><td>{money(st.paid)}</td><td><b>{money(st.closing)}</b></td></tr>
   </tbody></table></div></section>}
  {tab==='Orders'&&<Grid title="Purchase orders" cols={gridCols([['number','PO'],['date','Date',null,'date'],['items','Products'],['amount','Value',null,'money'],['status','Status',(r:Item)=>tag(r.status)]])} rows={mine.slice().reverse()} limit={8} open={(r:Item)=>open({type:'order',id:r.id})}/>}
  {tab==='Bills'&&<Grid title="Bills" cols={gridCols([['number','Bill'],['reference','Invoice'],['date','Date',null,'date'],['due','Due',null,'date'],['amount','Amount',null,'money'],['balance','Balance',null,'money'],['state','Status',(r:Item)=>tag(r.state)]])} rows={bills.slice().reverse()} limit={8} open={(r:Item)=>open({type:'bill',id:r.id})}/>}
  {tab==='Payments'&&<Grid title="Payments & debit notes" cols={gridCols([['number','Number'],['date','Date',null,'date'],['kind','Type'],['method','Method'],['amount','Amount',null,'money'],['unallocated','Credit left',null,'money']])} rows={pays.slice().reverse()} limit={8} open={(r:Item)=>open({type:'payment',id:r.id})}/>}
 </Modal>;
}

// ── Reports ─────────────────────────────────────────────────────────────────
function Reports(ctx:any){
 const {w,item}=ctx;
 const tabs=['By supplier','By product','Monthly','Rate history','Payables ageing','Supplier performance'];
 const blank={q:'',supplier:'',product:'',period:'This year',...period('This year',w.today),tab:item.path==='reports/suppliers'?'Payables ageing':'By supplier'};
 const [f,set]=usePersist('pu-reports-'+item.path+'-'+w.user.id,blank);
 const rep=purchaseReport(w,f);
 const age=aging(w).filter((r:Item)=>!f.supplier||r.id===f.supplier);
 const perf=supplierPerformance(w,f).filter((r:Item)=>!f.supplier||r.id===f.supplier);
 const top=Math.max(1,...rep.months.map((m:Item)=>m.value));
 const views:Record<string,[any[][],Item[]]>={
  'By supplier':[[['supplier','Supplier'],['receipts','Receipts'],['value','Purchased',null,'money'],['returned','Returned',null,'money'],['net','Net purchases',null,'money'],['rejection','Rejected %',(r:Item)=>r.rejection+'%'],['last','Last receipt',null,'date']],rep.suppliers],
  'By product':[[['name','Product'],['qty','Quantity',(r:Item)=>count(r.qty)+' '+(r.unit||'')],['value','Value',null,'money'],['avg','Average rate',null,'money'],['min','Lowest',null,'money'],['max','Highest',null,'money'],['last','Last rate',null,'money'],['lastDate','Last bought',null,'date'],['suppliers','Suppliers']],rep.products.filter((r:Item)=>match({name:r.name},f.q||''))],
  'Monthly':[[['month','Month',(r:Item)=>new Date(r.month+'-15').toLocaleDateString('en-IN',{month:'long',year:'numeric'})],['receipts','Receipts'],['value','Purchased',(r:Item)=><span className="pu-bar"><i style={{width:Math.round(r.value/top*100)+'%'}}/>{money(r.value)}</span>,'money'],['returned','Returned',null,'money']],rep.months],
  'Rate history':[[['date','Date',null,'date'],['name','Product'],['supplier','Supplier'],['doc','Receipt'],['qty','Quantity',(r:Item)=>count(r.qty)+' '+(r.unit||'')],['rate','Rate',null,'money'],['discount','Disc. %'],['tax','Tax %']],rep.rates.filter((r:Item)=>match({name:r.name,number:r.doc},f.q||''))],
  'Payables ageing':[[['supplier','Supplier'],...AGING.map(k=>[k,k,null,'money']),['total','Total payable',null,'money'],['credit','Credit',null,'money']],age],
  'Supplier performance':[[['supplier','Supplier'],['orders','Orders'],['delivered','Delivered'],['onTime','On time',(r:Item)=>r.onTime==null?'—':r.onTime+'%'],['fill','Received of ordered',(r:Item)=>r.fill+'%'],['rejection','Rejected %',(r:Item)=>r.rejection+'%'],['lead','Avg. days to deliver',(r:Item)=>r.lead??'—']],perf]};
 const [cols,rows]=views[f.tab]||views['By supplier'];
 const ageing=f.tab==='Payables ageing';
 return <>
  <Head title={item.title}><ExportMenu title={item.title+' · '+f.tab} cols={cols} rows={rows}/></Head>
  <Hero title={item.title} Icon={ChartColumn} desc={ageing?'Open supplier bills by how late they are':'Received purchases for '+(f.period||'the selected period')} stats={ageing?[
   ['Total payable',money(age.reduce((n:number,r:Item)=>n+r.total,0)),Wallet],
   ['Not yet due',money(age.reduce((n:number,r:Item)=>n+r['Not due'],0)),CalendarClock],
   ['Overdue',money(age.reduce((n:number,r:Item)=>n+r.total-r['Not due'],0)),AlertTriangle],
   ['Over 60 days',money(age.reduce((n:number,r:Item)=>n+r['61–90 days']+r['90+ days'],0)),Clock]]:[
   ['Purchased',money(rep.value),ShoppingBag,rep.docs.length+' receipts'],
   ['Returned',money(rep.returned),Undo2],
   ['Net purchases',money(rep.value-rep.returned),IndianRupee],
   ['Suppliers used',count(rep.suppliers.length),Users]]}/>
  <FilterBar w={w} f={f} set={set} blank={blank} fields={ageing?['supplier']:['supplier','product','period']}/>
  <Tabs choices={tabs} current={f.tab} change={(t:string)=>set({...f,tab:t})}/>
  <Grid title={f.tab} cols={gridCols(cols)} rows={rows} limit={15}
   empty={<Empty icon={FileCheck} title="Nothing to report yet" text={ageing?'No supplier owes or is owed anything.':'Reports fill in as goods are received from suppliers.'}/>}/>
 </>;
}
