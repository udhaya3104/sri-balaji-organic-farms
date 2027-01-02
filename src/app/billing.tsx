import React,{useEffect,useState} from 'react';
import {WaBill} from './wa-bill';
import {ArrowDownUp,CalendarDays,Check,CircleAlert,ClipboardList,Download,Ellipsis,Eye,FilePen,MessageCircle,
  Printer,ReceiptText,SlidersHorizontal,Store,Wallet,X} from 'lucide-react';
import {PosSearch} from './pos-search';
import {customerCode,invoiceLines} from './pos-model';
import {bills,filterBills,matchesStatus,noFilters,periods,readFilters,sortBills,sorts,statuses,summary,
  type Bill,type BillFilters} from './billing-model';
import {PAY_METHODS} from './pay-filter';
import {useSavedView} from './views';
import {dateLabel,rupees,type RecordData} from './types';
import type {Props} from './pages';
import {PrintBill,printBill,billPage} from './print-bill';

const time=(b:Bill)=>b.createdAt?new Date(b.createdAt).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'}):'';
const label=(b:Bill)=>b.overdue?'Overdue':b.status;
const chip=(b:Bill)=><span className={'bill-chip '+label(b)}>{label(b)}</span>;
// Address-bar names are prefixed so they never clash with the app's own route parameters.
const urlKey=(k:string)=>'bill_'+k;

