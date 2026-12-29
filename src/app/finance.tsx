// Finance: overview with the day book, income (customer payments), expenses, petty cash and receivables.
// Payables (supplier bills) live in the Purchases workspace. Links: ?new=payment|expense, ?customer=<id>.
import React,{useState,useEffect,useMemo} from 'react';
import {Wallet,HandCoins,ReceiptText,Landmark,Banknote,Smartphone,TrendingUp,AlertTriangle,Info,Plus,X,Check,Phone,MessageCircle,
 PiggyBank,ArrowRight,Undo2,Pencil,Ban,Search,SlidersHorizontal,Repeat2,Scale,Users,Trash2,CalendarDays,Tags} from 'lucide-react';
import {type Props} from './pages';
import {dateLabel,count} from './types';
import {Grid} from './inventory';
import {Btn,Modal,Selector,Tabs,Hero,money,tag,usePersist,ExportMenu,gridCols,Head,Empty,Ask} from './kit';
import {waNumber} from './customer-model';
import {METHODS,CASH_KINDS,PERIODS,AGES,periodRange,within,paymentRows,expenseRows,billRows,dayBook,totals,cashBook,
 receivableRows,supplierPayments,clock,methodOf,expenseCategories,subcategoriesOf,isVehicleCost} from './finance-model';
import {ExpenseMaster} from './expense-master';
import './finance.css';

type Item=Record<string,any>;
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
const rupeesText=(p:number)=>p?String(p/100):'';
const toPaise=(v:string)=>Math.round(Number(String(v).replace(/,/g,'')||0)*100);
const METHOD_ICON:Record<string,any>={Cash:Banknote,UPI:Smartphone,Bank:Landmark};
const match=(q:string,...parts:any[])=>!q||parts.join(' ').toLowerCase().includes(q.trim().toLowerCase());

export function Finance(p:Props){
 const {w,item,params}=p;
 const can=(m:string)=>w.permissions.write.includes(m);
 const perms={payments:can('payments'),expenses:can('expenses'),reverse:['Owner','Accountant'].includes(w.user.role)};
 const [dialog,setDialog]=useState<any>(null);
 const query=params.toString();
 useEffect(()=>{
  const fresh=params.get('new');
  if(fresh==='payment')setDialog({type:'receive',customerId:params.get('customer')||''});
  else if(fresh==='expense')setDialog({type:'expenses'});
 },[item.path,query]);// eslint-disable-line react-hooks/exhaustive-deps
 const close=()=>setDialog(null);
 const ctx={...p,perms,open:setDialog,close};
 const View=({'finance/income':Income,'finance/expenses':Expenses,'masters/expenses':ExpenseMaster,'finance/petty-cash':PettyCash,'finance/receivables':Receivables} as Record<string,any>)[item.path]||Overview;
 return <div className="iv pu cu fin">
  <View {...ctx}/>
  {dialog&&<Dialogs ctx={ctx} d={dialog}/>}
 </div>;
}

function Dialogs({ctx,d}:any){
 const {w,command,close,open}=ctx;
 if(d.type==='receive')return <ReceivePayment w={w} command={command} customerId={d.customerId} invoiceId={d.invoiceId} onClose={d.back?()=>open(d.back):close}/>;
 if(d.type==='payment')return <PaymentView ctx={ctx} pay={d.pay}/>;
 if(d.type==='expenses')return <AddExpenses w={w} command={command} onClose={close} navigate={ctx.navigate}/>;
 if(d.type==='expense')return <EditExpense ctx={ctx} e={d.expense}/>;
 if(d.type==='day')return <DayView ctx={ctx} day={d.day}/>;
 if(d.type==='move')return <MoveCash w={w} command={command} kind={d.kind} onClose={close}/>;
 if(d.type==='count')return <CountCash w={w} command={command} onClose={close}/>;
 if(d.type==='cashday')return <CashDayView ctx={ctx} day={d.day}/>;
 if(d.type==='dues')return <DuesView ctx={ctx} c={d.customer}/>;
 return null;
}

// ── Shared pieces ───────────────────────────────────────────────────────────
function FilterBar({f,set,blank,placeholder,children}:any){
 return <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
  {placeholder&&<label className="iv-search"><Search size={17}/><input placeholder={placeholder} aria-label="Search" value={f.q||''} onChange={e=>set({...f,q:e.target.value})}/></label>}
  {children}
  <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn>
 </div>;
}
function PeriodPicker({w,f,set}:any){
 return <><Selector title="Dates" options={PERIODS} value={f.period} onChange={(e:any)=>set({...f,period:e.target.value,...(e.target.value==='Custom'&&!f.from?{from:w.today.slice(0,8)+'01',to:w.today}:{})})}/>
  {f.period==='Custom'&&<><label>From<input type="date" value={f.from||''} max={w.today} onChange={e=>set({...f,from:e.target.value})}/></label>
   <label>To<input type="date" value={f.to||''} max={w.today} onChange={e=>set({...f,to:e.target.value})}/></label></>}</>;
}
const rangeText=(f:Item,r:{from:string;to:string})=>f.period==='Custom'?dateLabel(r.from)+' – '+dateLabel(r.to):f.period;
function MethodTiles({value,set,methods=METHODS,label='Paid by'}:{value:string;set:(m:string)=>void;methods?:string[];label?:string}){
 return <fieldset className="fin-methods"><legend>{label}</legend>{methods.map(m=>{const Icon=METHOD_ICON[m]||Wallet;
  return <button type="button" key={m} role="radio" aria-checked={value===m} onClick={()=>set(m)}><Icon/>{m}</button>})}</fieldset>;
}
function Who({name,sub}:{name:string;sub?:string}){
 return <div className="fin-who"><b>{name}</b>{sub&&<small>{sub}</small>}</div>;
}
function Contact({phone,name,text=''}:{phone:string;name:string;text?:string}){
 if(!phone)return null;
 return <span className="cu-contact" onClick={e=>e.stopPropagation()}>
  <a href={'tel:+'+waNumber(phone)} title={'Call '+name} aria-label={'Call '+name}><Phone/></a>
  <a href={'https://wa.me/'+waNumber(phone)+(text?'?text='+encodeURIComponent(text):'')} target="_blank" rel="noreferrer" title={'WhatsApp '+name} aria-label={'WhatsApp '+name}><MessageCircle/></a>
 </span>;
}
async function run(command:any,action:string,payload:Item,setBusy:(b:boolean)=>void,setError:(s:string)=>void){
 setBusy(true);setError('');
 try{const r=await command(action,payload);if(r?.failed){setError(r.error||'Not saved');return null}return r}
 catch(e){setError((e as Error).message);return null}
 finally{setBusy(false)}
}
function Lines({rows,empty}:{rows:React.ReactNode[][];empty:string}){
 if(!rows.length)return <p className="fin-muted">{empty}</p>;
 return <div className="fin-lines">{rows.map((r,i)=><div key={i}>{r.map((c,j)=><span key={j}>{c}</span>)}</div>)}</div>;
}

