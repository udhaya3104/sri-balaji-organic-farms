import {net,statusOf} from './pos-model.ts';
import type {RecordData,Workspace} from './types';

// Billing lists invoices together with draft orders, which are bills saved
// before stock is confirmed. Filters are plain data so they can be saved per user.
export type BillFilters={q:string;status:string;period:string;from:string;to:string;
  customer:string;product:string;method:string;by:string;min:string;max:string;sort:string};
export const noFilters:BillFilters={q:'',status:'All',period:'all',from:'',to:'',customer:'',product:'',method:'',by:'',min:'',max:'',sort:'newest'};

export const periods:[string,string][]=[['today','Today'],['yesterday','Yesterday'],['7d','Last 7 days'],['month','This month'],
  ['lastmonth','Last month'],['30d','Last 30 days'],['year','This year'],['all','All dates'],['custom','Custom range']];
export const sorts:[string,string][]=[['newest','Newest first'],['oldest','Oldest first'],['high','Amount: high to low'],
  ['low','Amount: low to high'],['balance','Balance due: highest first'],['due','Due date: soonest first']];
export const statuses=['All','Draft','Unpaid','Partial','Paid','Overdue','Credited'];

export type Bill={id:string;kind:'invoice'|'draft';number:string;orderNumber:string;invoice?:RecordData;order?:RecordData;
  customerId:string;customerName:string;customer?:RecordData;date:string;createdAt:string;due:string;
  amount:number;paid:number;balance:number;methods:string[];method:string;status:string;overdue:boolean;
  products:string[];items:RecordData[];byId:string;by:string};

const shift=(day:string,days:number)=>new Date(Date.parse(day)+days*86400000).toISOString().slice(0,10);

export function periodRange(f:Pick<BillFilters,'period'|'from'|'to'>,today:string):[string,string]{
  const month=today.slice(0,7)+'-01';
  switch(f.period){
    case 'today':return [today,today];
    case 'yesterday':return [shift(today,-1),shift(today,-1)];
    case '7d':return [shift(today,-6),today];
    case '30d':return [shift(today,-29),today];
    case 'month':return [month,today];
    case 'lastmonth':return [new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7)-2,1)).toISOString().slice(0,10),shift(month,-1)];
    case 'year':return [today.slice(0,4)+'-01-01',today];
    case 'custom':return [f.from||'0000-01-01',f.to||'9999-12-31'];
    default:return ['0000-01-01','9999-12-31'];
  }
}

export function bills(w:Workspace,today:string):Bill[]{
  const customers=new Map<string,RecordData>(w.customers.map((c:RecordData)=>[c.id,c]));
  const products=new Map<string,RecordData>((w.products||[]).map((p:RecordData)=>[p.id,p]));
  const payments=new Map<string,RecordData>((w.payments||[]).map((p:RecordData)=>[p.id,p]));
  const orders=new Map<string,RecordData>((w.orders||[]).map((o:RecordData)=>[o.id,o]));
  // Who saved the bill (the login used at the POS).
  const team=new Map<string,string>((w.team||w.users||[]).map((u:RecordData)=>[u.id,u.name]));
  const by=(o?:RecordData)=>o?.actorId?team.get(o.actorId)||'Former team member':'';
  const paidBy=new Map<string,Set<string>>();
  for(const a of w.allocations||[]){
    const pay=payments.get(a.paymentId);
    if(!pay||pay.reversed)continue;
    if(!paidBy.has(a.invoiceId))paidBy.set(a.invoiceId,new Set());
    paidBy.get(a.invoiceId)!.add(pay.method||'Cash');
  }
  const itemsOf=new Map<string,RecordData[]>();
  for(const i of w.order_items||[])itemsOf.set(i.orderId,[...(itemsOf.get(i.orderId)||[]),i]);
  const families=(items:RecordData[])=>[...new Set(items.map(i=>products.get(i.productId)?.family||i.productName).filter(Boolean))] as string[];
  const invoiced=new Set((w.invoices||[]).map((i:RecordData)=>i.orderId));
  const list:Bill[]=(w.invoices||[]).map((i:RecordData)=>{
    const methods=[...(paidBy.get(i.id)||[])],status=statusOf(i),items=i.items||itemsOf.get(i.orderId)||[];
    return {id:i.id,kind:'invoice',number:i.number,orderNumber:orders.get(i.orderId)?.number||'',invoice:i,order:orders.get(i.orderId),
      customerId:i.customerId,customerName:i.customerName||customers.get(i.customerId)?.name||'',customer:customers.get(i.customerId),
      date:i.date,createdAt:i.createdAt||'',due:i.due||'',amount:net(i),paid:i.paid||0,balance:i.balance||0,methods,
      method:methods.join(', ')||(i.paid?'Restricted':'—'),status,overdue:i.balance>0&&!!i.due&&i.due<today,products:families(items),items,
      byId:orders.get(i.orderId)?.actorId||'',by:by(orders.get(i.orderId))};
  });
  for(const o of w.orders||[]){
    if(o.status!=='Draft'||invoiced.has(o.id))continue;
    const items=itemsOf.get(o.id)||[],c=customers.get(o.customerId);
    list.push({id:o.id,kind:'draft',number:'',orderNumber:o.number,order:o,customerId:o.customerId,customerName:c?.name||'',customer:c,
      date:o.date,createdAt:o.createdAt||'',due:'',amount:o.amount,paid:0,balance:0,methods:[],method:'—',status:'Draft',overdue:false,
      products:families(items),items,byId:o.actorId||'',by:by(o)});
  }
  return list;
}

