// Figures for the Finance and Team screens, worked out from the workspace records.
// Money is in paise. Voided and reversed entries never count; they stay visible with their reason.
type Item=Record<string,any>;

export const METHODS=['Cash','UPI','Bank'];
export const EXPENSE_CATEGORIES=['Diesel & fuel','Vehicle repair','Salaries & wages','Loading & unloading','Packaging & trays','Rent','Electricity','Phone & internet','Tea & food','Other'];
export const CASH_KINDS:Record<string,{sign:1|-1;label:string}>={'Opening cash':{sign:1,label:'Opening cash'},'Cash added':{sign:1,label:'Cash added to the drawer'},
 'To bank':{sign:-1,label:'Deposited in the bank'},'Owner took':{sign:-1,label:'Taken by the owner'}};
export const PERIODS=['Today','Yesterday','Last 7 days','This month','Last month','This year','All time','Custom'];

const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(f(r)||0),0);
export const addDays=(d:string,n:number)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
export const daysBetween=(a:string,b:string)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/86400000);
export function periodRange(name:string,today:string,custom:Item={}):{from:string;to:string}{
 const month=today.slice(0,8)+'01',y=Number(today.slice(0,4)),m=Number(today.slice(5,7));
 if(name==='Today')return {from:today,to:today};
 if(name==='Yesterday'){const d=addDays(today,-1);return {from:d,to:d}}
 if(name==='Last 7 days')return {from:addDays(today,-6),to:today};
 if(name==='This month')return {from:month,to:today};
 if(name==='Last month'){const end=addDays(month,-1);return {from:end.slice(0,8)+'01',to:end}}
 // The Indian financial year starts on 1 April.
 if(name==='This year')return {from:(m>=4?y:y-1)+'-04-01',to:today};
 if(name==='Custom')return {from:custom.from||today,to:custom.to||today};
 return {from:'0000-01-01',to:'9999-12-31'};
}
export const within=(d:string,r:{from:string;to:string})=>!!d&&d>=r.from&&d<=r.to;
export const nameOf=(w:Item,id?:string)=>id?((w.team||w.users||[]).find((u:Item)=>u.id===id)?.name||'Former team member'):'';
export const methodOf=(m:string)=>METHODS.includes(m)?m:'Other';
/** Expense categories from Masters → Expense Categories, each with its sub-categories. Until the owner saves a list, the defaults. */
export type ExpenseCategory={name:string;subs:string[]};
export function expenseCategories(w:Item):ExpenseCategory[]{
 const saved=w.settings?.expenseCategories;
 return Array.isArray(saved)&&saved.length?saved:EXPENSE_CATEGORIES.filter(c=>c!=='Other').map(name=>({name,subs:[]}));
}
/** Fuel and vehicle costs list the business's vehicles as sub-categories, so each cost is booked under a vehicle number. */
export const isVehicleCost=(name:string)=>/diesel|petrol|fuel|vehicle|tyre|tire|van|truck/i.test(name);
const plateKey=(v:any)=>String(v||'').toUpperCase().replace(/\s+/g,'');
export function vehiclePlates(w:Item):string[]{return (w.drivers||[]).filter((d:Item)=>d.active!==false&&d.vehicle).map((d:Item)=>String(d.vehicle))}
export function subcategoriesOf(w:Item,category:string):string[]{
 const subs=[...(expenseCategories(w).find(c=>c.name===category)?.subs||[])];
 if(isVehicleCost(category))for(const v of vehiclePlates(w))if(!subs.some(x=>plateKey(x)===plateKey(v)))subs.push(v);
 // Salaries are entered per person, so Head Office sees each franchise's salaries by name.
 if(/salar|wage/i.test(category))for(const u of (w.team||[]) as Item[])if(u.active!==false&&u.name&&!subs.some(x=>x.toLowerCase()===String(u.name).toLowerCase()))subs.push(String(u.name));
 return subs;
}
/** India time of a stored timestamp, e.g. "4:05 pm". */
export const clock=(at?:string)=>at?new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(at)):'';

const live=(o:Item)=>o&&!['Draft','Cancelled'].includes(o.status);

