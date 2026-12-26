// Dashboard figures for a chosen period, computed from the workspace.
// Pure functions: tests/dashboard-model.test.ts covers them.
import {addDays,daysBetween} from './purchase-model.ts';

type Item=Record<string,any>;
export const RANGES=['Today','Yesterday','Last 7 days','This month','Last month','This year','Custom'];
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
const live=(o:Item)=>!['Draft','Cancelled'].includes(o.status);
const within=(d:string,r:Item)=>d>=r.from&&d<=r.to;

export function rangeOf(name:string,today:string,custom:Item={}){
 const month=today.slice(0,8)+'01';
 const lastMonthEnd=addDays(month,-1);
 const r:Record<string,[string,string]>={
  'Today':[today,today],'Yesterday':[addDays(today,-1),addDays(today,-1)],'Last 7 days':[addDays(today,-6),today],
  'This month':[month,today],'Last month':[lastMonthEnd.slice(0,8)+'01',lastMonthEnd],'This year':[today.slice(0,4)+'-01-01',today],
 };
 const [from,to]=r[name]||[custom.from||month,custom.to||today];
 return {name,from:from<=to?from:to,to:from<=to?to:from};
}
/** The same number of days just before the range, for "vs previous period". */
export function previousOf(r:Item){
 const days=daysBetween(r.from,r.to)+1;
 return {from:addDays(r.from,-days),to:addDays(r.from,-1)};
}
export function change(now:number,before:number){
 if(!before)return now?null:0;
 return Math.round((now-before)/before*100);
}

function soldLines(w:Item,r:Item){
 const orders=new Map<string,Item>((w.orders||[]).filter((o:Item)=>live(o)&&within(o.date,r)).map((o:Item)=>[o.id,o]));
 return (w.order_items||[]).filter((i:Item)=>orders.has(i.orderId)).map((i:Item)=>({...i,order:orders.get(i.orderId),sold:i.qty-(i.cancelled||0)})).filter((i:Item)=>i.sold>0);
}

export function figures(w:Item,r:Item){
 const invoices=(w.invoices||[]).filter((i:Item)=>within(i.date,r));
 const orders=(w.orders||[]).filter((o:Item)=>live(o)&&within(o.date,r));
 const sales=sum(invoices,i=>i.amount-(i.credit||0));
 const collected=sum((w.payments||[]).filter((p:Item)=>!p.reversed&&within(p.date,r)),p=>p.amount);
 const eggs=sum(soldLines(w,r).filter(isEgg(w)),i=>i.sold*(i.conversion||1));
 return {sales,orders:orders.length,avg:orders.length?Math.round(sum(orders,o=>o.amount)/orders.length):0,collected,eggs,
  buyers:new Set(orders.map((o:Item)=>o.customerId)).size};
}

const isEgg=(w:Item)=>{
 const products=new Map<string,Item>((w.products||[]).map((p:Item)=>[p.id,p]));
 return (i:Item)=>(products.get(i.productId)?.category||products.get(i.stockId)?.category)==='Eggs';
};
export const sizeLabel=(n:number)=>n===1?'Single egg':n===30?'Tray of 30':'Box of '+n;

/** Eggs sold by pack size (1, 6, 30…) and by egg type. Other products are summed apart. */
export function packSizes(w:Item,r:Item){
 const products=new Map<string,Item>((w.products||[]).map((p:Item)=>[p.id,p]));
 const egg=isEgg(w);
 const sizes=new Map<number,Item>(),families=new Map<string,Item>();
 let other=0,otherQty=0;
 for(const i of soldLines(w,r)){
  if(!egg(i)){other+=i.sold*i.rate;otherQty+=i.sold;continue}
  const n=i.conversion||1,p=products.get(i.productId);
  const family=products.get(i.stockId)?.family||p?.family||i.productName;
  const s=sizes.get(n)||{size:n,label:sizeLabel(n),packs:0,eggs:0,amount:0};
  s.packs+=i.sold;s.eggs+=i.sold*n;s.amount+=i.sold*i.rate;sizes.set(n,s);
  const f=families.get(family)||{family,bySize:{} as Record<number,number>,eggs:0,amount:0};
  f.bySize[n]=(f.bySize[n]||0)+i.sold;f.eggs+=i.sold*n;f.amount+=i.sold*i.rate;families.set(family,f);
 }
 // Always show the three sizes the farm sells, even before the first sale.
 for(const n of [1,6,30])if(!sizes.has(n))sizes.set(n,{size:n,label:sizeLabel(n),packs:0,eggs:0,amount:0});
 const list=[...sizes.values()].sort((a,b)=>a.size-b.size);
 const eggs=sum(list,s=>s.eggs);
 return {sizes:list.map(s=>({...s,share:eggs?Math.round(s.eggs/eggs*100):0})),families:[...families.values()].sort((a,b)=>b.eggs-a.eggs),
  eggs,packs:sum(list,s=>s.packs),amount:sum(list,s=>s.amount),other,otherQty};
}

