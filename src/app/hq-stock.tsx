// Inventory → Stock from Head Office (franchises only). The franchise asks Head Office for stock in one sheet,
// sees what was sent and by which courier, and counts it in when it arrives: it then goes into their stock with
// Head Office's bill. Head Office's side is Franchises → Stock Requests (src/app/franchises.tsx).
import {useState,useEffect} from 'react';
import {Send,Plus,Truck,PackageCheck,Clock,Wallet,Search,SlidersHorizontal,Repeat2,X,Check,AlertTriangle,Info,Ban,Package,Minus} from 'lucide-react';
import {type Props} from './pages';
import {dateLabel,count} from './types';
import {Grid} from './inventory';
import {Btn,Modal,Selector,Tabs,Hero,money,tag,usePersist,gridCols,Head,Empty,Ask} from './kit';
import {clock} from './finance-model';
import {requestLabel,requestUnits} from './franchise-model';
import './finance.css';
import './franchises.css';

type Item=Record<string,any>;
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
const match=(q:string,...parts:any[])=>!q||parts.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const when=(at?:string)=>at?dateLabel(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(at)))+', '+clock(at):'';
const TABS=['Waiting','On the way','Received','Declined or cancelled','All'];
const inTab=(r:Item,t:string)=>t==='All'||(t==='Waiting'?r.status==='Requested':t==='On the way'?r.status==='Dispatched':t==='Received'?r.status==='Received':['Declined','Cancelled'].includes(r.status));
const MAX_LINES=30;

export function HeadOfficeStock(p:Props){
 const {w,params}=p;
 const hq='Head Office',hqName=(w as Item).franchise?.headOffice||hq;
 const all:Item[]=((w as Item).hqRequests||[]).slice().reverse();
 const canAsk=w.permissions.write.includes('inventory');
 const [f,set]=usePersist('hq-stock-'+w.user.id,{tab:'Waiting',q:''});
 const [dialog,setDialog]=useState<any>(null);
 const query=params.toString();
 useEffect(()=>{if(params.get('new')==='request'&&canAsk)setDialog({type:'ask'})},[query]);// eslint-disable-line react-hooks/exhaustive-deps
 const month=w.today.slice(0,7);
 const coming=all.filter(r=>r.status==='Dispatched');
 const received=all.filter(r=>r.status==='Received'&&String(r.receipt?.at||'').slice(0,7)===month);
 const owed=((w as Item).bills||[]).filter((b:Item)=>b.supplierId==='head-office'&&b.state!=='Void');
 const filtered=all.filter(r=>match(f.q,r.number,r.dispatch?.courier,r.dispatch?.tracking,...r.lines.map((l:Item)=>l.name)));
 const shown=filtered.filter(r=>inTab(r,f.tab));
 const label=(t:string)=>t+' ('+filtered.filter(r=>inTab(r,t)).length+')';
 const ask=canAsk&&<Btn primary icon={Plus} onClick={()=>setDialog({type:'ask'})}>Ask for stock</Btn>;
 const cols=[
  ['number','Request',(r:Item)=><span><b>{r.number}</b><small className="cu-sub">{dateLabel(r.date)} · {r.requestedBy}</small></span>],
  ['lines','Products',(r:Item)=><span>{r.lines.slice(0,2).map((l:Item)=>l.name).join(', ')}{r.lines.length>2?' +'+(r.lines.length-2):''}<small className="cu-sub">{count(requestUnits(r))} asked{r.dispatch?' · '+count(requestUnits(r,'sent'))+' sent':''}</small></span>],
  ['neededBy','Needed by',(r:Item)=>r.neededBy?dateLabel(r.neededBy):'—'],
  ['status','Status',(r:Item)=><span>{tag(requestLabel(r.status))}{r.receipt?.short&&<small className="cu-sub fr-neg">Some missing</small>}</span>],
  ['courier','Courier',(r:Item)=>r.dispatch?<span>{r.dispatch.courier}<small className="cu-sub">{r.dispatch.tracking||''}</small></span>:'—'],
  ['value','Bill',(r:Item)=>r.receipt?money(r.receipt.amount):r.dispatch?money(r.dispatch.amount):'—'],
 ];
 return <div className="iv pu cu fin fr">
  <Head title="Stock from Head Office">{ask}</Head>
  <Hero title="Your stock requests" Icon={Send} desc={hqName+' · ask, follow the courier, count it in'} stats={[
   ['Waiting for Head Office',count(all.filter(r=>r.status==='Requested').length),Clock,'Not sent yet'],
   ['On the way',count(coming.length),Truck,coming.length?'Count it in when it arrives':'Nothing on the way'],
   ['Received this month',count(received.length),PackageCheck,money(sum(received,r=>r.receipt?.amount))+' of stock'],
   ...(w.permissions.view.includes('suppliers')||w.permissions.view.includes('purchases')?[['Owed to Head Office',money(sum(owed,b=>b.balance)),Wallet,count(owed.filter((b:Item)=>b.balance>0).length)+' bills not paid']]:[])]}/>
  {coming.map(r=><button type="button" key={r.id} className="iv-note fr-waiting" onClick={()=>setDialog({type:'request',id:r.id})}><Truck/>
   <span><b>{r.number} is on the way</b> by {r.dispatch.courier}{r.dispatch.tracking?' · '+r.dispatch.tracking:''} · sent {when(r.dispatch.at)}. {canAsk?'Open it when the stock arrives to add it to your stock.':''}</span></button>)}
  <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
   <label className="iv-search"><Search size={17}/><input placeholder="Search request, product or courier" aria-label="Search" value={f.q} onChange={e=>set({...f,q:e.target.value})}/></label>
   <Btn icon={Repeat2} onClick={()=>set({tab:f.tab,q:''})}>Clear</Btn></div>
  <Tabs choices={TABS.map(label)} current={label(f.tab)} change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title={f.tab} cols={gridCols(cols)} rows={shown} limit={15} open={(r:Item)=>setDialog({type:'request',id:r.id})}
   empty={<Empty icon={Send} title={all.length?'No requests here':'No requests yet'} text={'Ask '+hq+' for the stock you need. They send it with a bill, and you count it in here when it arrives.'} action={all.length?null:ask}/>}/>
  {dialog?.type==='ask'&&<AskStock p={p} hq={hq} close={()=>setDialog(null)}/>}
  {dialog?.type==='request'&&<RequestView p={p} hq={hq} id={dialog.id} canAct={canAsk} close={()=>setDialog(null)}/>}
 </div>;
}

