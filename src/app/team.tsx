// Team: the people who sign in, what each role may do, and who billed how much each day.
// The owner adds a person with a name, a login email, a password and a role; nothing is sent anywhere.
// The owner can also switch single features on or off for one person.
import React,{useState,useEffect} from 'react';
import {Users,UserPlus,Pencil,Power,X,Check,AlertTriangle,Eye,EyeOff,ReceiptText,HandCoins,Wallet,KeyRound,ShieldCheck,Info,ToggleRight,RotateCcw,
 Search,SlidersHorizontal,Repeat2,CalendarDays,Clock,Copy} from 'lucide-react';
import {type Props} from './pages';
import {dateLabel,count,initials} from './types';
import {Grid} from './inventory';
import {Btn,Modal,Selector,Tabs,Hero,money,tag,usePersist,ExportMenu,gridCols,Head,Empty,Ask} from './kit';
import {PERIODS,periodRange,teamBilling,memberDays,clock,methodOf} from './finance-model';
import './finance.css';
import './team-page.css';

type Item=Record<string,any>;
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
const match=(q:string,...parts:any[])=>!q||parts.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const phoneText=(p?:string)=>p?String(p).replace(/^(\d{5})(\d{5})$/,'$1 $2'):'';
const istDate=(at:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(at));
const when=(at?:string)=>at?dateLabel(istDate(at))+', '+clock(at):'';

/** What each role is for, in plain words. The permissions themselves come from the server. */
export const ROLE_HELP:Record<string,string>={
 Owner:'Everything: sales, money, stock, purchases, team and settings.',
 'Sales Manager':'Sells at the POS, manages customers, follow-ups and WhatsApp, and sees all reports. Cannot change the team or settings.',
 'Sales Staff':'Bills at the POS and takes payment at checkout, adds customers and follow-ups.',
 Accountant:'Records payments, expenses and petty cash; sees bills, purchases and reports.',
 'Purchase Manager':'Raises purchase orders, receives goods and manages suppliers; sees stock.',
 'Warehouse Staff':'Adds and moves stock; sees orders and deliveries.',
 'Dispatch Manager':'Dispatches orders with the vehicle number and marks them delivered.',
 'Support Staff':'Handles follow-ups and WhatsApp messages.',
 'Franchise Admin':'Bills and manages stock for one franchise outlet only.',
};
const MODULES:Record<string,string>={dashboard:'Dashboard',orders:'POS & bills',deliveries:'Deliveries',customers:'Customers','follow-ups':'Follow-ups',inventory:'Stock',
 purchases:'Purchases',suppliers:'Suppliers',payments:'Payments & petty cash',expenses:'Expenses',reports:'Reports',whatsapp:'WhatsApp',campaigns:'Campaigns',
 automations:'Automations',staff:'Team',settings:'Settings',franchises:'Franchises'};
/** Features the owner can switch per person. Team and Settings stay with the owner; everyone sees the dashboard. */
const FEATURES:[string,string[]][]=[['Sales',['orders','customers','follow-ups','deliveries']],['Stock & buying',['inventory','purchases','suppliers']],
 ['Money',['payments','expenses','reports']],['Messages',['whatsapp','campaigns','automations']]];
type Access={view:string[];write:string[]};
const norm=(a:Access):Access=>({view:[...new Set(['dashboard',...a.view.filter(m=>m!=='staff'&&m!=='settings')])].sort(),write:[...new Set(a.write.filter(m=>m!=='staff'&&m!=='settings'))].sort()});
const same=(a:Access,b:Access)=>{const x=norm(a),y=norm(b);return x.view.join()===y.view.join()&&x.write.join()===y.write.join()};
const accessOf=(w:any,u:Item):Access=>u.role!=='Owner'&&u.access?u.access:(w.roles[u.role]||{view:[],write:[]});
const loginOf=(u:Item)=>[u.email,phoneText(u.phone)].filter(Boolean).join(' or ');

