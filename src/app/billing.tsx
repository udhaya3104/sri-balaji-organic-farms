import React,{useEffect,useState} from 'react';
import {CalendarDays,Check,CircleAlert,ClipboardList,Download,Ellipsis,Eye,FileText,MessageCircle,
  Printer,ReceiptText,Store,Wallet} from 'lucide-react';
import {PosSearch} from './pos-search';

import {customerCode,invoiceLines,net,statusOf} from './pos-model';
import {dateLabel,rupees,type RecordData} from './types';
import type {Props} from './pages';

const printPath=(i:RecordData)=>'/api/invoices/'+i.id+'/print';
const time=(i:RecordData)=>new Date(i.createdAt).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'});
const chip=(i:RecordData)=><span className={'bill-chip '+statusOf(i)}>{statusOf(i)}</span>;

function exportInvoices(rows:RecordData[]){
  const quote=(cell:unknown)=>{
    const s=String(cell??'');
    return '"'+(/^[\s]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
  };
  const entries=[
    ['Invoice','Customer','Order','Date','Due','Subtotal (INR)','Discount','Charges','Tax','Credits','Total (INR)','Paid','Balance','Payment','Status'],
    ...rows.map(i=>[i.number,i.customerName,i.order?.number,i.date,i.due,
      ...[i.subtotal,i.discount,i.charges,i.tax,i.credit,net(i),i.paid,i.balance].map(n=>((n||0)/100).toFixed(2)),i.method,statusOf(i)])
  ];
  const csv=entries.map(row=>row.map(quote).join(',')).join('\r\n');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
  link.download='invoices.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export function Billing({w,params,form,inspect}:Props){
  const target=params.get('invoice'),orderId=params.get('order');
  const [search,setSearch]=useState(''),[status,setStatus]=useState('All Invoices');
  const [period,setPeriod]=useState('All dates');
  const [selection,select]=useState<string|null>(null);
  const [opened,showInvoice]=useState(false);
  const [page,setPage]=useState(0);
  const byId=(rows:RecordData[])=>new Map(rows.map(r=>[r.id,r]));
  const customers=byId(w.customers),orders=byId(w.orders),products=byId(w.products),payments=byId(w.payments);
  const methods=new Map<string,Set<string>>();
  for(const a of w.allocations){
    const pay=payments.get(a.paymentId);
    if(!pay||pay.reversed)continue;
    if(!methods.has(a.invoiceId))methods.set(a.invoiceId,new Set());
    methods.get(a.invoiceId)!.add(pay.method);
  }
  const invoices:RecordData[]=w.invoices.map((i:RecordData)=>({...i,customer:customers.get(i.customerId),order:orders.get(i.orderId),
    method:[...(methods.get(i.id)||[])].join(', ')||(i.paid?'Restricted':'—')}))
    .sort((a:RecordData,b:RecordData)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));
  const requested=invoices.find(i=>i.id===target||i.orderId===orderId);
  const size=10;
  function reset(){setPage(0);select(null);showInvoice(false)}
  useEffect(()=>{
    setSearch('');setPeriod('All dates');setStatus('All Invoices');
    select(requested?.id??null);
    setPage(requested?Math.floor(invoices.indexOf(requested)/size):0);
    showInvoice(!!requested);
  },[requested?.id,target,orderId]);
  const today=invoices.filter(i=>i.date===w.today);
  const stats=[
    [ReceiptText,"Today's Billing",rupees(today.reduce((s,i)=>s+net(i),0))],
    [FileText,'Invoices',today.length],
    [Check,'Collected',rupees(today.reduce((s,i)=>s+i.paid,0))],
    [CircleAlert,'Outstanding',rupees(today.reduce((s,i)=>s+i.balance,0))]
  ] as const;
  const filtered=invoices.filter(i=>{
    const days=(Date.parse(w.today)-Date.parse(i.date))/86400000;
    return (period==='All dates'||(days>=0&&days<(period==='Today'?1:period==='Last 7 days'?7:30)))
      && [i.number,i.order?.number,i.customerName,i.customer?.phone,i.customer&&customerCode(i.customer)].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });
  const byStatus=(s:string)=>s==='All Invoices'?filtered:filtered.filter(i=>statusOf(i)===s);
  const rows=byStatus(status);
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/size)-1));
  const visible=rows.slice(current*size,(current+1)*size);
  const selected=visible.find(i=>i.id===selection)||visible[0];
  function view(i:RecordData){
    select(i.id);
    showInvoice(true);window.scrollTo(0,0);
  }
  function details(i:RecordData){
    const lines=invoiceLines(i.items);
    const nameOf=(id:string)=>i.items.find((x:RecordData)=>x.productId===id)?.productName||products.get(id)?.name;
    const canShare=i.customer?.active!==false&&i.customer?.consent&&!i.customer?.paused;
    const message=[i.businessName+' · '+i.number+' · '+dateLabel(i.date),i.customerName,
      ...lines.map(l=>nameOf(l.id)+' · '+l.qty+' '+l.unit+' × '+rupees(l.rate)+' = '+rupees(l.amount)),
      'Total '+rupees(net(i))+' · Paid '+rupees(i.paid),'Balance '+rupees(i.balance)+' · Due '+dateLabel(i.due)].join('\n');
    return <section className="pos-panel invoice-details">
      <h2>Invoice Details</h2>
      <div className="invoice-body">
        <div className="bill-between"><h2>{i.number}</h2>{chip(i)}</div>
        <div className="invoice-who"><span className="store-icon"><Store/></span>
          <div><b>{i.customerName}</b>{i.customer&&customerCode(i.customer)}</div>
          <div><span><CalendarDays size={16}/>{dateLabel(i.date)}</span><span><ClipboardList size={16}/>{i.order?.number}</span></div>
        </div>
        <div className="bill-items"><div><span>Item</span><span>Qty × Rate</span><span>Amount</span></div>
          {lines.map((l,index)=><div key={index}><span>{nameOf(l.id)}<small>{l.unit}</small></span><span>{l.qty} × {rupees(l.rate)}</span><span>{rupees(l.amount)}</span></div>)}
        </div>
        <div className="bill-summary">
          <div>Subtotal<span>{rupees(i.subtotal)}</span></div>
          <div className="bill-saving">Discount<span>− {rupees(i.discount)}</span></div>
          {!!i.charges&&<div>Charges<span>{rupees(i.charges)}</span></div>}
          {!!i.tax&&<div>Tax<span>{rupees(i.tax)}</span></div>}
          {!!i.credit&&<div>Credits<span>− {rupees(i.credit)}</span></div>}
          <div className="pos-total">Total<span>{rupees(net(i))}</span></div>
          <div>Paid<span>{rupees(i.paid)}</span></div>
          <div>Balance<span>{rupees(i.balance)}</span></div>
        </div>
        <div className="bill-summary">
          <div>Payment Method<span>{i.method}</span></div>
          <div>Status{chip(i)}</div>
          {i.balance>0&&<div>Due date<span>{dateLabel(i.due)}</span></div>}
        </div>
        {i.balance>0&&w.permissions.write.includes('payments')&&<button className="pos-outline bill-pay"
          onClick={()=>{form({type:'payment',customerId:i.customerId,invoiceId:i.id})}}><Wallet size={17}/>Record payment</button>}
        <div className="bill-buttons">
          <a className="pos-outline" href={printPath(i)} target="_blank" rel="noreferrer"><Printer size={18}/>Print Invoice</a>
          {w.permissions.write.includes('whatsapp')&&<button className="pos-primary" disabled={!canShare}
            title={canShare?'Preview a simulated WhatsApp message':'Customer is paused, opted out or inactive'}
            onClick={()=>{form({type:'message',customerId:i.customerId,message})}}><MessageCircle size={18}/>Share on WhatsApp</button>}
        </div>
      </div>
    </section>;
  }
  if(selected&&opened)return <div className="bill-inline"><button className="pos-outline" onClick={()=>showInvoice(false)}>← All invoices</button>{details(selected)}</div>;
  return <div className="billing-layout">
    <div className="bill-left">
      <div className="bill-stats" aria-label="Today’s invoices and amounts paid against them">
        {stats.map(([Icon,label,value])=><div key={label} className="pos-panel"><span><Icon size={26}/></span><div>{label}<strong>{value}</strong></div></div>)}
      </div>
      <section className="pos-panel bill-list">
        <h2>All Invoices</h2>
        <div className="bill-control">
          <div className="bill-tabs">
            {['All Invoices','Paid','Partial','Unpaid',...(byStatus('Credited').length||status==='Credited'?['Credited']:[])].map(s=>
              <button key={s} aria-pressed={s===status} onClick={()=>{reset();setStatus(s)}}>{s} ({byStatus(s).length})</button>)}
          </div>
          <div className="bill-period"><CalendarDays size={18}/><select aria-label="Invoice period" value={period} onChange={e=>{reset();setPeriod(e.target.value)}}>
            {['Today','Last 7 days','Last 30 days','All dates'].map(d=><option key={d}>{d}</option>)}</select></div>
        </div>
        <div className="bill-control"><PosSearch placeholder="Search invoice or customer..." value={search} change={s=>{reset();setSearch(s)}}/>
          <button className="pos-outline" disabled={!rows.length} onClick={()=>exportInvoices(rows)}><Download size={19}/>Export</button></div>
        <div className="bill-table">
          <div className="bill-row bill-heading">{['Invoice No.','Customer / Store','Order ID','Date','Amount','Payment','Status','Actions'].map(label=><span key={label}>{label}</span>)}</div>
          {visible.map(i=><div key={i.id} className={'bill-row'+(selected===i?' selected':'')} onClick={()=>view(i)}>
            <button onClick={e=>{e.stopPropagation();view(i)}}>{i.number}</button>
            <span><b>{i.customerName}</b><span>{i.customer&&customerCode(i.customer)}</span></span>
            <span>{i.order?.number}</span><span>{dateLabel(i.date)}<span>{time(i)}</span></span>
            <strong>{rupees(net(i))}</strong><span>{i.method}</span>{chip(i)}
            <div className="bill-actions" onClick={e=>e.stopPropagation()}>
              <button aria-label={'View '+i.number} onClick={()=>view(i)}><Eye size={19}/></button>
              <a href={printPath(i)} target="_blank" rel="noreferrer" aria-label={'Print '+i.number}><Printer size={18}/></a>
              {i.order&&<button aria-label={'Order details for '+i.number} title="Order details and actions" onClick={()=>{select(i.id);inspect('order',i.order)}}><Ellipsis size={20}/></button>}
            </div>
          </div>)}
          {!visible.length&&<div className="pos-empty">No matching invoices</div>}
        </div>
        {rows.length>size&&<div className="bill-paging"><button disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button>
          {current+1} / {Math.ceil(rows.length/size)}<button disabled={(current+1)*size>=rows.length} onClick={()=>setPage(current+1)}>Next</button></div>}
      </section>
    </div>

  </div>;
}