// ── Overview ────────────────────────────────────────────────────────────────
function Overview(ctx:any){
 const {w,open,navigate,perms}=ctx;
 const blank={period:'This month',from:'',to:''};
 const [f,set]=usePersist('fin-overview-'+w.user.id,blank);
 const r=periodRange(f.period,w.today,f);
 const days=dayBook(w,r),t=totals(days);
 const dues=receivableRows(w),toCollect=sum(dues,x=>x.due),overdue=sum(dues,x=>x.overdue);
 const bills=(w.bills||[]).filter((b:Item)=>b.status!=='Void');
 const toPay=sum(bills,b=>b.balance||0),billed=sum(bills.filter((b:Item)=>within(b.date,r)),b=>b.amount);
 const cash=cashBook(w).balance;
 const profit=t.sales-billed-t.expenses;
 const cols=[
  ['date','Date',(x:Item)=><b>{dateLabel(x.date)}</b>],['bills','Bills'],['sales','Sales',null,'money'],
  ['Cash','Cash in',null,'money'],['UPI','UPI in',null,'money'],['Bank','Bank in',null,'money'],['Other','Other in',null,'money',true],
  ['expenses','Expenses',null,'money'],['suppliers','Paid suppliers',null,'money'],
  ['net','Money in − out',(x:Item)=><strong className={x.net<0?'fin-neg':'fin-pos'}>{money(x.net)}</strong>],
 ];
 const exportCols=[['date','Date'],['bills','Bills'],['sales','Sales','','money'],['Cash','Cash in','','money'],['UPI','UPI in','','money'],['Bank','Bank in','','money'],
  ['Other','Other in','','money'],['expenses','Expenses','','money'],['suppliers','Paid suppliers','','money'],['net','Money in − out','','money']];
 return <>
  <Head title="Financial Overview"><ExportMenu title="Day book" cols={exportCols} rows={days}/></Head>
  <Hero title="Money" Icon={Wallet} desc={rangeText(f,r)} stats={[
   ['Sales billed',money(t.sales),ReceiptText,count(t.bills)+' bills'],
   ['Money received',money(t.received),HandCoins,`Cash ${money(t.Cash)} · UPI ${money(t.UPI)} · Bank ${money(t.Bank)}`],
   ['Money paid out',money(t.out),Wallet,`Expenses ${money(t.expenses)} · Suppliers ${money(t.suppliers)}`],
   ['To collect',money(toCollect),AlertTriangle,overdue?money(overdue)+' overdue':count(dues.length)+' customers']]}/>
  <FilterBar f={f} set={set} blank={blank}><PeriodPicker w={w} f={f} set={set}/></FilterBar>
  <div className="fin-pair">
   <section className="iv-box fin-flow"><h2>Money in and out · {rangeText(f,r)}</h2>
    <dl>
     <dt className="fin-head">Money in</dt>
     {METHODS.map(m=><React.Fragment key={m}><dt>{m}</dt><dd>{money(t[m])}</dd></React.Fragment>)}
     {t.Other>0&&<><dt>Other</dt><dd>{money(t.Other)}</dd></>}
     <dt className="fin-sub">Total received</dt><dd className="fin-sub">{money(t.received)}</dd>
     <dt className="fin-head">Money out</dt>
     <dt>Expenses</dt><dd>{money(t.expenses)}</dd>
     <dt>Paid to suppliers</dt><dd>{money(t.suppliers)}</dd>
     <dt className="fin-sub">Total paid out</dt><dd className="fin-sub">{money(t.out)}</dd>
     <dt className="fin-total">Money in − out</dt><dd className={'fin-total '+(t.net<0?'fin-neg':'fin-pos')}>{money(t.net)}</dd>
    </dl>
   </section>
   <section className="iv-box fin-balances"><h2>Where things stand</h2>
    <button onClick={()=>navigate('finance/receivables')}><HandCoins/><span>To collect from customers<small>{count(dues.length)} customers{overdue?' · '+money(overdue)+' overdue':''}</small></span><strong>{money(toCollect)}</strong><ArrowRight/></button>
    <button onClick={()=>navigate('finance/payables')}><Landmark/><span>To pay suppliers<small>{count(bills.filter((b:Item)=>b.balance>0).length)} bills unpaid</small></span><strong>{money(toPay)}</strong><ArrowRight/></button>
    {perms.payments||w.permissions.view.includes('payments')?<button onClick={()=>navigate('finance/petty-cash')}><PiggyBank/><span>Cash in hand<small>From the petty cash book</small></span><strong>{money(cash)}</strong><ArrowRight/></button>:null}
    <div className="fin-profit"><Scale/><span>Rough profit · {rangeText(f,r)}<small>Sales {money(t.sales)} − supplier bills {money(billed)} − expenses {money(t.expenses)}. Stock left over is not counted.</small></span><strong className={profit<0?'fin-neg':'fin-pos'}>{money(profit)}</strong></div>
   </section>
  </div>
  <Grid title="Day by day" cols={gridCols(cols)} rows={days} limit={10} open={(x:Item)=>open({type:'day',day:x})}
   empty={<Empty icon={CalendarDays} title="Nothing on these dates" text="Bills, payments and expenses appear here day by day."/>}/>
 </>;
}

