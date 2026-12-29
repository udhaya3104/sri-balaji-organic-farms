// Profit & loss by day, for the owner and accounts. Sales are what was billed less credit notes; the cost of goods
// is the stock cost of what left the shelves for those sales (customer returns put it back); stock written off and
// stock-count differences are their own lines; expenses come by category. The page adds up any period from these days.
import type {Row} from './db.ts';
import type {Business} from './service.ts';

export type PnlDay={date:string;sales:number;credit:number;cogs:number;/** bills without a stock cost */uncosted:number;loss:number;count:number;expenses:Record<string,number>};

export function pnlDays(b:Business):PnlDay[]{
 const days=new Map<string,PnlDay>();
 const at=(date:string)=>{let d=days.get(date);if(!d){d={date,sales:0,credit:0,cogs:0,uncosted:0,loss:0,count:0,expenses:{}};days.set(date,d)}return d};
 const orders=new Map<string,Row>(b.all('orders').map(o=>[o.id,o]));
 const moved=new Set<string>(),missing=new Set<string>();
 const movements=b.all('movements');
 for(const m of movements){
  if(!m.date)continue;
  if(m.orderId){
   moved.add(m.orderId);
   if(m.value==null){if(m.qty<0)missing.add(m.orderId);continue}
   at(m.date).cogs-=m.value;
  }else if(m.source==='Wastage'&&m.value!=null)at(m.date).loss-=m.value;
  else if(m.source==='Adjustment'&&m.value!=null)at(m.date).count+=m.value;
 }
 for(const i of b.all('invoices')){
  const o=orders.get(i.orderId);
  if(o&&o.status==='Cancelled')continue;
  const d=at(i.date);d.sales+=i.amount||0;d.credit+=i.credit||0;
  // Bills whose stock left without a recorded cost (opening stock entered without a price, for example) are counted,
  // so the page can say the profit may be overstated.
  if(!moved.has(i.orderId)||missing.has(i.orderId))d.uncosted+=1;
 }
 for(const e of b.all('expenses')){
  if(e.status==='Void'||e.stockDocId)continue;// costs added to a goods receipt are already in the stock cost
  const d=at(e.date),k=String(e.category||'Other');d.expenses[k]=(d.expenses[k]||0)+(e.amount||0);
 }
 return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
