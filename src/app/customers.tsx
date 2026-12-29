// Customers workspace: all customers with their profile, follow-ups and the
// customer history feed. Links: ?customer=<id>, ?new=customer, ?new=followup.
import React,{useState,useEffect,useRef} from 'react';
import {Users,UserPlus,Phone,MessageCircle,Pencil,Archive,ArchiveRestore,ShoppingCart,HandCoins,CalendarClock,CalendarPlus,Check,X,AlertTriangle,
 Info,StickyNote,History,Search,SlidersHorizontal,Repeat2,Wallet,TrendingUp,Clock,CalendarCheck,Undo2,Download,ArrowRight,Store} from 'lucide-react';
import {type Props} from './pages';
import {dateLabel,count,initials} from './types';
import {Grid} from './inventory';
import {Btn,Modal,Selector,Tabs,Hero,money,tag,usePersist,remember,ExportMenu,gridCols,Head,Empty,Ask,Timeline} from './kit';
import {CustomerForm} from './customer-form';
import {SEGMENTS,FU_TABS,CATEGORIES,TASK_TITLES,customerRows,inSegment,productsBought,customerTimeline,customerStatement,followupRows,activityFeed,openTask,waNumber} from './customer-model';
import {PAY_STATES,PAY_METHODS,payMatch} from './pay-filter';
import {period,inRange,addDays} from './purchase-model';
import './customers.css';

type Item=Record<string,any>;
const PERIODS=['All time','This month','Last month','Last 90 days','This year','Custom'];
const ICONS={order:ShoppingCart,payment:HandCoins,followup:CalendarClock,note:StickyNote,archive:Archive,import:History,return:Undo2};
const ago=(n:number|null)=>n==null?'':n===0?'today':n===1?'yesterday':n+' days ago';
const match=(r:Item,q:string)=>!q||[r.name,r.phone,r.code,r.area,r.category,r.person].join(' ').toLowerCase().includes(q.trim().toLowerCase());

function fromQuery(params:URLSearchParams){
 const fresh=params.get('new');
 if(fresh==='customer')return {type:'add'};
 if(fresh==='followup')return {type:'followup',customerId:params.get('customer')||''};
 const id=params.get('customer')||params.get('record');
 return id?{type:'customer',id,tab:params.get('tab')||'Overview'}:null;
}

export function Customers(p:Props){
 const {w,item,params}=p;
 const can=(m:string)=>w.permissions.write.includes(m);
 const perms={edit:can('customers'),followups:can('follow-ups'),orders:can('orders'),payments:can('payments'),owner:w.user.role==='Owner'};
 const [dialog,setDialog]=useState<any>(()=>fromQuery(params));
 const query=params.toString();
 // Every navigation (even to the same link) re-reads it: params is a new object each time.
 useEffect(()=>setDialog(fromQuery(params)),[item.path,query,params]);// eslint-disable-line react-hooks/exhaustive-deps
 const open=(d:any)=>{setDialog(d);remember(d?.type==='customer'?'customer='+d.id+(d.tab&&d.tab!=='Overview'?'&tab='+encodeURIComponent(d.tab):''):'')};
 const close=()=>open(null);
 const people=customerRows(w);
 const ctx={...p,open,close,perms,people};
 const View=item.path==='customers/follow-ups'?Followups:item.path==='customers/history'?HistoryPage:AllCustomers;
 return <div className="iv pu cu">
  <View {...ctx}/>
  {dialog&&<Dialogs ctx={ctx} d={dialog}/>}
 </div>;
}

function Dialogs({ctx,d}:any){
 const {w,command,close,open,people}=ctx;
 if(d.type==='add')return <CustomerForm w={w} command={command} onClose={close} onSaved={(c:Item)=>open({type:'customer',id:c.id,fresh:true})}/>;
 if(d.type==='edit')return <CustomerForm w={w} command={command} record={d.record} onClose={()=>open({type:'customer',id:d.record.id})}/>;
 if(d.type==='followup')return <FollowupForm ctx={ctx} customerId={d.customerId} back={d.back}/>;
 if(d.type==='done')return <DoneForm ctx={ctx} task={d.task} back={d.back}/>;
 if(d.type==='move')return <MoveForm ctx={ctx} task={d.task} back={d.back}/>;
 const c=people.find((x:Item)=>x.id===d.id);
 // A customer just added appears once the workspace reloads.
 if(!c&&d.fresh)return <Modal title="Opening customer…" light onClose={close}><p>Saving and loading the profile…</p></Modal>;
 if(!c)return <Modal title="Customer not found" light onClose={close} actions={<Btn icon={X} onClick={close}>Close</Btn>}><p>This customer is no longer available to you.</p></Modal>;
 return <CustomerView ctx={ctx} c={c} tab={d.tab||'Overview'}/>;
}

