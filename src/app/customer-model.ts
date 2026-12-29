// Customer figures, segments, history and statements, computed from the workspace.
// Pure functions: tests/customer-model.test.ts covers them.
import {daysBetween,inRange} from './purchase-model.ts';
import {dateLabel} from './types.ts';
import {invoiceMethods,payState} from './pay-filter.ts';

type Item=Record<string,any>;
export const SEGMENTS=['All','Buying now','Going quiet','No orders yet','To collect','Archived'];
export const FU_TABS=['Overdue','Today','Upcoming','Done'];
export const CATEGORIES=['Shop','Supermarket','Hotel','Restaurant','Bakery','Household','Distributor','Franchise','Other'];
export const TASK_TITLES=['Call for next order','Collect payment','Share new rates','Ask for feedback','Confirm delivery time'];
/** A customer who has not ordered for this many days is going quiet. */
export const QUIET_DAYS=30;
const DONE=['Closed','Order Created'];
export const openTask=(t:Item)=>!DONE.includes(t.status);
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
const live=(o:Item)=>!['Draft','Cancelled'].includes(o.status);

function groupBy(rows:Item[]=[],key:string){
 const m=new Map<string,Item[]>();
 for(const r of rows){const k=r[key];if(!m.has(k))m.set(k,[]);m.get(k)!.push(r)}
 return m;
}
/** Amount the customer bought before this CRM, from the imported report (rupees → paise). */
export const legacyPaise=(c:Item)=>c.legacy?.orderAmount==null?0:Math.round(Number(c.legacy.orderAmount)*100);

export function customerRows(w:Item){
 const today=w.today;
 const orders=groupBy((w.orders||[]).filter(live),'customerId'),invoices=groupBy(w.invoices,'customerId');
 const pays=groupBy((w.payments||[]).filter((p:Item)=>!p.reversed),'customerId');
 const tasks=groupBy((w.tasks||[]).filter(openTask),'customerId');
 const allocated=new Map<string,number>();
 for(const a of w.allocations||[])allocated.set(a.paymentId,(allocated.get(a.paymentId)||0)+a.amount);
 return (w.customers||[]).map((c:Item)=>{
  const o=orders.get(c.id)||[],inv=invoices.get(c.id)||[],p=pays.get(c.id)||[];
  const sales=sum(inv,i=>i.amount-(i.credit||0)),balance=sum(inv,i=>i.balance||0);
  const overdue=sum(inv.filter(i=>i.balance>0&&i.due&&i.due<today),i=>i.balance);
  const dates=o.map(x=>x.date).sort(),last=dates.at(-1)||'',first=dates[0]||'';
  const since=last?daysBetween(last,today):null;
  const task=(tasks.get(c.id)||[]).sort((a,b)=>a.due.localeCompare(b.due))[0]||null;
  const advance=sum(p,x=>x.amount-(allocated.get(x.id)||0));
  const segment=c.active===false?'Archived':!last?'No orders yet':since!<=QUIET_DAYS?'Buying now':'Going quiet';
  return {...c,code:c.code||'',orders:o.length,sales,balance,overdue,paid:sum(p,x=>x.amount),advance,last,first,since,
   avg:o.length?Math.round(sales/o.length):0,task,next:task?.due||'',legacyOrders:Number(c.legacy?.totalOrders||0),legacyAmount:legacyPaise(c),
   segment,status:c.active===false?'Archived':'Active'};
 });
}

export function inSegment(r:Item,segment:string){
 if(segment==='All')return r.active!==false;
 if(segment==='To collect')return r.balance>0;
 return r.segment===segment;
}

export function itemsOf(w:Item,orderIds:Set<string>){
 return (w.order_items||[]).filter((i:Item)=>orderIds.has(i.orderId));
}
const lineText=(items:Item[])=>items.map(i=>`${i.qty-(i.cancelled||0)} × ${i.productName||'item'}`).join(', ');

/** What a customer buys most, by amount. */
export function productsBought(w:Item,customerId:string){
 const ids=new Set<string>((w.orders||[]).filter((o:Item)=>o.customerId===customerId&&live(o)).map((o:Item)=>o.id));
 const m=new Map<string,Item>();
 for(const i of itemsOf(w,ids)){
  const qty=i.qty-(i.cancelled||0);if(qty<=0)continue;
  const r=m.get(i.productId)||{id:i.productId,name:i.productName,unit:i.sellingUnit||'',qty:0,amount:0,eggs:0};
  r.qty+=qty;r.amount+=qty*i.rate;r.eggs+=qty*(i.conversion||1);m.set(i.productId,r);
 }
 return [...m.values()].sort((a,b)=>b.amount-a.amount);
}

