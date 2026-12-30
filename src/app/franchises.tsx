// Franchises (Head Office only). Each franchise is its own business with its own login; here Head Office adds
// them, sees how each one is doing (sales, money, profit, salaries), sends the stock they ask for, watches what is
// happening in every branch as it happens, looks after their logins and sets what every franchise can use.
import React,{useState,useEffect,useRef} from 'react';
import {Building2,Store,Plus,Eye,Pencil,KeyRound,Power,Search,SlidersHorizontal,Repeat2,Activity,Radio,Truck,Package,ReceiptText,Wallet,
 IndianRupee,TrendingUp,Users,Clock,Check,X,Copy,AlertTriangle,Info,ArrowLeft,ChevronRight,Send,ShoppingCart,LogIn,Scale,Ban,ToggleRight} from 'lucide-react';
import {type Props} from './pages';
import {dateLabel,count,initials} from './types';
import {Grid} from './inventory';
import {Btn,Modal,Selector,Tabs,Hero,money,tag,usePersist,ExportMenu,gridCols,Head,Empty} from './kit';
import {PERIODS,periodRange,clock} from './finance-model';
import {Statement,Months,Uncosted,pct,signed} from './pnl-report';
import {figures,compare,salaryByPerson,transferRate,sendable,leftFor,sharesStock,startingSend,pool,requestLabel,requestUnits,ago,ACTIVITY_KINDS,isSent,isClosed} from './franchise-model';
import {apiFetch} from './api';
import './finance.css';
import './team-page.css';
import './franchises.css';

type Item=Record<string,any>;
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
const match=(q:string,...parts:any[])=>!q||parts.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const istDate=(at:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(at));
const when=(at?:string)=>at?dateLabel(istDate(at))+', '+clock(at):'';
const phoneText=(p?:string)=>p?String(p).replace(/^(\d{5})(\d{5})$/,'$1 $2'):'';
const slug=(s:string)=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'');
/** Look inside a franchise (read only). The app shell does the switch (src/app.tsx). */
export const viewBranch=(id:string)=>window.dispatchEvent(new CustomEvent('crm:branch',{detail:id}));
const rangeLabel=(f:Item,r:{from:string;to:string})=>f.period==='Custom'?dateLabel(r.from)+' – '+dateLabel(r.to):f.period;

function Avatar({name}:{name:string}){
 const hue=[...String(name)].reduce((n,ch)=>n+ch.charCodeAt(0),0)%6;
 return <span className={'cu-avatar h'+hue}>{initials(name||'?')}</span>;
}
function Period({f,set,w}:{f:Item;set:(v:any)=>void;w:Item}){
 return <><Selector title="Dates" options={PERIODS} value={f.period} onChange={(e:any)=>set({...f,period:e.target.value,...(e.target.value==='Custom'&&!f.from?{from:w.today.slice(0,8)+'01',to:w.today}:{})})}/>
  {f.period==='Custom'&&<><label>From<input type="date" value={f.from||''} max={w.today} onChange={e=>set({...f,from:e.target.value})}/></label>
   <label>To<input type="date" value={f.to||''} max={w.today} onChange={e=>set({...f,to:e.target.value})}/></label></>}</>;
}

export function Franchises(p:Props){
 const {w,item,params}=p;
 const [dialog,setDialog]=useState<any>(null);
 const query=params.toString();
 useEffect(()=>{if(params.get('new')==='franchise')setDialog({type:'form'})},[item.path,query]);// eslint-disable-line react-hooks/exhaustive-deps
 // The new-request alert opens one request (?request=<id>) once the fresh list has it.
 const opened=useRef('');
 const asked=params.get('request')||'';
 useEffect(()=>{if(asked&&asked!==opened.current&&((w as Item).stockRequests||[]).some((r:Item)=>r.id===asked)){opened.current=asked;setDialog({type:'request',id:asked})}},[asked,w]);
 const board:Item[]=(w as Item).franchiseBoard||[];
 const ctx={...p,board,open:setDialog,close:()=>setDialog(null)};
 const path=item.path;
 const View=path==='franchises/all'?(params.get('franchise')?Detail:All):path==='franchises/performance'||path==='reports/franchises'?Performance
  :path==='franchises/requests'?Requests:path==='franchises/activity'?LiveActivity:path==='franchises/team'?TeamMembers:path==='franchises/settings'?Settings:Overview;
 return <div className="iv pu cu fin tm fr">
  <View {...ctx}/>
  {dialog?.type==='form'&&<FranchiseForm ctx={ctx} record={dialog.record}/>}
  {dialog?.type==='member'&&<MemberDialog ctx={ctx} franchiseId={dialog.franchiseId} userId={dialog.userId}/>}
  {dialog?.type==='request'&&<RequestDialog ctx={ctx} id={dialog.id}/>}
 </div>;
}

// ── Overview ────────────────────────────────────────────────────────────────
function Overview(ctx:any){
 const {w,board,open,navigate}=ctx;
 const month=periodRange('This month',w.today);
 const live=board.filter((f:Item)=>!f.error);
 const active=live.filter((f:Item)=>f.status==='Active');
 const m=compare(live,month);
 const waiting=(w.stockRequests||[]).filter((r:Item)=>r.status==='Requested');
 const add=<Btn primary icon={Plus} onClick={()=>open({type:'form'})}>Add franchise</Btn>;
 return <>
  <Head title="Franchise Overview"><Btn icon={Radio} onClick={()=>navigate('franchises/activity')}>Live activity</Btn>{add}</Head>
  <Hero title="Franchises" Icon={Building2} desc={'Every branch at a glance · '+dateLabel(w.today)} stats={[
   ['Franchises',count(board.length),Store,board.length===active.length?'All running':(board.length-active.length)+' paused'],
   ['Billed today',money(sum(live,f=>f.today?.billed)),ReceiptText,count(sum(live,f=>f.today?.bills))+' bills · '+money(sum(live,f=>f.today?.unpaid))+' not paid'],
   ['Sales this month',money(m.total.net),IndianRupee,count(m.total.bills)+' bills'],
   [m.total.profit<0?'Loss this month':'Profit this month',signed(m.total.profit),Scale,'After costs and expenses'],
   ['Stock requests',count(waiting.length),Send,waiting.length?'Waiting for you to send':'Nothing waiting']]}/>
  {!board.length?<Empty icon={Building2} title="No franchises yet" text="Add a franchise with its owner's name and a password. They get their own login with POS, products, stock, billing, money, team and reports, all separate from Head Office's." action={add}/>:<>
   {waiting.length>0&&<button type="button" className="iv-note fr-waiting" onClick={()=>navigate('franchises/requests')}><Send/><span><b>{waiting.length} stock {waiting.length===1?'request is':'requests are'} waiting.</b> {waiting.slice(0,3).map((r:Item)=>r.franchise).join(', ')} {waiting.length>3?'and others':''}</span><ChevronRight/></button>}
   <div className="fr-cards">{board.map((f:Item)=><Card key={f.id} f={f} w={w} navigate={navigate}/>)}</div>
   <div className="fr-two">
    <section className="iv-box"><div className="fr-box-head"><h2>Sales this month by franchise</h2><Btn icon={TrendingUp} onClick={()=>navigate('franchises/performance')}>Performance</Btn></div>
     <Bars rows={m.rows} value={x=>x.net} label={x=>x.name} format={money} note={x=>(x.profit<0?'Loss ':'Profit ')+signed(x.profit)}/></section>
    <section className="iv-box"><div className="fr-box-head"><h2><span className="fr-live-dot"/>Live activity</h2><Btn icon={Activity} onClick={()=>navigate('franchises/activity')}>See all</Btn></div>
     <Feed branch="" limit={12} compact skipSignIns/></section>
   </div>
  </>}
 </>;
}
function Card({f,w,navigate}:{f:Item;w:Item;navigate:(p:string,q?:string)=>void}){
 if(f.error)return <article className="fr-card bad"><header><Avatar name={f.name}/><div><b>{f.name}</b><small>Could not load this franchise</small></div></header><p className="fin-muted">{f.error}</p></article>;
 const month=figures(f,periodRange('This month',w.today));
 const staff=(f.team||[]).filter((u:Item)=>u.active),inToday=staff.filter((u:Item)=>u.lastSignIn&&istDate(u.lastSignIn)===w.today);
 return <article className={'fr-card'+(f.status!=='Active'?' paused':'')}>
  <header><Avatar name={f.name}/><div><b>{f.name}</b><small>{[f.area,f.person].filter(Boolean).join(' · ')}</small></div>{tag(f.status)}</header>
  <div className="fr-figs">
   <div><small>Billed today</small><strong>{money(f.today?.billed||0)}</strong><em>{count(f.today?.bills||0)} bills</em></div>
   <div><small>Not paid today</small><strong className={f.today?.unpaid?'fr-due':''}>{money(f.today?.unpaid||0)}</strong><em>Collected {money(f.today?.collected||0)}</em></div>
   <div><small>This month</small><strong>{money(month.net)}</strong><em className={month.profit<0?'fr-neg':'fr-pos'}>{month.profit<0?'Loss ':'Profit '}{signed(month.profit)}</em></div>
  </div>
  <footer><span><Users/>{inToday.length}/{staff.length} signed in today</span><span><Clock/>{f.lastActivity?ago(f.lastActivity):'No activity yet'}</span>
   {f.owesHeadOffice>0&&<span className="fr-due"><Wallet/>Owes {money(f.owesHeadOffice)}</span>}</footer>
  <div className="fr-card-actions"><Btn icon={Eye} onClick={()=>viewBranch(f.id)}>Look inside</Btn><Btn primary icon={ChevronRight} onClick={()=>navigate('franchises/all','franchise='+f.id)}>Details</Btn></div>
 </article>;
}
/** Horizontal bars, one per franchise, values written at the end of each bar (no legend: one series). */
function Bars({rows,value,label,format,note}:{rows:Item[];value:(r:Item)=>number;label:(r:Item)=>string;format:(n:number)=>string;note?:(r:Item)=>string}){
 if(!rows.length)return <p className="fin-muted">No franchises yet.</p>;
 const max=Math.max(1,...rows.map(value));
 return <ol className="fr-bars" aria-label="Sales by franchise">{rows.map(r=>{const v=value(r);return <li key={r.id} title={label(r)+': '+format(v)}>
  <span>{label(r)}</span><i>{v>0&&<b style={{width:v/max*100+'%'}}/>}</i><strong>{format(v)}</strong>{note&&<small>{note(r)}</small>}</li>})}</ol>;
}