// ── Shared pieces ───────────────────────────────────────────────────────────
function Avatar({name}:{name:string}){
 const hue=[...String(name)].reduce((n,ch)=>n+ch.charCodeAt(0),0)%6;
 return <span className={'cu-avatar h'+hue}>{initials(name||'?')}</span>;
}
function Person({r}:{r:Item}){
 return <div className="cu-person"><Avatar name={r.name}/><div><b>{r.name}</b><small>{[r.code,r.area].filter(Boolean).join(' · ')||'—'}</small></div></div>;
}
function Contact({phone,name,text=''}:{phone:string;name:string;text?:string}){
 if(!phone)return null;
 return <span className="cu-contact" onClick={e=>e.stopPropagation()}>
  <a href={'tel:+'+waNumber(phone)} title={'Call '+name} aria-label={'Call '+name}><Phone/></a>
  <a href={'https://wa.me/'+waNumber(phone)+(text?'?text='+encodeURIComponent(text):'')} target="_blank" rel="noreferrer" title={'WhatsApp '+name} aria-label={'WhatsApp '+name}><MessageCircle/></a>
 </span>;
}
function FilterBar({f,set,blank,placeholder,children}:any){
 return <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
  <label className="iv-search"><Search size={17}/><input placeholder={placeholder} aria-label="Search" value={f.q||''} onChange={e=>set({...f,q:e.target.value})}/></label>
  {children}
  <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn>
 </div>;
}
function PeriodFields({w,f,set}:any){
 const p=f.period||'All time';
 return <><Selector title="Period" options={PERIODS} value={p} onChange={(e:any)=>set({...f,period:e.target.value,...(e.target.value==='Custom'?{}:period(e.target.value,w.today))})}/>
  {p==='Custom'&&<><label>From<input type="date" value={f.from||''} max={w.today} onChange={e=>set({...f,from:e.target.value})}/></label><label>To<input type="date" value={f.to||''} onChange={e=>set({...f,to:e.target.value})}/></label></>}</>;
}

// ── All customers ───────────────────────────────────────────────────────────
function AllCustomers(ctx:any){
 const {w,people,open,perms}=ctx;
 const blank={q:'',category:'',area:'',sort:'Recently bought',tab:'All'};
 const [f,set]=usePersist('cu-all-'+w.user.id,blank);
 const areas=[...new Set<string>(people.map((r:Item)=>r.area).filter(Boolean))].sort();
 const filtered=people.filter((r:Item)=>match(r,f.q)&&(!f.category||(f.category==='None'?!r.category:r.category===f.category))&&(!f.area||(f.area==='None'?!r.area:r.area===f.area)));
 const sorts:Record<string,(a:Item,b:Item)=>number>={
  'Recently bought':(a,b)=>(b.last||'').localeCompare(a.last||'')||b.legacyOrders-a.legacyOrders,
  'Name A–Z':(a,b)=>a.name.localeCompare(b.name),'Highest sales':(a,b)=>b.sales-a.sales||b.legacyAmount-a.legacyAmount,
  'Most to collect':(a,b)=>b.balance-a.balance,'Most earlier orders':(a,b)=>b.legacyOrders-a.legacyOrders,'Newest first':(a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)),
 };
 const shown=filtered.filter((r:Item)=>inSegment(r,f.tab)).sort(sorts[f.sort]||sorts['Recently bought']);
 const active=people.filter((r:Item)=>r.active!==false);
 const month=w.today.slice(0,8)+'01';
 const buyers=active.filter((r:Item)=>r.last>=month);
 const due=active.filter((r:Item)=>r.task&&r.task.due<=w.today);
 const missing=active.filter((r:Item)=>!r.area||!r.category).length;
 const cols=[
  ['name','Customer',(r:Item)=><Person r={r}/>],
  ['phone','Mobile',(r:Item)=><span className="cu-phone">{r.phone}<Contact phone={r.phone} name={r.name}/></span>],
  ['category','Category',(r:Item)=>r.category||<span className="cu-muted">—</span>],
  ['last','Last order',(r:Item)=>r.last?<span>{dateLabel(r.last)}<small className="cu-sub">{ago(r.since)}</small></span>:<span className="cu-muted">{r.legacyOrders?'Only earlier orders':'Not yet'}</span>],
  ['orders','Orders',(r:Item)=><span>{count(r.orders)}{r.legacyOrders>0&&<small className="cu-sub">+{count(r.legacyOrders)} earlier</small>}</span>],
  ['sales','Sales',null,'money'],
  ['balance','To collect',(r:Item)=>r.balance>0?<strong className={r.overdue?'cu-due':''}>{money(r.balance)}</strong>:<span className="cu-muted">—</span>],
  ['next','Next follow-up',(r:Item)=>r.task?<span className={r.task.due<w.today?'cu-due':''}>{dateLabel(r.task.due)}<small className="cu-sub">{r.task.title}</small></span>:<span className="cu-muted">—</span>],
  ['segment','Status',(r:Item)=>tag(r.segment)],
  ['area','Area',null,null,true],['legacyOrders','Earlier orders',null,null,true],['legacyAmount','Earlier sales',null,'money',true],['avg','Average order',null,'money',true],
  ['creditLimit','Credit limit',(r:Item)=>r.creditLimit==null?'No limit':money(r.creditLimit),null,true],['person','Contact person',null,null,true],
 ];
 const exportCols=[['code','Code'],['name','Customer'],['phone','Mobile'],['category','Category'],['area','Area'],['last','Last order'],['orders','Orders'],['sales','Sales','','money'],
  ['balance','To collect','','money'],['legacyOrders','Earlier orders'],['legacyAmount','Earlier sales','','money'],['segment','Status']];
 return <>
  <Head title="All Customers">
   {perms.edit&&<Btn primary icon={UserPlus} onClick={()=>open({type:'add'})}>Add customer</Btn>}
   <ExportMenu title="Customers" cols={exportCols} rows={shown}/>
  </Head>
  <Hero title="Customers" Icon={Users} desc="Shops, hotels and homes you sell to" stats={[
   ['Active customers',count(active.length),Users,people.length-active.length?count(people.length-active.length)+' archived':'Imported and added'],
   ['Bought this month',count(buyers.length),TrendingUp,money((w.invoices||[]).filter((i:Item)=>i.date>=month).reduce((n:number,i:Item)=>n+i.amount-(i.credit||0),0))+' sold this month'],
   ['To collect',money(active.reduce((n:number,r:Item)=>n+r.balance,0)),Wallet,money(active.reduce((n:number,r:Item)=>n+r.overdue,0))+' overdue'],
   ['Follow-ups due',count(due.length),CalendarClock,'Today and late']]}/>
  {missing>50&&<div className="iv-note"><Info/><span>{count(missing)} customers have no area or category yet (the imported list had only names and mobiles). Add them when you edit a customer, so you can filter by area.</span></div>}
  <FilterBar f={f} set={set} blank={blank} placeholder="Search name, mobile or code">
   <Selector title="Category" options={[...CATEGORIES,{id:'None',name:'Not set'}]} blank="All categories" value={f.category} onChange={(e:any)=>set({...f,category:e.target.value})}/>
   <Selector title="Area" options={[...areas,{id:'None',name:'Not set'}]} blank="All areas" value={f.area} onChange={(e:any)=>set({...f,area:e.target.value})}/>
   <Selector title="Sort by" options={Object.keys(sorts)} value={f.sort} onChange={(e:any)=>set({...f,sort:e.target.value})}/>
  </FilterBar>
  <Tabs choices={SEGMENTS.map(s=>s+' ('+count(filtered.filter((r:Item)=>inSegment(r,s)).length)+')')} current={SEGMENTS.map(s=>s+' ('+count(filtered.filter((r:Item)=>inSegment(r,s)).length)+')').find(t=>t.startsWith(f.tab+' ('))} change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title={f.tab==='All'?'Customers':f.tab} cols={gridCols(cols)} rows={shown} limit={12} open={(r:Item)=>open({type:'customer',id:r.id})}
   empty={<Empty icon={Users} title={people.length?'No customers in this view':'No customers yet'} text={people.length?'Change the filters or the tab above.':'Add your first customer to start selling.'}
    action={!people.length&&perms.edit?<Btn primary icon={UserPlus} onClick={()=>open({type:'add'})}>Add customer</Btn>:null}/>}/>
 </>;
}

