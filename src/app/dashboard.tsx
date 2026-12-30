// Business overview: today at a glance (paid, not paid, orders) with charts, then sales, eggs sold by pack size,
// money to collect, follow-ups and stock for a chosen period.
import React from 'react';
import {ShoppingCart,UserPlus,IndianRupee,ReceiptText,Egg,HandCoins,TrendingUp,TrendingDown,Minus,ArrowRight,Wallet,CircleAlert,CheckCircle2,Phone,MessageCircle,CalendarClock,Package,AlertTriangle,Crown,Users} from 'lucide-react';
import {type Props} from './pages';
import {count,dateLabel} from './types';
import {Btn,money,usePersist,Empty} from './kit';
import {RANGES,rangeOf,previousOf,change,figures,packSizes,trendPoints,todayBoard,topCustomers,topProducts,dues,stockCheck,sizeLabel} from './dashboard-model';
import {Donut,PartList,Columns,Lines,Numbers,type Part} from './dashboard-charts';
import {followupRows,waNumber} from './customer-model';
import './dashboard.css';

type Item=Record<string,any>;
const PHOTO:Record<number,string>={1:'/farm/photo/white-hen.webp',6:'/farm/photo/white-6.webp',30:'/farm/photo/white-30.webp',12:'/farm/photo/quail-12.webp'};
const short=(d:string)=>new Date(d+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'});
const compact=(paise:number)=>{const r=paise/100;return r>=10000000?'₹'+(r/10000000).toFixed(1)+' Cr':r>=100000?'₹'+(r/100000).toFixed(1)+' L':r>=1000?'₹'+(r/1000).toFixed(r>=10000?0:1)+'k':'₹'+Math.round(r)};

function Delta({now,before,label}:{now:number;before:number;label:string}){
 const d=change(now,before);
 if(d==null)return <span className="db-delta up"><TrendingUp/>New · {label}</span>;
 const Icon=d>0?TrendingUp:d<0?TrendingDown:Minus;
 return <span className={'db-delta '+(d>0?'up':d<0?'down':'flat')}><Icon/>{d>0?'+':''}{d}% vs {label}</span>;
}
function Panel({title,sub,action,className='',children}:any){
 return <section className={'db-panel '+className}><header><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{action}</header>{children}</section>;
}
function Link({children,onClick}:any){return <button type="button" className="db-link" onClick={onClick}>{children}<ArrowRight size={15}/></button>}

const METHOD_COLOR:Record<string,string>={Cash:'#00b894',UPI:'#6a4ce2',Bank:'#f2a600',Other:'#8f8578'};
/** Today at a glance: what was billed, how much is paid (and how), what is still unpaid, and the orders. */
function TodayBoard({w,td,cash,navigate}:{w:Item;td:Item;cash:boolean;navigate:(page:string,query?:string)=>void}){
 const parts:Part[]=[...['Cash','UPI','Bank','Other'].filter(m=>m!=='Other'||td.by.Other>0).map(m=>({key:m,label:'Paid by '+m,value:td.by[m],color:METHOD_COLOR[m]})),
  {key:'unpaid',label:'Not paid yet',value:td.unpaid,color:'#e4ddd1',track:true}];
 const bills=(q:string)=>navigate('pos/billing','bill_period=today'+q);
 const dayName=(d:string)=>new Date(d+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'}).replace(',','');
 const tiles=[
  cash&&{label:'Billed today',value:money(td.billed),Icon:ReceiptText,sub:count(td.count.bills)+' bills',delta:<Delta now={td.billed} before={td.yesterday.billed} label="yesterday"/>,go:()=>bills('')},
  cash&&{label:'Paid',value:money(td.paid),Icon:CheckCircle2,tone:'ok',sub:count(td.count.paid)+' bills paid in full'+(td.earlier?' · +'+money(td.earlier)+' old dues taken':''),go:()=>bills('&bill_status=Paid')},
  cash&&{label:'Not paid yet',value:money(td.unpaid),Icon:CircleAlert,tone:td.unpaid?'warn':'',sub:!td.count.bills?'No bills yet today':td.count.unpaid+td.count.part?count(td.count.unpaid)+' unpaid · '+count(td.count.part)+' part paid':'Every bill today is paid',go:()=>bills('&bill_status=Unpaid')},
  {label:'Orders today',value:count(td.orders),Icon:ShoppingCart,sub:td.orders?'Drafts and cancelled not counted':'No orders yet today',delta:<Delta now={td.orders} before={td.yesterday.orders} label="yesterday"/>,go:()=>bills('')},
 ].filter(Boolean) as Item[];
 return <section className="db-today" aria-label="Today">
  <header className="db-today-head"><h2>Today</h2><span>{new Date(w.today+'T12:00:00').toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long'})}</span></header>
  <div className="db-today-tiles">{tiles.map(k=><button type="button" key={k.label} className={'db-tile '+(k.tone||'')} onClick={k.go}>
   <span className="db-tile-icon"><k.Icon/></span><span className="db-tile-label">{k.label}</span><strong>{k.value}</strong>{k.delta}<small>{k.sub}</small></button>)}</div>
  <div className={'db-row '+(cash?'today':'')}>
   {cash&&<Panel title="Today's bills: paid or not" sub={td.billed?Math.round(td.paid/td.billed*100)+'% of today\'s billing is paid':'No bills yet today'} className="db-split">
    <div className="db-split-body">
     <Donut parts={parts} total={td.billed} format={money} title="Billed today" empty="No bills yet today"/>
     <div className="db-split-side"><PartList parts={parts} total={td.billed} format={money}/>
      {td.earlier>0&&<p className="db-note"><Wallet/>Also taken today for earlier bills: <b>{money(td.earlier)}</b></p>}
      {td.unpaid>0&&<button type="button" className="db-link" onClick={()=>bills('&bill_status=Unpaid')}>See unpaid bills<ArrowRight size={15}/></button>}</div>
    </div>
   </Panel>}
   <Panel title="Orders per day" sub={'Last 14 days · today '+count(td.orders)+' · best day '+count(Math.max(...td.days.map((d:Item)=>d.orders)))} className="db-orders">
    <Columns title="Orders per day, last 14 days" rows={td.days} value={(d:Item)=>d.orders} label={(d:Item)=>dayName(d.date)} format={(n:number)=>count(n)} tip={(n:number)=>count(n)+(n===1?' order':' orders')} accent={(d:Item)=>d.date===w.today}/>
    <Numbers head={['Day','Orders',...(cash?['Billed']:[])]} rows={[...td.days].reverse().map((d:Item)=>[dayName(d.date),count(d.orders),...(cash?[money(d.billed)]:[])])}/>
   </Panel>
  </div>
 </section>;
}

export function Dashboard(p:Props){
 const {w,navigate,form}=p;
 const [f,set]=usePersist('db-range-'+w.user.id,{name:'Last 7 days',from:'',to:''});
 const r=rangeOf(f.name,w.today,f);
 const prev=previousOf(r);
 const prevLabel=f.name==='Today'?'yesterday':f.name==='Yesterday'?'the day before':'previous '+(Math.round((Date.parse(r.to)-Date.parse(r.from))/86400000)+1)+' days';
 const view=(m:string)=>w.permissions.view.includes(m);
 const cash=view('payments')||view('reports')||w.user.role==='Owner';
 const now=figures(w,r),before=figures(w,prev);
 const sizes=packSizes(w,r);
 const t=trendPoints(w,r);
 const td=todayBoard(w,w.today);
 const owed=dues(w);
 const stock=stockCheck(w);
 const tasks=view('follow-ups')?followupRows(w).filter((x:Item)=>x.open&&x.due<=w.today):[];
 const hour=Number(new Intl.DateTimeFormat('en-GB',{hour:'2-digit',hour12:false,timeZone:'Asia/Kolkata'}).format(new Date()));
 const hello=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';
 const families=sizes.families;
 const columns=sizes.sizes.filter((s:Item)=>s.packs>0||[1,6,30].includes(s.size)).map((s:Item)=>s.size);
 const kpis=[
  cash&&{label:'Sales',value:money(now.sales),Icon:IndianRupee,delta:<Delta now={now.sales} before={before.sales} label={prevLabel}/>,sub:count(now.orders)+' bills',go:()=>navigate('pos/billing')},
  {label:'Orders',value:count(now.orders),Icon:ReceiptText,delta:<Delta now={now.orders} before={before.orders} label={prevLabel}/>,sub:count(now.buyers)+' customers'+(cash&&now.orders?' · avg '+money(now.avg):''),go:()=>navigate('pos/billing')},
  {label:'Eggs sold',value:count(now.eggs),Icon:Egg,delta:<Delta now={now.eggs} before={before.eggs} label={prevLabel}/>,sub:count(sizes.packs)+' packs',go:()=>navigate('reports/products')},
  cash&&{label:'Collected',value:money(now.collected),Icon:HandCoins,delta:<Delta now={now.collected} before={before.collected} label={prevLabel}/>,sub:money(owed.total)+' still to collect',go:()=>navigate('finance/income')},
 ].filter(Boolean) as Item[];
 return <div className="iv db">
  <div className="db-head">
   <div className="db-hello"><h1>{hello}, {w.user.name||w.settings.owner||'Anandaraj'}</h1>
    <p>{new Date(w.today+'T12:00:00').toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'})} · {r.from===r.to?dateLabel(r.from):dateLabel(r.from)+' – '+dateLabel(r.to)}</p></div>
   <div className="db-actions">
    {w.permissions.write.includes('orders')&&<Btn primary icon={ShoppingCart} onClick={()=>navigate('pos/orders')}>New sale</Btn>}
    {w.permissions.write.includes('customers')&&<Btn icon={UserPlus} onClick={()=>form({type:'customer'})}>Add customer</Btn>}
   </div>
  </div>
  <TodayBoard w={w} td={td} cash={cash} navigate={navigate}/>

  <div className="db-period-head"><h2>Your business over time</h2></div>
  <div className="db-range" role="group" aria-label="Period">
   {RANGES.map(x=><button type="button" key={x} aria-pressed={f.name===x} onClick={()=>set({...f,name:x,...(x==='Custom'&&!f.from?{from:r.from,to:r.to}:{})})}>{x}</button>)}
   {f.name==='Custom'&&<span className="db-custom"><input type="date" aria-label="From" value={f.from} max={w.today} onChange={e=>set({...f,from:e.target.value})}/>to<input type="date" aria-label="To" value={f.to} max={w.today} onChange={e=>set({...f,to:e.target.value})}/></span>}
  </div>

  <div className="db-kpis">{kpis.map(k=><button type="button" key={k.label} className="db-kpi" onClick={k.go}>
   <span className="db-kpi-icon"><k.Icon/></span><span className="db-kpi-label">{k.label}</span><strong>{k.value}</strong>{k.delta}<small>{k.sub}</small></button>)}</div>

  <div className="db-row two">
   {cash?<Panel title="Sales and collections" sub={(t.step===1?'Per day':t.step===7?'Per week':'Per month')+(t.widened?' · last 14 days':'')} className="db-trend"
    action={<span className="db-legend"><i className="s"/>Billed <b>{money(t.buckets.reduce((n:number,b:Item)=>n+b.sales,0))}</b><i className="c"/>Collected <b>{money(t.buckets.reduce((n:number,b:Item)=>n+b.collected,0))}</b></span>}>
    {t.buckets.some((b:Item)=>b.sales||b.collected)?<>
     <Lines title="Billed and collected over time" points={t.buckets} format={money} axis={(n:number)=>n<1000000?'₹'+Math.round(n/100).toLocaleString('en-IN'):compact(n)}
      dateLabel={(b:Item)=>b.from===b.to?short(b.from):short(b.from)+' – '+short(b.to)}
      series={[{key:'sales',label:'Billed',color:'#257de0'},{key:'collected',label:'Collected',color:'#f47230'}]}/>
     <Numbers head={[t.step===1?'Day':t.step===7?'Week from':'Month from','Billed','Collected']} rows={t.buckets.map((b:Item)=>[dateLabel(b.from),money(b.sales),money(b.collected)])}/>
    </>:<Empty icon={TrendingUp} title="No sales in this period" text="Bills from the POS appear here."/>}
   </Panel>:<Panel title="Orders" sub="Sales figures are visible to the owner and accounts"><p className="db-big">{count(now.orders)}</p></Panel>}

   <Panel title="Eggs sold by pack size" sub={count(sizes.eggs)+' eggs in '+count(sizes.packs)+' packs'} className="db-sizes"
    action={<Link onClick={()=>navigate('reports/products')}>Products</Link>}>
    <ul>{sizes.sizes.map((s:Item)=><li key={s.size}>
     <img src={PHOTO[s.size]||PHOTO[1]} alt="" loading="lazy"/>
     <div><b>{s.label}</b><small>{count(s.eggs)} eggs{cash?' · '+money(s.amount):''}</small><span className="db-share"><i style={{width:s.share+'%'}}/></span></div>
     <strong>{count(s.packs)}<small>{s.packs===1?'pack':'packs'}</small></strong><em>{s.share}%</em></li>)}</ul>
    {sizes.otherQty>0&&<p className="db-note">Other products: {count(sizes.otherQty)} items{cash?' · '+money(sizes.other):''}</p>}
   </Panel>
  </div>

  <div className="db-row three">
   <Panel title="By egg type" sub="Packs sold of each size" className="db-types">
    {families.length?<div className="db-table iv-flat-table"><table><thead><tr><th>Egg type</th>{columns.map((n:number)=><th key={n}>{sizeLabel(n).replace('Single egg','Single')}</th>)}<th>Eggs</th>{cash&&<th>Sales</th>}</tr></thead>
     <tbody>{families.map((x:Item)=><tr key={x.family}><td>{x.family}</td>{columns.map((n:number)=><td key={n}>{x.bySize[n]?count(x.bySize[n]):'—'}</td>)}<td><b>{count(x.eggs)}</b></td>{cash&&<td>{money(x.amount)}</td>}</tr>)}</tbody></table></div>
     :<Empty icon={Egg} title="No eggs sold in this period"/>}
   </Panel>
   <Panel title="Top customers" sub="By sales in this period" action={<Link onClick={()=>navigate('customers/all')}>All customers</Link>}>
    {(()=>{const top=topCustomers(w,r);return top.length?<ol className="db-rank">{top.map((c:Item,i:number)=><li key={c.id}><button type="button" onClick={()=>navigate('customers/all','customer='+c.id)}>
     <span className="db-rank-n">{i===0?<Crown/>:i+1}</span><span><b>{c.name}</b><small>{c.orders} {c.orders===1?'bill':'bills'}</small></span><strong>{cash?money(c.amount):''}</strong></button></li>)}</ol>
     :<Empty icon={Users} title="No sales in this period"/>})()}
   </Panel>
   <Panel title="Top products" sub="By sales in this period" action={<Link onClick={()=>navigate('reports/products')}>Report</Link>}>
    {(()=>{const top=topProducts(w,r);return top.length?<ol className="db-rank">{top.map((x:Item,i:number)=><li key={x.id}><div>
     <span className="db-rank-n">{i+1}</span><span><b>{x.name}</b><small>{count(x.qty)} {x.unit||'units'}</small></span><strong>{cash?money(x.amount):''}</strong></div></li>)}</ol>
     :<Empty icon={Package} title="No sales in this period"/>})()}
   </Panel>
  </div>

  <div className="db-row three">
   {cash&&<Panel title="To collect" sub={money(owed.total)+' in total · '+money(owed.overdue)+' overdue'} action={<Link onClick={()=>navigate('finance/receivables')}>All dues</Link>}>
    {owed.customers.length?<ul className="db-list">{owed.customers.slice(0,5).map((c:Item)=><li key={c.id}>
     <button type="button" onClick={()=>navigate('customers/all','customer='+c.id+'&tab=Statement')}><b>{c.name}</b><small className={c.late?'db-late':''}>{c.late?c.late+' days overdue':'Not due yet'} · {c.bills} {c.bills===1?'bill':'bills'}</small></button>
     <strong>{money(c.amount)}</strong>
     {c.phone&&<span className="db-contact"><a href={'tel:+'+waNumber(c.phone)} aria-label={'Call '+c.name}><Phone/></a><a href={'https://wa.me/'+waNumber(c.phone)} target="_blank" rel="noreferrer" aria-label={'WhatsApp '+c.name}><MessageCircle/></a></span>}</li>)}</ul>
     :<Empty icon={HandCoins} title="Nothing to collect" text="Every bill is paid."/>}
   </Panel>}
   {view('follow-ups')&&<Panel title="Follow-ups for today" sub={tasks.length?count(tasks.length)+' to do, including late ones':'All caught up'} action={<Link onClick={()=>navigate('customers/follow-ups')}>Open list</Link>}>
    {tasks.length?<ul className="db-list">{tasks.slice(0,5).map((x:Item)=><li key={x.id}>
     <button type="button" onClick={()=>navigate('customers/all','customer='+x.customerId+'&tab='+encodeURIComponent('Follow-ups & notes'))}><b>{x.customer}</b><small className={x.late?'db-late':''}>{x.title}{x.late?' · '+x.late+' days late':''}</small></button>
     {x.phone&&<span className="db-contact"><a href={'tel:+'+waNumber(x.phone)} aria-label={'Call '+x.customer}><Phone/></a><a href={'https://wa.me/'+waNumber(x.phone)} target="_blank" rel="noreferrer" aria-label={'WhatsApp '+x.customer}><MessageCircle/></a></span>}</li>)}</ul>
     :<Empty icon={CalendarClock} title="No follow-ups due" text="Plan calls from a customer's profile."/>}
   </Panel>}
   {view('inventory')&&<Panel title="Egg stock" sub="Loose eggs ready to sell" action={<Link onClick={()=>navigate('inventory/overview')}>Stock</Link>}>
    <div className="db-stock"><strong>{count(stock.eggs)}</strong><span>eggs available{stock.reserved?' · '+count(stock.reserved)+' held for orders':''}</span></div>
    {stock.low.length?<ul className="db-list">{stock.low.slice(0,4).map((x:Item)=><li key={x.id}><div><b><AlertTriangle className="db-warn"/>{x.name}</b><small>Reorder at {count(x.reorder)}</small></div><strong className="db-late">{count(x.available)}</strong></li>)}</ul>
     :stock.items.length?<ul className="db-list">{stock.items.slice(0,4).map((x:Item)=><li key={x.id}><div><b>{x.name}</b><small>{x.baseUnit||'units'}</small></div><strong>{count(x.available)}</strong></li>)}</ul>
     :<Empty icon={Package} title="No stock recorded yet" text="Add opening stock in Inventory."/>}
   </Panel>}
  </div>
 </div>;
}