export function Team(p:Props){
 const {w,item,params}=p;
 const [dialog,setDialog]=useState<any>(null);
 const query=params.toString();
 useEffect(()=>{if(params.get('new')==='member')setDialog({type:'form'})},[item.path,query]);// eslint-disable-line react-hooks/exhaustive-deps
 const ctx={...p,open:setDialog,close:()=>setDialog(null),owner:w.user.role==='Owner'};
 const View=item.path==='team/billing'?DailyBilling:item.path==='team/roles'?Roles:Members;
 return <div className="iv pu cu fin tm">
  <View {...ctx}/>
  {dialog?.type==='form'&&<TeamForm ctx={ctx} record={dialog.record} back={dialog.back}/>}
  {dialog?.type==='member'&&<MemberView ctx={ctx} id={dialog.id} initial={dialog.period}/>}
 </div>;
}

function Avatar({name}:{name:string}){
 const hue=[...String(name)].reduce((n,ch)=>n+ch.charCodeAt(0),0)%6;
 return <span className={'cu-avatar h'+hue}>{initials(name||'?')}</span>;
}
function Person({u}:{u:Item}){
 return <div className="cu-person"><Avatar name={u.name}/><div><b>{u.name}</b><small>{u.role}</small></div></div>;
}
const signIn=(u:Item)=>{const login=u.email||u.phone;return u.active===false?'Turned off':u.signIn&&login?'Can sign in':login?'No password yet':'No login email yet'};