// ── Customer profile ────────────────────────────────────────────────────────
const TABS=['Overview','Orders','Payments','Statement','Follow-ups & notes','Timeline'];
function CustomerView({ctx,c,tab}:any){
 const {w,command,close,open,perms,navigate,form}=ctx;
 const [ask,setAsk]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const setTab=(t:string)=>open({type:'customer',id:c.id,tab:t});
 async function act(action:string,extra:Item={}){
  setBusy(true);setError('');
  const r=await command(action,{id:c.id,...extra});
  setBusy(false);setAsk('');
  if(r?.failed)setError(r.error);
 }
 const archived=c.active===false;
 return <Modal wide title={c.name} Icon={Store} onClose={close}
  desc={<span className="pu-sub">{tag(c.segment)} {[c.code,c.phone,c.category,c.area].filter(Boolean).join(' · ')}</span>}
  actions={<>
   <Contact phone={c.phone} name={c.name}/>
   {perms.edit&&<Btn icon={Pencil} onClick={()=>open({type:'edit',record:c})}>Edit</Btn>}
   {perms.edit&&!archived&&<Btn icon={Archive} onClick={()=>setAsk('archive')}>Archive</Btn>}
   {perms.edit&&archived&&<Btn icon={ArchiveRestore} disabled={busy} onClick={()=>act('customerRestore')}>Restore</Btn>}
   {perms.payments&&!archived&&<Btn icon={HandCoins} onClick={()=>{close();form({type:'payment',customerId:c.id})}}>Record payment</Btn>}
   {perms.followups&&!archived&&<Btn icon={CalendarPlus} onClick={()=>open({type:'followup',customerId:c.id,back:{type:'customer',id:c.id,tab}})}>Plan follow-up</Btn>}
   {perms.orders&&!archived&&<Btn primary icon={ShoppingCart} onClick={()=>navigate('pos/orders','customer='+c.id)}>New sale</Btn>}
  </>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask==='archive'&&<Ask label={'Archive '+c.name+'? History stays; the customer leaves the active list and open follow-ups close.'} optional placeholder="Reason (optional)" busy={busy}
   onCancel={()=>setAsk('')} confirm={(reason:string)=>act('customerArchive',{reason})}/>}
  {archived&&<div className="iv-note"><Archive/><span>Archived{c.archivedAt?' on '+dateLabel(String(c.archivedAt).slice(0,10)):''}{c.archiveReason?': '+c.archiveReason:''}. Restore to sell or plan follow-ups again.</span></div>}
  <div className="iv-fields pu-figures cu-figures">
   {[['Sales in CRM',money(c.sales)],['Orders',count(c.orders)],['Average order',c.orders?money(c.avg):'—'],
    ['To collect',c.balance?money(c.balance):'—',c.overdue?money(c.overdue)+' overdue':''],['Last order',c.last?dateLabel(c.last):'—',ago(c.since)],
    ['Before CRM',c.legacyOrders?count(c.legacyOrders)+' orders':'—',c.legacyOrders?money(c.legacyAmount):'']].map(([k,v,s])=><div key={k}>{k}<strong>{v}</strong>{s&&<small>{s}</small>}</div>)}
  </div>
  <Tabs choices={TABS} current={tab} change={setTab}/>
  {tab==='Overview'&&<Overview ctx={ctx} c={c}/>}
  {tab==='Orders'&&<OrdersTab ctx={ctx} c={c}/>}
  {tab==='Payments'&&<PaymentsTab ctx={ctx} c={c}/>}
  {tab==='Statement'&&<Statement ctx={ctx} c={c}/>}
  {tab==='Follow-ups & notes'&&<NotesTab ctx={ctx} c={c} tab={tab}/>}
  {tab==='Timeline'&&<Timeline events={customerTimeline(w,c).slice().reverse()} icons={ICONS} title="Everything with this customer (newest first)"/>}
 </Modal>;
}