/** One sheet: every Head Office product with a quantity box; type how many of each you need. */
function AskStock({p,hq,close}:{p:Props;hq:string;close:()=>void}){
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
  <div className="fin-form tm-done"><p><b>{done.number}</b> for {done.lines.length} products went to {hq}. You see here when they send it and by which courier.</p></div></Modal>;
 return <Modal wide title={'Ask '+hq+' for stock'} Icon={Send} desc="Type how many you need of each product" onClose={close}
  actions={<><span className="fr-picked">{picked.length?`${picked.length} products · ${count(sum(picked,c=>Number(qty[c.id])))} in all`:'Nothing chosen yet'}</span>
   <Btn icon={X} onClick={close}>Cancel</Btn><Btn primary icon={Send} disabled={!!problem||busy} title={problem} onClick={send}>{busy?'Sending…':'Send request'}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="iv-filter fr-ask-filter">
   <label className="iv-search"><Search size={17}/><input autoFocus placeholder="Search products" aria-label="Search products" value={q} onChange={e=>setQ(e.target.value)}/></label>
   {cats.length>1&&<Selector title="Category" options={cats} blank="All categories" value={cat} onChange={(e:any)=>setCat(e.target.value)}/>}
   <label className="fr-switch"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/><span>Only chosen ({picked.length})</span></label>
  </div>
  {!catalogue.length?<Empty icon={Package} title="No products from Head Office" text={hq+' has no products to send yet.'}/>:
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
   <label>Note for {hq} (optional)<input value={note} maxLength={500} placeholder="e.g. Need it before the weekend" onChange={e=>setNote(e.target.value)}/></label>
  </div>
 </Modal>;
}

function RequestView({p,hq,id,canAct,close}:{p:Props;hq:string;id:string;canAct:boolean;close:()=>void}){
 const {w,command,navigate}=p;
 const r=((w as Item).hqRequests||[]).find((x:Item)=>x.id===id);
 const [got,setGot]=useState<Record<string,string>>(()=>Object.fromEntries((r?.lines||[]).filter((l:Item)=>l.sent>0).map((l:Item)=>[l.productId,String(l.sent)])));
 const [note,setNote]=useState(''),[ask,setAsk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 if(!r)return <Modal title="Request not found" light onClose={close} actions={<Btn icon={X} onClick={close}>Close</Btn>}><p>This request is no longer here.</p></Modal>;
 const coming=r.status==='Dispatched'&&canAct,sent=r.lines.filter((l:Item)=>l.sent>0);
 const bad=sent.find((l:Item)=>{const v=Number(got[l.productId]);return got[l.productId]===''||!Number.isInteger(v)||v<0||v>l.sent});
 const short=sent.some((l:Item)=>Number(got[l.productId])<l.sent);
 const amount=sum(sent,l=>(Number(got[l.productId])||0)*l.rate)+(r.dispatch?.charges||0);
 const problem=bad?`Enter 0 to ${bad.sent} for ${bad.name}`:!sent.some((l:Item)=>Number(got[l.productId])>0)?'Nothing arrived? Call '+hq+' instead':short&&!note.trim()?'Say what was missing or damaged':'';
 async function receive(){
  setBusy(true);setError('');
  const res=await command('stockRequestReceive',{id:r.id,note:note.trim(),lines:sent.map((l:Item)=>({productId:l.productId,received:Number(got[l.productId])}))});
  setBusy(false);if(res?.failed)setError(res.error);
 }
 async function cancel(why:string){
  setBusy(true);setError('');const res=await command('stockRequestCancel',{id:r.id,reason:why});setBusy(false);setAsk(false);if(res?.failed)setError(res.error);
 }
 const facts:[string,any][]=[['Asked by',r.requestedBy+' · '+dateLabel(r.date)],['Needed by',r.neededBy?dateLabel(r.neededBy):'Not given'],['Status',tag(requestLabel(r.status))]];
 if(r.dispatch)facts.push(['Courier',r.dispatch.courier+(r.dispatch.tracking?' · '+r.dispatch.tracking:'')],['Sent',when(r.dispatch.at)],['Head Office bill',r.dispatch.invoiceNumber+' · '+money(r.dispatch.amount)]);
 if(r.receipt)facts.push(['Counted in',when(r.receipt.at)+' · '+r.receipt.by],['Your bill',r.receipt.billNumber+' · '+money(r.receipt.amount)]);
 return <Modal wide title={'Stock request '+r.number} Icon={Send} desc={r.lines.length+' products from '+hq} onClose={close}
  actions={coming?<><Btn icon={X} onClick={close}>Close</Btn><Btn primary icon={PackageCheck} disabled={!!problem||busy} title={problem} onClick={receive}>{busy?'Adding…':'Add to my stock · '+money(amount)}</Btn></>
   :<>{r.status==='Requested'&&canAct&&<Btn icon={Ban} onClick={()=>setAsk(true)}>Cancel request</Btn>}
    {r.receipt&&<Btn icon={Wallet} onClick={()=>{close();navigate('purchases/bills')}}>Supplier bills</Btn>}<Btn primary icon={Check} onClick={close}>Done</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<Ask optional placeholder="Reason (optional)" label={`Cancel ${r.number}? ${hq} will not send it.`} busy={busy} onCancel={()=>setAsk(false)} confirm={cancel}/>}
  <div className="iv-fields pu-figures">{facts.map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  {r.note&&<div className="iv-note"><Info/><span>Your note: {r.note}</span></div>}
  {r.declined&&<div className="iv-note pl-warn"><Ban/><span>{hq} declined this: {r.declined.reason}</span></div>}
  {coming?<>
   <div className="iv-note"><PackageCheck/><span>Count what arrived. If something is missing or damaged, enter the number that came and say what happened; your bill from {hq} then covers only what arrived.</span></div>
   <div className="fin-lines fr-recv"><div className="fin-lines-head"><span>Product</span><span>Sent</span><span>Arrived</span><span>Rate</span><span>Amount</span></div>
    {sent.map((l:Item)=><div key={l.productId}><span><b>{l.name}</b><small>{l.unit}</small></span><span>{count(l.sent)}</span>
     <span><input type="number" min="0" max={l.sent} step="1" inputMode="numeric" aria-label={'Arrived '+l.name} value={got[l.productId]??''} onChange={e=>setGot({...got,[l.productId]:e.target.value})}/></span>
     <span>{money(l.rate)}</span><strong>{money((Number(got[l.productId])||0)*l.rate)}</strong></div>)}
    {r.dispatch?.charges>0&&<div className="fr-charges"><span>Courier charges</span><span/><span/><span/><strong>{money(r.dispatch.charges)}</strong></div>}</div>
   <div className="fin-grid"><label>{short?'What was missing or damaged':'Note (optional)'}<input value={note} maxLength={500} onChange={e=>setNote(e.target.value)}/></label></div>
  </>:<div className="fin-lines fr-sent"><div className="fin-lines-head"><span>Product</span><span>Asked</span><span>Sent</span><span>Arrived</span><span>Rate</span></div>
   {r.lines.map((l:Item)=><div key={l.productId}><span><b>{l.name}</b><small>{l.unit}</small></span><span>{count(l.qty)}</span><span>{l.sent==null?'—':count(l.sent)}</span>
    <span className={l.received!=null&&l.received<l.sent?'cu-due':''}>{l.received==null?'—':count(l.received)}</span><span>{l.rate?money(l.rate):'—'}</span></div>)}</div>}
  <section className="iv-box"><h2>What happened</h2><ol className="fr-steps">{(r.history||[]).map((h:Item,i:number)=><li key={i}><b>{h.step}</b><span>{when(h.at)}{h.by?' · '+h.by:''}</span>{h.note&&<em>{h.note}</em>}</li>)}</ol></section>
 </Modal>;
}