// ── All franchises ──────────────────────────────────────────────────────────
function All(ctx:any){
 const {w,board,open,navigate}=ctx;
 const blank={q:'',status:''};
 const [f,set]=usePersist('fr-all-'+w.user.id,blank);
 const month=periodRange('This month',w.today);
 const rows=board.map((x:Item)=>({...x,month:x.error?0:figures(x,month).net,staff:(x.team||[]).filter((u:Item)=>u.active).length,today:x.today?.billed||0}))
  .filter((x:Item)=>match(f.q,x.name,x.area,x.person,x.phone,x.login)&&(!f.status||x.status===f.status));
 const cols=[
  ['name','Franchise',(x:Item)=><div className="cu-person"><Avatar name={x.name}/><div><b>{x.name}</b><small>{x.area||'—'}</small></div></div>],
  ['person','Owner',(x:Item)=><span>{x.person}<small className="cu-sub">{phoneText(x.phone)}</small></span>],
  ['login','Login ID',(x:Item)=><span className="tm-id">{x.login}</span>],
  ['status','Status',(x:Item)=>tag(x.status)],
  ['today','Billed today',null,'money'],['month','This month',null,'money'],
  ['staff','Team',(x:Item)=>count(x.staff)],
  ['owesHeadOffice','Owes Head Office',(x:Item)=>x.owesHeadOffice?<span className="cu-due">{money(x.owesHeadOffice)}</span>:'—'],
  ['openedOn','Opened',null,'date'],
 ];
 return <>
  <Head title="All Franchises"><ExportMenu title="Franchises" cols={[['name','Franchise'],['area','Area'],['person','Owner'],['phone','Mobile'],['login','Login ID'],['status','Status'],['today','Billed today','','money'],['month','This month','','money'],['owesHeadOffice','Owes Head Office','','money'],['openedOn','Opened']]} rows={rows}/>
   <Btn primary icon={Plus} onClick={()=>open({type:'form'})}>Add franchise</Btn></Head>
  <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
   <label className="iv-search"><Search size={17}/><input placeholder="Search name, area, owner or login ID" aria-label="Search" value={f.q} onChange={e=>set({...f,q:e.target.value})}/></label>
   <Selector title="Status" options={['Active','Paused']} blank="All franchises" value={f.status} onChange={(e:any)=>set({...f,status:e.target.value})}/>
   <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn></div>
  <Grid title="Franchises" cols={gridCols(cols)} rows={rows} limit={15} open={(x:Item)=>navigate('franchises/all','franchise='+x.id)}
   empty={<Empty icon={Building2} title={board.length?'No franchise matches':'No franchises yet'} text={board.length?'Clear the filters to see them all.':'Add your first franchise to give it a login.'}
    action={board.length?null:<Btn primary icon={Plus} onClick={()=>open({type:'form'})}>Add franchise</Btn>}/>}/>
 </>;
}