function DayView({ctx,day}:any){
 const {w,close}=ctx;
 const r={from:day.date,to:day.date};
 const bills=billRows(w).filter((b:Item)=>within(b.date,r));
 const pays=paymentRows(w).filter((p:Item)=>!p.reversed&&within(p.date,r));
 const spent=expenseRows(w).filter((e:Item)=>e.status!=='Void'&&within(e.date,r));
 const suppliers=new Map<string,string>((w.suppliers||[]).map((s:Item)=>[s.id,s.name]));
 const paid=supplierPayments(w).filter((p:Item)=>within(p.date,r));
 return <Modal wide title={dateLabel(day.date)} Icon={CalendarDays} desc={`${count(day.bills)} bills · received ${money(day.received)} · paid out ${money(day.out)}`} onClose={close}
  actions={<Btn icon={X} onClick={close}>Close</Btn>}>
  <div className="iv-fields pu-figures">{[['Sales',money(day.sales)],['Cash in',money(day.Cash)],['UPI in',money(day.UPI)],['Bank in',money(day.Bank)],['Expenses',money(day.expenses)],['Paid suppliers',money(day.suppliers)]].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <section className="iv-box"><h2>Bills ({bills.length})</h2>
   <Lines empty="No bills this day." rows={bills.map((b:Item)=>[clock(b.createdAt),<b key="n">{b.number}</b>,b.customerName,b.by||'—',b.paidNow?`${b.payMethod} ${money(b.paidNow)}`:'On credit',<strong key="a">{money(b.net)}</strong>])}/></section>
  <section className="iv-box"><h2>Money in ({pays.length})</h2>
   <Lines empty="No payments this day." rows={pays.map((p:Item)=>[clock(p.createdAt),p.customer,p.method+(p.reference?' · '+p.reference:''),p.by||'—',<strong key="a">{money(p.amount)}</strong>])}/></section>
  <section className="iv-box"><h2>Money out ({spent.length+paid.length})</h2>
   <Lines empty="Nothing paid out this day." rows={[...spent.map((e:Item)=>[e.category,e.payee||'—',e.method,e.by||'—',<strong key="a">{money(e.amount)}</strong>]),
    ...paid.map((p:Item)=>['Supplier payment',suppliers.get(p.supplierId)||'Supplier',p.method,p.createdBy||'—',<strong key="a">{money(p.amount)}</strong>])]}/></section>
 </Modal>;
}

// ── Income: customer payments ───────────────────────────────────────────────
function Income(ctx:any){
 const {w,open,perms}=ctx;
 const blank={q:'',period:'This month',from:'',to:'',by:'',tab:'All'};
 const [f,set]=usePersist('fin-income-'+w.user.id,blank);
 const r=periodRange(f.period,w.today,f);
 const all=paymentRows(w).filter((p:Item)=>within(p.date,r)&&match(f.q,p.customer,p.code,p.phone,p.reference)&&(!f.by||p.actorId===f.by));
 const tabs=['All',...METHODS,'Other','Reversed'];
 const inTab=(p:Item,t:string)=>t==='All'?true:t==='Reversed'?p.reversed:!p.reversed&&methodOf(p.method)===t;
 const shown=all.filter((p:Item)=>inTab(p,f.tab));
 const posted=all.filter((p:Item)=>!p.reversed),by=(m:string)=>sum(posted.filter((p:Item)=>methodOf(p.method)===m),p=>p.amount);
 const takers=[...new Map(paymentRows(w).filter((p:Item)=>p.actorId).map((p:Item)=>[p.actorId,{id:p.actorId,name:p.by}])).values()];
 const advance=sum(paymentRows(w),p=>p.advance);
 const cols=[
  ['date','Date',(p:Item)=><Who name={dateLabel(p.date)} sub={clock(p.createdAt)}/>],
  ['customer','Customer',(p:Item)=><Who name={p.customer} sub={[p.code,p.phone].filter(Boolean).join(' · ')}/>],
  ['amount','Amount',(p:Item)=><strong className={p.reversed?'fin-struck':''}>{money(p.amount)}</strong>],
  ['method','Method',(p:Item)=><Who name={p.method} sub={p.reference}/>],
  ['applied','Paid for',(p:Item)=>p.applied.length?<span>{p.applied.map((a:Item)=>a.number).join(', ')}{p.advance>0&&<small className="cu-sub">+ {money(p.advance)} advance</small>}</span>:p.advance>0?<span>Advance {money(p.advance)}</span>:'—'],
  ['by','Received by',(p:Item)=>p.by||<span className="cu-muted">Not recorded</span>],
  ['status','Status',(p:Item)=>tag(p.status)],
 ];
 const exportCols=[['date','Date'],['customer','Customer'],['code','Code'],['amount','Amount','','money'],['method','Method'],['reference','Reference'],['by','Received by'],['status','Status']];
 return <>
  <Head title="Income">
   {perms.payments&&<Btn primary icon={HandCoins} onClick={()=>open({type:'receive'})}>Receive payment</Btn>}
   <ExportMenu title="Payments received" cols={exportCols} rows={shown}/>
  </Head>
  <Hero title="Payments received" Icon={HandCoins} desc={rangeText(f,r)} stats={[
   ['Received',money(sum(posted,p=>p.amount)),HandCoins,count(posted.length)+' payments'],
   ['Cash',money(by('Cash')),Banknote,'Into the cash drawer'],['UPI',money(by('UPI')),Smartphone,''],
   ['Bank',money(by('Bank')+by('Other')),Landmark,advance?money(advance)+' held as advance':'Transfers and cheques']]}/>
  <FilterBar f={f} set={set} blank={blank} placeholder="Search customer, mobile or reference">
   <PeriodPicker w={w} f={f} set={set}/>
   <Selector title="Received by" options={takers} blank="Anyone" value={f.by} onChange={(e:any)=>set({...f,by:e.target.value})}/>
  </FilterBar>
  <Tabs choices={tabs.map(t=>t+' ('+all.filter((p:Item)=>inTab(p,t)).length+')')} current={tabs.map(t=>t+' ('+all.filter((p:Item)=>inTab(p,t)).length+')').find(t=>t.startsWith(f.tab+' ('))}
   change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title="Payments" cols={gridCols(cols)} rows={shown} limit={12} open={(x:Item)=>open({type:'payment',pay:x})}
   empty={<Empty icon={HandCoins} title="No payments here" text="Payments taken at the POS and recorded here appear in this list."
    action={perms.payments?<Btn primary icon={HandCoins} onClick={()=>open({type:'receive'})}>Receive payment</Btn>:null}/>}/>
 </>;
}

function PaymentView({ctx,pay}:any){
 const {w,command,close,perms,navigate}=ctx;
 const p=paymentRows(w).find((x:Item)=>x.id===pay.id)||pay;
 const [ask,setAsk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const open=(w.invoices||[]).filter((i:Item)=>i.customerId===p.customerId&&i.balance>0).sort((a:Item,b:Item)=>a.date.localeCompare(b.date));
 async function apply(){
  let left=p.advance;const allocations:Item[]=[];
  for(const i of open){const amount=Math.min(left,i.balance);if(amount>0){allocations.push({invoiceId:i.id,amount});left-=amount}}
  await run(command,'allocate',{paymentId:p.id,allocations},setBusy,setError);
 }
 async function reverse(reason:string){if(await run(command,'reversePayment',{id:p.id,reason},setBusy,setError))setAsk(false)}
 return <Modal title={money(p.amount)+' from '+p.customer} Icon={HandCoins} desc={<span className="pu-sub">{tag(p.status)} {p.method}{p.reference?' · '+p.reference:''} · {dateLabel(p.date)} {clock(p.createdAt)}</span>} onClose={close}
  actions={<>
   <Btn icon={Users} onClick={()=>{close();navigate('customers/all','customer='+p.customerId)}}>Customer profile</Btn>
   {perms.reverse&&!p.reversed&&<Btn icon={Undo2} onClick={()=>setAsk(true)}>Reverse</Btn>}
   {perms.payments&&!p.reversed&&p.advance>0&&open.length>0&&<Btn primary icon={Check} disabled={busy} onClick={apply}>Use advance for bills</Btn>}
   <Btn icon={X} onClick={close}>Close</Btn></>}>
  <div className="fin-form">
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<Ask label="Reverse this payment? The bills it paid become unpaid again. Use this only for a payment entered by mistake." busy={busy} onCancel={()=>setAsk(false)} confirm={reverse}/>}
  {p.reversed&&<div className="iv-note"><Undo2/><span>Reversed{p.reversedAt?' on '+dateLabel(String(p.reversedAt).slice(0,10)):''}: {p.reversalReason}</span></div>}
  <div className="iv-fields pu-figures">{[['Amount',money(p.amount)],['Method',p.method],['Reference',p.reference||'—'],['Received by',p.by||'Not recorded'],['Customer',p.customer],['Advance left',p.advance?money(p.advance):'—']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <section className="iv-box"><h2>Paid for</h2>
   <Lines empty={p.advance>0?'Held as an advance. Use it for the next bills.':'Not applied to any bill.'} rows={p.applied.map((a:Item)=>[<b key="n">{a.number}</b>,<strong key="a">{money(a.amount)}</strong>])}/></section>
  {p.notes&&<p className="fin-muted">Note: {p.notes}</p>}
  </div>
 </Modal>;
}

/** Take money from a customer: their dues are paid oldest bill first unless one bill is chosen. Used across the app. */
export function ReceivePayment({w,command,customerId='',invoiceId='',onClose,onSaved}:{w:Item;command:any;customerId?:string;invoiceId?:string;onClose:()=>void;onSaved?:(r:Item)=>void}){
 const [cid,setCid]=useState(customerId||(invoiceId?(w.invoices||[]).find((i:Item)=>i.id===invoiceId)?.customerId:'')||'');
 const [bill,setBill]=useState(invoiceId);
 const [q,setQ]=useState(''),[method,setMethod]=useState('Cash'),[reference,setReference]=useState(''),[date,setDate]=useState(w.today),[note,setNote]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState<Item|null>(null);
 const dues=useMemo(()=>new Map(receivableRows(w).map(r=>[r.id,r])),[w]);
 const c=(w.customers||[]).find((x:Item)=>x.id===cid);
 const open:Item[]=dues.get(cid)?.bills||[];
 const target=bill?open.filter(b=>b.id===bill):open;
 const due=sum(target,b=>b.balance);
 const [text,setText]=useState(()=>rupeesText(invoiceId?open.find(b=>b.id===invoiceId)?.balance||0:dues.get(customerId)?.due||0));
 const amount=toPaise(text);
 useEffect(()=>{if(!customerId&&cid)setText(rupeesText(dues.get(cid)?.due||0))},[cid]);// eslint-disable-line react-hooks/exhaustive-deps
 let left=amount;const plan:Item[]=target.map((b:Item):Item=>{const pay=Math.min(left,b.balance);left-=pay;return {...b,pay}}).filter((b:Item)=>b.pay>0);
 const advance=Math.max(0,left);
 const matches=(w.customers||[]).filter((x:Item)=>x.active!==false&&match(q,x.name,x.phone,x.code))
  .sort((a:Item,b:Item)=>(dues.get(b.id)?.due||0)-(dues.get(a.id)?.due||0)||a.name.localeCompare(b.name)).slice(0,8);
 const problem=!c?'Choose the customer':amount<=0?'Enter the amount received':date>w.today?'The date cannot be in the future':'';
 async function save(){
  const r=await run(command,'payment',{customerId:cid,amount,method,reference:method==='Cash'?'':reference.trim(),date,notes:note.trim(),allocations:plan.map(b=>({invoiceId:b.id,amount:b.pay}))},setBusy,setError);
  if(r){setDone({amount,plan,advance,owes:Math.max(0,(dues.get(cid)?.due||0)-sum(plan,b=>b.pay))});onSaved?.(r)}
 }
 if(done)return <Modal title="Payment saved" Icon={HandCoins} desc={c?.name} onClose={onClose} actions={<Btn primary icon={Check} onClick={onClose}>Done</Btn>}>
  <div className="fin-done"><span className="co-tick"><Check/></span><h3>{money(done.amount)} received from {c?.name} by {method}</h3>
   <Lines empty="" rows={[...done.plan.map((b:Item)=>[<b key="n">{b.number}</b>,b.pay===b.balance?'Paid in full':'Part paid',<strong key="a">{money(b.pay)}</strong>]),...(done.advance?[['Advance','For the next bills',<strong key="a">{money(done.advance)}</strong>]]:[])]}/>
   <p className="fin-owes">{c?.name} owes now <strong>{money(done.owes)}</strong></p></div>
 </Modal>;
 return <Modal title="Receive payment" Icon={HandCoins} desc="Money from a customer for their bills" onClose={onClose}
  actions={<><Btn icon={X} onClick={onClose}>Cancel</Btn><Btn primary icon={Check} disabled={!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':'Save payment'+(amount>0?' · '+money(amount):'')}</Btn></>}>
  <div className="fin-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   {c?<div className="fin-customer"><span className="fin-avatar">{c.name.slice(0,1)}</span><div><b>{c.name}</b><small>{[c.code,c.phone].filter(Boolean).join(' · ')}</small></div>
     <span className={'fin-due'+(dues.get(cid)?' owes':'')}>{dues.get(cid)?<>Owes<b>{money(dues.get(cid)!.due)}</b></>:'No dues'}</span>
     {!customerId&&!invoiceId&&<button type="button" className="fin-link" onClick={()=>{setCid('');setBill('')}}>Change</button>}</div>
   :<div className="fin-pick"><label className="iv-search"><Search size={17}/><input autoFocus placeholder="Search customer name, mobile or code" aria-label="Search customer" value={q} onChange={e=>setQ(e.target.value)}/></label>
     <div className="fin-choices">{matches.map((x:Item)=><button type="button" key={x.id} onClick={()=>{setCid(x.id);setBill('')}}><b>{x.name}</b><small>{[x.code,x.phone].filter(Boolean).join(' · ')}</small>
      <span>{dues.get(x.id)?money(dues.get(x.id)!.due)+' due':'No dues'}</span></button>)}{!matches.length&&<p className="fin-muted">No customer matches.</p>}</div></div>}
   {c&&<>
    {open.length>0&&<label>Pay for<select value={bill} onChange={e=>{setBill(e.target.value);const b=open.find(x=>x.id===e.target.value);setText(rupeesText(b?b.balance:dues.get(cid)?.due||0))}}>
     <option value="">All dues · oldest bill first ({open.length} bills)</option>{open.map(b=><option key={b.id} value={b.id}>{b.number} · {dateLabel(b.date)} · {money(b.balance)} due</option>)}</select></label>}
    <div className="fin-amount"><label>Amount received (₹)<input inputMode="decimal" value={text} onChange={e=>setText(e.target.value.replace(/[^\d.]/g,''))} placeholder="0"/></label>
     {due>0&&<button type="button" aria-pressed={amount===due} onClick={()=>setText(rupeesText(due))}>{bill?'Full bill':'All dues'} {money(due)}</button>}</div>
    <MethodTiles value={method} set={setMethod} label="Paid by"/>
    <div className="fin-row">{method!=='Cash'&&<label>{method} reference<input value={reference} maxLength={80} onChange={e=>setReference(e.target.value)} placeholder="Optional"/></label>}
     <label>Date<input type="date" value={date} max={w.today} onChange={e=>setDate(e.target.value)}/></label>
     <label>Note<input value={note} maxLength={200} onChange={e=>setNote(e.target.value)} placeholder="Optional"/></label></div>
    {amount>0&&<div className="iv-note"><Info/><span>{plan.length?plan.map(b=>`${b.number}: ${money(b.pay)}${b.pay===b.balance?' (paid in full)':''}`).join(' · '):'No bills are due.'}{advance>0?` · ${money(advance)} is kept as an advance for the next bills.`:''}</span></div>}
   </>}
  </div>
 </Modal>;
}

// ── Expenses ────────────────────────────────────────────────────────────────
function categories(w:Item,used=true){return [...new Set([...expenseCategories(w).map(c=>c.name),...(used?expenseRows(w).map((e:Item)=>e.category):[])].filter(c=>c!=='Other')),'Other']}
function Expenses(ctx:any){
 const {w,open,perms}=ctx;
 const blank={q:'',period:'This month',from:'',to:'',category:'',sub:'',method:'',tab:'Posted'};
 const [f,set]=usePersist('fin-expenses-'+w.user.id,blank);
 const r=periodRange(f.period,w.today,f);
 const all=expenseRows(w).filter((e:Item)=>within(e.date,r)&&match(f.q,e.category,e.subcategory,e.payee,e.notes)&&(!f.method||methodOf(e.method)===f.method));
 const posted=all.filter((e:Item)=>e.status!=='Void');
 const inCategory=(e:Item)=>(!f.category||e.category===f.category)&&(!f.sub||e.subcategory===f.sub);
 const subs=f.category?[...new Set([...subcategoriesOf(w,f.category),...all.filter((e:Item)=>e.category===f.category&&e.subcategory).map((e:Item)=>e.subcategory)])]:[];
 const shown=all.filter((e:Item)=>inCategory(e)&&(f.tab==='Voided'?e.status==='Void':e.status!=='Void'));
 const byCategory=[...posted.reduce((m:Map<string,number>,e:Item)=>m.set(e.category,(m.get(e.category)||0)+e.amount),new Map<string,number>())].sort((a,b)=>b[1]-a[1]);
 const spent=sum(posted,e=>e.amount),cashSpent=sum(posted.filter((e:Item)=>e.method==='Cash'),e=>e.amount);
 const cols=[
  ['date','Date',(e:Item)=>dateLabel(e.date)],['category','Category',(e:Item)=><span><b>{e.category}</b>{e.subcategory&&<small className="cu-sub">{e.subcategory}</small>}</span>],['payee','Paid to'],
  ['amount','Amount',(e:Item)=><strong className={e.status==='Void'?'fin-struck':''}>{money(e.amount)}</strong>],['method','Paid by'],
  ['notes','Note'],['by','Added by'],['status','Status',(e:Item)=>e.status==='Void'?tag('Void'):tag('Posted')],
 ];
 const exportCols=[['date','Date'],['category','Category'],['subcategory','Sub-category'],['payee','Paid to'],['amount','Amount','','money'],['method','Paid by'],['notes','Note'],['by','Added by'],['status','Status']];
 return <>
  <Head title="Expenses">
   <Btn icon={Tags} onClick={()=>ctx.navigate('masters/expenses')}>Categories</Btn>
   {perms.expenses&&<Btn primary icon={Plus} onClick={()=>open({type:'expenses'})}>Add expenses</Btn>}
   <ExportMenu title="Expenses" cols={exportCols} rows={shown}/>
  </Head>
  <Hero title="Expenses" Icon={Wallet} desc={rangeText(f,r)} stats={[
   ['Spent',money(spent),Wallet,count(posted.length)+' entries'],['Paid in cash',money(cashSpent),Banknote,'From the cash drawer'],
   ['Paid by UPI / bank',money(spent-cashSpent),Smartphone,''],['Biggest',byCategory[0]?money(byCategory[0][1]):'—',TrendingUp,byCategory[0]?.[0]||'No expenses yet']]}/>
  <FilterBar f={f} set={set} blank={blank} placeholder="Search category, paid to or note">
   <PeriodPicker w={w} f={f} set={set}/>
   <Selector title="Category" options={categories(w)} blank="All categories" value={f.category} onChange={(e:any)=>set({...f,category:e.target.value,sub:''})}/>
   {subs.length>0&&<Selector title="Sub-category" options={subs} blank={'All '+f.category} value={f.sub||''} onChange={(e:any)=>set({...f,sub:e.target.value})}/>}
   <Selector title="Paid by" options={[...METHODS,'Other']} blank="Any" value={f.method} onChange={(e:any)=>set({...f,method:e.target.value})}/>
  </FilterBar>
  {byCategory.length>0&&<section className="iv-box fin-bars"><h2>Where the money went</h2>
   {byCategory.slice(0,8).map(([k,v])=><button key={k} aria-pressed={f.category===k} onClick={()=>set({...f,category:f.category===k?'':k,sub:''})}>
    <span>{k}</span><i style={{width:Math.max(4,Math.round(v/byCategory[0][1]*100))+'%'}}/><b>{money(v)}</b><small>{Math.round(v/spent*100)}%</small></button>)}</section>}
  <Tabs choices={['Posted','Voided'].map(t=>t+' ('+all.filter((e:Item)=>inCategory(e)&&(t==='Voided')===(e.status==='Void')).length+')')}
   current={['Posted','Voided'].map(t=>t+' ('+all.filter((e:Item)=>inCategory(e)&&(t==='Voided')===(e.status==='Void')).length+')').find(t=>t.startsWith(f.tab+' ('))}
   change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title={f.category||'Expenses'} cols={gridCols(cols)} rows={shown} limit={12} open={(e:Item)=>open({type:'expense',expense:e})}
   empty={<Empty icon={Wallet} title="No expenses here" text="Add the day's expenses together: diesel, wages, loading, rent."
    action={perms.expenses?<Btn primary icon={Plus} onClick={()=>open({type:'expenses'})}>Add expenses</Btn>:null}/>}/>
 </>;
}

const emptyRow=()=>({key:Math.random().toString(36).slice(2),category:'',other:'',subcategory:'',amount:'',method:'Cash',payee:'',notes:''});
function AddExpenses({w,command,onClose,navigate}:any){
 const [date,setDate]=useState(w.today),[rows,setRows]=useState(()=>[emptyRow(),emptyRow(),emptyRow()]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(0);
 const list=categories(w,false);
 const filled=rows.filter(r=>toPaise(r.amount)>0);
 const name=(r:Item)=>r.category==='Other'?r.other.trim():r.category;
 const problem=!filled.length?'Enter at least one amount':filled.some(r=>!name(r))?'Choose a category for each amount':date>w.today?'The date cannot be in the future':'';
 const edit=(i:number,patch:Item)=>setRows(rows.map((r,j)=>j===i?{...r,...patch}:r));
 async function save(){
  const r=await run(command,'expense',{date,rows:filled.map(r=>({category:name(r),subcategory:r.category==='Other'?'':r.subcategory,amount:toPaise(r.amount),method:r.method,payee:r.payee,notes:r.notes}))},setBusy,setError);
  if(r){setSaved(filled.length);setRows([emptyRow(),emptyRow(),emptyRow()])}
 }
 return <Modal wide title="Add expenses" Icon={Wallet} desc="Type the amounts; empty rows are skipped" onClose={onClose}
  actions={<><Btn icon={X} onClick={onClose}>{saved?'Close':'Cancel'}</Btn><Btn primary icon={Check} disabled={!!problem||busy} title={problem} onClick={save}>
   {busy?'Saving…':`Save ${filled.length||''} expense${filled.length===1?'':'s'}${filled.length?' · '+money(sum(filled,r=>toPaise(r.amount))):''}`}</Btn></>}>
  <div className="fin-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   {saved>0&&<div className="iv-note fin-ok"><Check/><span>{saved} expense{saved===1?'':'s'} saved. Add more below or close.</span></div>}
   <label className="fin-date">Date<input type="date" value={date} max={w.today} onChange={e=>setDate(e.target.value)}/></label>
   <div className="fin-sheet" role="table" aria-label="Expenses">
    <div role="row" className="fin-sheet-head"><span>Category</span><span>Sub-category</span><span>Amount (₹)</span><span>Paid by</span><span>Paid to (optional)</span><span>Note (optional)</span><span/></div>
    {rows.map((r,i)=><div role="row" key={r.key}>
     <span className="fin-cat"><select aria-label={'Category, row '+(i+1)} value={r.category} onChange={e=>edit(i,{category:e.target.value,subcategory:''})}><option value="">Choose…</option>{list.map(c=><option key={c}>{c}</option>)}</select>
      {r.category==='Other'&&<input aria-label={'Category name, row '+(i+1)} placeholder="What for?" value={r.other} maxLength={60} onChange={e=>edit(i,{other:e.target.value})}/>}</span>
     <SubPick w={w} category={r.category} value={r.subcategory} label={'Sub-category, row '+(i+1)} change={v=>edit(i,{subcategory:v})}/>
     <input aria-label={'Amount, row '+(i+1)} inputMode="decimal" placeholder="₹ Amount" value={r.amount} onChange={e=>edit(i,{amount:e.target.value.replace(/[^\d.]/g,'')})}/>
     <select aria-label={'Paid by, row '+(i+1)} value={r.method} onChange={e=>edit(i,{method:e.target.value})}>{METHODS.map(m=><option key={m}>{m}</option>)}</select>
     <input aria-label={'Paid to, row '+(i+1)} placeholder="Paid to" value={r.payee} maxLength={100} onChange={e=>edit(i,{payee:e.target.value})}/>
     <input aria-label={'Note, row '+(i+1)} placeholder="Note" value={r.notes} maxLength={300} onChange={e=>edit(i,{notes:e.target.value})}/>
     <button type="button" aria-label={'Remove row '+(i+1)} disabled={rows.length===1} onClick={()=>setRows(rows.filter((_,j)=>j!==i))}><Trash2/></button>
    </div>)}
   </div>
   <div className="fin-sheet-foot"><Btn icon={Plus} disabled={rows.length>=30} onClick={()=>setRows([...rows,emptyRow()])}>Add row</Btn>
    {navigate&&<button type="button" className="fin-link" onClick={()=>{onClose();navigate('masters/expenses')}}><Tags size={15}/> Add or change categories</button>}</div>
  </div>
 </Modal>;
}

/** Sub-category of one expense: the ones under its category, or nothing to choose. */
function SubPick({w,category,value,label,change}:{w:Item;category:string;value:string;label:string;change:(v:string)=>void}){
 const subs=category&&category!=='Other'?subcategoriesOf(w,category):[];
 const list=value&&!subs.includes(value)?[value,...subs]:subs;
 if(!list.length)return <select aria-label={label} disabled value=""><option value="">{category&&category!=='Other'?'None for this category':'—'}</option></select>;
 return <select aria-label={label} value={value} onChange={e=>change(e.target.value)}><option value="">{isVehicleCost(category)?'Which vehicle?':'Choose…'}</option>{list.map(x=><option key={x}>{x}</option>)}</select>;
}

function EditExpense({ctx,e}:any){
 const {w,command,close,perms}=ctx;
 const known=categories(w).includes(e.category);
 const [f,set]=useState({category:known?e.category:'Other',other:known?'':e.category,subcategory:e.subcategory||'',amount:rupeesText(e.amount),method:METHODS.includes(e.method)?e.method:'Cash',payee:e.payee||'',notes:e.notes||'',date:e.date});
 const [ask,setAsk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const voided=e.status==='Void',edit=perms.expenses&&!voided;
 const category=f.category==='Other'?f.other.trim():f.category;
 const problem=!category?'Choose a category':toPaise(f.amount)<=0?'Enter the amount':'';
 async function save(){if(await run(command,'editExpense',{id:e.id,category,subcategory:f.category==='Other'?'':f.subcategory,amount:toPaise(f.amount),method:f.method,payee:f.payee,notes:f.notes,date:f.date},setBusy,setError))close()}
 async function cancel(reason:string){if(await run(command,'voidExpense',{id:e.id,reason},setBusy,setError))close()}
 return <Modal title={e.category+(e.subcategory?' · '+e.subcategory:'')+' · '+money(e.amount)} Icon={Wallet} desc={<span className="pu-sub">{tag(voided?'Void':'Posted')} {dateLabel(e.date)} · added by {e.by||'—'}</span>} onClose={close}
  actions={<>{edit&&<Btn icon={Ban} onClick={()=>setAsk(true)}>Void</Btn>}<Btn icon={X} onClick={close}>Close</Btn>
   {edit&&<Btn primary icon={Check} disabled={!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':'Save changes'}</Btn>}</>}>
  <div className="fin-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   {ask&&<Ask label="Void this expense? It stays in the list as voided and leaves the totals." busy={busy} onCancel={()=>setAsk(false)} confirm={cancel}/>}
   {voided&&<div className="iv-note"><Ban/><span>Voided{e.voidedAt?' on '+dateLabel(String(e.voidedAt).slice(0,10)):''}: {e.voidReason}</span></div>}
   <fieldset disabled={!edit} className="fin-grid">
    <label>Category<select value={f.category} onChange={x=>set({...f,category:x.target.value,subcategory:''})}>{categories(w).map(c=><option key={c}>{c}</option>)}</select></label>
    {f.category==='Other'&&<label>What for?<input value={f.other} maxLength={60} onChange={x=>set({...f,other:x.target.value})}/></label>}
    {f.category!=='Other'&&<label>Sub-category<SubPick w={w} category={f.category} value={f.subcategory} label="Sub-category" change={v=>set({...f,subcategory:v})}/></label>}
    <label>Amount (₹)<input inputMode="decimal" value={f.amount} onChange={x=>set({...f,amount:x.target.value.replace(/[^\d.]/g,'')})}/></label>
    <label>Date<input type="date" value={f.date} max={w.today} onChange={x=>set({...f,date:x.target.value})}/></label>
    <label>Paid by<select value={f.method} onChange={x=>set({...f,method:x.target.value})}>{METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
    <label>Paid to<input value={f.payee} maxLength={100} onChange={x=>set({...f,payee:x.target.value})}/></label>
    <label className="fin-wide">Note<input value={f.notes} maxLength={300} onChange={x=>set({...f,notes:x.target.value})}/></label>
   </fieldset>
  </div>
 </Modal>;
}

// ── Petty cash ──────────────────────────────────────────────────────────────
const diffText=(d:number|null)=>d==null?'—':d===0?'Matched':d<0?'Short '+money(-d):'Extra '+money(d);
function PettyCash(ctx:any){
 const {w,open,perms}=ctx;
 const book=cashBook(w);
 const today=book.days.find(d=>d.date===w.today);
 const lastCount=book.days.find(d=>d.count);
 const cols=[
  ['date','Date',(d:Item)=><b>{dateLabel(d.date)}</b>],['opening','Opening',null,'money'],
  ['cashIn','Cash in',(d:Item)=><span className="fin-pos">{d.cashIn?'+ '+money(d.cashIn):'—'}</span>],['cashOut','Cash out',(d:Item)=><span className="fin-neg">{d.cashOut?'− '+money(d.cashOut):'—'}</span>],
  ['expected','Should be in hand',(d:Item)=><strong>{money(d.expected)}</strong>],['counted','Counted',(d:Item)=>d.counted==null?<span className="cu-muted">Not counted</span>:money(d.counted)],
  ['difference','Difference',(d:Item)=><span className={d.difference?d.difference<0?'fin-neg':'fin-warn':''}>{diffText(d.difference)}</span>],
 ];
 const exportCols=[['date','Date'],['opening','Opening','','money'],['cashIn','Cash in','','money'],['cashOut','Cash out','','money'],['expected','Should be in hand','','money'],['counted','Counted','','money'],['difference','Difference','','money']];
 return <>
  <Head title="Petty Cash">
   {perms.payments&&<><Btn icon={ArrowRight} onClick={()=>open({type:'move',kind:'To bank'})}>Move cash</Btn><Btn primary icon={Scale} onClick={()=>open({type:'count'})}>Count cash</Btn></>}
   <ExportMenu title="Petty cash" cols={exportCols} rows={book.days}/>
  </Head>
  <Hero title="Cash drawer" Icon={PiggyBank} desc={book.startsOn?"Cash book from "+dateLabel(book.startsOn):"Cash payments in, cash expenses and supplier cash out"} stats={[
   ['Cash in hand',money(book.balance),PiggyBank,'Should be in the drawer now'],
   ['Cash in today',money(today?.cashIn||0),HandCoins,count(today?.lines.filter((l:Item)=>l.amount>0&&l.entry?.kind!=='Opening cash').length||0)+' entries'],
   ['Cash out today',money(today?.cashOut||0),Wallet,count(today?.lines.filter((l:Item)=>l.amount<0).length||0)+' entries'],
   ['Last count',lastCount?diffText(lastCount.difference):'Not counted yet',Scale,lastCount?dateLabel(lastCount.date)+' · counted '+money(lastCount.counted):'Count the drawer at day end']]}/>
  {!book.startsOn&&<div className="iv-note"><Info/><span>Start by entering the cash in the drawer today. From today, cash payments, cash expenses and cash paid to suppliers are added by themselves.</span>
   {perms.payments&&<Btn primary icon={Plus} onClick={()=>open({type:'move',kind:'Opening cash'})}>Enter opening cash</Btn>}</div>}
  {today&&<section className="iv-box"><h2>Today</h2>
   <Lines empty="" rows={today.lines.slice().reverse().map((l:Item)=>[clock(l.at),l.what,l.by||'—',<strong key="a" className={l.amount<0?'fin-neg':'fin-pos'}>{l.amount<0?'− ':'+ '}{money(Math.abs(l.amount))}</strong>])}/></section>}
  <Grid title="Day by day" cols={gridCols(cols)} rows={book.days} limit={10} open={(d:Item)=>open({type:'cashday',day:d})}
   empty={<Empty icon={PiggyBank} title="No cash entries yet" text="Cash payments and cash expenses show here day by day."/>}/>
 </>;
}

function MoveCash({w,command,kind,onClose}:any){
 const [k,setK]=useState(kind||'To bank'),[text,setText]=useState(''),[date,setDate]=useState(w.today),[note,setNote]=useState('');
 // Opening cash is entered once, to start the book; after that money is added with "Cash added".
 const kinds=Object.entries(CASH_KINDS).filter(([key])=>key!=='Opening cash'||k==='Opening cash'||!cashBook(w).startsOn);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const amount=toPaise(text);
 const problem=amount<=0?'Enter the amount':'';
 async function save(){if(await run(command,'cashEntry',{kind:k,amount,date,note},setBusy,setError))onClose()}
 return <Modal title="Move cash" Icon={ArrowRight} desc="Cash put in or taken out of the drawer" onClose={onClose}
  actions={<><Btn icon={X} onClick={onClose}>Cancel</Btn><Btn primary icon={Check} disabled={!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':'Save'+(amount?' · '+money(amount):'')}</Btn></>}>
  <div className="fin-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   <fieldset className="fin-methods fin-kinds"><legend>What is it?</legend>{kinds.map(([key,v])=><button type="button" key={key} role="radio" aria-checked={k===key} onClick={()=>setK(key)}>
    {v.sign>0?<Plus/>:<ArrowRight/>}<span>{key}<small>{v.label}</small></span></button>)}</fieldset>
   <div className="fin-row"><label>Amount (₹)<input autoFocus inputMode="decimal" value={text} onChange={e=>setText(e.target.value.replace(/[^\d.]/g,''))} placeholder="0"/></label>
    <label>Date<input type="date" value={date} max={w.today} onChange={e=>setDate(e.target.value)}/></label>
    <label>Note<input value={note} maxLength={300} onChange={e=>setNote(e.target.value)} placeholder={k==='To bank'?'Bank, slip number':'Optional'}/></label></div>
  </div>
 </Modal>;
}

function CountCash({w,command,onClose}:any){
 const book=cashBook(w);
 const [text,setText]=useState(''),[note,setNote]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const counted=text===''?null:toPaise(text),diff=counted==null?null:counted-book.balance;
 async function save(){if(await run(command,'cashCount',{counted:counted||0,date:w.today,note},setBusy,setError))onClose()}
 return <Modal title="Count cash" Icon={Scale} desc={'Count the notes and coins in the drawer · '+dateLabel(w.today)} onClose={onClose}
  actions={<><Btn icon={X} onClick={onClose}>Cancel</Btn><Btn primary icon={Check} disabled={counted==null||busy} onClick={save}>{busy?'Saving…':'Save count'}</Btn></>}>
  <div className="fin-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   <div className="iv-fields pu-figures"><div>Should be in hand<strong>{money(book.balance)}</strong><small>From today's records</small></div>
    <div>Difference<strong className={diff?diff<0?'fin-neg':'fin-warn':''}>{diffText(diff)}</strong></div></div>
   <div className="fin-row"><label>Cash counted (₹)<input autoFocus inputMode="decimal" value={text} onChange={e=>setText(e.target.value.replace(/[^\d.]/g,''))} placeholder="0"/></label>
    <label>Note<input value={note} maxLength={300} onChange={e=>setNote(e.target.value)} placeholder={diff?'Why is it different?':'Optional'}/></label></div>
  </div>
 </Modal>;
}

function CashDayView({ctx,day}:any){
 const {w,command,close,perms}=ctx;
 const d=cashBook(w).days.find(x=>x.date===day.date)||day;
 const [ask,setAsk]=useState<Item|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function cancel(reason:string){if(await run(command,'voidCashEntry',{id:ask!.id,reason},setBusy,setError))setAsk(null)}
 const counts=(w.cash_book||[]).filter((c:Item)=>c.kind==='Count'&&c.date===d.date&&c.status!=='Void');
 return <Modal wide title={'Cash · '+dateLabel(d.date)} Icon={PiggyBank} desc={`Opening ${money(d.opening)} · in ${money(d.cashIn)} · out ${money(d.cashOut)} · should be ${money(d.expected)}`} onClose={close}
  actions={<Btn icon={X} onClick={close}>Close</Btn>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<Ask label={'Void “'+(ask.kind==='Count'?'Cash count '+money(ask.amount):ask.kind+' '+money(ask.amount))+'”? It leaves the cash book.'} busy={busy} onCancel={()=>setAsk(null)} confirm={cancel}/>}
  <div className="iv-fields pu-figures">{[['Opening',money(d.opening)],['Cash in',money(d.cashIn)],['Cash out',money(d.cashOut)],['Should be in hand',money(d.expected)],['Counted',d.counted==null?'—':money(d.counted)],['Difference',diffText(d.difference)]].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <section className="iv-box"><h2>Cash entries</h2>
   <Lines empty="No cash moved this day." rows={d.lines.map((l:Item)=>[clock(l.at),l.what,l.by||'—',<strong key="a" className={l.amount<0?'fin-neg':'fin-pos'}>{l.amount<0?'− ':'+ '}{money(Math.abs(l.amount))}</strong>,
    l.entry&&perms.reverse?<button key="v" className="fin-link" onClick={()=>setAsk(l.entry)}>Void</button>:''])}/></section>
  {counts.length>0&&<section className="iv-box"><h2>Counts</h2>
   <Lines empty="" rows={counts.map((c:Item)=>[clock(c.createdAt),'Counted '+money(c.amount),c.note||'',perms.reverse?<button key="v" className="fin-link" onClick={()=>setAsk(c)}>Void</button>:''])}/></section>}
 </Modal>;
}

// ── Receivables ─────────────────────────────────────────────────────────────
const reminder=(w:Item,c:Item)=>`Dear ${c.name}, greetings from ${w.settings.name||'Sai Balaji Organic Farms'}. ${money(c.due)} is due on bills ${c.bills.map((b:Item)=>b.number).join(', ')}. Kindly pay at your earliest convenience. Thank you.`;
function Receivables(ctx:any){
 const {w,open,perms}=ctx;
 const blank={q:'',sort:'Most due',tab:'All'};
 const [f,set]=usePersist('fin-dues-'+w.user.id,blank);
 const rows=receivableRows(w).filter((c:Item)=>match(f.q,c.name,c.phone,c.code,c.area));
 const sorts:Record<string,(a:Item,b:Item)=>number>={'Most due':(a,b)=>b.due-a.due,'Oldest bill first':(a,b)=>b.oldest-a.oldest,'Name A–Z':(a,b)=>a.name.localeCompare(b.name)};
 const tabs=['All',...AGES];
 const shown=rows.filter((c:Item)=>f.tab==='All'||c.age===f.tab).sort(sorts[f.sort]||sorts['Most due']);
 const all=receivableRows(w),total=sum(all,c=>c.due);
 const month=w.today.slice(0,8)+'01';
 const collected=sum(paymentRows(w).filter((p:Item)=>!p.reversed&&p.date>=month),p=>p.amount);
 const cols=[
  ['name','Customer',(c:Item)=><div className="fin-cust"><Who name={c.name} sub={[c.code,c.area].filter(Boolean).join(' · ')}/><Contact phone={c.phone} name={c.name} text={reminder(w,c)}/></div>],
  ['bills','Bills',(c:Item)=>count(c.bills.length)],
  ['oldest','Oldest bill',(c:Item)=><Who name={dateLabel(c.oldestDate)} sub={c.oldest===0?'today':c.oldest+' days'}/>],
  ['due','To collect',(c:Item)=><strong className={c.overdue?'cu-due':''}>{money(c.due)}</strong>],
  ['overdue','Overdue',(c:Item)=>c.overdue?<span className="cu-due">{money(c.overdue)}</span>:<span className="cu-muted">—</span>],
  ['lastPaid','Last payment',(c:Item)=>c.lastPaid?<Who name={dateLabel(c.lastPaid)} sub={money(c.lastAmount)}/>:<span className="cu-muted">None yet</span>],
  ['actions','',(c:Item)=><span className="fin-acts" onClick={e=>e.stopPropagation()}>
   {perms.payments&&<button className="iv-btn solid" onClick={()=>open({type:'receive',customerId:c.id})}><HandCoins size={16}/>Collect</button>}
   {c.phone&&<a className="iv-btn" href={'https://wa.me/'+waNumber(c.phone)+'?text='+encodeURIComponent(reminder(w,c))} target="_blank" rel="noreferrer"><MessageCircle size={16}/>Remind</a>}</span>],
 ];
 const exportCols=[['code','Code'],['name','Customer'],['phone','Mobile'],['area','Area'],['oldestDate','Oldest bill'],['oldest','Days'],['due','To collect','','money'],['overdue','Overdue','','money'],['lastPaid','Last payment']];
 return <>
  <Head title="Receivables"><ExportMenu title="To collect" cols={exportCols} rows={shown}/></Head>
  <Hero title="To collect" Icon={HandCoins} desc="Customers with unpaid bills" stats={[
   ['To collect',money(total),HandCoins,count(all.length)+' customers'],['Overdue',money(sum(all,c=>c.overdue)),AlertTriangle,'Past the agreed days'],
   ['Older than 30 days',money(sum(all.filter((c:Item)=>c.oldest>30),c=>c.due)),CalendarDays,count(all.filter((c:Item)=>c.oldest>30).length)+' customers'],
   ['Collected this month',money(collected),TrendingUp,'All payments received']]}/>
  <FilterBar f={f} set={set} blank={blank} placeholder="Search name, mobile, code or area">
   <Selector title="Sort by" options={Object.keys(sorts)} value={f.sort} onChange={(e:any)=>set({...f,sort:e.target.value})}/>
  </FilterBar>
  <Tabs choices={tabs.map(t=>t+' ('+rows.filter((c:Item)=>t==='All'||c.age===t).length+')')} current={tabs.map(t=>t+' ('+rows.filter((c:Item)=>t==='All'||c.age===t).length+')').find(t=>t.startsWith(f.tab+' ('))}
   change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title="Customers who owe" cols={gridCols(cols)} rows={shown} limit={12} open={(c:Item)=>open({type:'dues',customer:c})}
   empty={<Empty icon={Check} title={all.length?'Nobody in this view':'Nothing to collect'} text={all.length?'Change the search or the tab above.':'Every bill is paid.'}/>}/>
 </>;
}

function DuesView({ctx,c}:any){
 const {w,close,open,perms,navigate}=ctx;
 const r=receivableRows(w).find((x:Item)=>x.id===c.id);
 const back={type:'dues',customer:c};
 return <Modal wide title={c.name} Icon={HandCoins} desc={r?`${money(r.due)} to collect on ${r.bills.length} bill${r.bills.length===1?'':'s'}`:'Nothing to collect'} onClose={close}
  actions={<>
   <Contact phone={c.phone} name={c.name} text={r?reminder(w,r):''}/>
   <Btn icon={Users} onClick={()=>{close();navigate('customers/all','customer='+c.id+'&tab=Statement')}}>Statement</Btn>
   {perms.payments&&r&&<Btn primary icon={HandCoins} onClick={()=>open({type:'receive',customerId:c.id,back})}>Collect {money(r.due)}</Btn>}
   <Btn icon={X} onClick={close}>Close</Btn></>}>
  {!r?<Empty icon={Check} title="All paid" text="This customer has no unpaid bills."/>:<>
   <div className="iv-fields pu-figures">{[['To collect',money(r.due)],['Overdue',r.overdue?money(r.overdue):'—'],['Oldest bill',r.oldest+' days'],['Last payment',r.lastPaid?dateLabel(r.lastPaid)+' · '+money(r.lastAmount):'None yet'],['Credit limit',c.creditLimit==null?'No limit':money(c.creditLimit)],['Pays within',c.terms?c.terms+' days':'Same day']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
   <section className="iv-box"><h2>Unpaid bills</h2>
    <div className="fin-lines fin-bills"><div className="fin-lines-head"><span>Bill</span><span>Date</span><span>Bill amount</span><span>Paid</span><span>Due</span><span/></div>
     {r.bills.map((b:Item)=><div key={b.id}><span><b>{b.number}</b>{b.late&&<small className="cu-due"> overdue</small>}</span><span>{dateLabel(b.date)} · {b.days} days</span><span>{money(b.amount-(b.credit||0))}</span><span>{money(b.paid)}</span>
      <strong>{money(b.balance)}</strong><span>{perms.payments&&<button className="fin-link" onClick={()=>open({type:'receive',invoiceId:b.id,customerId:c.id,back})}>Collect</button>}</span></div>)}</div></section>
  </>}
 </Modal>;
}