/** Customer payments with who took them and which bills they paid. */
export function paymentRows(w:Item){
 const customers=new Map<string,Item>((w.customers||[]).map((c:Item)=>[c.id,c]));
 const invoices=new Map<string,Item>((w.invoices||[]).map((i:Item)=>[i.id,i]));
 const orders=new Map<string,Item>((w.orders||[]).map((o:Item)=>[o.id,o]));
 return (w.payments||[]).map((p:Item)=>{
  const applied=(w.allocations||[]).filter((a:Item)=>a.paymentId===p.id).map((a:Item)=>({...a,number:invoices.get(a.invoiceId)?.number||'Bill'}));
  const c:Item=customers.get(p.customerId)||{};
  // Payments saved before the app recorded who took them: credit the person who made the bill they paid.
  const takenBy=p.actorId||applied.map((a:Item)=>orders.get(invoices.get(a.invoiceId)?.orderId)?.actorId).find(Boolean)||'';
  return {...p,actorId:takenBy,customer:c.name||'Customer',code:c.code||'',phone:c.phone||'',method:p.method||'Cash',by:nameOf(w,takenBy),applied,
   advance:p.reversed?0:p.amount-sum(applied,a=>a.amount),status:p.reversed?'Reversed':'Posted'};
 }).sort((a:Item,b:Item)=>b.date.localeCompare(a.date)||String(b.createdAt).localeCompare(String(a.createdAt)));
}
/** Money spent on running the business. Stock wastage is a stock loss, not money paid, so it stays in Inventory. */
export function expenseRows(w:Item){
 return (w.expenses||[]).filter((e:Item)=>!e.stockDocId).map((e:Item)=>({...e,method:e.method||'Cash',by:nameOf(w,e.actorId),status:e.status==='Void'?'Void':'Posted'}))
  .sort((a:Item,b:Item)=>b.date.localeCompare(a.date)||String(b.createdAt).localeCompare(String(a.createdAt)));
}
export const supplierPayments=(w:Item)=>(w.supplier_payments||[]).filter((p:Item)=>p.kind!=='Debit note'&&!p.reversed);
/** Every finalized bill with the person who made it. */
export function billRows(w:Item){
 const orders=new Map<string,Item>((w.orders||[]).map((o:Item)=>[o.id,o]));
 return (w.invoices||[]).map((i:Item)=>{const o:Item=orders.get(i.orderId)||{};return {...i,order:o,orderNumber:o.number||'',actorId:o.actorId,by:nameOf(w,o.actorId),
  net:i.amount-(i.credit||0),paidNow:Math.min(o.paidNow||0,i.amount),payMethod:o.payMethod||'',live:live(o)}})
  .filter((i:Item)=>i.live).sort((a:Item,b:Item)=>b.date.localeCompare(a.date)||String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Day by day: what was billed, what came in by each method, what went out. Newest day first. */
export function dayBook(w:Item,r:{from:string;to:string}){
 const days=new Map<string,Item>();
 const day=(d:string)=>{if(!days.has(d))days.set(d,{date:d,bills:0,sales:0,Cash:0,UPI:0,Bank:0,Other:0,received:0,expenses:0,suppliers:0});return days.get(d)!};
 for(const b of billRows(w))if(within(b.date,r)){const x=day(b.date);x.bills++;x.sales+=b.net}
 for(const p of paymentRows(w))if(!p.reversed&&within(p.date,r)){const x=day(p.date);x[methodOf(p.method)]+=p.amount;x.received+=p.amount}
 for(const e of expenseRows(w))if(e.status!=='Void'&&within(e.date,r))day(e.date).expenses+=e.amount;
 for(const p of supplierPayments(w))if(within(p.date,r))day(p.date).suppliers+=p.amount;
 return [...days.values()].map((x:Item):Item=>({...x,id:x.date,out:x.expenses+x.suppliers,net:x.received-x.expenses-x.suppliers})).sort((a,b)=>b.date.localeCompare(a.date));
}
export function totals(rows:Item[]){
 const keys=['bills','sales','Cash','UPI','Bank','Other','received','expenses','suppliers','out','net'];
 return Object.fromEntries(keys.map(k=>[k,sum(rows,r=>r[k])]));
}

/** The cash drawer, day by day: cash taken in, cash paid out, what should be there, and what was counted. */
export function cashBook(w:Item){
 const lines:Item[]=[];
 for(const p of paymentRows(w))if(!p.reversed&&p.method==='Cash')lines.push({id:'p'+p.id,date:p.date,at:p.createdAt,amount:p.amount,what:'Payment from '+p.customer,by:p.by,kind:'in'});
 for(const e of expenseRows(w))if(e.status!=='Void'&&e.method==='Cash')lines.push({id:'e'+e.id,date:e.date,at:e.createdAt,amount:-e.amount,what:e.category+(e.payee?' · '+e.payee:''),by:e.by,kind:'out'});
 const suppliers=new Map<string,string>((w.suppliers||[]).map((s:Item)=>[s.id,s.name]));
 for(const p of supplierPayments(w))if(p.method==='Cash')lines.push({id:'s'+p.id,date:p.date,at:p.createdAt,amount:-p.amount,what:'Paid '+(suppliers.get(p.supplierId)||'supplier'),by:p.createdBy||'',kind:'out'});
 const counts:Item[]=[];
 for(const c of w.cash_book||[]){
  if(c.status==='Void')continue;
  if(c.kind==='Count'){counts.push({...c,by:nameOf(w,c.actorId)});continue}
  const k=CASH_KINDS[c.kind];if(!k)continue;
  lines.push({id:'c'+c.id,entryId:c.id,date:c.date,at:c.createdAt,amount:k.sign*c.amount,what:k.label+(c.note?' · '+c.note:''),by:nameOf(w,c.actorId),kind:k.sign>0?'in':'out',entry:c});
 }
 // The book starts on the day opening cash was first entered; older cash sales are not in today's drawer.
 const startsOn=(w.cash_book||[]).filter((c:Item)=>c.status!=='Void'&&c.kind==='Opening cash').map((c:Item)=>String(c.date)).sort()[0]||'';
 if(startsOn){for(let i=lines.length-1;i>=0;i--)if(lines[i].date<startsOn)lines.splice(i,1);for(let i=counts.length-1;i>=0;i--)if(counts[i].date<startsOn)counts.splice(i,1)}
 lines.sort((a,b)=>a.date.localeCompare(b.date)||String(a.at).localeCompare(String(b.at)));
 const dates=[...new Set([...lines.map(l=>l.date),...counts.map(c=>c.date)])].sort();
 // Opening cash is the day's opening balance, not cash coming in. A count is what is really in the drawer:
 // the next day opens from the counted amount, so each day's difference stands on its own.
 let balance=0;
 const days=dates.map(date=>{
  const today=lines.filter(l=>l.date===date),moves=today.filter(l=>l.entry?.kind!=='Opening cash');
  const opening=balance+sum(today.filter(l=>l.entry?.kind==='Opening cash'),l=>l.amount);
  const cashIn=sum(moves.filter(l=>l.amount>0),l=>l.amount),cashOut=sum(moves.filter(l=>l.amount<0),l=>-l.amount);
  const expected=opening+cashIn-cashOut;
  const count=counts.filter(c=>c.date===date).sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt))).at(-1);
  balance=count?count.amount+sum(moves.filter(l=>String(l.at)>String(count.createdAt)),l=>l.amount):expected;
  return {id:date,date,opening,cashIn,cashOut,expected,closing:balance,counted:count?count.amount:null,difference:count?balance-expected:null,count,lines:today};
 });
 return {days:days.reverse(),balance,lines,counts,startsOn};
}

