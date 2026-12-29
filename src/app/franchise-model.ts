// Figures for Head Office's franchise pages, worked out from what the server sends per franchise
// (backend/franchise.ts → board): day-by-day sales and collections, daily profit & loss, salaries and the team.
import {pnlOf} from './pnl-model.ts';

type Item=Record<string,any>;
export type Range={from:string;to:string};
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
export const isSalary=(category:string)=>/salar|wage/i.test(String(category||''));

/** One franchise over a period: sales, money in, profit and loss, salaries apart from other expenses. */
export function figures(f:Item,r:Range){
 const p=pnlOf(f.pnl||[],r);
 const days=(f.days||[]).filter((d:Item)=>d.date>=r.from&&d.date<=r.to);
 const bills=sum(days,d=>d.bills),collected=sum(days,d=>d.collected);
 const salaries=p.expenses.filter(([k])=>isSalary(k)).reduce((n,[,v])=>n+v,0);
 return {...p,bills,collected,salaries,otherExpenses:p.totalExpenses-salaries,avgBill:bills?Math.round(p.net/bills):0};
}
export type Figures=ReturnType<typeof figures>;

/** Every franchise side by side for a period, best sales first, with a total row's numbers. */
export function compare(board:Item[],r:Range){
 const rows=board.filter(f=>!f.error).map(f=>({id:f.id,name:f.name,area:f.area,status:f.status,dues:f.dues||0,owes:f.owesHeadOffice||0,...figures(f,r)}))
  .sort((a,b)=>b.net-a.net||a.name.localeCompare(b.name));
 const keys=['bills','sales','net','collected','cogs','gross','salaries','otherExpenses','totalExpenses','profit','dues','owes','uncosted'] as const;
 const total=Object.fromEntries(keys.map(k=>[k,sum(rows,x=>x[k])])) as Record<(typeof keys)[number],number>;
 return {rows,total:{...total,margin:total.net?Math.round(total.gross/total.net*1000)/10:null}};
}

/** Salaries by the person they were paid to (the expense's sub-category), largest first. */
export function salaryByPerson(f:Item,r:Range){
 const by=new Map<string,number>();
 for(const s of f.salaries||[])if(s.date>=r.from&&s.date<=r.to){const k=s.person||'Not named';by.set(k,(by.get(k)||0)+(s.amount||0))}
 return [...by].map(([person,amount])=>({person,amount})).sort((a,b)=>b.amount-a.amount);
}

/** The price Head Office charges a franchise for a product, by the rule in Franchise Settings. */
export function transferRate(p:Item|undefined,rule:string){
 if(!p)return 0;
 const cost=Number(p.costPaise)||0,selling=Number(p.pricePaise)||0,franchise=Number(p.franchisePaise)||0;
 if(rule==='cost')return cost||selling;
 if(rule==='selling')return selling;
 return franchise||cost||selling;
}

/** How many of a product Head Office can send from a location: packs that share loose stock count whole packs.
 *  null when the location keeps no stock count for it (stock is then not checked). */
export function sendable(w:Item,productId:string,locationId:string):number|null{
 const p=(w.products||[]).find((x:Item)=>x.id===productId);
 if(!p)return null;
 const stockId=p.stockId&&p.stockId!==p.id?p.stockId:p.id,per=stockId===p.id?1:Number(p.conversion)||1;
 const at=(w.stock||[]).find((x:Item)=>x.id===stockId)?.locations?.find((l:Item)=>l.id===locationId);
 if(!at||!at.tracked)return null;
 return Math.max(0,Math.floor((at.available||0)/per));
}

/** A request is Requested (waiting for Head Office), Sent (billed, sent and in the franchise's stock) or Declined.
 *  Older requests can also be Dispatched or Received (from when the franchise counted stock in) or Cancelled. */
export const REQUEST_STATES=['Requested','Sent','Declined'];
export const isSent=(r:Item)=>['Sent','Dispatched','Received'].includes(r.status);
export const isClosed=(r:Item)=>['Declined','Cancelled'].includes(r.status);
/** Plain names for the steps, as both sides see them. */
export const requestLabel=(s:string)=>({Requested:'Waiting',Sent:'Sent',Dispatched:'Sent',Received:'Sent',Declined:'Declined',Cancelled:'Cancelled'} as Record<string,string>)[s]||s;
export const requestUnits=(r:Item,key='qty')=>sum(r.lines||[],l=>l[key]);
export const requestValue=(r:Item)=>r.dispatch?.amount??null;

/** "Just now", "5 min ago", "3 h ago", or the date. */
export function ago(at:string,now=Date.now()){
 if(!at)return '';
 const s=Math.max(0,Math.round((now-Date.parse(at))/1000));
 if(s<60)return 'Just now';
 if(s<3600)return Math.floor(s/60)+' min ago';
 if(s<86400)return Math.floor(s/3600)+' h ago';
 const d=Math.floor(s/86400);
 return d===1?'Yesterday':d+' days ago';
}

export const ACTIVITY_KINDS:Record<string,string>={sale:'Sales',payment:'Payments',expense:'Expenses',stock:'Stock',delivery:'Deliveries',request:'Stock requests',customer:'Customers',team:'Team',login:'Sign-ins',franchise:'Franchises',other:'Other'};
