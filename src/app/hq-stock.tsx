// Inventory → Stock from Head Office (franchises only). The one thing a franchise does with Head Office: ask for
// stock, in one sheet. Head Office bills it, sends it by courier, and it goes into the franchise's stock by itself;
// this page shows each request and, once it is sent, the courier and LR number. Head Office's side is
// Franchises → Stock Requests (src/app/franchises.tsx).
import {useState,useEffect} from 'react';
import {Send,Plus,Clock,PackageCheck,Search,X,Check,AlertTriangle,Info,Ban,Package,Minus} from 'lucide-react';
import {type Props} from './pages';
import {dateLabel,count} from './types';
import {Grid} from './inventory';
import {Btn,Modal,Selector,Tabs,Hero,money,tag,usePersist,gridCols,Head,Empty} from './kit';
import {clock} from './finance-model';
import {requestLabel,requestUnits,isSent,isClosed} from './franchise-model';
import './finance.css';
import './franchises.css';

type Item=Record<string,any>;
const HQ='Head Office';
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
const match=(q:string,...parts:any[])=>!q||parts.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const day=(at:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(at));
const when=(at?:string)=>at?dateLabel(day(at))+', '+clock(at):'';
const inTab=(r:Item,t:string)=>t==='All'||(t==='Waiting'?r.status==='Requested':t==='Sent'?isSent(r):isClosed(r));
const MAX_LINES=30;