function Overview({ctx,c}:any){
 const {w,open,perms}=ctx;
 const bought=productsBought(w,c.id).slice(0,6);
 const back={type:'customer',id:c.id,tab:'Overview'};
 const details=[['Mobile',c.phone],['Contact person',c.person],['Category',c.category],['Area',c.area],['Address',c.address],['GST number',c.gst],
  ['Credit limit',c.creditLimit==null?'No limit':money(c.creditLimit)],['Pays within',c.terms==null?'Same day':c.terms+' days'],
  ['Usually orders every',c.effectiveInterval&&c.interval?c.effectiveInterval+' days':'Not set'],['WhatsApp',c.consent?'Agreed to messages':'Not agreed'],
  ['Automatic reminders',c.paused?'Paused':'On'],['Notes',c.notes]];
 return <div className="cu-overview">
  <section className="iv-box"><h2>Details</h2><dl className="cu-details">{details.map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>{v||<span className="cu-muted">—</span>}</dd></React.Fragment>)}</dl></section>
  <div className="cu-side">
   <section className="iv-box"><h2>Next follow-up</h2>
    {c.task?<div className="cu-task"><CalendarClock/><div><b>{c.task.title}</b><span className={c.task.due<w.today?'cu-due':''}>{c.task.due<w.today?'Late since ':c.task.due===w.today?'Today · ':'Due '}{dateLabel(c.task.due)}</span></div>
     {perms.followups&&<span className="cu-task-actions"><Btn icon={Check} onClick={()=>open({type:'done',task:c.task,back})}>Done</Btn><Btn icon={CalendarClock} onClick={()=>open({type:'move',task:c.task,back})}>Move</Btn></span>}</div>
     :<Empty icon={CalendarCheck} title="Nothing planned" action={perms.followups&&c.active!==false?<Btn icon={CalendarPlus} onClick={()=>open({type:'followup',customerId:c.id,back})}>Plan follow-up</Btn>:null}/>}
   </section>
   <section className="iv-box"><h2>Usually buys</h2>
    {bought.length?<ul className="cu-bought">{bought.map(b=><li key={b.id}><b>{b.name}</b><span>{count(b.qty)} {b.unit||'units'}{b.eggs!==b.qty?' · '+count(b.eggs)+' eggs':''}</span><strong>{money(b.amount)}</strong></li>)}</ul>
     :<p className="cu-muted">{c.legacyOrders?'Only earlier orders so far; products were not in the imported report.':'No orders yet.'}</p>}
   </section>
  </div>
 </div>;
}

function invoiceOf(w:Item,orderId:string){return (w.invoices||[]).find((i:Item)=>i.orderId===orderId)}
function payState(inv:Item|undefined,today:string){
 if(!inv)return '—';
 if(!inv.balance)return 'Paid';
 if(inv.due&&inv.due<today)return 'Overdue';
 return inv.paid?'Partly paid':'Unpaid';
}
function OrdersTab({ctx,c}:any){
 const {w,navigate}=ctx;
 const items=new Map<string,Item[]>();
 for(const i of w.order_items||[])items.set(i.orderId,[...(items.get(i.orderId)||[]),i]);
 const rows=(w.orders||[]).filter((o:Item)=>o.customerId===c.id).sort((a:Item,b:Item)=>b.date.localeCompare(a.date)||String(b.createdAt).localeCompare(String(a.createdAt)));
 if(!rows.length)return <Empty icon={ShoppingCart} title="No orders in the CRM yet" text={c.legacyOrders?`${c.legacyOrders} earlier orders are counted under "Before CRM".`:''}/>;
 return <section className="iv-box"><div className="iv-table-wrap iv-flat-table"><table><thead><tr><th>Date</th><th>Order</th><th>Items</th><th>Amount</th><th>Order status</th><th>Payment</th><th/></tr></thead><tbody>
  {rows.map((o:Item)=>{const inv=invoiceOf(w,o.id);return <tr key={o.id}><td>{dateLabel(o.date)}</td><td><b>{o.number}</b>{inv&&<small className="cu-sub">{inv.number}</small>}</td>
   <td className="cu-items">{(items.get(o.id)||[]).map(i=>`${i.qty-(i.cancelled||0)} × ${i.productName}`).join(', ')}</td><td>{money(o.amount)}</td><td>{tag(o.status)}</td><td>{tag(payState(inv,w.today))}{inv?.balance>0&&<small className="cu-sub">{money(inv.balance)} due</small>}</td>
   <td>{inv&&<button type="button" className="cu-link" onClick={()=>navigate('pos/billing','invoice='+inv.id)}>Open bill <ArrowRight size={14}/></button>}</td></tr>})}
 </tbody></table></div></section>;
}