/** Everything that happened with one customer, oldest first. */
export function customerTimeline(w:Item,c:Item){
 const ev:Item[]=[];
 const day=(ts:string)=>String(ts||'').slice(0,10);
 if(c.legacy)ev.push({id:'import',at:day(c.createdAt),ts:'',kind:'import',step:'Imported from earlier records',
  detail:`${c.legacy.totalOrders||0} orders worth ₹${Number(c.legacy.orderAmount||0).toLocaleString('en-IN')} before this CRM`});
 else if(c.createdAt)ev.push({id:'added',at:day(c.createdAt),ts:c.createdAt,kind:'note',step:'Customer added'});
 const orders=(w.orders||[]).filter((o:Item)=>o.customerId===c.id);
 const items=groupBy(w.order_items,'orderId');
 for(const o of orders){
  const step=o.status==='Cancelled'?'Order cancelled':o.status==='Draft'?'Draft order':'Order '+o.number;
  ev.push({id:o.id,at:o.date,ts:o.createdAt,kind:'order',step,detail:lineText(items.get(o.id)||[])+(o.status!=='Cancelled'&&o.status!=='Draft'?' · '+o.status:''),amount:o.amount,ref:{type:'order',id:o.id}});
 }
 for(const p of (w.payments||[]).filter((x:Item)=>x.customerId===c.id)){
  ev.push({id:p.id,at:p.date,ts:p.createdAt,kind:'payment',step:p.reversed?'Payment reversed':'Payment received',
   detail:[p.method,p.reference,p.reversed?p.reversalReason:''].filter(Boolean).join(' · '),amount:p.amount});
 }
 const myItems=new Map<string,Item>((w.order_items||[]).filter((i:Item)=>orders.some((o:Item)=>o.id===i.orderId)).map((i:Item)=>[i.id,i]));
 for(const r of (w.returns||[]).filter((x:Item)=>myItems.has(x.itemId))){
  ev.push({id:r.id,at:day(r.createdAt),ts:r.createdAt,kind:'return',step:'Goods returned',
   detail:`${r.qty} × ${myItems.get(r.itemId)?.productName||'item'}${r.reason?' · '+r.reason:''}`,amount:r.creditAmount||null});
 }
 for(const t of (w.tasks||[]).filter((x:Item)=>x.customerId===c.id))
  ev.push({id:t.id,at:day(t.createdAt),ts:t.createdAt,kind:'followup',step:'Follow-up planned',detail:`${t.title} · due ${dateLabel(t.due)}`});
 for(const e of c.log||[]){
  const step=e.kind==='note'?'Note':e.kind==='followup'?'Follow-up update':e.kind==='archive'?'Archived':e.kind==='restore'?'Restored':'Update';
  ev.push({id:e.id,at:e.date||day(e.at),ts:e.at,kind:e.kind==='followup'?'followup':e.kind==='note'?'note':'archive',step,detail:e.text,who:e.byName});
 }
 return ev.sort((a,b)=>a.at.localeCompare(b.at)||String(a.ts).localeCompare(String(b.ts)));
}

/** Invoices raise what the customer owes; payments lower it. Positive balance = customer owes. */
export function customerStatement(w:Item,customerId:string,f:Item){
 const rows:Item[]=[];
 for(const i of (w.invoices||[]).filter((x:Item)=>x.customerId===customerId))
  rows.push({id:i.id,date:i.date,ts:i.createdAt,kind:'Invoice',ref:i.number,detail:i.credit?'After ₹'+(i.credit/100).toLocaleString('en-IN')+' credit':'',debit:i.amount-(i.credit||0),credit:0,orderId:i.orderId});
 for(const p of (w.payments||[]).filter((x:Item)=>x.customerId===customerId&&!x.reversed))
  rows.push({id:p.id,date:p.date,ts:p.createdAt,kind:'Payment',ref:p.method,detail:p.reference||'',debit:0,credit:p.amount});
 rows.sort((a,b)=>a.date.localeCompare(b.date)||(a.kind===b.kind?String(a.ts).localeCompare(String(b.ts)):a.kind==='Invoice'?-1:1));
 const before=rows.filter(r=>f.from&&r.date<f.from);
 const opening=sum(before,r=>r.debit-r.credit);
 let running=opening;
 const shown=rows.filter(r=>inRange(r.date,f)).map(r=>{running+=r.debit-r.credit;return {...r,balance:running}});
 return {opening,rows:shown,closing:running,billed:sum(shown,r=>r.debit),paid:sum(shown,r=>r.credit)};
}

