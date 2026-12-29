// Profit & loss for any period, added up from the server's daily figures (backend/pnl.ts). Money is in paise.
import {addDays,daysBetween} from './finance-model.ts';

type Item=Record<string,any>;
export type Pnl={sales:number;credit:number;net:number;cogs:number;gross:number;loss:number;count:number;
 expenses:[string,number][];totalExpenses:number;profit:number;uncosted:number;margin:number|null;profitShare:number|null};

export function pnlOf(days:Item[],r:{from:string;to:string}):Pnl{
 let sales=0,credit=0,cogs=0,loss=0,count=0,uncosted=0;const ex=new Map<string,number>();
 for(const d of days){
  if(d.date<r.from||d.date>r.to)continue;
  sales+=d.sales||0;credit+=d.credit||0;cogs+=d.cogs||0;loss+=d.loss||0;count+=d.count||0;uncosted+=d.uncosted||0;
  for(const [k,v] of Object.entries(d.expenses||{}))ex.set(k,(ex.get(k)||0)+(v as number));
 }
 const net=sales-credit,gross=net-cogs,expenses=[...ex].filter(([,v])=>v).sort((a,b)=>b[1]-a[1]);
 const totalExpenses=expenses.reduce((n,[,v])=>n+v,0);
 // A stock count difference is a gain when positive (more found than recorded) and a loss when negative.
 const profit=gross-loss+count-totalExpenses;
 return {sales,credit,net,cogs,gross,loss,count,expenses,totalExpenses,profit,uncosted,
  margin:net?Math.round(gross/net*1000)/10:null,profitShare:net?Math.round(profit/net*1000)/10:null};
}
/** The same number of days just before, for comparison. None for "All time". */
export function previousRange(r:{from:string;to:string}){
 if(r.from<='0000-01-01')return null;
 const days=daysBetween(r.from,r.to)+1;
 return {from:addDays(r.from,-days),to:addDays(r.from,-1)};
}
/** One row per month inside the period, oldest first. */
export function pnlByMonth(days:Item[],r:{from:string;to:string}){
 const inside=days.filter(d=>d.date>=r.from&&d.date<=r.to);
 const months=[...new Set(inside.map(d=>d.date.slice(0,7)))].sort();
 return months.map(m=>({month:m,...pnlOf(inside,{from:m+'-01',to:m+'-31'})}));
}