// ── One franchise ───────────────────────────────────────────────────────────
function Detail(ctx:any){
 const {w,board,open,navigate,params,command}=ctx;
 const id=params.get('franchise');
 const f=board.find((x:Item)=>x.id===id);
 const [p,set]=usePersist('fr-detail-'+w.user.id,{period:'This month',from:'',to:''});
 const [ask,setAsk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 if(!f)return <><Head title="Franchise"><Btn icon={ArrowLeft} onClick={()=>navigate('franchises/all')}>All franchises</Btn></Head><Empty icon={Building2} title="Franchise not found" text="It may have been removed."/></>;
 const back=<Btn icon={ArrowLeft} onClick={()=>navigate('franchises/all')}>All franchises</Btn>;
 if(f.error)return <><Head title={f.name}>{back}</Head><div className="iv-error" role="alert"><AlertTriangle/>{f.error}</div></>;
 const r=periodRange(p.period,w.today,p),label=rangeLabel(p,r),x=figures(f,r),paused=f.status!=='Active';
 const owner=(f.team||[]).find((u:Item)=>u.role==='Owner'&&u.active)||(f.team||[])[0];
 const salaries=salaryByPerson(f,r);
 const requests=(w.stockRequests||[]).filter((q:Item)=>q.franchiseId===f.id).slice().reverse();
 async function status(why:string){
  setBusy(true);setError('');
  const res=await command('franchise',{id:f.id,status:paused?'Active':'Paused',reason:why});
  setBusy(false);if(res?.failed)setError(res.error);else setAsk(false);
 }
 const teamCols=[['name','Team member',(u:Item)=><div className="cu-person"><Avatar name={u.name}/><div><b>{u.name}</b><small>{u.role}</small></div></div>],
  ['login','Signs in with',(u:Item)=><span className="tm-id">{u.login||'—'}</span>],['lastSignIn','Last signed in',(u:Item)=>u.lastSignIn?when(u.lastSignIn):<span className="cu-muted">Never</span>],
  ['todayBilled','Billed today',(u:Item)=>u.todayBills?<span><strong>{money(u.todayBilled)}</strong><small className="cu-sub">{u.todayBills} bills</small></span>:'—'],
  ['monthBilled','This month',(u:Item)=>u.monthBilled?money(u.monthBilled):'—'],['active','Account',(u:Item)=>tag(u.active?'Active':'Inactive')]];
 return <>
  <Head title={f.name}>{back}<Btn icon={Eye} onClick={()=>viewBranch(f.id)}>Look inside</Btn>
   <Btn icon={Pencil} onClick={()=>open({type:'form',record:f})}>Edit</Btn>
   {owner&&<Btn icon={KeyRound} onClick={()=>open({type:'member',franchiseId:f.id,userId:owner.id})}>Owner's password</Btn>}
   <Btn icon={Power} onClick={()=>setAsk(true)}>{paused?'Resume':'Pause'}</Btn></Head>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<ReasonPopup Icon={Power} title={(paused?'Resume ':'Pause ')+f.name+'?'} optional={paused} danger={!paused} busy={busy} error={error} confirmLabel={paused?'Resume':'Pause franchise'}
   desc={paused?'Their team can sign in again.':'Everyone there is signed out at once and cannot sign in until you resume. Their records stay.'}
   placeholder={paused?'Note (optional)':'Why it is paused'} back={()=>{setAsk(false);setError('')}} confirm={status}/>}
  <div className="iv-fields pu-figures fr-strip">{[['Status',tag(f.status)],['Login ID',<span key="l" className="tm-id">{f.login}</span>],['Owner',f.person+(f.phone?' · '+phoneText(f.phone):'')],
   ['Area',f.area||'—'],['Opened',dateLabel(f.openedOn)],['Owes Head Office',money(f.owesHeadOffice||0)]].map(([k,v]:any)=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <div className="iv-box iv-filter fr-period"><b>Period</b><Period f={p} set={set} w={w}/></div>
  <Hero title={label} Icon={Store} desc={f.name} stats={[
   ['Net sales',money(x.net),IndianRupee,count(x.bills)+' bills · average '+money(x.avgBill)],
   ['Money collected',money(x.collected),Wallet,'Dues now '+money(f.dues||0)],
   ['Gross profit',money(x.gross),TrendingUp,'Margin '+pct(x.margin)],
   ['Expenses',money(x.totalExpenses),ReceiptText,'Salaries '+money(x.salaries)],
   [x.profit<0?'Net loss':'Net profit',signed(x.profit),Scale,pct(x.profitShare)+' of net sales']]}/>
  <Uncosted n={x.uncosted}/>
  <div className="fr-detail">
   <Statement days={f.pnl||[]} r={r} label={label}/>
   <section className="iv-box fr-spend"><h2>Where the money went</h2>
    {!x.expenses.length?<p className="fin-muted">No expenses in this period.</p>:<ul className="fr-list">{x.expenses.map(([k,v]:[string,number])=><li key={k}><span>{k}</span><strong>{money(v)}</strong><i><b style={{width:v/Math.max(1,x.expenses[0][1])*100+'%'}}/></i></li>)}</ul>}
    <h3><Users/>Salaries by person</h3>
    {!salaries.length?<p className="fin-muted">No salaries entered in this period. They come from Finance → Expenses under the salaries category, with the person as the sub-category.</p>:
     <ul className="fr-list">{salaries.map(s=><li key={s.person}><span>{s.person}</span><strong>{money(s.amount)}</strong></li>)}</ul>}
   </section>
  </div>
  <Months days={f.pnl||[]} r={r} label={label}/>
  <Grid title={'Team · '+(f.team||[]).length} cols={gridCols(teamCols)} rows={(f.team||[]).map((u:Item)=>({...u,id:u.id}))} limit={10} open={(u:Item)=>open({type:'member',franchiseId:f.id,userId:u.id})}/>
  <section className="iv-box"><div className="fr-box-head"><h2>Stock requests</h2><Btn icon={Send} onClick={()=>navigate('franchises/requests')}>All requests</Btn></div>
   {!requests.length?<p className="fin-muted">{f.name} has not asked for stock yet.</p>:<RequestList rows={requests.slice(0,8)} open={(q:Item)=>open({type:'request',id:q.id})}/>}</section>
  <section className="iv-box"><div className="fr-box-head"><h2><span className="fr-live-dot"/>What is happening at {f.name}</h2></div><Feed branch={f.id} limit={20} compact/></section>
  {(f.history||[]).length>0&&<section className="iv-box"><h2>History</h2><Steps rows={f.history}/></section>}
 </>;
}

// ── Performance ─────────────────────────────────────────────────────────────
function Performance(ctx:any){
 const {w,board,navigate}=ctx;
 const [p,set]=usePersist('fr-perf-'+w.user.id,{period:'This month',from:'',to:''});
 const r=periodRange(p.period,w.today,p),label=rangeLabel(p,r);
 const {rows,total}=compare(board,r);
 const best=rows[0];
 const cols=[
  ['name','Franchise',(x:Item)=><div className="cu-person"><Avatar name={x.name}/><div><b>{x.name}</b><small>{x.area||x.status}</small></div></div>],
  ['bills','Bills',(x:Item)=>count(x.bills)],['net','Net sales',(x:Item)=><strong>{money(x.net)}</strong>],['collected','Collected',null,'money'],
  ['cogs','Cost of goods',null,'money'],['gross','Gross profit',(x:Item)=><span>{money(x.gross)}<small className="cu-sub">{pct(x.margin)}</small></span>],
  ['salaries','Salaries',null,'money'],['otherExpenses','Other expenses',null,'money'],
  ['profit','Net profit',(x:Item)=><strong className={x.profit<0?'fr-neg':'fr-pos'}>{signed(x.profit)}</strong>],
  ['dues','Customer dues now',null,'money'],['owes','Owes Head Office',null,'money',true],
 ];
 const exportCols=[['name','Franchise'],['bills','Bills'],['net','Net sales','','money'],['collected','Collected','','money'],['cogs','Cost of goods','','money'],['gross','Gross profit','','money'],
  ['salaries','Salaries','','money'],['otherExpenses','Other expenses','','money'],['profit','Net profit','','money'],['dues','Customer dues now','','money'],['owes','Owes Head Office','','money']];
 return <>
  <Head title="Franchise Performance"><ExportMenu title={'Franchise performance · '+label} cols={exportCols} rows={rows}/></Head>
  <div className="iv-box iv-filter fr-period"><b>Period</b><Period f={p} set={set} w={w}/></div>
  <Hero title={label} Icon={TrendingUp} desc={'All '+count(rows.length)+' franchises'} stats={[
   ['Net sales',money(total.net),IndianRupee,count(total.bills)+' bills'],
   ['Gross profit',money(total.gross),TrendingUp,'Margin '+pct(total.margin)],
   ['Salaries',money(total.salaries),Users,'Other expenses '+money(total.otherExpenses)],
   [total.profit<0?'Net loss':'Net profit',signed(total.profit),Scale,'All franchises together'],
   ['Top seller',best&&best.net>0?money(best.net):'—',Store,best&&best.net>0?best.name:'No sales yet']]}/>
  <Uncosted n={total.uncosted}/>
  {rows.length>0&&<section className="iv-box"><h2>Net sales by franchise · {label}</h2>
   <Bars rows={rows} value={x=>x.net} label={x=>x.name} format={money} note={x=>(x.profit<0?'Loss ':'Profit ')+signed(x.profit)}/></section>}
  <Grid title="Side by side" cols={gridCols(cols)} rows={rows} limit={20} open={(x:Item)=>navigate('franchises/all','franchise='+x.id)}
   empty={<Empty icon={TrendingUp} title="No franchises yet" text="Add a franchise to compare its sales and profit here."/>}/>
  {rows.length>0&&<div className="fr-total"><span>All franchises</span><span>{count(total.bills)} bills</span><span>Net sales <b>{money(total.net)}</b></span><span>Salaries <b>{money(total.salaries)}</b></span>
   <span>Expenses <b>{money(total.totalExpenses)}</b></span><span>{total.profit<0?'Net loss':'Net profit'} <b className={total.profit<0?'fr-neg':'fr-pos'}>{signed(total.profit)}</b></span></div>}
  <Months days={board.flatMap((x:Item)=>x.pnl||[])} r={r} label={label} title="Month by month · all franchises together"/>
  <div className="iv-note"><Info/><span>Each franchise's figures come from its own bills, stock costs and expenses. Salaries are the expenses entered under the salaries category. Open a franchise to see its full profit & loss.</span></div>
 </>;
}

// ── Stock requests ──────────────────────────────────────────────────────────
const TABS=['Waiting','Sent','Declined','All'];
const inTab=(r:Item,t:string)=>t==='All'||(t==='Waiting'?r.status==='Requested':t==='Sent'?isSent(r):isClosed(r));
function RequestList({rows,open}:{rows:Item[];open:(r:Item)=>void}){
 return <div className="fin-lines fr-requests"><div className="fin-lines-head"><span>Request</span><span>Franchise</span><span>Products</span><span>Status</span><span>Value</span></div>
  {rows.map(r=><button type="button" key={r.id} onClick={()=>open(r)}><span><b>{r.number}</b><small>{dateLabel(r.date)}</small></span><span>{r.franchise}</span>
   <span>{r.lines.length} products · {count(requestUnits(r))} asked</span><span>{tag(requestLabel(r.status))}</span><strong>{r.dispatch?money(r.dispatch.amount):'—'}</strong></button>)}</div>;
}
function Requests(ctx:any){
 const {w,board,open}=ctx;
 const blank={tab:'Waiting',franchise:'',q:''};
 const [saved,set]=usePersist('fr-requests-'+w.user.id,blank);
 const f=TABS.includes(saved.tab)?saved:{...saved,tab:'Waiting'};
 const all=(w.stockRequests||[]).slice().reverse();
 const month=w.today.slice(0,7);
 const filtered=all.filter((r:Item)=>(!f.franchise||r.franchiseId===f.franchise)&&match(f.q,r.number,r.franchise,r.dispatch?.courier,r.dispatch?.tracking,...r.lines.map((l:Item)=>l.name)));
 const shown=filtered.filter((r:Item)=>inTab(r,f.tab));
 const label=(t:string)=>t+' ('+filtered.filter((r:Item)=>inTab(r,t)).length+')';
 const sent=all.filter((r:Item)=>isSent(r)&&r.dispatch?.at&&new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(r.dispatch.at)).slice(0,7)===month);
 const cols=[
  ['number','Request',(r:Item)=><span><b>{r.number}</b><small className="cu-sub">{dateLabel(r.date)} · {r.requestedBy}</small></span>],
  ['franchise','Franchise'],
  ['lines','Products',(r:Item)=><span>{r.lines.slice(0,2).map((l:Item)=>l.name).join(', ')}{r.lines.length>2?' +'+(r.lines.length-2):''}<small className="cu-sub">{count(requestUnits(r))} asked{r.status!=='Requested'&&r.dispatch?' · '+count(requestUnits(r,'sent'))+' sent':''}</small></span>],
  ['neededBy','Needed by',(r:Item)=>r.neededBy?<span className={r.status==='Requested'&&r.neededBy<=w.today?'cu-due':''}>{dateLabel(r.neededBy)}</span>:'—'],
  ['status','Status',(r:Item)=>tag(requestLabel(r.status))],
  ['courier','Courier',(r:Item)=>r.dispatch?<span>{r.dispatch.courier}<small className="cu-sub">{r.dispatch.tracking||''}</small></span>:'—'],
  ['value','Value',(r:Item)=>r.dispatch?money(r.dispatch.amount):'—'],
 ];
 return <>
  <Head title="Stock Requests"><ExportMenu title="Stock requests" cols={[['number','Request'],['date','Date'],['franchise','Franchise'],['status','Status'],['neededBy','Needed by'],['courier','Courier'],['tracking','Tracking'],['value','Value','','money']]}
   rows={shown.map((r:Item)=>({...r,courier:r.dispatch?.courier||'',tracking:r.dispatch?.tracking||'',value:r.dispatch?.amount??null}))}/></Head>
  <Hero title="Stock for franchises" Icon={Send} desc="Franchises ask; you bill it and send it, and it goes into their stock" stats={[
   ['Waiting for you',count(all.filter((r:Item)=>r.status==='Requested').length),Clock,'Open one to send it'],
   ['Sent this month',count(sent.length),Truck,money(sum(sent,r=>r.dispatch?.amount))+' billed'],
   ['Owed by franchises',money(sum(board,x=>x.owesHeadOffice)),Wallet,'For stock sent, in Receivables']]}/>
  <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
   <label className="iv-search"><Search size={17}/><input placeholder="Search request, product, courier or LR number" aria-label="Search" value={f.q} onChange={e=>set({...f,q:e.target.value})}/></label>
   <Selector title="Franchise" options={board.map((x:Item)=>({id:x.id,name:x.name}))} blank="All franchises" value={f.franchise} onChange={(e:any)=>set({...f,franchise:e.target.value})}/>
   <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn></div>
  <Tabs choices={TABS.map(label)} current={label(f.tab)} change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title={f.tab} cols={gridCols(cols)} rows={shown} limit={15} open={(r:Item)=>open({type:'request',id:r.id})}
   empty={<Empty icon={Send} title={f.tab==='Waiting'?'Nothing waiting':'No requests here'} text="When a franchise asks for stock from their Inventory → Stock from Head Office page, it appears here."/>}/>
 </>;
}
function Steps({rows}:{rows:Item[]}){
 return <ol className="fr-steps">{rows.map((h:Item,i:number)=><li key={i}><b>{h.step}</b><span>{when(h.at)}{h.by?' · '+h.by:''}</span>{h.note&&<em>{h.note}</em>}</li>)}</ol>;
}
function RequestDialog({ctx,id}:any){
 const {w,command,close,navigate}=ctx;
 const r=(w.stockRequests||[]).find((x:Item)=>x.id===id);
 const locations=(w.warehouses||[]).filter((x:Item)=>x.active!==false&&x.id!=='pending');
 const rule=w.franchiseConfig?.price||'franchise';
 const product=(pid:string)=>(w.products||[]).find((x:Item)=>x.id===pid);
 // Start from the location that holds most of what was asked for.
 const start=locations.map((x:Item)=>({id:x.id,n:(r?.lines||[]).reduce((n:number,l:Item)=>n+Math.min(l.qty,sendable(w,l.productId,x.id)??0),0)}))
  .sort((x:Item,y:Item)=>y.n-x.n)[0]?.id||'';
 const [loc,setLoc]=useState(start);
 const [lines,setLines]=useState<Item[]>(()=>{const first=startingSend(w,r?.lines||[],start);
  return (r?.lines||[]).map((l:Item,i:number)=>({...l,send:String(first[i]),rate:String(transferRate(product(l.productId),rule)/100)}))});
 const [d,setD]=useState({courier:'',tracking:'',charges:''});
 // Sending and declining each ask in a popup of their own: confirm what goes, or give the reason.
 const [step,setStep]=useState<''|'confirm'|'decline'>(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 if(!r)return <Modal title="Request not found" light onClose={close} actions={<Btn icon={X} onClick={close}>Close</Btn>}><p>This request is no longer here.</p></Modal>;
 const couriers=[...new Set<string>((w.stockRequests||[]).map((x:Item)=>x.dispatch?.courier).filter(Boolean))];
 const paise=(v:string)=>Math.round((Number(v)||0)*100);
 const total=sum(lines,l=>(Number(l.send)||0)*paise(l.rate))+paise(d.charges);
 // Never more than they asked for, and never more than this location has (when it counts that stock). Lines that
 // draw on the same stock (loose eggs and boxes of 6) share it: each can take only what the others leave.
 const most=(i:number)=>{const can=leftFor(w,lines,i,loc);return can==null?lines[i].qty:Math.min(lines[i].qty,can)};
 const tooMany=(i:number)=>{const l=lines[i],n=Number(l.send)||0,can=leftFor(w,lines,i,loc);
  return n>l.qty?`${r.franchise} asked for ${count(l.qty)}`:can!=null&&n>can?(sharesStock(w,lines,i,loc)?`Only ${count(can)} left after the other ${pool(w,l.productId,loc)!.name} lines`:`Only ${count(can)} here`):''};
 const overAt=lines.findIndex((_,i)=>tooMany(i)),over=overAt<0?null:lines[overAt];
 // A rate not below the franchise's own selling price leaves it nothing to earn (usually no franchise rate in Product Masters).
 const sell=(l:Item)=>Number(product(l.productId)?.pricePaise)||0;
 const thin=(l:Item)=>Number(l.send)>0&&sell(l)>0&&paise(l.rate)>=sell(l);
 const uncounted=lines.filter(l=>sendable(w,l.productId,loc)==null);
 const problem=!loc?'Choose where the stock goes out from'
  :lines.some(l=>Number(l.send)<0||!Number.isInteger(Number(l.send)||0))?'Quantities must be whole numbers'
  :over?`${over.name}: ${tooMany(overAt)}. ${most(overAt)?'Send '+count(most(overAt))+' or fewer.':sharesStock(w,lines,overAt,loc)?'Send 0, or fewer of the others.':'Send 0, or choose another location.'}`
  :!lines.some(l=>Number(l.send)>0)?'Enter how many to send'
  :lines.some(l=>Number(l.send)>0&&!(Number(l.rate)>0))?'Enter the rate for each product you send'
  :!d.courier.trim()?'Enter the courier or transport name':'';
 async function dispatch(){
  setBusy(true);setError('');
  const res=await command('stockRequestDispatch',{id:r.id,warehouseId:loc,courier:d.courier.trim(),tracking:d.tracking.trim(),charges:paise(d.charges),
   lines:lines.map(l=>({productId:l.productId,qty:Number(l.send)||0,rate:paise(l.rate)}))});
  setBusy(false);if(res?.failed)setError(res.error);else setStep('');
 }
 async function decline(why:string){
  setBusy(true);setError('');const res=await command('stockRequestDecline',{id:r.id,reason:why});setBusy(false);if(res?.failed)setError(res.error);else setStep('');
 }
 const back=()=>{setStep('');setError('')};
 const fromName=locations.find((x:Item)=>x.id===loc)?.name||'';
 const order=r.dispatch?(w.orders||[]).find((o:Item)=>o.id===r.dispatch.orderId):null;
 const trip=order?.delivery?.status==='Delivered'?'Delivered · '+when(order.delivery.deliveredAt):order?.delivery?.status==='Dispatched'?'On the way':'';
 const open=r.status==='Requested';
 const head=<div className="iv-fields pu-figures">{[['Franchise',r.franchise],['Asked by',r.requestedBy+' · '+dateLabel(r.date)],['Needed by',r.neededBy?dateLabel(r.neededBy):'Not given'],['Status',tag(requestLabel(r.status))]].map(([k,v]:any)=><div key={k}>{k}<strong>{v}</strong></div>)}</div>;
 return <Modal wide title={'Stock request '+r.number} Icon={Send} desc={r.franchise+' · '+r.lines.length+' products'} onClose={close}
  actions={open?<>{problem&&<span className={'fr-picked'+(over?' fr-neg':'')} role={over?'alert':undefined}>{problem}</span>}<Btn icon={Ban} onClick={()=>{setError('');setStep('decline')}}>Decline</Btn><Btn icon={X} onClick={close}>Close</Btn>
   <Btn primary icon={Truck} disabled={!!problem||busy} title={problem} onClick={()=>{setError('');setStep('confirm')}}>{'Bill and send · '+money(total)}</Btn></>
   :<>{order&&<Btn icon={Truck} onClick={()=>{close();navigate('pos/deliveries')}}>See in Deliveries</Btn>}{r.dispatch?.invoiceId&&<Btn icon={ReceiptText} onClick={()=>{close();navigate('pos/billing','invoice='+r.dispatch.invoiceId)}}>Open bill {r.dispatch.invoiceNumber}</Btn>}<Btn primary icon={Check} onClick={close}>Done</Btn></>}>
  {error&&!step&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {step==='confirm'&&<ConfirmSend r={r} lines={lines} paise={paise} noMargin={lines.filter(thin).map(l=>l.name)} from={fromName} courier={d.courier.trim()} tracking={d.tracking.trim()} charges={paise(d.charges)}
   total={total} busy={busy} error={error} back={back} send={dispatch}/>}
  {step==='decline'&&<DeclineRequest r={r} busy={busy} error={error} back={back} decline={decline}/>}
  {head}
  {r.note&&<div className="iv-note"><Info/><span>Note from {r.franchise}: {r.note}</span></div>}
  {open?<>
   <div className="fin-grid fr-from"><label>Send from<select value={loc} onChange={e=>setLoc(e.target.value)}>{locations.map((x:Item)=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label></div>
   <div className="fin-lines fr-send"><div className="fin-lines-head"><span>Product</span><span>Asked</span><span>Available</span><span>Send</span><span>Rate (₹)</span><span>Amount</span></div>
    {lines.map((l,i)=>{const can=sendable(w,l.productId,loc);const row=(k:string,v:string)=>setLines(lines.map((x,j)=>j===i?{...x,[k]:v}:x));
     return <div key={l.productId}><span><b>{l.name}</b><small>{l.unit}</small></span><span>{count(l.qty)}</span>
      <span className={can!=null&&can<l.qty?'cu-due':''}>{can==null?'Not counted':count(can)}{sharesStock(w,lines,i,loc)&&<small className="fr-shared">Same stock as {pool(w,l.productId,loc)!.name}</small>}</span>
      <span><input type="number" min="0" max={most(i)} step="1" inputMode="numeric" aria-label={'Send '+l.name} value={l.send} aria-invalid={!!tooMany(i)} onChange={e=>row('send',e.target.value)}/>
       {tooMany(i)&&<small className="fr-neg fr-over">{tooMany(i)}</small>}</span>
      <span><input type="number" min="0" step="0.01" inputMode="decimal" aria-label={'Rate for '+l.name} value={l.rate} onChange={e=>row('rate',e.target.value)}/>
       {thin(l)&&<small className="fr-thin">Sells at {money(sell(l))}: no margin for {r.franchise}</small>}</span>
      <strong>{money((Number(l.send)||0)*paise(l.rate))}</strong></div>})}</div>
   <div className="fin-grid">
    <label>Courier or transport<input list="fr-couriers" value={d.courier} maxLength={80} placeholder="e.g. ST Courier, own van" onChange={e=>setD({...d,courier:e.target.value})}/>
     <datalist id="fr-couriers">{couriers.map(c=><option key={c} value={c}/>)}</datalist></label>
    <label>Tracking / LR number<input value={d.tracking} maxLength={60} placeholder="Optional" onChange={e=>setD({...d,tracking:e.target.value})}/></label>
    <label>Courier charges (₹, added to the bill)<input type="number" min="0" step="0.01" inputMode="decimal" value={d.charges} placeholder="0" onChange={e=>setD({...d,charges:e.target.value})}/></label>
   </div>
   {uncounted.length>0&&<div className="iv-note pl-warn"><AlertTriangle/><span>{locations.find((x:Item)=>x.id===loc)?.name||'This location'} does not count stock for {uncounted.length===1?uncounted[0].name:uncounted.length+' of these products'}, so what is there cannot be checked. Add that stock in Inventory → Stock Overview to have it checked.</span></div>}
   <div className="iv-note"><Info/><span>Rates start from the {rule==='cost'?'purchase cost':rule==='selling'?'selling price':'franchise rate'} (Franchise Settings). Sending makes a credit bill to {r.franchise}, takes the stock out of {locations.find((x:Item)=>x.id===loc)?.name||'the location'} and adds it to {r.franchise}'s stock.</span></div>
  </>:<>
   {r.dispatch&&<div className="iv-fields pu-figures">{[...(r.dispatch.from?[['From',r.dispatch.from]]:[]),['To',r.franchise+(r.dispatch.to&&r.dispatch.to!==r.franchise?' · '+r.dispatch.to:'')],
    ['Courier',r.dispatch.courier],['Tracking / LR',r.dispatch.tracking||'—'],['Sent',when(r.dispatch.at)+' · '+r.dispatch.by],['Bill',r.dispatch.invoiceNumber+' · '+money(r.dispatch.amount)],
    ...(trip?[['Delivery',trip]]:[])].map(([k,v]:any)=><div key={k}>{k}<strong>{v}</strong></div>)}</div>}
   {r.declined&&<div className="iv-note pl-warn"><Ban/><span>Declined by {r.declined.by}: {r.declined.reason}</span></div>}
   <div className="fin-lines fr-sent"><div className="fin-lines-head"><span>Product</span><span>Asked</span><span>Sent</span><span>Rate</span><span>Amount</span></div>
    {r.lines.map((l:Item)=><div key={l.productId}><span><b>{l.name}</b><small>{l.unit}</small></span><span>{count(l.qty)}</span><span>{l.sent==null?'—':count(l.sent)}</span>
     <span>{l.rate?money(l.rate):'—'}</span><strong>{l.sent?money(l.sent*l.rate):'—'}</strong></div>)}
    {r.dispatch?.charges>0&&<div className="fr-charges"><span>Courier charges</span><span/><span/><span/><strong>{money(r.dispatch.charges)}</strong></div>}</div>
  </>}
  <section className="iv-box"><h2>What happened</h2><Steps rows={r.history||[]}/></section>
 </Modal>;
}

/** Before billing: what goes against what was asked, every line, with the ones that differ marked; from where, to whom, by which courier. */
function ConfirmSend({r,lines,paise,noMargin=[],from,courier,tracking,charges,total,busy,error,back,send}:any){
 const rows=lines.map((l:Item)=>({...l,n:Number(l.send)||0}));
 const differ=rows.filter((l:Item)=>l.n!==l.qty);
 return <Modal wide Icon={Truck} title={'Send to '+r.franchise+'?'} desc={differ.length?`${differ.length} of ${rows.length} products are not what they asked for`:'Exactly what they asked for'} onClose={back}
  actions={<><Btn icon={ArrowLeft} onClick={back}>Go back and change</Btn><Btn primary icon={Check} disabled={busy} onClick={send}>{busy?'Sending…':'Yes, bill and send · '+money(total)}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {differ.length?<div className="iv-note pl-warn fr-mismatch"><AlertTriangle/><span><b>Not the same as {r.franchise}'s request.</b> {differ.map((l:Item)=>`${l.name}: asked ${count(l.qty)}, sending ${count(l.n)}`).join(' · ')}. They get only what you send, and the bill is only for that.</span></div>
   :<div className="iv-note"><Check/><span>You are sending exactly what {r.franchise} asked for.</span></div>}
  {noMargin.length>0&&<div className="iv-note pl-warn"><AlertTriangle/><span>{noMargin.join(', ')}: the rate is not below the price {r.franchise} sells at, so they make nothing on {noMargin.length===1?'it':'them'}. Set franchise rates in Product Masters, or change the rate.</span></div>}
  <div className="fin-lines fr-confirm"><div className="fin-lines-head"><span>Product</span><span>Asked</span><span>Sending</span><span>Difference</span><span>Amount</span></div>
   {rows.map((l:Item)=><div key={l.productId} className={l.n!==l.qty?'off':''}><span><b>{l.name}</b><small>{l.unit}</small></span><span>{count(l.qty)}</span><strong>{count(l.n)}</strong>
    <span>{l.n===l.qty?'Same':l.n?count(l.qty-l.n)+' fewer':'Not sending'}</span><strong>{money(l.n*paise(l.rate))}</strong></div>)}
   {charges>0&&<div className="fr-charges"><span>Courier charges</span><span/><span/><span/><strong>{money(charges)}</strong></div>}</div>
  <div className="iv-fields pu-figures">{[['From',from],['To',r.franchise],['Courier',courier+(tracking?' · '+tracking:'')],['Credit bill to '+r.franchise,money(total)]]
   .map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
 </Modal>;
}
/** A yes-or-no step over a dialog, in a popup of its own, with a reason that is optional or required. */
function ReasonPopup({Icon,title,desc,confirmLabel,danger=false,optional=true,placeholder,busy,error,back,confirm}:any){
 const [why,setWhy]=useState('');
 const ok=optional||!!why.trim();
 return <Modal Icon={Icon} title={title} desc={desc} onClose={back}
  actions={<><Btn icon={ArrowLeft} onClick={back}>Go back</Btn><Btn primary className={danger?'fr-danger':undefined} icon={Icon} disabled={!ok||busy} title={ok?'':'Type the reason'} onClick={()=>confirm(why.trim())}>{busy?'Saving…':confirmLabel}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="fin-grid fr-why"><label>{optional?'Reason (optional)':'Reason'}<textarea value={why} maxLength={300} rows={3} autoFocus placeholder={placeholder} onChange={e=>setWhy(e.target.value)}/></label></div>
 </Modal>;
}
const DECLINE_REASONS=['Out of stock','Not enough stock right now','Will send with the next lot','Quantity is too high','Product not available'];
/** Declining needs a reason, which the franchise sees: pick a common one or type what happened. */
function DeclineRequest({r,busy,error,back,decline}:any){
 const [why,setWhy]=useState('');
 const reason=why.trim();
 return <Modal Icon={Ban} title={'Decline '+r.number+'?'} desc={r.franchise+' sees the reason'} onClose={back}
  actions={<><Btn icon={ArrowLeft} onClick={back}>Go back</Btn><Btn primary className="fr-danger" icon={Ban} disabled={!reason||busy} title={reason?'':'Choose or type the reason'} onClick={()=>decline(reason)}>{busy?'Declining…':'Decline request'}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="fr-reasons" role="group" aria-label="Common reasons">{DECLINE_REASONS.map(x=><button type="button" className="fr-reason" key={x} aria-pressed={why===x} onClick={()=>setWhy(x)}>{x}</button>)}</div>
  <div className="fin-grid fr-why"><label>Reason<textarea value={why} maxLength={300} rows={3} autoFocus placeholder="Choose one above, or type what happened" onChange={e=>setWhy(e.target.value)}/></label></div>
 </Modal>;
}

// ── Live activity ───────────────────────────────────────────────────────────
const KIND_ICON:Record<string,any>={sale:ReceiptText,payment:Wallet,expense:IndianRupee,stock:Package,delivery:Truck,request:Send,customer:Users,team:Users,login:LogIn,franchise:Building2,other:Activity};
/** The newest things that happened, across branches or in one; refreshed every 15 seconds while the page is open. */
function useActivity(branch:string,limit:number){
 const [state,set]=useState<{items:Item[];at:string;error:string;loading:boolean}>({items:[],at:'',error:'',loading:true});
 useEffect(()=>{
  let alive=true;
  const load=async()=>{
   if(document.visibilityState==='hidden')return;
   try{const r=await apiFetch('/api/franchises/activity?'+new URLSearchParams({branch,limit:String(limit)}));const d=await r.json();if(!r.ok)throw Error(d.error);if(alive)set({items:d.items,at:d.at,error:'',loading:false})}
   catch(e){if(alive)set(s=>({...s,error:(e as Error).message,loading:false}))}
  };
  load();const timer=setInterval(load,15000);
  const seen=()=>{if(document.visibilityState==='visible')load()};document.addEventListener('visibilitychange',seen);
  return ()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',seen)};
 },[branch,limit]);
 return state;
}
function FeedList({items,compact=false}:{items:Item[];compact?:boolean}){
 let day='';
 return <ol className={'fr-feed'+(compact?' compact':'')}>{items.map(x=>{
  const Icon=KIND_ICON[x.kind]||Activity,d=istDate(x.at),first=!compact&&d!==day;day=d;
  return <React.Fragment key={x.id}>{first&&<li className="fr-day">{d===istDate(new Date().toISOString())?'Today':dateLabel(d)}</li>}
   <li className={'fr-act k-'+x.kind}><span className="fr-act-icon"><Icon/></span>
    <div><b>{x.text}</b><small><i className={'fr-branch'+(x.branch==='main'?' hq':'')}>{x.branchName}</i>{x.who&&<> · {x.who}</>} · {clock(x.at)} · {ago(x.at)}</small></div>
    {x.amount!=null&&<strong>{money(x.amount)}</strong>}</li></React.Fragment>})}</ol>;
}
function Feed({branch,limit,compact,skipSignIns}:{branch:string;limit:number;compact?:boolean;skipSignIns?:boolean}){
 const {items:all,error,loading}=useActivity(branch,skipSignIns?limit*3:limit);
 const items=(skipSignIns?all.filter(x=>x.kind!=='login'):all).slice(0,limit);
 if(error&&!items.length)return <div className="iv-error" role="alert"><AlertTriangle/>{error}</div>;
 if(loading)return <p className="fin-muted" role="status">Loading activity…</p>;
 if(!items.length)return <p className="fin-muted">Nothing has happened yet.</p>;
 return <FeedList items={items} compact={compact}/>;
}
function LiveActivity(ctx:any){
 const {w,board}=ctx;
 const blank={branch:'',kind:'',q:'',signIns:false};
 const [f,set]=usePersist('fr-activity-'+w.user.id,blank);
 const {items,at,error,loading}=useActivity(f.branch,150);
 // Sign-ins are many and say little; they show only when asked for.
 const shown=items.filter(x=>(f.signIns||x.kind!=='login')&&(!f.kind||x.kind===f.kind)&&match(f.q,x.text,x.who,x.branchName));
 const today=istDate(new Date().toISOString()),todays=items.filter(x=>istDate(x.at)===today);
 return <>
  <Head title="Live Activity"><span className="fr-live"><span className="fr-live-dot"/>Live{at?' · updated '+clock(at):''}</span></Head>
  <Hero title="What is happening now" Icon={Radio} desc="Head Office and every franchise · refreshes every 15 seconds" stats={[
   ['Happened today',count(todays.length),Activity,f.branch?'In this branch':'Across all branches'],
   ['Bills today',count(todays.filter(x=>x.kind==='sale').length),ReceiptText,money(sum(todays.filter(x=>x.kind==='sale'),x=>x.amount))],
   ['Payments today',count(todays.filter(x=>x.kind==='payment').length),Wallet,money(sum(todays.filter(x=>x.kind==='payment'),x=>x.amount))],
   ['Busiest branch',(()=>{const by=new Map<string,number>();for(const x of todays)by.set(x.branchName,(by.get(x.branchName)||0)+1);const top=[...by].sort((a,b)=>b[1]-a[1])[0];return top?top[0]:'—'})(),Store,'By things done today']]}/>
  <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
   <Selector title="Branch" options={[{id:'main',name:'Head Office'},...board.map((x:Item)=>({id:x.id,name:x.name}))]} blank="All branches" value={f.branch} onChange={(e:any)=>set({...f,branch:e.target.value})}/>
   <Selector title="What" options={Object.entries(ACTIVITY_KINDS).filter(([k])=>k!=='login').map(([id,name])=>({id,name}))} blank="Everything" value={f.kind} onChange={(e:any)=>set({...f,kind:e.target.value})}/>
   <label className="fr-switch"><input type="checkbox" checked={!!f.signIns} onChange={e=>set({...f,signIns:e.target.checked})}/><span>Show sign-ins</span></label>
   <label className="iv-search"><Search size={17}/><input placeholder="Search bill number, customer or person" aria-label="Search" value={f.q} onChange={e=>set({...f,q:e.target.value})}/></label>
   <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn></div>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <section className="iv-box">{loading?<p className="fin-muted" role="status">Loading activity…</p>:!shown.length?<Empty icon={Activity} title="Nothing to show" text={items.length?'Nothing matches these filters.':'Activity appears here as soon as anyone bills, takes money, moves stock or signs in.'}/>:<FeedList items={shown}/>}</section>
 </>;
}

// ── Franchise team members ──────────────────────────────────────────────────
function TeamMembers(ctx:any){
 const {w,board,open}=ctx;
 const blank={q:'',franchise:'',role:'',tab:'Active'};
 const [f,set]=usePersist('fr-team-'+w.user.id,blank);
 const people=board.filter((x:Item)=>!x.error).flatMap((x:Item)=>(x.team||[]).map((u:Item)=>({...u,userId:u.id,id:x.id+':'+u.id,franchiseId:x.id,franchise:x.name,
  access:!u.active?'Turned off':u.signIn&&u.login?'Can sign in':u.login?'No password yet':'No login yet'})));
 const filtered=people.filter((u:Item)=>match(f.q,u.name,u.login,u.role,u.franchise)&&(!f.franchise||u.franchiseId===f.franchise)&&(!f.role||u.role===f.role));
 const shown=filtered.filter((u:Item)=>f.tab==='Active'?u.active:!u.active);
 const active=people.filter((u:Item)=>u.active),signedToday=active.filter((u:Item)=>u.lastSignIn&&istDate(u.lastSignIn)===w.today);
 const label=(t:string)=>t+' ('+filtered.filter((u:Item)=>(t==='Active')===u.active).length+')';
 const cols=[
  ['name','Team member',(u:Item)=><div className="cu-person"><Avatar name={u.name}/><div><b>{u.name}</b><small>{u.role}{u.custom?' · own features':''}</small></div></div>],
  ['franchise','Franchise'],['login','Signs in with',(u:Item)=>u.login?<span className="tm-id">{u.login}</span>:<span className="cu-muted">Not added</span>],
  ['access','Sign-in',(u:Item)=><span className={'tm-access '+(u.access==='Can sign in'?'ok':'warn')}>{u.access}</span>],
  ['lastSignIn','Last signed in',(u:Item)=>u.lastSignIn?when(u.lastSignIn):<span className="cu-muted">Never</span>],
  ['todayBilled','Billed today',(u:Item)=>u.todayBills?<span><strong>{money(u.todayBilled)}</strong><small className="cu-sub">{u.todayBills} bills</small></span>:'—'],
  ['monthBilled','This month',(u:Item)=>u.monthBilled?money(u.monthBilled):'—'],
 ];
 return <>
  <Head title="Franchise Team Members"><ExportMenu title="Franchise team members" cols={[['name','Name'],['franchise','Franchise'],['role','Role'],['login','Signs in with'],['access','Sign-in'],['todayBilled','Billed today','','money'],['monthBilled','This month','','money']]} rows={shown}/></Head>
  <Hero title="Franchise teams" Icon={Users} desc="Each franchise adds its own team; you can reset a password or turn someone off" stats={[
   ['People',count(active.length),Users,'In '+count(board.length)+' franchises'],
   ['Can sign in',count(active.filter((u:Item)=>u.access==='Can sign in').length),KeyRound,'Login and password set'],
   ['Signed in today',count(signedToday.length),LogIn,signedToday.slice(0,3).map((u:Item)=>u.name).join(', ')||'Nobody yet'],
   ['Billed today',money(sum(people,u=>u.todayBilled)),ShoppingCart,count(sum(people,u=>u.todayBills))+' bills']]}/>
  <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
   <label className="iv-search"><Search size={17}/><input placeholder="Search name, login or franchise" aria-label="Search" value={f.q} onChange={e=>set({...f,q:e.target.value})}/></label>
   <Selector title="Franchise" options={board.map((x:Item)=>({id:x.id,name:x.name}))} blank="All franchises" value={f.franchise} onChange={(e:any)=>set({...f,franchise:e.target.value})}/>
   <Selector title="Role" options={[...new Set(people.map((u:Item)=>u.role))]} blank="All roles" value={f.role} onChange={(e:any)=>set({...f,role:e.target.value})}/>
   <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn></div>
  <Tabs choices={['Active','Inactive'].map(label)} current={label(f.tab)} change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title={f.tab==='Active'?'Franchise team members':'Turned off'} cols={gridCols(cols)} rows={shown} limit={15} open={(u:Item)=>open({type:'member',franchiseId:u.franchiseId,userId:u.userId})}
   empty={<Empty icon={Users} title={f.tab==='Active'?'Nobody yet':'Nobody is turned off'} text="Each franchise owner adds their team in their own Team Members page."/>}/>
 </>;
}
function MemberDialog({ctx,franchiseId,userId}:any){
 const {board,command,close}=ctx;
 const f=board.find((x:Item)=>x.id===franchiseId),u=f?.team?.find((x:Item)=>x.id===userId);
 const [password,setPassword]=useState(''),[show,setShow]=useState(true),[ask,setAsk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(''),[copied,setCopied]=useState(false);
 if(!u)return <Modal title="Not found" light onClose={close} actions={<Btn icon={X} onClick={close}>Close</Btn>}><p>This person is no longer in the team.</p></Modal>;
 async function reset(){
  setBusy(true);setError('');const res=await command('franchiseMember',{franchiseId,userId,password});setBusy(false);
  if(res?.failed)setError(res.error);else setDone(password);
 }
 async function toggle(why:string){
  setBusy(true);setError('');const res=await command('franchiseMember',{franchiseId,userId,active:!u.active,reason:why});setBusy(false);if(res?.failed)setError(res.error);else setAsk(false);
 }
 const details=`${f.name}\nWebsite: ${window.location.origin}\nLogin ID: ${u.login}\nPassword: ${done}`;
 return <Modal title={u.name} Icon={Users} desc={<span className="pu-sub">{tag(u.active?'Active':'Inactive')} {u.role} · {f.name}</span>} onClose={close}
  actions={<>{u.role!=='Owner'||!u.active?<Btn icon={Power} onClick={()=>setAsk(true)}>{u.active?'Turn off':'Turn on'}</Btn>:null}<Btn icon={X} onClick={close}>Close</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<ReasonPopup Icon={Power} title={(u.active?'Turn '+u.name+' off':'Turn '+u.name+' on again')+'?'} danger={u.active} busy={busy} error={error} confirmLabel={u.active?'Turn off':'Turn on'}
   desc={u.active?'They are signed out at once and cannot sign in until turned on again.':'They can sign in again with their password.'}
   placeholder="Reason (optional)" back={()=>{setAsk(false);setError('')}} confirm={toggle}/>}
  <div className="iv-fields pu-figures">{[['Signs in with',u.login||'Not added'],['Last signed in',u.lastSignIn?when(u.lastSignIn):'Never'],['Billed today',money(u.todayBilled)],['This month',money(u.monthBilled)]].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  {done?<div className="fin-form tm-done"><p>New password set. Give {u.name} these to sign in; they were signed out everywhere.</p>
   <dl className="tm-login"><dt>Website</dt><dd>{window.location.origin}</dd><dt>Login ID</dt><dd>{u.login}</dd><dt>Password</dt><dd>{done}</dd></dl>
   <Btn icon={copied?Check:Copy} onClick={()=>navigator.clipboard?.writeText(details).then(()=>setCopied(true),()=>{})}>{copied?'Copied':'Copy login details'}</Btn></div>
  :<section className="iv-box fr-reset"><h2><KeyRound/>Reset password</h2>
   <div className="fin-grid"><label className="tm-pass">New password<span><input type={show?'text':'password'} value={password} maxLength={128} autoComplete="new-password" placeholder="At least 8 characters" onChange={e=>setPassword(e.target.value)}/>
    <button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}><Eye/></button></span></label></div>
   <div className="fr-reset-row"><Btn icon={KeyRound} onClick={()=>setPassword(suggest(u.name))}>Suggest one</Btn>
    <Btn primary icon={Check} disabled={password.length<8||busy} title={password.length<8?'At least 8 characters':''} onClick={reset}>{busy?'Saving…':'Set new password'}</Btn></div>
   <div className="iv-note"><Info/><span>The old password stops working at once. {f.name}'s activity log records that Head Office reset it.</span></div></section>}
 </Modal>;
}
/** An easy-to-read password: the first letters of a name, @ and four digits ("Kuma@4821"). */
function suggest(name:string){
 const n=new Uint32Array(1);crypto.getRandomValues(n);
 const word=(slug(name).slice(0,4)||'farm').replace(/^./,c=>c.toUpperCase());
 return word+'@'+String(1000+n[0]%9000);
}

// ── Add or edit a franchise ─────────────────────────────────────────────────
function FranchiseForm({ctx,record}:any){
 const {w,board,command,close,navigate}=ctx;
 const r=record||null,prefix=w.franchiseConfig?.prefix??'merchant.';
 const [f,set]=useState({name:r?.name||'',person:r?.person||'',phone:r?.phone||'',login:'',password:'',area:r?.area||'',address:r?.address||'',gst:r?.gst||'',openedOn:r?.openedOn||w.today,notes:r?.notes||''});
 const [typed,setTyped]=useState(false),[more,setMore]=useState(!!(r&&(r.address||r.gst||r.notes))),[show,setShow]=useState(true);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState<Item|null>(null),[copied,setCopied]=useState(false);
 const login=(typed?f.login:prefix+slug(f.name)).trim().toLowerCase();
 const used=[...(w.users||[]).map((u:Item)=>String(u.email||'').toLowerCase()),...board.flatMap((x:Item)=>(x.team||[]).map((u:Item)=>String(u.login||'').toLowerCase()))];
 const digits=f.phone.replace(/\D/g,'').replace(/^(91|0)(?=\d{10}$)/,'');
 const problem=!f.name.trim()?'Enter the franchise name':board.some((x:Item)=>x.id!==r?.id&&x.name.toLowerCase()===f.name.trim().toLowerCase())?'A franchise with this name already exists'
  :!f.person.trim()?"Enter the owner's name":f.phone&&digits.length!==10?'The mobile number needs 10 digits'
  :!r&&login.length<3?'The login ID needs at least 3 characters':!r&&used.includes(login)?'This login ID is already used':!r&&f.password.length<8?'Set a password of at least 8 characters':'';
 async function save(){
  setBusy(true);setError('');
  const res=await command('franchise',{id:r?.id,name:f.name.trim(),person:f.person.trim(),phone:digits,area:f.area,address:f.address,gst:f.gst,openedOn:f.openedOn,notes:f.notes,...(r?{}:{login,password:f.password})});
  setBusy(false);
  if(res?.failed){setError(res.error);return}
  if(r)close();else setSaved({...res,password:f.password});
 }
 if(saved){
  const site=window.location.origin;
  const details=`${saved.name} · ${w.settings.name} franchise\nWebsite: ${site}\nLogin ID: ${saved.login}\nPassword: ${saved.password}`;
  return <Modal title="Franchise added" Icon={Check} desc={saved.name} onClose={close}
   actions={<><Btn icon={copied?Check:Copy} onClick={()=>navigator.clipboard?.writeText(details).then(()=>setCopied(true),()=>{})}>{copied?'Copied':'Copy login details'}</Btn>
    <Btn icon={ChevronRight} onClick={()=>{close();navigate('franchises/all','franchise='+saved.id)}}>Open franchise</Btn><Btn primary icon={Check} onClick={close}>Done</Btn></>}>
   <div className="fin-form tm-done">
    <p>Give <b>{saved.person}</b> these to sign in. Nothing is sent anywhere.</p>
    <dl className="tm-login"><dt>Website</dt><dd>{site}</dd><dt>Login ID</dt><dd>{saved.login}</dd><dt>Password</dt><dd>{saved.password}</dd></dl>
    <ul className="fr-gets"><li><Check/>Their own POS, billing, customers, stock, purchases, money, reports and team</li><li><Check/>Your products, with your prices (no stock: they ask you for it from Inventory → Stock from Head Office)</li>
     <li><Check/>{saved.person} signs in as the franchise owner and adds their own team</li></ul>
   </div>
  </Modal>;
 }
 return <Modal title={r?'Edit '+r.name:'Add franchise'} Icon={Building2} desc={r?'Details Head Office keeps for this franchise':'A business of its own with its own login'} onClose={close}
  actions={<>{/already/.test(problem)&&<span className="fr-picked fr-neg" role="alert">{problem}</span>}<Btn icon={X} onClick={close}>Cancel</Btn><Btn primary icon={Check} disabled={!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':r?'Save changes':'Add franchise'}</Btn></>}>
  <div className="fin-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   <div className="fin-grid">
    <label>Franchise / business name<input autoFocus value={f.name} maxLength={80} placeholder="e.g. Anna Nagar" onChange={e=>set({...f,name:e.target.value})}/></label>
    <label>Owner's name<input value={f.person} maxLength={80} placeholder="e.g. Kumar" onChange={e=>set({...f,person:e.target.value})}/></label>
    <label>Owner's mobile<input value={f.phone} maxLength={16} inputMode="tel" placeholder="10 digits" onChange={e=>set({...f,phone:e.target.value})}/></label>
    <label>Area<input value={f.area} maxLength={80} placeholder="e.g. Anna Nagar, Chennai" onChange={e=>set({...f,area:e.target.value})}/></label>
    {!r&&<><label>Login ID · used to sign in<input value={login} maxLength={100} autoCapitalize="none" spellCheck={false} onChange={e=>{setTyped(true);set({...f,login:e.target.value})}}/></label>
     <label className="tm-pass">Password<span><input type={show?'text':'password'} value={f.password} maxLength={128} autoComplete="new-password" placeholder="At least 8 characters" onChange={e=>set({...f,password:e.target.value})}/>
      <button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}><Eye/></button></span></label></>}
   </div>
   {!r&&<div className="fr-reset-row"><Btn icon={KeyRound} onClick={()=>set({...f,password:suggest(f.person||f.name)})}>Suggest a password</Btn></div>}
   <button type="button" className="fin-link" aria-expanded={more} onClick={()=>setMore(!more)}>{more?'Fewer details':'More details (address, GSTIN, opening date, notes)'}</button>
   {more&&<div className="fin-grid">
    <label>Address<input value={f.address} maxLength={300} onChange={e=>set({...f,address:e.target.value})}/></label>
    <label>GSTIN<input value={f.gst} maxLength={20} autoCapitalize="characters" onChange={e=>set({...f,gst:e.target.value})}/></label>
    <label>Opened on<input type="date" value={f.openedOn} max={w.today} onChange={e=>set({...f,openedOn:e.target.value})}/></label>
    <label>Notes<input value={f.notes} maxLength={500} onChange={e=>set({...f,notes:e.target.value})}/></label>
   </div>}
   {!r&&<div className="iv-note"><KeyRound/><span>The login ID is made from the name ({prefix}…); you can change it. Nothing is sent to anyone: give them the login ID and password yourself.</span></div>}
  </div>
 </Modal>;
}

// ── Franchise settings ──────────────────────────────────────────────────────
const SECTION_NAMES:Record<string,string>={deliveries:'Deliveries',purchases:'Buying from their own suppliers',suppliers:'Suppliers',
 'follow-ups':'Customer follow-ups',whatsapp:'WhatsApp inbox',campaigns:'WhatsApp campaigns',automations:'WhatsApp automations'};
const ALWAYS=['POS and billing','Products','Stock and stock from Head Office','Customers','Money (payments, expenses, petty cash)','Reports and profit & loss','Their team','Company profile'];
function Settings(ctx:any){
 const {w,command,board}=ctx;
 const cfg=w.franchiseConfig||{prefix:'merchant.',price:'franchise',off:[]};
 const sections:string[]=w.franchiseSections||Object.keys(SECTION_NAMES);
 const [f,set]=useState({prefix:cfg.prefix,price:cfg.price,off:cfg.off as string[]});
 const [prices,setPrices]=useState(false),[busy,setBusy]=useState(''),[note,setNote]=useState(''),[error,setError]=useState('');
 const changed=JSON.stringify(f)!==JSON.stringify({prefix:cfg.prefix,price:cfg.price,off:cfg.off});
 async function save(){
  setBusy('save');setError('');setNote('');
  const res=await command('franchiseSettings',f);setBusy('');
  if(res?.failed)setError(res.error);else setNote('Saved. Franchises see the change the next time they open a page.');
 }
 async function share(){
  setBusy('share');setError('');setNote('');
  const res=await command('franchiseProducts',{prices});setBusy('');
  if(res?.failed)setError(res.error);else setNote(`Sent to ${res.franchises} franchises: ${res.added} new products added${prices?', '+res.updated+' updated':''}.`);
 }
 const flip=(m:string)=>set({...f,off:f.off.includes(m)?f.off.filter(x=>x!==m):[...f.off,m]});
 return <>
  <Head title="Franchise Settings">{changed&&<Btn icon={X} onClick={()=>set({prefix:cfg.prefix,price:cfg.price,off:cfg.off})}>Undo changes</Btn>}
   <Btn primary icon={Check} disabled={!changed||!!busy} onClick={save}>{busy==='save'?'Saving…':'Save changes'}</Btn></Head>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {note&&<div className="iv-note fr-ok" role="status"><Check/><span>{note}</span></div>}
  <div className="fr-settings">
   <section className="iv-box"><h2><KeyRound/>Franchise logins</h2>
    <div className="fin-grid"><label>Login IDs start with<input value={f.prefix} maxLength={30} autoCapitalize="none" spellCheck={false} onChange={e=>set({...f,prefix:e.target.value.toLowerCase()})}/></label></div>
    <p className="fin-muted">A new franchise called "Anna Nagar" gets the login ID <span className="tm-id">{(f.prefix||'')+'annanagar'}</span>. You can still change it when you add the franchise. Existing logins stay as they are.</p></section>
   <section className="iv-box"><h2><ReceiptText/>Price of stock sent to franchises</h2>
    <div className="fr-choices" role="radiogroup" aria-label="Price of stock sent to franchises">{[['franchise','Franchise rate','From Product Masters. Products without one use the purchase cost.'],['cost','Purchase cost','What the stock cost you; no margin for Head Office.'],['selling','Selling price','The normal selling price.']].map(([k,t,d])=>
     <button type="button" role="radio" aria-checked={f.price===k} key={k} className={f.price===k?'on':''} onClick={()=>set({...f,price:k})}><b>{t}</b><span>{d}</span></button>)}</div>
    <p className="fin-muted">This only fills in the rate when you send stock; you can change any rate there.</p></section>
   <section className="iv-box fr-wide"><h2><ToggleRight/>What every franchise can use</h2>
    <div className="fr-sections">
     <div><h3>Always on</h3><ul className="fr-gets">{ALWAYS.map(x=><li key={x}><Check/>{x}</li>)}</ul></div>
     <div><h3>You choose</h3>{sections.map(m=><label key={m} className="fr-switch"><input type="checkbox" checked={!f.off.includes(m)} onChange={()=>flip(m)}/><span>{SECTION_NAMES[m]||m}</span><em>{f.off.includes(m)?'Off':'On'}</em></label>)}</div>
    </div>
    <p className="fin-muted">This applies to all {count(board.length)} franchises. Inside a franchise, the owner then decides what each of their team can use.</p></section>
   <section className="iv-box fr-wide"><h2><Package/>Products</h2>
    <p>Each franchise gets your products when it is added. Products you add later reach a franchise when it asks you for them; you can also send them to every franchise now.</p>
    <label className="fr-switch"><input type="checkbox" checked={prices} onChange={e=>setPrices(e.target.checked)}/><span>Also update names, photos and prices of the products they already have</span></label>
    <div className="fr-reset-row"><Btn icon={Send} disabled={!!busy||!board.length} onClick={share}>{busy==='share'?'Sending…':'Send products to all franchises'}</Btn></div></section>
  </div>
 </>;
}