export function followupRows(w:Item,people:Item[]=customerRows(w)){
 const byId=new Map(people.map(c=>[c.id,c]));
 return (w.tasks||[]).map((t:Item)=>{
  const c=byId.get(t.customerId)||{};
  const open=openTask(t);
  const bucket=!open?'Done':t.due<w.today?'Overdue':t.due===w.today?'Today':'Upcoming';
  return {...t,customer:c.name||'Customer',phone:c.phone||'',area:c.area||'',code:c.code||'',last:c.last||'',balance:c.balance||0,open,bucket,
   late:open&&t.due<w.today?daysBetween(t.due,w.today):0,doneOn:String(t.closedAt||t.updatedAt||'').slice(0,10)};
 }).sort((a:Item,b:Item)=>a.open===b.open?(a.open?a.due.localeCompare(b.due):b.doneOn.localeCompare(a.doneOn))||a.customer.localeCompare(b.customer):a.open?-1:1);
}

/** All customer activity in one feed, newest first: the Customer History page. */
export function activityFeed(w:Item){
 const name=new Map<string,string>((w.customers||[]).map((c:Item)=>[c.id,c.name]));
 const items=groupBy(w.order_items,'orderId');
 const bill=new Map<string,Item>((w.invoices||[]).map((i:Item)=>[i.orderId,i])),paidBy=invoiceMethods(w as any);
 const ev:Item[]=[];
 for(const o of w.orders||[])ev.push({id:o.id,at:o.date,ts:o.createdAt,kind:'order',type:'Orders',customerId:o.customerId,
  step:o.status==='Cancelled'?'Order cancelled':o.status==='Draft'?'Draft order':'Order '+o.number,detail:lineText(items.get(o.id)||[]),amount:o.amount,status:o.status,
  ...(bill.get(o.id)?{pay:payState(bill.get(o.id)!.paid||0,bill.get(o.id)!.balance||0),methods:paidBy.get(bill.get(o.id)!.id)||[]}:{})});
 for(const p of w.payments||[])ev.push({id:p.id,at:p.date,ts:p.createdAt,kind:'payment',type:'Payments',customerId:p.customerId,
  step:p.reversed?'Payment reversed':'Payment received',detail:[p.method,p.reference].filter(Boolean).join(' · '),amount:p.amount,status:p.reversed?'Reversed':'Posted',methods:[p.method||'Cash']});
 for(const t of w.tasks||[]){
  ev.push({id:t.id+'p',at:String(t.createdAt).slice(0,10),ts:t.createdAt,kind:'followup',type:'Follow-ups',customerId:t.customerId,step:'Follow-up planned',detail:`${t.title} · due ${dateLabel(t.due)}`});
  if(!openTask(t)&&t.outcome)ev.push({id:t.id+'d',at:String(t.closedAt||t.updatedAt).slice(0,10),ts:t.closedAt||t.updatedAt,kind:'followup',type:'Follow-ups',customerId:t.customerId,step:t.status==='Order Created'?'Follow-up closed by an order':'Follow-up done',detail:`${t.title}: ${t.outcome}`});
 }
 for(const c of w.customers||[])for(const e of c.log||[])if(e.kind!=='followup')
  ev.push({id:e.id,at:e.date||String(e.at).slice(0,10),ts:e.at,kind:e.kind==='note'?'note':'archive',type:'Notes',customerId:c.id,step:e.kind==='note'?'Note':e.kind==='archive'?'Archived':'Restored',detail:e.text,who:e.byName});
 return ev.map((e):Item=>({...e,customer:name.get(e.customerId)||'Customer'})).sort((a,b)=>b.at.localeCompare(a.at)||String(b.ts).localeCompare(String(a.ts)));
}

/** Mobile number in the form WhatsApp links expect. */
export const waNumber=(phone:string)=>{const d=String(phone||'').replace(/\D/g,'');return d.length===10?'91'+d:d};