function PaymentsTab({ctx,c}:any){
 const {w}=ctx;
 const used=new Map<string,number>();
 for(const a of w.allocations||[])used.set(a.paymentId,(used.get(a.paymentId)||0)+a.amount);
 const rows=(w.payments||[]).filter((x:Item)=>x.customerId===c.id).sort((a:Item,b:Item)=>b.date.localeCompare(a.date));
 if(!rows.length)return <Empty icon={HandCoins} title="No payments yet"/>;
 return <section className="iv-box"><div className="iv-table-wrap iv-flat-table"><table><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Amount</th><th>Applied to bills</th><th>Advance left</th><th>Status</th></tr></thead><tbody>
  {rows.map((x:Item)=><tr key={x.id}><td>{dateLabel(x.date)}</td><td>{x.method}</td><td>{x.reference||'—'}</td><td>{money(x.amount)}</td><td>{x.reversed?'—':money(used.get(x.id)||0)}</td>
   <td>{x.reversed?'—':money(x.amount-(used.get(x.id)||0))}</td><td>{tag(x.reversed?'Reversed':'Posted')}{x.reversed&&x.reversalReason&&<small className="cu-sub">{x.reversalReason}</small>}</td></tr>)}
 </tbody></table></div></section>;
}

function Statement({ctx,c}:any){
 const {w}=ctx;
 const [f,set]=usePersist('cu-statement-'+w.user.id,{period:'All time',from:'',to:''});
 const s=customerStatement(w,c.id,f);
 const cols=[['date','Date','','date'],['kind','Type'],['ref','Number / method'],['detail','Details'],['debit','Billed','','money'],['credit','Paid','','money'],['balance','Balance','','money']];
 return <section className="iv-box"><div className="iv-row cu-statement-head"><h2>Statement</h2><PeriodFields w={w} f={f} set={set}/>
  <ExportMenu title={'Statement - '+c.name} cols={cols} rows={[{date:f.from||'',kind:'Opening balance',balance:s.opening},...s.rows,{date:f.to||w.today,kind:'Closing balance',balance:s.closing}]}/></div>
  <div className="iv-fields pu-figures">{[['Opening',money(s.opening)],['Billed',money(s.billed)],['Paid',money(s.paid)],['Closing',money(s.closing)]].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <div className="iv-table-wrap iv-flat-table"><table><thead><tr><th>Date</th><th>Type</th><th>Number / method</th><th>Details</th><th>Billed</th><th>Paid</th><th>Balance</th></tr></thead><tbody>
   <tr className="pu-opening"><td colSpan={6}>Opening balance</td><td>{money(s.opening)}</td></tr>
   {s.rows.map((r:Item)=><tr key={r.kind+r.id}><td>{dateLabel(r.date)}</td><td>{r.kind}</td><td>{r.ref}</td><td>{r.detail||'—'}</td><td>{r.debit?money(r.debit):''}</td><td>{r.credit?money(r.credit):''}</td><td>{money(r.balance)}</td></tr>)}
   <tr className="pu-opening"><td colSpan={6}>Closing balance {s.closing<0?'(customer has credit)':s.closing>0?'(customer owes)':''}</td><td>{money(s.closing)}</td></tr>
  </tbody></table></div>
  {!s.rows.length&&<p className="cu-muted cu-pad">No bills or payments in this period.</p>}
 </section>;
}

function NotesTab({ctx,c,tab}:any){
 const {w,command,open,perms}=ctx;
 const [text,setText]=useState(''),[busy,setBusy]=useState(false);
 const tasks=(w.tasks||[]).filter((t:Item)=>t.customerId===c.id).sort((a:Item,b:Item)=>Number(openTask(b))-Number(openTask(a))||b.due.localeCompare(a.due));
 const log=(c.log||[]).slice().reverse();
 const back={type:'customer',id:c.id,tab};
 async function add(){
  if(!text.trim())return;
  setBusy(true);const r=await command('customerNote',{customerId:c.id,text:text.trim()});setBusy(false);
  if(!r?.failed)setText('');
 }
 return <div className="cu-overview">
  <section className="iv-box"><h2>Follow-ups</h2>
   {tasks.length?<ul className="cu-tasks">{tasks.map((t:Item)=><li key={t.id} className={openTask(t)?'open':''}>
    <CalendarClock/><div><b>{t.title}</b><span>{openTask(t)?(t.due<w.today?'Late since ':'Due ')+dateLabel(t.due):(t.status==='Order Created'?'Closed by an order':'Done')+(t.closedAt?' on '+dateLabel(String(t.closedAt).slice(0,10)):'')}</span>
     {t.outcome&&<em>{t.outcome}</em>}</div>
    {openTask(t)&&perms.followups&&<span className="cu-task-actions"><Btn icon={Check} onClick={()=>open({type:'done',task:t,back})}>Done</Btn><Btn icon={CalendarClock} onClick={()=>open({type:'move',task:t,back})}>Move</Btn></span>}
   </li>)}</ul>:<p className="cu-muted">No follow-ups yet.</p>}
   {perms.followups&&c.active!==false&&<Btn icon={CalendarPlus} onClick={()=>open({type:'followup',customerId:c.id,back})}>Plan follow-up</Btn>}
  </section>
  <section className="iv-box"><h2>Notes</h2>
   {perms.edit&&<div className="cu-note-add"><textarea rows={2} maxLength={1000} placeholder="Add a note: what they asked, a delivery detail, a promise…" value={text} onChange={e=>setText(e.target.value)}/><Btn primary icon={StickyNote} disabled={busy||!text.trim()} onClick={add}>Add note</Btn></div>}
   {log.length?<ul className="cu-log">{log.map((e:Item)=><li key={e.id}><b>{e.kind==='note'?'Note':e.kind==='followup'?'Follow-up':e.kind==='archive'?'Archived':e.kind==='restore'?'Restored':'Update'}</b><p>{e.text}</p><small>{dateLabel(e.date||String(e.at).slice(0,10))} · {e.byName}</small></li>)}</ul>
    :<p className="cu-muted">No notes yet.</p>}
  </section>
 </div>;
}

// ── Follow-up dialogs ───────────────────────────────────────────────────────
const OUTCOMES=['Will order soon','Order taken','Paid','No answer','Not interested'];
function DateChips({w,value,set}:any){
 const chips=[['Today',w.today],['Tomorrow',addDays(w.today,1)],['In 3 days',addDays(w.today,3)],['Next week',addDays(w.today,7)]];
 return <div className="cu-when"><div className="cu-chips">{chips.map(([k,d])=><button type="button" key={k} aria-pressed={value===d} onClick={()=>set(d)}>{k}</button>)}</div>
  <input type="date" aria-label="Date" value={value} min={w.today} onChange={e=>set(e.target.value)}/></div>;
}
function Chips({options,value,set}:any){
 return <div className="cu-chips">{options.map((o:string)=><button type="button" key={o} aria-pressed={value===o} onClick={()=>set(value===o?'':o)}>{o}</button>)}</div>;
}

function FollowupForm({ctx,customerId,back}:any){
 const {w,command,close,open,people}=ctx;
 const [cid,setCid]=useState(customerId||''),[title,setTitle]=useState(TASK_TITLES[0]),[due,setDue]=useState(addDays(w.today,1)),[notes,setNotes]=useState('');
 const [outcome,setOutcome]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const key=useRef(crypto.randomUUID());
 const choices=people.filter((r:Item)=>r.active!==false).map((r:Item)=>({id:r.id,name:r.name+' · '+r.phone}));
 const c=people.find((r:Item)=>r.id===cid);
 const current=c?.task;
 const leave=()=>back?open(back):close();
 const ready=cid&&title.trim()&&due>=w.today&&(!current||outcome.trim());
 async function save(){
  if(!ready||busy)return;
  setBusy(true);setError('');
  const r=await command('task',{customerId:cid,title:title.trim(),due,notes:notes.trim(),outcome:current?outcome.trim():undefined},key.current);
  setBusy(false);
  if(r?.failed){setError(r.error);key.current=crypto.randomUUID();return}
  leave();
 }
 return <Modal title="Plan follow-up" Icon={CalendarPlus} desc="One open follow-up per customer. A new one replaces the old after you say what happened." onClose={leave}
  actions={<><Btn icon={X} onClick={leave}>Cancel</Btn><Btn primary icon={Check} disabled={!ready||busy} onClick={save}>{busy?'Saving…':current?'Replace follow-up':'Save follow-up'}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="cu-form">
   {customerId&&c?<div className="cu-picked"><Person r={c}/>{c.last&&<span>Last order {dateLabel(c.last)}</span>}</div>
    :<Selector title="Customer *" options={choices} blank="Search customer by name or mobile" value={cid} onChange={(e:any)=>{setCid(e.target.value);setOutcome('')}}/>}
   {current&&<div className="iv-box cu-replace"><b><Info/>Open follow-up: “{current.title}” due {dateLabel(current.due)}</b>
    <span>What happened with it? This is saved in the customer's notes.</span>
    <Chips options={OUTCOMES} value={OUTCOMES.includes(outcome)?outcome:''} set={setOutcome}/>
    <input value={outcome} maxLength={500} onChange={e=>setOutcome(e.target.value)} placeholder="What happened (required)"/></div>}
   <label>What to do *<Chips options={TASK_TITLES} value={title} set={(v:string)=>setTitle(v||'')}/>
    <input value={title} maxLength={200} onChange={e=>setTitle(e.target.value)} placeholder="Or type your own"/></label>
   <label>When *<DateChips w={w} value={due} set={setDue}/></label>
   <label>Notes<input value={notes} maxLength={1000} onChange={e=>setNotes(e.target.value)} placeholder="Optional"/></label>
  </div>
 </Modal>;
}

function DoneForm({ctx,task,back}:any){
 const {w,command,close,open}=ctx;
 const [outcome,setOutcome]=useState(''),[next,setNext]=useState(false),[title,setTitle]=useState(TASK_TITLES[0]),[due,setDue]=useState(addDays(w.today,7));
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const key=useRef(crypto.randomUUID());
 const leave=()=>back?open(back):close();
 async function save(){
  if(!outcome.trim()||busy)return;
  setBusy(true);setError('');
  const r=await command('taskUpdate',{id:task.id,op:'done',outcome:outcome.trim(),next:next?{title:title.trim(),due}:undefined},key.current);
  setBusy(false);
  if(r?.failed){setError(r.error);key.current=crypto.randomUUID();return}
  leave();
 }
 return <Modal light title={'Done: '+task.title} Icon={Check} onClose={leave}
  actions={<><Btn icon={X} onClick={leave}>Cancel</Btn><Btn primary icon={Check} disabled={!outcome.trim()||busy||(next&&!title.trim())} onClick={save}>{busy?'Saving…':'Mark done'}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="cu-form">
   <label>What happened? *<Chips options={OUTCOMES} value={OUTCOMES.includes(outcome)?outcome:''} set={setOutcome}/>
    <input autoFocus value={outcome} maxLength={500} onChange={e=>setOutcome(e.target.value)} placeholder="Saved in the customer's notes"/></label>
   <label className="iv-check"><input type="checkbox" checked={next} onChange={e=>setNext(e.target.checked)}/>Plan the next follow-up now</label>
   {next&&<><label>Next: what to do<Chips options={TASK_TITLES} value={title} set={(v:string)=>setTitle(v||'')}/><input value={title} maxLength={200} onChange={e=>setTitle(e.target.value)}/></label>
    <label>When<DateChips w={w} value={due} set={setDue}/></label></>}
  </div>
 </Modal>;
}

function MoveForm({ctx,task,back}:any){
 const {w,command,close,open}=ctx;
 const [due,setDue]=useState(addDays(w.today,1)),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const leave=()=>back?open(back):close();
 async function save(){
  setBusy(true);setError('');
  const r=await command('taskUpdate',{id:task.id,op:'reschedule',due,note:note.trim()});
  setBusy(false);
  if(r?.failed){setError(r.error);return}
  leave();
 }
 return <Modal light title={'Move: '+task.title} Icon={CalendarClock} onClose={leave}
  actions={<><Btn icon={X} onClick={leave}>Cancel</Btn><Btn primary icon={Check} disabled={busy||due<w.today} onClick={save}>Move follow-up</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="cu-form"><label>New date<DateChips w={w} value={due} set={setDue}/></label>
   <label>Why (optional)<input value={note} maxLength={500} onChange={e=>setNote(e.target.value)} placeholder="e.g. Shop closed today"/></label></div>
 </Modal>;
}

// ── Follow-ups page ─────────────────────────────────────────────────────────
function Followups(ctx:any){
 const {w,people,open,perms,command}=ctx;
 const all=followupRows(w,people);
 const counts=Object.fromEntries(FU_TABS.map(t=>[t,all.filter((r:Item)=>r.bucket===t).length]));
 const blank={q:'',tab:counts.Overdue?'Overdue':'Today'};
 const [f,set]=usePersist('cu-followups-'+w.user.id,blank);
 const [busy,setBusy]=useState(false);
 const rows=all.filter((r:Item)=>r.bucket===f.tab&&match({...r,name:r.customer},f.q));
 const month=w.today.slice(0,8)+'01';
 const week=addDays(w.today,7);
 async function suggest(){setBusy(true);await command('generateFollowups',{});setBusy(false)}
 const cols=[['customer','Customer'],['phone','Mobile'],['title','What to do'],['due','Due','','date'],['bucket','Status'],['outcome','What happened'],['doneOn','Done on','','date']];
 return <>
  <Head title="Customer Follow-ups">
   {perms.followups&&<Btn icon={Repeat2} disabled={busy} onClick={suggest} title="Plans a call for customers whose usual reorder gap has passed">Find customers due to reorder</Btn>}
   {perms.followups&&<Btn primary icon={CalendarPlus} onClick={()=>open({type:'followup'})}>Plan follow-up</Btn>}
   <ExportMenu title="Follow-ups" cols={cols} rows={rows}/>
  </Head>
  <Hero title="Follow-ups" Icon={CalendarClock} desc="Calls and visits that keep customers ordering" stats={[
   ['Late',count(counts.Overdue),AlertTriangle,'Past their date'],['Due today',count(counts.Today),Clock,dateLabel(w.today)],
   ['Next 7 days',count(all.filter((r:Item)=>r.open&&r.due>w.today&&r.due<=week).length),CalendarClock,'Planned ahead'],
   ['Done this month',count(all.filter((r:Item)=>!r.open&&r.doneOn>=month).length),CalendarCheck,'Finished with an outcome']]}/>
  <FilterBar f={f} set={set} blank={blank} placeholder="Search customer, mobile or code"/>
  <Tabs choices={FU_TABS.map(t=>(t==='Overdue'?'Late':t)+' ('+count(counts[t])+')')} current={(f.tab==='Overdue'?'Late':f.tab)+' ('+count(counts[f.tab]||0)+')'} change={(t:string)=>{const k=t.replace(/ \(.*$/,'');set({...f,tab:k==='Late'?'Overdue':k})}}/>
  <section className="iv-box cu-queue">
   {rows.length?<ul>{rows.map((r:Item)=><li key={r.id} className={'b-'+r.bucket.toLowerCase()}>
    <button type="button" className="cu-queue-who" onClick={()=>open({type:'customer',id:r.customerId})}><Avatar name={r.customer}/><span><b>{r.customer}</b><small>{[r.code,r.phone,r.area].filter(Boolean).join(' · ')}</small></span></button>
    <div className="cu-queue-what"><b>{r.title}</b>{r.open?<small className={r.late?'cu-due':''}>{r.late?r.late+(r.late===1?' day late · ':' days late · '):''}{dateLabel(r.due)}</small>
     :<small>{r.status==='Order Created'?'Closed by an order':'Done'} · {dateLabel(r.doneOn)}</small>}{r.outcome&&<em>{r.outcome}</em>}{r.open&&r.notes&&<em>{r.notes}</em>}</div>
    <div className="cu-queue-info"><span>Last order<b>{r.last?dateLabel(r.last):'—'}</b></span><span>To collect<b className={r.balance?'cu-due':''}>{r.balance?money(r.balance):'—'}</b></span></div>
    <div className="cu-queue-actions"><Contact phone={r.phone} name={r.customer} text={'Vanakkam! This is Sai Balaji Organic Farms.'}/>
     {r.open&&perms.followups&&<><Btn icon={CalendarClock} onClick={()=>open({type:'move',task:r})}>Move</Btn><Btn primary icon={Check} onClick={()=>open({type:'done',task:r})}>Done</Btn></>}</div>
   </li>)}</ul>
   :<Empty icon={CalendarCheck} title={f.tab==='Done'?'Nothing finished yet':'Nothing '+(f.tab==='Overdue'?'late':f.tab==='Today'?'due today':'planned')} text={f.tab==='Done'?'':'Plan a follow-up from here or from a customer profile.'}/>}
  </section>
 </>;
}

// ── Customer history ────────────────────────────────────────────────────────
const TYPES=['All','Orders','Payments','Follow-ups','Notes'];
function HistoryPage(ctx:any){
 const {w,people,open}=ctx;
 const blank={q:'',customer:'',type:'All',pay:'',method:'',period:'This month',...period('This month',w.today)};
 const [f,set]=usePersist('cu-history-'+w.user.id,blank);
 const [limit,setLimit]=useState(60);
 const c=people.find((r:Item)=>r.id===f.customer);
 const feed=activityFeed(w).filter((e:Item)=>(!f.customer||e.customerId===f.customer)&&(f.type==='All'||e.type===f.type)&&inRange(e.at,f)&&(!f.pay&&!f.method||payMatch(e.pay,e.methods||[],f))
  &&(!f.q||[e.customer,e.step,e.detail].join(' ').toLowerCase().includes(f.q.trim().toLowerCase())));
 const s=c?customerStatement(w,c.id,f):null;
 const groups:Item[]=[];
 for(const e of feed.slice(0,limit)){const g=groups.at(-1);if(g&&g.at===e.at)g.rows.push(e);else groups.push({at:e.at,rows:[e]})}
 const label=(d:string)=>d===w.today?'Today':d===addDays(w.today,-1)?'Yesterday':dateLabel(d);
 const total=(k:string)=>feed.filter((e:Item)=>e.type===k&&e.status!=='Reversed'&&e.status!=='Cancelled'&&e.status!=='Draft').reduce((n:number,e:Item)=>n+(e.amount||0),0);
 const cols=[['at','Date','','date'],['customer','Customer'],['type','Type'],['step','What happened'],['detail','Details'],['amount','Amount','','money']];
 return <>
  <Head title="Customer History"><ExportMenu title="Customer history" cols={cols} rows={feed}/></Head>
  <Hero title="Customer history" Icon={History} desc="Every order, payment, follow-up and note, by date" stats={[
   ['Orders',money(total('Orders')),ShoppingCart,count(feed.filter((e:Item)=>e.type==='Orders').length)+' entries'],
   ['Payments received',money(total('Payments')),HandCoins,count(feed.filter((e:Item)=>e.type==='Payments').length)+' entries'],
   ['Follow-ups',count(feed.filter((e:Item)=>e.type==='Follow-ups').length),CalendarClock,'Planned and done'],
   ['Notes',count(feed.filter((e:Item)=>e.type==='Notes').length),StickyNote,'Written by the team']]}/>
  <FilterBar f={f} set={set} blank={blank} placeholder="Search customer, order number or note">
   <Selector title="Customer" options={people.map((r:Item)=>({id:r.id,name:r.name+' · '+r.phone}))} blank="All customers" value={f.customer} onChange={(e:any)=>set({...f,customer:e.target.value})}/>
   <Selector title="Type" options={TYPES} value={f.type} onChange={(e:any)=>set({...f,type:e.target.value})}/>
   <Selector title="Bill paid?" options={PAY_STATES} blank="Paid or not" value={f.pay||''} onChange={(e:any)=>set({...f,pay:e.target.value})}/>
   <Selector title="Paid by" options={PAY_METHODS} blank="Any method" value={f.method||''} onChange={(e:any)=>set({...f,method:e.target.value})}/>
   <PeriodFields w={w} f={f} set={set}/>
  </FilterBar>
  {c&&s&&<section className="iv-box cu-one"><Person r={c}/>
   <div className="iv-fields pu-figures">{[['Opening balance',money(s.opening)],['Billed',money(s.billed)],['Paid',money(s.paid)],['Closing balance',money(s.closing)],['Before CRM',c.legacyOrders?count(c.legacyOrders)+' orders · '+money(c.legacyAmount):'—']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
   <Btn icon={ArrowRight} onClick={()=>open({type:'customer',id:c.id,tab:'Statement'})}>Open statement</Btn></section>}
  <section className="iv-box cu-feed">
   {groups.length?groups.map(g=><div key={g.at}><h3>{label(g.at)}</h3><ul>{g.rows.map((e:Item)=>{const Icon=(ICONS as Item)[e.kind]||Clock;return <li key={e.id} className={'pu-'+e.kind}>
    <Icon/><div><b>{e.step}</b><button type="button" className="cu-link" onClick={()=>open({type:'customer',id:e.customerId})}>{e.customer}</button>{e.detail&&<span>{e.detail}</span>}{e.who&&<small>{e.who}</small>}</div>
    {e.amount!=null&&<strong className={e.status==='Reversed'||e.status==='Cancelled'?'cu-struck':''}>{money(e.amount)}</strong>}</li>})}</ul></div>)
    :<Empty icon={History} title="Nothing in this period" text="Change the period or the filters."/>}
   {feed.length>limit&&<div className="cu-more-row"><Btn icon={Download} onClick={()=>setLimit(limit+100)}>Show more ({count(feed.length-limit)} left)</Btn></div>}
  </section>
 </>;
}