export function matchesStatus(b:Bill,status:string){
  if(status==='All')return true;
  if(status==='Draft')return b.kind==='draft';
  if(status==='Overdue')return b.overdue;
  return b.kind==='invoice'&&b.status===status;
}

const paise=(v:string)=>v.trim()===''||!Number.isFinite(Number(v))?null:Math.round(Number(v)*100);

// Every filter except status, so status tabs can show their counts.
export function filterBills(list:Bill[],f:BillFilters,today:string){
  const [start,end]=periodRange(f,today),q=f.q.trim().toLowerCase(),min=paise(f.min),max=paise(f.max);
  return list.filter(b=>b.date>=start&&b.date<=end
    &&(!q||[b.number,b.orderNumber,b.customerName,b.customer?.phone,b.customer?.code,...b.products].join(' ').toLowerCase().includes(q))
    &&(!f.customer||b.customerId===f.customer)
    &&(!f.product||b.products.includes(f.product))
    &&(!f.method||(f.method==='Not paid'?b.kind==='invoice'&&!b.paid:b.methods.includes(f.method)))
    &&(!f.by||b.byId===f.by)
    &&(min===null||b.amount>=min)&&(max===null||b.amount<=max));
}

export function sortBills(list:Bill[],sort:string){
  const newest=(a:Bill,b:Bill)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt);
  const order:Record<string,(a:Bill,b:Bill)=>number>={
    oldest:(a,b)=>-newest(a,b),high:(a,b)=>b.amount-a.amount||newest(a,b),low:(a,b)=>a.amount-b.amount||newest(a,b),
    balance:(a,b)=>b.balance-a.balance||newest(a,b),due:(a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||newest(a,b)};
  return [...list].sort(order[sort]||newest);
}

export function summary(list:Bill[]){
  const invoices=list.filter(b=>b.kind==='invoice'),drafts=list.filter(b=>b.kind==='draft');
  const sum=(rows:Bill[],k:'amount'|'paid'|'balance')=>rows.reduce((s,b)=>s+b[k],0);
  return {billed:sum(invoices,'amount'),invoices:invoices.length,collected:sum(invoices,'paid'),outstanding:sum(invoices,'balance'),
    overdue:invoices.filter(b=>b.overdue).length,drafts:drafts.length,draftValue:sum(drafts,'amount')};
}

// Restore filters from a saved view or the address bar, ignoring unknown or invalid values.
export function readFilters(source:Record<string,unknown>|null|undefined):BillFilters{
  const f={...noFilters};
  if(!source||typeof source!=='object')return f;
  for(const k of Object.keys(noFilters) as (keyof BillFilters)[])if(typeof source[k]==='string')f[k]=String(source[k]).slice(0,120);
  if(!statuses.includes(f.status))f.status='All';
  if(!periods.some(([v])=>v===f.period))f.period='all';
  if(!sorts.some(([v])=>v===f.sort))f.sort='newest';
  for(const k of ['from','to'] as const)if(f[k]&&!/^\d{4}-\d{2}-\d{2}$/.test(f[k]))f[k]='';
  return f;
}
