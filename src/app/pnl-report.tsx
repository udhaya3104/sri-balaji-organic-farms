// Reports → Profit & Loss: net sales, cost of goods, gross profit, write-offs, expenses by category and net profit,
// for a chosen period against the period before, with a month-by-month table. Owner and accounts only.
import React from 'react';
import {Scale,TrendingUp,TrendingDown,Wallet,IndianRupee,Info,AlertTriangle,Lock} from 'lucide-react';
import {type Props} from './pages';
import {dateLabel} from './types';
import {Selector,Hero,money,usePersist,ExportMenu,Head,Empty} from './kit';
import {PERIODS,periodRange} from './finance-model';
import {pnlOf,previousRange,pnlByMonth,type Pnl} from './pnl-model';
import './finance.css';

type Item=Record<string,any>;
export const pct=(v:number|null)=>v==null?'—':v.toFixed(1).replace(/\.0$/,'')+'%';
const monthName=(m:string)=>new Date(m+'-15T12:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
export function signed(n:number){return n<0?'− '+money(-n):money(n)}
function Change({now,before}:{now:number;before:number|null}){
 if(before==null)return <span className="pl-muted">—</span>;
 const d=now-before;
 if(!d)return <span className="pl-muted">Same</span>;
 return <span className={'pl-change '+(d>0?'up':'down')}>{d>0?<TrendingUp size={14}/>:<TrendingDown size={14}/>}{d>0?'+':'− '}{money(Math.abs(d))}</span>;
}

export function ProfitLoss(p:Props){
 const {w}=p;
 const blank={period:'This month',from:'',to:''};
 const [f,set]=usePersist('pl-period-'+w.user.id,blank);
 const days=(w as Item).pnl as Item[]|undefined;
 if(!days)return <div className="iv pu cu fin"><Head title="Profit & Loss"/>
  <Empty icon={Lock} title="Profit & Loss is for the owner and accounts" text="It uses stock costs, which only the owner, accountant and purchase manager can see."/></div>;
 const r=periodRange(f.period,w.today,f),prevR=previousRange(r);
 const now=pnlOf(days,r);
 const label=f.period==='Custom'?dateLabel(r.from)+' – '+dateLabel(r.to):f.period;
 const prevLabel=prevR?(prevR.from===prevR.to?dateLabel(prevR.from):dateLabel(prevR.from)+' – '+dateLabel(prevR.to)):'';
 const {lines}=statementLines(days,r);
 const exportRows=lines.map(l=>({line:l.label,now:l.now,before:l.before??'',share:l.share&&now.net?pct(Math.round(l.now/now.net*1000)/10):''}));
 return <div className="iv pu cu fin pl">
  <Head title="Profit & Loss">
   <ExportMenu title={'Profit & Loss · '+label} cols={[['line','Line'],['now',label,'','money'],['before',prevR?'Before ('+prevLabel+')':'Before','','money'],['share','% of net sales']]} rows={exportRows}/>
  </Head>
  <Hero title="Profit & Loss" Icon={Scale} desc={label+(prevR?' · compared with '+prevLabel:'')} stats={[
   ['Net sales',money(now.net),IndianRupee,'Billed less returns and credit notes'],
   ['Gross profit',money(now.gross),TrendingUp,'Margin '+pct(now.margin)],
   ['Expenses',money(now.totalExpenses),Wallet,now.expenses[0]?'Biggest: '+now.expenses[0][0]:'No expenses'],
   [now.profit<0?'Net loss':'Net profit',signed(now.profit),Scale,pct(now.profitShare)+' of net sales']]}/>
  <div className="iv-box iv-filter"><b>Period</b>
   <Selector title="Dates" options={PERIODS} value={f.period} onChange={(e:any)=>set({...f,period:e.target.value,...(e.target.value==='Custom'&&!f.from?{from:w.today.slice(0,8)+'01',to:w.today}:{})})}/>
   {f.period==='Custom'&&<><label>From<input type="date" value={f.from||''} max={w.today} onChange={e=>set({...f,from:e.target.value})}/></label>
    <label>To<input type="date" value={f.to||''} max={w.today} onChange={e=>set({...f,to:e.target.value})}/></label></>}
  </div>
  <Uncosted n={now.uncosted}/>
  <Statement days={days} r={r} label={label}/>
  <Months days={days} r={r} label={label}/>
  <div className="iv-note"><Info/><span>Stock you buy counts as a cost when it is sold, not when it is bought, so a big purchase does not show as a loss. Expenses are the ones entered in Finance → Expenses, by category.</span></div>
 </div>;
}

type Line={label:string;now:number;before:number|null;kind?:'total'|'sub'|'less'|'result';share?:boolean;note?:string};
/** The statement's lines for a period, each with the period just before it for comparison. */
function statementLines(days:Item[],r:{from:string;to:string}){
 const prevR=previousRange(r),now=pnlOf(days,r),before=prevR?pnlOf(days,prevR):null;
 const cats=[...new Set([...now.expenses.map(([k])=>k),...(before?.expenses||[]).map(([k])=>k)])];
 const exp=(x:Pnl|null,k:string)=>x?x.expenses.find(([c])=>c===k)?.[1]||0:null;
 const lines:Line[]=[
  {label:'Sales billed',now:now.sales,before:before?.sales??null},
  ...(now.credit||before?.credit?[{label:'Less returns and credit notes',now:-now.credit,before:before?-before.credit:null,kind:'less' as const}]:[]),
  {label:'Net sales',now:now.net,before:before?.net??null,kind:'total',share:true},
  {label:'Cost of the goods sold',now:-now.cogs,before:before?-before.cogs:null,kind:'less',share:true,note:'What the stock that was sold cost you'},
  {label:'Gross profit',now:now.gross,before:before?.gross??null,kind:'total',share:true},
  ...(now.loss||before?.loss?[{label:'Stock written off (damage, expiry)',now:-now.loss,before:before?-before.loss:null,kind:'less' as const,share:true}]:[]),
  ...(now.count||before?.count?[{label:'Stock count difference',now:now.count,before:before?.count??null,kind:'less' as const,share:true}]:[]),
  ...cats.map(k=>({label:k,now:-(exp(now,k)||0),before:before?-(exp(before,k)||0):null,kind:'sub' as const,share:true})),
  {label:'Total expenses',now:-now.totalExpenses,before:before?-before.totalExpenses:null,kind:'less',share:true},
  {label:now.profit<0?'Net loss':'Net profit',now:now.profit,before:before?.profit??null,kind:'result',share:true},
 ];
 return {lines,now,prevR,cats};
}
/** Warns that bills sold stock with no recorded cost, so profit reads too high. */
export function Uncosted({n}:{n:number}){
 if(!n)return null;
 return <div className="iv-note pl-warn"><AlertTriangle/><span>{n} {n===1?'bill':'bills'} in this period sold stock that has no cost recorded (for example opening stock entered without a price), so the cost of goods is lower and the profit higher than it really is. Add the cost in Inventory to correct it.</span></div>;
}
/** The profit & loss statement for a period, against the period just before. Also used for each franchise. */
export function Statement({days,r,label}:{days:Item[];r:{from:string;to:string};label:string}){
 const {lines,now,prevR,cats}=statementLines(days,r);
 const prevLabel=prevR?(prevR.from===prevR.to?dateLabel(prevR.from):dateLabel(prevR.from)+' – '+dateLabel(prevR.to)):'';
 return <section className="iv-box pl-statement" aria-label="Profit and loss statement">
  <div className="pl-row pl-head"><span/><span>{label}</span><span>% of net sales</span><span>{prevR?'Before':''}<small>{prevLabel}</small></span><span>{prevR?'Change':''}</span></div>
  {lines.map((l,i)=><React.Fragment key={l.label+i}>
   {l.kind==='sub'&&(i===0||lines[i-1].kind!=='sub')&&<div className="pl-row pl-group"><span>Expenses</span></div>}
   <div className={'pl-row '+(l.kind||'')+(l.kind==='result'?(l.now<0?' loss':' gain'):'')}>
    <span>{l.label}{l.note&&<small>{l.note}</small>}</span>
    <strong>{signed(l.now)}</strong>
    <span className="pl-muted">{l.share&&now.net?pct(Math.round(Math.abs(l.now)/now.net*1000)/10):''}</span>
    <span>{l.before==null?'':signed(l.before)}</span>
    <span>{l.before==null?'':<Change now={l.now} before={l.before}/>}</span>
   </div></React.Fragment>)}
  {!cats.length&&<div className="pl-row sub"><span className="pl-muted">No expenses in this period</span></div>}
 </section>;
}
/** Month by month inside the period (shown when it covers more than one month). */
export function Months({days,r,label,title='Month by month'}:{days:Item[];r:{from:string;to:string};label:string;title?:string}){
 const months=pnlByMonth(days,r);
 if(months.length<2)return null;
 const monthCols=[['month','Month'],['net','Net sales','','money'],['cogs','Cost of goods','','money'],['gross','Gross profit','','money'],['totalExpenses','Expenses','','money'],['profit','Net profit','','money']];
 return <section className="iv-box pl-months"><header><h2>{title}</h2><ExportMenu title={'Profit & Loss by month · '+label} cols={monthCols} rows={months}/></header>
  <div className="pl-row pl-head"><span>Month</span><span>Net sales</span><span>Cost of goods</span><span>Gross profit</span><span>Expenses</span><span>Net profit</span></div>
  {[...months].reverse().map(m=><div key={m.month} className="pl-row"><span>{monthName(m.month)}</span><span>{money(m.net)}</span><span>{money(m.cogs)}</span>
   <span>{money(m.gross)}<small>{pct(m.margin)}</small></span><span>{money(m.totalExpenses)}</span><strong className={m.profit<0?'pl-neg':''}>{signed(m.profit)}</strong></div>)}
 </section>;
}