function exportBills(rows:Bill[]){
  const quote=(cell:unknown)=>{
    const s=String(cell??'');
    return '"'+(/^[\s]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
  };
  const money=(n:number|undefined)=>((n||0)/100).toFixed(2);
  const entries=[
    ['Bill','Type','Customer','Phone','Order','Date','Due','Subtotal (INR)','Discount','Charges','Tax','Credits','Total (INR)','Paid','Balance','Payment','Status','Products','Billed by'],
    ...rows.map(b=>{
      const r:Record<string,any>=b.invoice||b.order||{};
      return [b.number||'Draft',b.kind==='draft'?'Draft order':'Invoice',b.customerName,b.customer?.phone,b.orderNumber,b.date,b.due,
        money(r.subtotal),money(r.discount),money(r.charges),money(r.tax),money(r.credit),money(b.amount),money(b.paid),money(b.balance),
        b.method,label(b),b.products.join('; '),b.by];
    })
  ];
  const csv=entries.map(row=>row.map(quote).join(',')).join('\r\n');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
  link.download='bills.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export function Billing({w,params,form,inspect,navigate}:Props){
  const target=params.get('invoice'),orderId=params.get('order');
  const all=bills(w,w.today);
  const [f,setFilters]=useState<BillFilters>(()=>{
    const fromUrl=Object.fromEntries(Object.keys(noFilters).filter(k=>params.has(urlKey(k))).map(k=>[k,params.get(urlKey(k))]));
    return readFilters(Object.keys(fromUrl).length?fromUrl:w.user?.views?.billing);
  });
  const extra=[f.customer,f.product,f.by,f.min||f.max].filter(Boolean).length;
  const [more,showMore]=useState(extra>0);
  const [selection,select]=useState<string|null>(null),[opened,showBill]=useState(false),[page,setPage]=useState(0);
  useSavedView('billing',f);
  useEffect(()=>{
    const query=new URLSearchParams(window.location.search);
    for(const k of Object.keys(noFilters))query.delete(urlKey(k));
    for(const [k,v] of Object.entries(f))if(v!==noFilters[k as keyof BillFilters])query.set(urlKey(k),v);
    window.history.replaceState(window.history.state,'',window.location.pathname+(query.size?'?'+query:''));
  },[JSON.stringify(f)]);
  const requested=all.find(b=>b.id===target||(!!orderId&&(b.kind==='draft'?b.id===orderId:b.invoice?.orderId===orderId)));
  useEffect(()=>{if(requested){select(requested.id);showBill(true)}},[requested?.id,target,orderId]);
  function update(patch:Partial<BillFilters>){setFilters(old=>({...old,...patch}));setPage(0);select(null);showBill(false)}

  const filtered=filterBills(all,f,w.today);
  const rows=sortBills(filtered.filter(b=>matchesStatus(b,f.status)),f.sort);
  const s=summary(filtered);
  const size=12,pages=Math.max(1,Math.ceil(rows.length/size)),current=Math.min(page,pages-1);
  const visible=rows.slice(current*size,(current+1)*size);
  const period=periods.find(([v])=>v===f.period)?.[1]||'All dates';
  const stats=[
    [ReceiptText,'Billed',rupees(s.billed),s.invoices+(s.invoices===1?' invoice':' invoices')],
    [Check,'Collected',rupees(s.collected),'Paid against these invoices'],
    [CircleAlert,'Outstanding',rupees(s.outstanding),s.overdue?s.overdue+' overdue':'Nothing overdue'],
    [FilePen,'Drafts',rupees(s.draftValue),s.drafts+(s.drafts===1?' bill awaits':' bills await')+' confirmation']
  ] as const;
  const customers=[...new Map(all.map(b=>[b.customerId,b.customerName])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
  const products=[...new Set(all.flatMap(b=>b.products))].sort();
  const billers=[...new Map(all.filter(b=>b.byId).map(b=>[b.byId,b.by])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
  const amount=(v:string)=>v?rupees(Math.round(Number(v)*100)):'any';
  const chips:[string,Partial<BillFilters>][]=[
    ...(f.q?[['Search: '+f.q,{q:''}]]:[]),
    ...(f.period==='custom'?[[(f.from?dateLabel(f.from):'Start')+' – '+(f.to?dateLabel(f.to):'today'),{period:'all',from:'',to:''}]]:f.period!=='all'?[[period,{period:'all'}]]:[]),
    ...(f.customer?[['Customer: '+(customers.find(([id])=>id===f.customer)?.[1]||'Unknown'),{customer:''}]]:[]),
    ...(f.product?[['Product: '+f.product,{product:''}]]:[]),
    ...(f.method?[[f.method==='Not paid'?'Not paid yet':'Paid by '+f.method,{method:''}]]:[]),
    ...(f.by?[['Billed by: '+(billers.find(([id])=>id===f.by)?.[1]||'Unknown'),{by:''}]]:[]),
    ...(f.min||f.max?[['Amount: '+amount(f.min)+' – '+amount(f.max),{min:'',max:''}]]:[]),
    ...(f.sort!=='newest'?[[sorts.find(([v])=>v===f.sort)?.[1]||'',{sort:'newest'}]]:[])
  ] as [string,Partial<BillFilters>][];
  const count=(status:string)=>filtered.filter(b=>matchesStatus(b,status)).length;
  const tabs=statuses.filter(st=>st!=='Credited'||count(st)>0||f.status===st);

  function view(b:Bill){select(b.id);showBill(true);window.scrollTo(0,0)}
  function details(b:Bill){
    const r:Record<string,any>=b.invoice||b.order||{};
    const lines=invoiceLines(b.items);
    const nameOf=(id:string)=>b.items.find((x:RecordData)=>x.productId===id)?.productName||w.products.find((p:RecordData)=>p.id===id)?.name;
    const canShare=b.customer?.active!==false&&b.customer?.consent&&!b.customer?.paused;
    const message=[(r.businessName||w.settings.name)+' · '+(b.number||b.orderNumber)+' · '+dateLabel(b.date),b.customerName,
      ...lines.map(l=>nameOf(l.id)+' · '+l.qty+' '+l.unit+' × '+rupees(l.rate)+' = '+rupees(l.amount)),
      'Total '+rupees(b.amount)+' · Paid '+rupees(b.paid),'Balance '+rupees(b.balance)+' · Due '+dateLabel(b.due)].join('\n');
    return <section className="pos-panel invoice-details">
      <h2>{b.kind==='draft'?'Draft bill':'Invoice Details'}</h2>
      <div className="invoice-body">
        <div className="bill-between"><h2>{b.number||b.orderNumber}</h2>{chip(b)}</div>
        <div className="invoice-who"><span className="store-icon"><Store/></span>
          <div><b>{b.customerName}</b>{b.customer&&customerCode(b.customer)}</div>
          <div><span><CalendarDays size={16}/>{dateLabel(b.date)}</span><span><ClipboardList size={16}/>{b.orderNumber}</span></div>
        </div>
        <div className="bill-items"><div><span>Item</span><span>Qty × Rate</span><span>Amount</span></div>
          {lines.map((l,index)=><div key={index}><span>{nameOf(l.id)}<small>{l.unit}</small></span><span>{l.qty} × {rupees(l.rate)}</span><span>{rupees(l.amount)}</span></div>)}
        </div>
        <div className="bill-summary">
          <div>Subtotal<span>{rupees(r.subtotal)}</span></div>
          <div className="bill-saving">Discount<span>− {rupees(r.discount)}</span></div>
          {!!r.charges&&<div>Charges<span>{rupees(r.charges)}</span></div>}
          {!!r.tax&&<div>Tax<span>{rupees(r.tax)}</span></div>}
          {!!r.credit&&<div>Credits<span>− {rupees(r.credit)}</span></div>}
          <div className="pos-total">Total<span>{rupees(b.amount)}</span></div>
          {b.kind==='invoice'&&<><div>Paid<span>{rupees(b.paid)}</span></div><div>Balance<span>{rupees(b.balance)}</span></div></>}
        </div>
        {b.kind==='draft'?<p className="pending-msg">Not billed yet. “Bill this draft” opens it in the POS: customer, delivery and payment in one step.</p>:
        <div className="bill-summary">
          <div>Payment Method<span>{b.method}</span></div>
          <div>Billed by<span>{b.by||'—'}</span></div>
          <div>Status{chip(b)}</div>
          {b.balance>0&&<div>Due date<span>{dateLabel(b.due)}</span></div>}
        </div>}
        {b.kind==='invoice'&&b.balance>0&&w.permissions.write.includes('payments')&&<button className="pos-outline bill-pay"
          onClick={()=>{form({type:'payment',customerId:b.customerId,invoiceId:b.id})}}><Wallet size={17}/>Record payment</button>}
        <div className="bill-buttons">
          {b.kind==='draft'?b.order&&<><button className="pos-outline" onClick={()=>inspect('order',b.order!)}><ClipboardList size={18}/>Order details</button>{w.permissions.write.includes('orders')&&<button className="pos-primary" onClick={()=>navigate('pos/orders','draft='+b.order!.id)}><ReceiptText size={18}/>Bill this draft</button>}</>:
          <PrintBill invoiceId={b.id} className="pos-outline"/>}
          {b.kind==='invoice'&&b.invoice?.orderId&&<WaBill w={w} orderId={b.invoice.orderId} className="pos-primary" fallback={w.permissions.write.includes('whatsapp')?<button className="pos-primary" disabled={!canShare}
            title={canShare?'Preview a simulated WhatsApp message':'Customer is paused, opted out or inactive'}
            onClick={()=>{form({type:'message',customerId:b.customerId,message})}}><MessageCircle size={18}/>Share on WhatsApp</button>:null}/>}
        </div>
      </div>
    </section>;
  }
  const shown=all.find(b=>b.id===selection);
  if(shown&&opened)return <div className="bill-inline"><button className="pos-outline" onClick={()=>showBill(false)}>← All bills</button>{details(shown)}</div>;
  return <div className="billing-layout">
    <div className="bill-left">
      <div className="bill-stats" aria-label={'Totals for '+period}>
        {stats.map(([Icon,name,value,note])=><div key={name} className="pos-panel"><span><Icon size={26}/></span>
          <div>{name} <small>· {period}</small><strong>{value}</strong><small>{note}</small></div></div>)}
      </div>
      <section className="pos-panel bill-list">
        <div className="bill-head"><h2>Bills</h2><span aria-live="polite">{rows.length} {rows.length===1?'bill':'bills'} · {rupees(rows.reduce((t,b)=>t+b.amount,0))}</span></div>
        <div className="bill-filterbar">
          <PosSearch placeholder="Search bill, order, customer, phone or product" value={f.q} change={q=>update({q})}/>
          <label className="bill-select"><CalendarDays size={17}/><select aria-label="Date" value={f.period} onChange={e=>update({period:e.target.value})}>
            {periods.map(([v,text])=><option key={v} value={v}>{text}</option>)}</select></label>
          <label className="bill-select"><Wallet size={17}/><select aria-label="Paid by" value={f.method} onChange={e=>update({method:e.target.value})}>
            <option value="">Any payment method</option>{PAY_METHODS.map(m=><option key={m} value={m}>Paid by {m}</option>)}<option value="Not paid">Not paid yet</option></select></label>
          <label className="bill-select"><ArrowDownUp size={17}/><select aria-label="Sort" value={f.sort} onChange={e=>update({sort:e.target.value})}>
            {sorts.map(([v,text])=><option key={v} value={v}>{text}</option>)}</select></label>
          <button className={'pos-outline'+(more?' active':'')} aria-expanded={more} onClick={()=>showMore(!more)}><SlidersHorizontal size={17}/>More filters{extra?' ('+extra+')':''}</button>
          <button className="pos-outline" disabled={!rows.length} onClick={()=>exportBills(rows)}><Download size={18}/>Export</button>
        </div>
        {f.period==='custom'&&<div className="bill-more bill-range">
          <label>From<input type="date" value={f.from} max={f.to||undefined} onChange={e=>update({from:e.target.value})}/></label>
          <label>To<input type="date" value={f.to} min={f.from||undefined} onChange={e=>update({to:e.target.value})}/></label>
        </div>}
        {more&&<div className="bill-more">
          <label>Customer<select value={f.customer} onChange={e=>update({customer:e.target.value})}><option value="">All customers</option>
            {customers.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          <label>Product<select value={f.product} onChange={e=>update({product:e.target.value})}><option value="">All products</option>
            {products.map(p=><option key={p}>{p}</option>)}</select></label>
          <label>Billed by<select value={f.by} onChange={e=>update({by:e.target.value})}><option value="">Anyone</option>
            {billers.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          <label>Amount (₹)<span className="bill-amount">
            <input inputMode="decimal" aria-label="Minimum amount" placeholder="Min" value={f.min} onChange={e=>{if(/^\d{0,8}(\.\d{0,2})?$/.test(e.target.value))update({min:e.target.value})}}/>–
            <input inputMode="decimal" aria-label="Maximum amount" placeholder="Max" value={f.max} onChange={e=>{if(/^\d{0,8}(\.\d{0,2})?$/.test(e.target.value))update({max:e.target.value})}}/></span></label>
        </div>}
        {chips.length>0&&<div className="bill-chips">{chips.map(([text,patch])=><button key={text} onClick={()=>update(patch)} aria-label={'Remove filter '+text}>{text}<X size={14}/></button>)}
          <button className="bill-clear" onClick={()=>update({...noFilters,status:f.status})}>Clear all</button></div>}
        <div className="bill-tabs" role="tablist" aria-label="Bill status">
          {tabs.map(st=><button key={st} role="tab" aria-selected={st===f.status} aria-pressed={st===f.status} onClick={()=>update({status:st})}>{st==='All'?'All bills':st==='Draft'?'Drafts':st} ({count(st)})</button>)}
        </div>
        <div className="bill-table">
          <div className="bill-row bill-heading">{['Bill No.','Customer / Store','Order · Billed by','Date','Amount','Payment','Status','Actions'].map(h=><span key={h}>{h}</span>)}</div>
          {visible.map(b=><div key={b.id} className={'bill-row'+(b.kind==='draft'?' draft':'')+(selection===b.id?' selected':'')} onClick={()=>view(b)}>
            <button onClick={e=>{e.stopPropagation();view(b)}}>{b.number||'Draft'}</button>
            <span><b>{b.customerName}</b><span>{b.customer&&customerCode(b.customer)}</span></span>
            <span>{b.orderNumber}{b.by&&<span>{b.by}</span>}</span><span>{dateLabel(b.date)}<span>{time(b)}</span></span>
            <strong>{rupees(b.amount)}</strong><span>{b.method}</span>{chip(b)}
            <div className="bill-actions" onClick={e=>e.stopPropagation()}>
              <button aria-label={'View '+(b.number||b.orderNumber)} onClick={()=>view(b)}><Eye size={19}/></button>
              {b.kind==='invoice'?<button aria-label={'Print '+b.number} title={'Print '+b.number} onClick={()=>printBill(b.id).catch(()=>window.open(billPage(b.id),'_blank','noopener'))}><Printer size={18}/></button>:<span/>}
              {b.order&&<button aria-label={'Order details for '+(b.number||b.orderNumber)} title="Order details and actions" onClick={()=>{select(b.id);inspect('order',b.order!)}}><Ellipsis size={20}/></button>}
            </div>
          </div>)}
          {!visible.length&&<div className="pos-empty">{all.length?'No bills match these filters.':'No bills yet. Bills saved from the Orders tab appear here.'}
            {chips.length>0&&<button className="pos-outline" onClick={()=>update({...noFilters})}>Clear filters</button>}</div>}
        </div>
        {rows.length>size&&<div className="bill-paging"><button disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button>
          {current+1} / {pages}<button disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</button></div>}
      </section>
    </div>
  </div>;
}