export function HeadOfficeStock(p:Props){
 const {w,params}=p;
 const all:Item[]=((w as Item).hqRequests||[]).slice().reverse();
 const canAsk=w.permissions.write.includes('inventory');
 const [f,set]=usePersist('hq-stock-'+w.user.id,{tab:'Waiting'});
 const [dialog,setDialog]=useState<any>(null);
 const query=params.toString();
 useEffect(()=>{if(params.get('new')==='request'&&canAsk)setDialog({type:'ask'})},[query]);// eslint-disable-line react-hooks/exhaustive-deps
 // Declined requests get a tab only when there are some.
 const tabs=['Waiting','Sent',...(all.some(isClosed)?['Declined']:[]),'All'];
 const tab=tabs.includes(f.tab)?f.tab:'Waiting';
 const label=(t:string)=>t+' ('+all.filter(r=>inTab(r,t)).length+')';
 const month=w.today.slice(0,7);
 const sentThisMonth=all.filter(r=>isSent(r)&&r.dispatch?.at&&day(r.dispatch.at).slice(0,7)===month);
 const ask=canAsk&&<Btn primary icon={Plus} onClick={()=>setDialog({type:'ask'})}>Request stock</Btn>;
 const cols=[
  ['number','Request',(r:Item)=><span><b>{r.number}</b><small className="cu-sub">{dateLabel(r.date)} · {r.requestedBy}</small></span>],
  ['lines','Products',(r:Item)=><span>{r.lines.slice(0,2).map((l:Item)=>l.name).join(', ')}{r.lines.length>2?' +'+(r.lines.length-2):''}<small className="cu-sub">{count(requestUnits(r))} asked{r.dispatch?' · '+count(requestUnits(r,'sent'))+' sent':''}</small></span>],
  ['neededBy','Needed by',(r:Item)=>r.neededBy?dateLabel(r.neededBy):'—'],
  ['status','Status',(r:Item)=>tag(requestLabel(r.status))],
  ['courier','Courier',(r:Item)=>r.dispatch?<span>{r.dispatch.courier}<small className="cu-sub">{r.dispatch.tracking||''}</small></span>:'—'],
  ['value','Value',(r:Item)=>r.dispatch?money(r.dispatch.amount):'—'],
 ];
 return <div className="iv pu cu fin fr">
  <Head title="Stock from Head Office">{ask}</Head>
  <Hero title="Your stock requests" Icon={Send} desc="Ask for what you need. Once Head Office sends it, it is in your stock." stats={[
   ['Waiting',count(all.filter(r=>r.status==='Requested').length),Clock,'Not sent yet'],
   ['Sent this month',count(sentThisMonth.length),PackageCheck,money(sum(sentThisMonth,r=>r.dispatch?.amount))+' of stock']]}/>
  <Tabs choices={tabs.map(label)} current={label(tab)} change={(t:string)=>set({tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title={tab} cols={gridCols(cols)} rows={all.filter(r=>inTab(r,tab))} limit={15} open={(r:Item)=>setDialog({type:'request',id:r.id})}
   empty={<Empty icon={Send} title={all.length?'No requests here':'No requests yet'} text="Ask Head Office for the stock you need. Once they send it, it goes into your stock by itself." action={all.length?null:ask}/>}/>
  {dialog?.type==='ask'&&<AskStock p={p} close={()=>setDialog(null)}/>}
  {dialog?.type==='request'&&<RequestView p={p} id={dialog.id} close={()=>setDialog(null)}/>}
 </div>;
}

/** One sheet: every Head Office product with a quantity box; type how many of each you need. */
function AskStock({p,close}:{p:Props;close:()=>void}){
 const {w,command}=p;
 const catalogue:Item[]=(w as Item).hqCatalogue||[];
 // What the franchise has now, in the unit it asks in: a box of 6 that uses loose eggs counts whole boxes.
 const have=(id:string)=>{
  const p=(w.products||[]).find((x:Item)=>x.id===id);if(!p)return null;
  const shared=p.stockId&&p.stockId!==p.id,s=(w.stock||[]).find((x:Item)=>x.id===(shared?p.stockId:p.id));if(!s)return null;
  return {n:shared?Math.floor((s.available||0)/(Number(p.conversion)||1)):s.available||0,low:!shared&&s.reorder!=null&&s.available<s.reorder};
 };
 const [qty,setQty]=useState<Record<string,string>>({});
 const [q,setQ]=useState(''),[cat,setCat]=useState(''),[only,setOnly]=useState(false);
 const [neededBy,setNeededBy]=useState(''),[note,setNote]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState<Item|null>(null);
 const picked=catalogue.filter(c=>Number(qty[c.id])>0);
 const cats=[...new Set(catalogue.map(c=>c.category).filter(Boolean))].sort();
 const shown=catalogue.filter(c=>(!only||Number(qty[c.id])>0)&&(!cat||c.category===cat)&&match(q,c.name,c.category,c.subcategory));
 const bad=Object.values(qty).some(v=>v!==''&&(!Number.isInteger(Number(v))||Number(v)<0));
 const problem=bad?'Quantities must be whole numbers':!picked.length?'Type how many you need of at least one product':picked.length>MAX_LINES?`Up to ${MAX_LINES} products in one request; send the rest as another`:'';
 const step=(id:string,d:number)=>setQty({...qty,[id]:String(Math.max(0,(Number(qty[id])||0)+d)||'')});
 async function send(){
  setBusy(true);setError('');
  const res=await command('stockRequest',{lines:picked.map(c=>({productId:c.id,qty:Number(qty[c.id])})),neededBy,note:note.trim()});
  setBusy(false);
  if(res?.failed)setError(res.error);else setDone(res);
 }
 if(done)return <Modal title="Request sent" Icon={Check} desc={done.number} onClose={close} actions={<Btn primary icon={Check} onClick={close}>Done</Btn>}>
  <div className="fin-form tm-done"><p><b>{done.number}</b> for {done.lines.length} products went to {HQ}. When they send it, it goes into your stock and you see the courier here.</p></div></Modal>;
 return <Modal wide title="Request stock from Head Office" Icon={Send} desc="Type how many you need of each product" onClose={close}
  actions={<><span className="fr-picked">{picked.length?`${picked.length} products · ${count(sum(picked,c=>Number(qty[c.id])))} in all`:'Nothing chosen yet'}</span>
   <Btn icon={X} onClick={close}>Cancel</Btn><Btn primary icon={Send} disabled={!!problem||busy} title={problem} onClick={send}>{busy?'Sending…':'Send request'}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="iv-filter fr-ask-filter">
   <label className="iv-search"><Search size={17}/><input autoFocus placeholder="Search products" aria-label="Search products" value={q} onChange={e=>setQ(e.target.value)}/></label>
   {cats.length>1&&<Selector title="Category" options={cats} blank="All categories" value={cat} onChange={(e:any)=>setCat(e.target.value)}/>}
   <label className="fr-switch"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/><span>Only chosen ({picked.length})</span></label>
  </div>
  {!catalogue.length?<Empty icon={Package} title="No products yet" text={HQ+' has no products to send yet.'}/>:
   <div className="fr-sheet" role="table" aria-label="Products to ask for">
    <div className="fr-sheet-head" role="row"><span>Product</span><span>You have</span><span>How many you need</span></div>
    {shown.map(c=>{const s=have(c.id),n=qty[c.id]||'';return <div key={c.id} role="row" className={Number(n)>0?'on':''}>
     <span className="fr-prod">{c.image?<img src={c.image} alt="" loading="lazy"/>:<i><Package/></i>}<span><b>{c.name}</b><small>{[c.category,c.unit].filter(Boolean).join(' · ')}</small></span></span>
     <span className={s?.low?'cu-due':''}>{s?count(s.n)+' '+c.unit:'—'}</span>
     <span className="fr-qty"><button type="button" aria-label={'One less '+c.name} onClick={()=>step(c.id,-1)}><Minus/></button>
      <input type="number" min="0" step="1" inputMode="numeric" placeholder="0" aria-label={'How many '+c.name} value={n} onChange={e=>setQty({...qty,[c.id]:e.target.value})}/>
      <button type="button" aria-label={'One more '+c.name} onClick={()=>step(c.id,1)}><Plus/></button><small>{c.unit}</small></span>
    </div>})}
    {!shown.length&&<p className="fin-muted">No product matches.</p>}
   </div>}
  <div className="fin-grid">
   <label>Needed by (optional)<input type="date" value={neededBy} min={w.today} onChange={e=>setNeededBy(e.target.value)}/></label>
   <label>Note for {HQ} (optional)<input value={note} maxLength={500} placeholder="e.g. Need it before the weekend" onChange={e=>setNote(e.target.value)}/></label>
  </div>
 </Modal>;
}

/** One request, to look at: what was asked, what was sent, by which courier. Nothing to do here. */
function RequestView({p,id,close}:{p:Props;id:string;close:()=>void}){
 const r=((p.w as Item).hqRequests||[]).find((x:Item)=>x.id===id);
 if(!r)return <Modal title="Request not found" light onClose={close} actions={<Btn icon={X} onClick={close}>Close</Btn>}><p>This request is no longer here.</p></Modal>;
 const d=r.dispatch;
 const facts:[string,any][]=[['Asked by',r.requestedBy+' · '+dateLabel(r.date)],['Needed by',r.neededBy?dateLabel(r.neededBy):'Not given'],['Status',tag(requestLabel(r.status))]];
 if(d)facts.push(['Courier',d.courier+(d.tracking?' · '+d.tracking:'')],['Sent',when(d.at)],['Value',money(d.amount)]);
 return <Modal wide title={'Stock request '+r.number} Icon={Send} desc={r.lines.length+' products from '+HQ} onClose={close}
  actions={<Btn primary icon={Check} onClick={close}>Done</Btn>}>
  <div className="iv-fields pu-figures">{facts.map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  {r.note&&<div className="iv-note"><Info/><span>Your note: {r.note}</span></div>}
  {r.declined&&<div className="iv-note pl-warn"><Ban/><span>{HQ} declined this: {r.declined.reason}</span></div>}
  {isSent(r)&&<div className="iv-note"><PackageCheck/><span>{r.delivered?'Added to your stock'+(r.delivered.location?' at '+r.delivered.location:'')+' when it was sent.':r.receipt?'Added to your stock on '+when(r.receipt.at)+'.':'Being added to your stock.'}</span></div>}
  <div className="fin-lines fr-sent"><div className="fin-lines-head"><span>Product</span><span>Asked</span><span>Sent</span><span>Rate</span><span>Amount</span></div>
   {r.lines.map((l:Item)=><div key={l.productId}><span><b>{l.name}</b><small>{l.unit}</small></span><span>{count(l.qty)}</span><span>{l.sent==null?'—':count(l.sent)}</span>
    <span>{l.rate?money(l.rate):'—'}</span><strong>{l.sent?money(l.sent*l.rate):'—'}</strong></div>)}
   {d?.charges>0&&<div className="fr-charges"><span>Courier charges</span><span/><span/><span/><strong>{money(d.charges)}</strong></div>}</div>
  <section className="iv-box"><h2>What happened</h2><ol className="fr-steps">{(r.history||[]).map((h:Item,i:number)=><li key={i}><b>{h.step==='Dispatched'?'Sent':h.step}</b><span>{when(h.at)}{h.by?' · '+h.by:''}</span>{h.note&&<em>{h.note}</em>}</li>)}</ol></section>
 </Modal>;
}