// ── All team members ────────────────────────────────────────────────────────
function Members(ctx:any){
 const {w,open,owner}=ctx;
 const blank={q:'',role:'',tab:'Active'};
 const [f,set]=usePersist('tm-members-'+w.user.id,blank);
 const today=teamBilling(w,periodRange('Today',w.today));
 const month=teamBilling(w,periodRange('This month',w.today));
 const people=(w.users||[]).map((u:Item)=>{const t=today.find(x=>x.id===u.id),m=month.find(x=>x.id===u.id);
  return {...u,status:u.active===false?'Inactive':'Active',login:loginOf(u),custom:u.role!=='Owner'&&!!u.access,access:signIn(u),todayBills:t?.bills||0,todayBilled:t?.billed||0,monthBilled:m?.billed||0}});
 const filtered=people.filter((u:Item)=>match(f.q,u.name,u.email,u.phone,u.role)&&(!f.role||u.role===f.role));
 const shown=filtered.filter((u:Item)=>f.tab==='Active'?u.active!==false:u.active===false).sort((a:Item,b:Item)=>Number(b.role==='Owner')-Number(a.role==='Owner')||b.todayBilled-a.todayBilled||a.name.localeCompare(b.name));
 const active=people.filter((u:Item)=>u.active!==false);
 const signedToday=active.filter((u:Item)=>u.lastSignIn&&istDate(u.lastSignIn)===w.today);
 const cols=[
  ['name','Team member',(u:Item)=><Person u={u}/>],
  ['login','Signs in with',(u:Item)=>u.login?<span className="tm-id">{u.login}</span>:<span className="cu-muted">Not added</span>],
  ['role','Role',(u:Item)=><span className="tm-rolecell">{tag(u.role)}{u.custom&&<i className="tm-custom" title="Features changed for this person">Own features</i>}</span>],
  ['access','Sign-in',(u:Item)=><span className={'tm-access '+(u.access==='Can sign in'?'ok':'warn')}>{u.access}</span>],
  ['lastSignIn','Last signed in',(u:Item)=>u.lastSignIn?when(u.lastSignIn):<span className="cu-muted">Never</span>],
  ['todayBilled','Billed today',(u:Item)=>u.todayBills?<span><strong>{money(u.todayBilled)}</strong><small className="cu-sub">{u.todayBills} bills</small></span>:<span className="cu-muted">—</span>],
  ['monthBilled','This month',(u:Item)=>u.monthBilled?money(u.monthBilled):<span className="cu-muted">—</span>],
  ['status','Account',(u:Item)=>tag(u.status)],
 ];
 const exportCols=[['name','Name'],['login','Signs in with'],['role','Role'],['access','Sign-in'],['todayBilled','Billed today','','money'],['monthBilled','This month','','money'],['status','Account']];
 return <>
  <Head title="Team Members">
   {owner&&<Btn primary icon={UserPlus} onClick={()=>open({type:'form'})}>Add team member</Btn>}
   <ExportMenu title="Team" cols={exportCols} rows={shown}/>
  </Head>
  <Hero title="Team" Icon={Users} desc="Each person signs in with the login email and password you give them" stats={[
   ['Team members',count(active.length),Users,people.length-active.length?count(people.length-active.length)+' turned off':'All active'],
   ['Can sign in',count(active.filter((u:Item)=>u.access==='Can sign in').length),KeyRound,'Login and password set'],
   ['Billed today',money(sum(today,x=>x.billed)),ReceiptText,count(sum(today,x=>x.bills))+' bills'],
   ['Signed in today',count(signedToday.length),Clock,signedToday.slice(0,3).map((u:Item)=>u.name).join(', ')||'Nobody yet']]}/>
  <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>
   <label className="iv-search"><Search size={17}/><input placeholder="Search name, login email or role" aria-label="Search" value={f.q} onChange={e=>set({...f,q:e.target.value})}/></label>
   <Selector title="Role" options={Object.keys(w.roles)} blank="All roles" value={f.role} onChange={(e:any)=>set({...f,role:e.target.value})}/>
   <Btn icon={Repeat2} onClick={()=>set(blank)}>Clear</Btn></div>
  <Tabs choices={['Active','Inactive'].map(t=>t+' ('+filtered.filter((u:Item)=>(t==='Active')===(u.active!==false)).length+')')}
   current={['Active','Inactive'].map(t=>t+' ('+filtered.filter((u:Item)=>(t==='Active')===(u.active!==false)).length+')').find(t=>t.startsWith(f.tab+' ('))}
   change={(t:string)=>set({...f,tab:t.replace(/ \(.*$/,'')})}/>
  <Grid title={f.tab==='Active'?'Team members':'Turned off'} cols={gridCols(cols)} rows={shown} limit={12} open={(u:Item)=>open({type:'member',id:u.id})}
   empty={<Empty icon={Users} title={f.tab==='Active'?'Only you so far':'Nobody is turned off'} text={f.tab==='Active'?'Add each person with a login email, a password and a role. Give them the email and password to sign in.':'People you turn off appear here.'}
    action={owner&&f.tab==='Active'?<Btn primary icon={UserPlus} onClick={()=>open({type:'form'})}>Add team member</Btn>:null}/>}/>
 </>;
}

// ── One person ──────────────────────────────────────────────────────────────
const SHORT=['Today','Yesterday','Last 7 days','This month','Last month'];
function MemberView({ctx,id,initial}:any){
 const {w,command,open,close,owner}=ctx;
 const u=(w.users||[]).find((x:Item)=>x.id===id);
 const [period,setPeriod]=useState(initial&&SHORT.includes(initial)?initial:'This month');
 const [ask,setAsk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[paidBy,setPaidBy]=useState('');
 if(!u)return <Modal title="Team member not found" light onClose={close} actions={<Btn icon={X} onClick={close}>Close</Btn>}><p>This person is no longer in the team.</p></Modal>;
 const r=periodRange(period,w.today);
 const mine=teamBilling(w,r).find(x=>x.id===u.id);
 const days=memberDays(w,u.id,r);
 const list=(mine?.list||[]).filter((b:Item)=>!paidBy||(paidBy==='On credit'?!b.paidNow:b.paidNow&&methodOf(b.payMethod)===paidBy));
 const self=u.id===w.user.id,off=u.active===false;
 async function toggle(){
  setBusy(true);setError('');
  const res=await command('staff',{id:u.id,name:u.name,role:u.role,department:u.department||'',warehouseId:u.warehouseId||'',active:off});
  setBusy(false);setAsk(false);if(res?.failed)setError(res.error);
 }
 const dayCols=[['date','Date',(d:Item)=><b>{dateLabel(d.date)}</b>],['bills','Bills'],['billed','Billed',null,'money'],['credit','Given on credit',null,'money'],['collected','Money taken',null,'money']];
 return <Modal wide title={u.name} Icon={Users} desc={<span className="pu-sub">{tag(off?'Inactive':'Active')} {[u.role,loginOf(u)].filter(Boolean).join(' · ')}</span>} onClose={close}
  actions={<>{owner&&<Btn icon={Pencil} onClick={()=>open({type:'form',record:u,back:{type:'member',id:u.id}})}>Edit or reset password</Btn>}
   {owner&&!self&&<Btn icon={Power} onClick={()=>setAsk(true)}>{off?'Turn on':'Turn off'}</Btn>}<Btn icon={X} onClick={close}>Close</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {ask&&<Ask optional placeholder="Reason (optional)" label={off?`Turn ${u.name} on again? They can sign in with their login email and password.`:`Turn ${u.name} off? They are signed out at once and cannot sign in. Their bills and history stay.`}
   busy={busy} onCancel={()=>setAsk(false)} confirm={toggle}/>}
  <div className="iv-fields pu-figures">{[['Signs in with',loginOf(u)||'Not added'],['Role',u.role],['Sign-in',signIn(u)],['Last signed in',u.lastSignIn?when(u.lastSignIn):'Never']].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  <p className="tm-role"><ShieldCheck/>{ROLE_HELP[u.role]||u.role}</p>
  {u.role!=='Owner'&&<FeatureSummary w={w} u={u}/>}
  <div className="tm-period"><h2>Billing</h2><Tabs choices={SHORT} current={period} change={setPeriod}/></div>
  <div className="iv-fields pu-figures">{[['Bills',count(mine?.bills||0)],['Billed',money(mine?.billed||0)],['Given on credit',money(mine?.credit||0)],['Cash taken',money(mine?.Cash||0)],['UPI taken',money(mine?.UPI||0)],['Bank taken',money((mine?.Bank||0)+(mine?.Other||0))]].map(([k,v])=><div key={k}>{k}<strong>{v}</strong></div>)}</div>
  {r.from!==r.to&&<Grid title={'Day by day · '+period} cols={gridCols(dayCols)} rows={days} limit={7} empty={<Empty icon={CalendarDays} title="No billing on these dates"/>}/>}
  <section className="iv-box"><div className="tm-bills-head"><h2>Bills ({list.length})</h2>
   <Selector title="Paid" options={['Cash','UPI','Bank','Other','On credit']} blank="All bills" value={paidBy} onChange={(e:any)=>setPaidBy(e.target.value)}/></div>
   {!list.length?<p className="fin-muted">{paidBy?'No bills paid this way on these dates.':'No bills on these dates.'}</p>:
   <div className="fin-lines tm-bills"><div className="fin-lines-head"><span>When</span><span>Bill</span><span>Customer</span><span>Paid</span><span>Amount</span></div>
    {list.slice(0,60).map((b:Item)=><div key={b.id}><span>{dateLabel(b.date)} · {clock(b.createdAt)}</span><span><b>{b.number}</b></span><span>{b.customerName}</span>
     <span>{b.paidNow?`${b.payMethod} ${money(b.paidNow)}`:'On credit'}</span><strong>{money(b.net)}</strong></div>)}</div>}</section>
 </Modal>;
}

// ── Add or edit ─────────────────────────────────────────────────────────────
function TeamForm({ctx,record,back}:any){
 const {w,command,open,close}=ctx;
 const r=record||null;
 const franchises=(w.warehouses||[]).filter((x:Item)=>x.kind==='Franchise'&&x.active!==false);
 const roles=Object.keys(w.roles).filter(x=>x!=='Franchise Admin'||franchises.length||r?.role==='Franchise Admin');
 const [f,set]=useState({name:r?.name||'',email:r?.email||'',role:r?.role||'Sales Staff',warehouseId:r?.warehouseId||'',password:''});
 const [acc,setAcc]=useState<Access>(()=>norm(r?accessOf(w,r):w.roles[f.role]||{view:[],write:[]}));
 const [show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState<Item|null>(null),[copied,setCopied]=useState(false);
 const mail=f.email.trim().toLowerCase();
 const others=(w.users||[]).filter((u:Item)=>u.id!==r?.id);
 const taken=mail&&others.find((u:Item)=>String(u.email||'').toLowerCase()===mail);
 const owner=f.role==='Owner',roleAccess=norm(w.roles[f.role]||{view:[],write:[]}),custom=!owner&&!same(acc,roleAccess);
 const problem=!f.name.trim()?'Enter the name':!mail&&!r?.phone?'Enter the login email':mail&&mail.length<3?'The login email needs at least 3 characters'
  :taken?'This login email is already used by '+taken.name
  :!r&&f.password.length<8?'Set a password of at least 8 characters':r&&f.password&&f.password.length<8?'The new password needs at least 8 characters'
  :f.role==='Franchise Admin'&&!f.warehouseId?'Choose the franchise':'';
 const leave=()=>back?open(back):close();
 function role(x:string){set({...f,role:x});setAcc(norm(w.roles[x]||{view:[],write:[]}))}
 async function save(){
  setBusy(true);setError('');
  // The mobile number is not sent, so an existing one (the owner's) stays as it is.
  const res=await command('staff',{id:r?.id,name:f.name.trim(),email:mail,role:f.role,warehouseId:f.role==='Franchise Admin'?f.warehouseId:'',password:f.password,
   department:r?.department||'',active:r?r.active!==false:true,...(owner?{}:{access:custom?acc:null})});
  setBusy(false);
  if(res?.failed){setError(res.error);return}
  setSaved({...res,password:f.password});
 }
 if(saved){
  const site=window.location.origin,login=saved.email||phoneText(saved.phone);
  const details=`${w.settings.name||'Sai Balaji Organic Farms'}\nWebsite: ${site}\nLogin email: ${login}\nPassword: ${saved.password}`;
  const copy=()=>{navigator.clipboard?.writeText(details).then(()=>setCopied(true),()=>{})};
  return <Modal title={r?'Saved':'Team member added'} Icon={Check} desc={saved.name} onClose={leave}
   actions={<>{saved.password&&<Btn icon={copied?Check:Copy} onClick={copy}>{copied?'Copied':'Copy login details'}</Btn>}<Btn primary icon={Check} onClick={leave}>Done</Btn></>}>
   <div className="fin-form tm-done">
    <p>{saved.password?<>Give <b>{saved.name}</b> these to sign in. Nothing is sent to the email.</>:<>{saved.name}'s details are saved.</>}</p>
    {saved.password&&<dl className="tm-login"><dt>Website</dt><dd>{site}</dd><dt>Login email</dt><dd>{login}</dd><dt>Password</dt><dd>{saved.password}</dd></dl>}
    {saved.password&&r&&<div className="iv-note"><Info/><span>The old password stops working now, and {saved.name} is signed out on every device.</span></div>}
    <div className="iv-note"><Info/><span>Bills {saved.name} makes are shown under their name in Billing and Team → Daily Billing.</span></div>
   </div>
  </Modal>;
 }
 return <Modal title={r?'Edit '+r.name:'Add team member'} Icon={UserPlus} desc="Name, login email, password, role and what they can use" onClose={leave}
  actions={<><Btn icon={X} onClick={leave}>Cancel</Btn><Btn primary icon={Check} disabled={!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':r?'Save changes':'Add team member'}</Btn></>}>
  <div className="fin-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   <div className="fin-grid">
    <label>Full name<input autoFocus value={f.name} maxLength={120} autoComplete="off" onChange={e=>set({...f,name:e.target.value})} placeholder="e.g. Kumar"/></label>
    <label>Login email · used to sign in<input value={f.email} maxLength={100} inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false}
     onChange={e=>set({...f,email:e.target.value})} placeholder="e.g. kumar@saibalaji.in"/></label>
    <label className="tm-pass">{r?'New password':'Password'}<span><input type={show?'text':'password'} value={f.password} maxLength={128} autoComplete="new-password" onChange={e=>set({...f,password:e.target.value})}
     placeholder={r?(r.signIn?'Leave empty to keep the current one':'Set one so they can sign in'):'At least 8 characters'}/>
     <button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}>{show?<EyeOff/>:<Eye/>}</button></span></label>
    <label>Role<select value={f.role} disabled={r?.id===w.user.id} onChange={e=>role(e.target.value)}>{roles.map(x=><option key={x}>{x}</option>)}</select></label>
    {f.role==='Franchise Admin'&&<label>Franchise<select value={f.warehouseId} onChange={e=>set({...f,warehouseId:e.target.value})}><option value="">Choose franchise</option>{franchises.map((x:Item)=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
   </div>
   <div className="iv-note"><KeyRound/><span>Use any email you like as their login; it is not checked and nothing is sent to it.{r?.phone?' They can also still sign in with their mobile number.':''} One login works on one device at a time.</span></div>
   {owner?<p className="tm-role"><ShieldCheck/><span><b>Owner</b>: {ROLE_HELP.Owner}</span></p>:<Features acc={acc} setAcc={setAcc} role={f.role} custom={custom} reset={()=>setAcc(roleAccess)}/>}
  </div>
 </Modal>;
}

/** Off / View / Change for each feature. Starts from the role; any change makes it this person's own list. */
function Features({acc,setAcc,role,custom,reset}:{acc:Access;setAcc:(a:Access)=>void;role:string;custom:boolean;reset:()=>void}){
 const level=(m:string)=>acc.write.includes(m)?'Change':acc.view.includes(m)?'View':'Off';
 function pick(m:string,l:string){
  const view=acc.view.filter(x=>x!==m),write=acc.write.filter(x=>x!==m);
  setAcc(norm({view:l==='Off'?view:[...view,m],write:l==='Change'?[...write,m]:write}));
 }
 const on=FEATURES.flatMap(([,ms])=>ms).filter(m=>acc.view.includes(m)).length;
 return <section className="tm-features" aria-label="What they can use">
  <header><div><h3><ToggleRight/>What they can use</h3><p>{custom?<>Changed for this person · <b>{on}</b> features on</>:<>Same as <b>{role}</b> · <b>{on}</b> features on</>}. Dashboard is always on; Team and Settings stay with you.</p></div>
   {custom&&<button type="button" className="fin-link" onClick={reset}><RotateCcw size={15}/> Same as role</button>}</header>
  <p className="tm-role"><ShieldCheck/><span><b>{role}</b>: {ROLE_HELP[role]||''}</span></p>
  <div className="tm-feature-groups">{FEATURES.map(([group,ms])=><div key={group}><h4>{group}</h4>
   {ms.map(m=><div className="tm-feature" key={m}><span>{MODULES[m]||m}</span>
    <span className="tm-seg" role="radiogroup" aria-label={MODULES[m]||m}>{['Off','View','Change'].map(l=><button type="button" key={l} role="radio" aria-checked={level(m)===l}
     className={level(m)===l?'on '+l.toLowerCase():''} onClick={()=>pick(m,l)}>{l}</button>)}</span></div>)}</div>)}</div>
 </section>;
}

/** What one person can open and change, for the member view. */
function FeatureSummary({w,u}:{w:any;u:Item}){
 const a=norm(accessOf(w,u)),all=FEATURES.flatMap(([,ms])=>ms);
 const view=all.filter(m=>a.view.includes(m)&&!a.write.includes(m)),write=all.filter(m=>a.write.includes(m));
 return <div className="tm-summary"><div><small>{u.access?'Features set for this person':'Features from the role'}</small></div>
  <div><small>Can change</small><span className="tm-chips">{write.length?write.map(m=><i key={m} className="w">{MODULES[m]}</i>):<em>Nothing</em>}</span></div>
  <div><small>View only</small><span className="tm-chips">{view.length?view.map(m=><i key={m}>{MODULES[m]}</i>):<em>Nothing</em>}</span></div></div>;
}

// ── Daily billing ───────────────────────────────────────────────────────────
function DailyBilling(ctx:any){
 const {w,open}=ctx;
 const blank={period:'Today',from:'',to:''};
 const [f,set]=usePersist('tm-billing-'+w.user.id,blank);
 const r=periodRange(f.period,w.today,f);
 const rows=teamBilling(w,r);
 const t={bills:sum(rows,x=>x.bills),billed:sum(rows,x=>x.billed),credit:sum(rows,x=>x.credit),Cash:sum(rows,x=>x.Cash),UPI:sum(rows,x=>x.UPI),Bank:sum(rows,x=>x.Bank+x.Other),collected:sum(rows,x=>x.collected)};
 const label=f.period==='Custom'?dateLabel(r.from)+' – '+dateLabel(r.to):f.period==='Today'?'Today, '+dateLabel(w.today):f.period;
 const step=(n:number)=>{const base=f.period==='Custom'&&r.from===r.to?r.from:f.period==='Yesterday'?r.from:w.today;const d=new Date(Date.parse(base+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
  if(d>w.today)return;set(d===w.today?{...f,period:'Today'}:{...f,period:'Custom',from:d,to:d})};
 const single=r.from===r.to;
 const cols=[
  ['name','Team member',(x:Item)=><Person u={x}/>],['bills','Bills',(x:Item)=><b>{count(x.bills)}</b>],['billed','Billed',(x:Item)=><strong>{money(x.billed)}</strong>],
  ['Cash','Cash taken',null,'money'],['UPI','UPI taken',null,'money'],['Bank','Bank taken',(x:Item)=>money(x.Bank+x.Other)],
  ['credit','Given on credit',(x:Item)=>x.credit?<span className="cu-due">{money(x.credit)}</span>:'—'],
  ['last','Last bill',(x:Item)=>x.last?(single?clock(x.last):dateLabel(x.last.slice(0,10))+', '+clock(x.last)):'—'],
 ];
 const exportCols=[['name','Team member'],['role','Role'],['bills','Bills'],['billed','Billed','','money'],['Cash','Cash taken','','money'],['UPI','UPI taken','','money'],['Bank','Bank taken','','money'],['credit','Given on credit','','money']];
 return <>
  <Head title="Daily Billing"><ExportMenu title={'Billing by team member · '+label} cols={exportCols} rows={rows}/></Head>
  <Hero title="Who billed what" Icon={ReceiptText} desc={label} stats={[
   ['Bills',count(t.bills),ReceiptText,count(rows.filter(x=>x.bills).length)+' people billed'],['Billed',money(t.billed),Wallet,'Total of the bills'],
   ['Money taken',money(t.collected),HandCoins,`Cash ${money(t.Cash)} · UPI ${money(t.UPI)} · Bank ${money(t.Bank)}`],['Given on credit',money(t.credit),AlertTriangle,'Added to customer dues']]}/>
  <div className="iv-box iv-filter tm-days"><b><CalendarDays/>Dates</b>
   <button type="button" className="iv-btn" aria-label="Previous day" onClick={()=>step(-1)}>‹ Previous day</button>
   <Selector title="" options={PERIODS.filter(x=>x!=='All time')} value={f.period} onChange={(e:any)=>set({...f,period:e.target.value,...(e.target.value==='Custom'&&!f.from?{from:w.today,to:w.today}:{})})}/>
   {f.period==='Custom'&&<><label>From<input type="date" value={f.from} max={w.today} onChange={e=>set({...f,from:e.target.value})}/></label><label>To<input type="date" value={f.to} max={w.today} onChange={e=>set({...f,to:e.target.value})}/></label></>}
   <button type="button" className="iv-btn" aria-label="Next day" disabled={r.to>=w.today} onClick={()=>step(1)}>Next day ›</button>
  </div>
  <Grid title={'By team member · '+label} cols={gridCols(cols)} rows={rows} limit={15} open={(x:Item)=>x.id!=='unknown'&&open({type:'member',id:x.id,period:SHORT.includes(f.period)?f.period:'Today'})}
   empty={<Empty icon={ReceiptText} title="No bills on these dates" text="Bills saved at the POS appear here under the name of the person who saved them."/>}/>
  <div className="iv-note"><Info/><span>The name comes from the login that saved the bill or took the money. Give each person their own login so their billing is counted under their name.</span></div>
 </>;
}

// ── Roles ───────────────────────────────────────────────────────────────────
function Roles(ctx:any){
 const {w}=ctx;
 const people=(w.users||[]).filter((u:Item)=>u.active!==false);
 return <>
  <Head title="Roles & Permissions"/>
  <div className="iv-note"><Info/><span>Choose a role when you add a team member. Each role opens only the screens its people need; the server enforces it. To give one person more or less, open them in Team Members → Edit → What they can use.</span></div>
  <section className="iv-box tm-roles">
   <div className="tm-roles-head"><span>Role</span><span>What they do</span><span>Can open</span><span>Can change</span><span>People</span></div>
   {Object.entries(w.roles).map(([role,p]:[string,any])=>{const names=people.filter((u:Item)=>u.role===role).map((u:Item)=>u.name);
    const own=people.filter((u:Item)=>u.role===role&&u.access).map((u:Item)=>u.name);
    return <div key={role}><b>{role}</b><span>{ROLE_HELP[role]||''}</span><span className="tm-chips">{p.view.map((m:string)=><i key={m}>{MODULES[m]||m}</i>)}</span>
     <span className="tm-chips">{p.write.length?p.write.map((m:string)=><i key={m} className="w">{MODULES[m]||m}</i>):<em>View only</em>}</span><span>{names.length?names.join(', '):<em>Nobody</em>}{own.length>0&&<small className="tm-own">Own features: {own.join(', ')}</small>}</span></div>})}
  </section>
 </>;
}