/** Customers who owe money, oldest unpaid bill first in each. */
export const AGES=['0–7 days','8–30 days','31–60 days','Over 60 days'];
export const ageOf=(days:number)=>days<=7?AGES[0]:days<=30?AGES[1]:days<=60?AGES[2]:AGES[3];
export function receivableRows(w:Item){
 const pays=paymentRows(w).filter((p:Item)=>!p.reversed);
 return (w.customers||[]).map((c:Item)=>{
  const bills=(w.invoices||[]).filter((i:Item)=>i.customerId===c.id&&i.balance>0).sort((a:Item,b:Item)=>a.date.localeCompare(b.date))
   .map((i:Item)=>({...i,days:daysBetween(i.date,w.today),late:!!i.due&&i.due<w.today}));
  if(!bills.length)return null;
  const last=pays.find((p:Item)=>p.customerId===c.id);
  const oldest=bills[0].days;
  return {...c,id:c.id,bills,due:sum(bills,b=>b.balance),overdue:sum(bills.filter((b:Item)=>b.late),b=>b.balance),oldest,age:ageOf(oldest),
   oldestDate:bills[0].date,lastPaid:last?.date||'',lastAmount:last?.amount||0};
 }).filter(Boolean) as Item[];
}

/** Who billed how much: one row per team member for the dates chosen. */
export function teamBilling(w:Item,r:{from:string;to:string}){
 const people=new Map<string,Item>();
 const row=(id:string)=>{const key=id||'unknown';if(!people.has(key))people.set(key,{id:key,name:id?nameOf(w,id):'Not recorded',role:(w.team||w.users||[]).find((u:Item)=>u.id===id)?.role||'',
  bills:0,billed:0,paidNow:0,credit:0,Cash:0,UPI:0,Bank:0,Other:0,collected:0,last:'',list:[]});return people.get(key)!};
 for(const b of billRows(w))if(within(b.date,r)){
  const x=row(b.actorId);x.bills++;x.billed+=b.net;x.paidNow+=b.paidNow;x.credit+=Math.max(0,b.net-b.paidNow);x.list.push(b);
  if(String(b.createdAt)>x.last)x.last=String(b.createdAt);
 }
 for(const p of paymentRows(w))if(!p.reversed&&within(p.date,r)&&p.actorId){const x=row(p.actorId);x[methodOf(p.method)]+=p.amount;x.collected+=p.amount}
 return [...people.values()].sort((a,b)=>b.billed-a.billed||b.collected-a.collected);
}
/** One person's billing, day by day. */
export function memberDays(w:Item,id:string,r:{from:string;to:string}){
 const days=new Map<string,Item>();
 for(const b of billRows(w))if(b.actorId===id&&within(b.date,r)){const x=days.get(b.date)||{id:b.date,date:b.date,bills:0,billed:0,credit:0,collected:0};x.bills++;x.billed+=b.net;x.credit+=Math.max(0,b.net-b.paidNow);days.set(b.date,x)}
 for(const p of paymentRows(w))if(!p.reversed&&p.actorId===id&&within(p.date,r)){const x=days.get(p.date)||{id:p.date,date:p.date,bills:0,billed:0,credit:0,collected:0};x.collected+=p.amount;days.set(p.date,x)}
 return [...days.values()].sort((a,b)=>b.date.localeCompare(a.date));
}