/** Sales and collections per day, or per week / month for long periods. */
export function trend(w:Item,r:Item){
 const days=daysBetween(r.from,r.to)+1;
 const step=days<=31?1:days<=120?7:30;
 const buckets:Item[]=[];
 for(let start=r.from;start<=r.to;start=addDays(start,step)){
  const end=addDays(start,step-1)<r.to?addDays(start,step-1):r.to;
  buckets.push({from:start,to:end,sales:0,collected:0});
 }
 const find=(d:string)=>buckets.find(b=>d>=b.from&&d<=b.to);
 for(const i of w.invoices||[]){const b=within(i.date,r)&&find(i.date);if(b)b.sales+=i.amount-(i.credit||0)}
 for(const p of w.payments||[]){const b=!p.reversed&&within(p.date,r)&&find(p.date);if(b)b.collected+=p.amount}
 return {step,buckets};
}

export function topCustomers(w:Item,r:Item,limit=5){
 const name=new Map<string,string>((w.customers||[]).map((c:Item)=>[c.id,c.name]));
 const m=new Map<string,Item>();
 for(const i of (w.invoices||[]).filter((x:Item)=>within(x.date,r))){
  const row=m.get(i.customerId)||{id:i.customerId,name:name.get(i.customerId)||i.customerName||'Customer',orders:0,amount:0};
  row.orders++;row.amount+=i.amount-(i.credit||0);m.set(i.customerId,row);
 }
 return [...m.values()].sort((a,b)=>b.amount-a.amount).slice(0,limit);
}

export function topProducts(w:Item,r:Item,limit=5){
 const m=new Map<string,Item>();
 for(const i of soldLines(w,r)){
  const row=m.get(i.productId)||{id:i.productId,name:i.productName,unit:i.sellingUnit||'',qty:0,amount:0};
  row.qty+=i.sold;row.amount+=i.sold*i.rate;m.set(i.productId,row);
 }
 return [...m.values()].sort((a,b)=>b.amount-a.amount).slice(0,limit);
}

/** Money customers owe now, most overdue first. */
export function dues(w:Item){
 const name=new Map<string,Item>((w.customers||[]).map((c:Item)=>[c.id,c]));
 const open=(w.invoices||[]).filter((i:Item)=>(i.balance||0)>0).map((i:Item)=>({...i,customer:name.get(i.customerId)?.name||i.customerName||'Customer',
  phone:name.get(i.customerId)?.phone||'',late:i.due&&i.due<w.today?daysBetween(i.due,w.today):0}));
 const byCustomer=new Map<string,Item>();
 for(const i of open){
  const row=byCustomer.get(i.customerId)||{id:i.customerId,name:i.customer,phone:i.phone,amount:0,late:0,bills:0};
  row.amount+=i.balance;row.late=Math.max(row.late,i.late);row.bills++;byCustomer.set(i.customerId,row);
 }
 return {total:sum(open,i=>i.balance),overdue:sum(open.filter((i:Item)=>i.late>0),i=>i.balance),
  customers:[...byCustomer.values()].sort((a,b)=>b.late-a.late||b.amount-a.amount)};
}

/** Loose stock on hand, and what is running low. */
export function stockCheck(w:Item){
 const rows=(w.stock||[]).filter((s:Item)=>s.active!==false&&(s.onHand>0||s.reorder!=null));
 const eggs=rows.filter((s:Item)=>s.category==='Eggs');
 return {eggs:sum(eggs,s=>s.available||0),reserved:sum(eggs,s=>s.reserved||0),
  low:rows.filter((s:Item)=>s.reorder!=null&&s.available<s.reorder).sort((a:Item,b:Item)=>a.available/(a.reorder||1)-b.available/(b.reorder||1)),
  items:eggs.sort((a:Item,b:Item)=>b.available-a.available)};
}
