// WhatsApp → Usage & Billing: messages and Meta's likely charge for each outlet (Head Office and every franchise),
// from Meta's delivery ticks and the rates in WhatsApp → Settings. Meta's own invoice is the final word.
import React,{useState} from 'react';
import {Send,CheckCheck,Inbox,IndianRupee,AlertTriangle,Info,BarChart3} from 'lucide-react';
import {type Props} from './pages';
import {count} from './types';
import {Hero,Head,Selector,ExportMenu,Empty,usePersist} from './kit';
import {PERIODS,periodRange} from './finance-model';
import {wa,rupees4,type Item} from './wa-api';
import {useLoad} from './whatsapp';

const CATS=[['marketing','Marketing'],['utility','Utility'],['authentication','Authentication'],['service','Service']];
const add=(a:Item,b:Item)=>{for(const k of ['sent','delivered','read','failed','received','billable','free','cost'])a[k]=(a[k]||0)+(b[k]||0);return a};
const pct=(a:number,b:number)=>b?Math.round(a*100/b)+'%':'—';

const dayName=(day:string)=>new Date(day+'T00:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
export function WaUsage({w}:Props){
 const [f,setF]=usePersist<Item>('wa-usage',{period:'This month',from:'',to:''});
 const range=f.period==='Custom'&&f.from&&f.to?{from:f.from,to:f.to}:periodRange(f.period==='Custom'?'This month':f.period,w.today);
 const [d,error]=useLoad<Item>(()=>wa(`usage?from=${range.from}&to=${range.to}`),[range.from,range.to]);
 const [open,setOpen]=useState('');
 if(error)return <div className="iv-error" role="alert"><AlertTriangle/>{error}</div>;
 const rows:Item[]=d?.rows||[],gst=Number(d?.gst??18);
 const total=rows.reduce((a,r)=>add(a,r),{} as Item);
 const out=(r:Item)=>r.category!=='received';
 const byOutlet=(d?.outlets||[]).map((o:Item)=>{
  const mine=rows.filter(r=>r.outlet===o.id),t=mine.reduce((a,r)=>add(a,r),{} as Item);
  const cat=Object.fromEntries(CATS.map(([k])=>[k,mine.filter(r=>r.category===k).reduce((a,r)=>add(a,r),{} as Item)]));
  return {...o,...t,cat,tax:Math.round((t.cost||0)*gst/100)};
 });
 const sent=rows.filter(out).reduce((n,r)=>n+(r.sent||0),0),delivered=rows.filter(out).reduce((n,r)=>n+(r.delivered||0),0);
 const cost=total.cost||0,withTax=cost+Math.round(cost*gst/100);
 const days=[...new Set(rows.map(r=>r.day))].sort().reverse();
 const cols=[['name','Outlet'],['sent','Sent'],['delivered','Delivered'],['read','Read'],['failed','Failed'],['received','Received'],['billable','Charged'],['free','Free'],['cost','Before GST'],['tax','GST'],['total','Total']];
 const exportRows=byOutlet.map((o:Item)=>({...o,cost:(o.cost||0)/10000,tax:(o.tax||0)/10000,total:((o.cost||0)+(o.tax||0))/10000}));
 return <>
  <Hero stats={[['Messages sent',count(sent),Send,pct(delivered,sent)+' delivered'],['Read',count(rows.filter(out).reduce((n,r)=>n+(r.read||0),0)),CheckCheck,pct(rows.filter(out).reduce((n,r)=>n+(r.read||0),0),sent)+' of sent'],
    ['Received',count(total.received||0),Inbox,'Customers\' messages'],['Likely charge',rupees4(withTax),IndianRupee,`${rupees4(cost)} + ${gst}% GST`]]}/>
  <Head title={range.from===range.to?dayName(range.from):`${dayName(range.from)} – ${dayName(range.to)}`}>
   <Selector title="Dates" options={PERIODS} value={f.period} onChange={(e:any)=>setF({...f,period:e.target.value,...(e.target.value==='Custom'&&!f.from?{from:w.today.slice(0,8)+'01',to:w.today}:{})})}/>
   {f.period==='Custom'&&<><label>From<input type="date" value={f.from} max={w.today} onChange={e=>setF({...f,from:e.target.value})}/></label><label>To<input type="date" value={f.to} max={w.today} onChange={e=>setF({...f,to:e.target.value})}/></label></>}
   <ExportMenu title="WhatsApp usage" cols={cols} rows={exportRows}/>
  </Head>
  {!d?<p role="status">Loading…</p>:!rows.length?<Empty icon={BarChart3} title="No messages in these dates" text="Once the number is connected, every message sent and received is counted here by outlet."/>:<>
   <div className="iv-box wa-table-box"><table className="wa-table"><thead><tr>{cols.map(([k,l])=><th key={k}>{l}</th>)}</tr></thead>
    <tbody>{byOutlet.map((o:Item)=><React.Fragment key={o.id}><tr className="wa-click" onClick={()=>setOpen(open===o.id?'':o.id)}><td><b>{o.name}</b></td><td>{count(o.sent||0)}</td><td>{count(o.delivered||0)}</td><td>{count(o.read||0)}</td>
      <td className={o.failed?'wa-bad':''}>{count(o.failed||0)}</td><td>{count(o.received||0)}</td><td>{count(o.billable||0)}</td><td>{count(o.free||0)}</td><td>{rupees4(o.cost||0)}</td><td>{rupees4(o.tax)}</td><td><b>{rupees4((o.cost||0)+o.tax)}</b></td></tr>
     {open===o.id&&<tr className="wa-sub"><td colSpan={cols.length}><div className="wa-cats">{CATS.map(([k,l])=>{const c=o.cat[k];return <div key={k}><b>{l}</b><span>{count(c.sent||0)} sent · {count(c.billable||0)} charged</span><strong>{rupees4(c.cost||0)}</strong></div>})}</div></td></tr>}</React.Fragment>)}</tbody>
    <tfoot><tr><td>All outlets</td><td>{count(sent)}</td><td>{count(delivered)}</td><td>{count(rows.filter(out).reduce((n,r)=>n+(r.read||0),0))}</td><td>{count(total.failed||0)}</td><td>{count(total.received||0)}</td><td>{count(total.billable||0)}</td><td>{count(total.free||0)}</td><td>{rupees4(cost)}</td><td>{rupees4(withTax-cost)}</td><td>{rupees4(withTax)}</td></tr></tfoot></table>
    <p className="fin-muted"><Info size={15}/> Click an outlet to see marketing, utility, authentication and service messages. Meta charges when a message is delivered; replies within 24 hours of a customer's message are free.</p></div>
   <div className="iv-box"><h2 className="wa-h2"><Send/>Day by day</h2><div className="wa-days">{days.map(day=>{const t=rows.filter(r=>r.day===day).reduce((a,r)=>add(a,r),{} as Item),s=rows.filter(r=>r.day===day&&out(r)).reduce((n,r)=>n+(r.sent||0),0);
    return <div key={day}><b>{dayName(day)}</b><span>{count(s)} sent · {count(t.received||0)} received{t.failed?` · ${count(t.failed)} failed`:''}</span><strong>{rupees4(t.cost||0)}</strong></div>})}</div></div>
  </>}
 </>;
}
