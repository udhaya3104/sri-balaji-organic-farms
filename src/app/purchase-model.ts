// Pure purchase calculations shared by the Purchases screens and their tests.
import {roundQty,total,units,type Item} from './stock-model.ts';
import {dateLabel} from './types.ts';

export const OPEN=['Ordered','Partially received'];
export const PO_TABS=['All','Draft','Ordered','Partially received','Received','Closed','Cancelled'];
export const BILL_TABS=['Unpaid','Partially paid','Overdue','Paid','Void','All'];
export const METHODS=['Cash','UPI','Bank','Cheque','Other'];
const sum=(rows:Item[],f:(r:Item)=>number)=>rows.reduce((n,r)=>n+(Number(f(r))||0),0);
const byId=(rows:Item[]=[],id:string)=>rows.find(r=>r.id===id);
export const nameOf=(rows:Item[]=[],id:string)=>byId(rows,id)?.name||'—';
export const left=(i:Item)=>Math.max(0,roundQty(i.qty-(i.received||0)-(i.rejected||0)-(i.damaged||0)-(i.shortClosed||0)));
export const daysBetween=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
export const addDays=(d:string,n:number)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
export const monthStart=(d:string)=>d.slice(0,8)+'01';
export function period(name:string,today:string){
 const y=today.slice(0,4),m=Number(today.slice(5,7));
 if(name==='This month')return {from:monthStart(today),to:today};
 if(name==='Last month'){const end=addDays(monthStart(today),-1);return {from:monthStart(end),to:end}}
 if(name==='Last 90 days')return {from:addDays(today,-89),to:today};
 if(name==='This year')return {from:(m>=4?y:String(Number(y)-1))+'-04-01',to:today};
 return {from:'',to:''};
}
export const inRange=(d:string,f:Item)=>(!f.from||d>=f.from)&&(!f.to||d<=f.to);
const summary=(names:string[])=>names.length?names.slice(0,2).join(', ')+(names.length>2?' +'+(names.length-2):''):'—';

/** Posted supplier receipts (GRN) with the figures the purchase screens show. */
export function receipts(w:Item){
 return (w.stock_docs||[]).filter((d:Item)=>d.kind==='Receipt').map((d:Item)=>{
  const bill=byId(w.bills,d.billId);
  const accepted=(d.lines||[]).map((l:Item)=>({unit:l.unit,qty:l.qty}));
  return {...d,supplier:nameOf(w.suppliers||w.stockSuppliers,d.supplierId),po:byId(w.purchases,d.purchaseId)?.number||'',
   items:summary((d.lines||[]).map((l:Item)=>l.name)),accepted:units(accepted,'qty'),rejected:total(d.lines||[],'rejected'),
   value:d.totalPaise??null,bill:bill&&bill.state!=='Void'?bill:null,billed:bill&&bill.state!=='Void'?bill.state:d.status==='Posted'?'Not billed':'—'};
 });
}

/** Each purchase order with its progress, bills and payments. */
export function orders(w:Item){
 const docs=receipts(w);
 return (w.purchases||[]).map((po:Item)=>{
  const lines=(w.purchase_items||[]).filter((i:Item)=>i.purchaseId===po.id).map((i:Item)=>({...i,name:i.name||nameOf(w.products,i.productId),unit:i.unit||byId(w.products,i.productId)?.baseUnit||'units',left:left(i)}));
  const bills=(w.bills||[]).filter((b:Item)=>b.purchaseId===po.id&&b.state!=='Void');
  const grns=docs.filter((d:Item)=>d.purchaseId===po.id&&d.status==='Posted');
  const ordered=sum(lines,l=>l.qty),received=sum(lines,l=>l.received||0);
  const late=OPEN.includes(po.status)&&po.expectedDate<w.today;
  return {...po,lines,grns,bills,supplier:nameOf(w.suppliers,po.supplierId),location:nameOf(w.warehouses,po.warehouseId||lines[0]?.warehouseId),
   items:summary(lines.map(l=>l.name)),orderedQty:units(lines,'qty'),receivedQty:units(lines.map(l=>({unit:l.unit,qty:l.received||0})),'qty'),
   progress:ordered?Math.round(received/ordered*100):0,pendingValue:sum(lines,l=>Math.round(l.left*l.rate*(1+(l.tax||0)/100))),
   billed:sum(bills,b=>b.amount),paid:sum(bills,b=>b.paid||0),late,amount:po.amount??sum(lines,l=>l.qty*l.rate)};
 });
}

/** One row per purchase: an order with its receipts, or a receipt made without an order. */
export function records(w:Item){
 const po=orders(w).map((o:Item)=>{
  const value=o.grns.length?sum(o.grns,(d:Item)=>d.value||0):o.amount;
  return {id:o.id,kind:'Purchase order',number:o.number,date:o.date,supplierId:o.supplierId,supplier:o.supplier,items:o.items,
   qty:o.receivedQty!=='—'&&o.grns.length?o.receivedQty:o.orderedQty,value,ordered:o.amount,received:sum(o.grns,(d:Item)=>d.value||0),
   billed:o.billed,paid:o.paid,balance:o.billed-o.paid,status:o.status,payment:payState(o.billed,o.paid,o.status==='Cancelled'),source:o,
   products:o.lines.map((l:Item)=>l.productId)};
 });
 const direct=receipts(w).filter((d:Item)=>!d.purchaseId&&d.status==='Posted').map((d:Item)=>{
  const billed=d.bill?.amount||0,paid=d.bill?.paid||0;
  return {id:d.id,kind:'Direct purchase',number:d.number,date:d.date,supplierId:d.supplierId,supplier:d.supplier,items:d.items,qty:d.accepted,
   value:d.value||0,ordered:null,received:d.value||0,billed,paid,balance:billed-paid,status:'Received',payment:payState(billed,paid,false),source:d,
   products:(d.lines||[]).map((l:Item)=>l.productId)};
 });
 return [...po,...direct].sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.number).localeCompare(String(a.number)));
}
function payState(billed:number,paid:number,cancelled:boolean){
 if(cancelled)return '—';
 if(!billed)return 'Not billed';
 return paid>=billed?'Paid':paid?'Partially paid':'Unpaid';
}

/** Purchase returns linked to a receipt through the batches they send back. */
export function returnsFor(w:Item,docs:Item[]){
 const lotsIn=new Set(docs.flatMap(d=>(d.lines||[]).map((l:Item)=>l.lot)).filter(Boolean));
 return (w.stock_docs||[]).filter((d:Item)=>d.kind==='Purchase return'&&d.status!=='Cancelled'&&(d.lines||[]).some((l:Item)=>lotsIn.has(l.lot)));
}

/** Everything that happened to a purchase, oldest first. */
export function timeline(w:Item,record:Item){
 const events:Item[]=[];
 const po=record.kind==='Purchase order'?record.source:null;
 const docs=po?po.grns:[record.source];
 // Received / partly received are shown by the receipts themselves.
 if(po)for(const h of (po.history||[{status:po.status,at:po.createdAt,actor:po.createdBy}]).filter((h:Item)=>!['Received','Partially received'].includes(h.status)))
  events.push({at:String(h.at||'').slice(0,10),ts:h.at,step:h.status==='Draft'?'Order drafted':h.status==='Ordered'?'Order placed':h.status==='Edited'?'Order edited':h.status,
   detail:[po.number,h.note].filter(Boolean).join(' · '),who:h.actor,kind:'order'});
 for(const d of docs)events.push({at:d.date,ts:d.approvedAt||d.updatedAt||d.createdAt,step:'Goods received',detail:d.number+' · invoice '+(d.invoice||'—')+' · '+d.accepted+(d.rejected?' · '+d.rejected+' rejected':''),amount:d.value,who:d.approvedBy||d.requestedBy,kind:'receipt'});
 const billIds=new Set<string>();
 const bills=(w.bills||[]).filter((b:Item)=>(po&&b.purchaseId===po.id)||docs.some((d:Item)=>d.billId===b.id||b.stockDocId===d.id));
 for(const b of bills){
  if(billIds.has(b.id))continue;billIds.add(b.id);
  // A bill made while posting its receipt is saved a moment before the receipt itself.
  const from=docs.find((d:Item)=>d.id===b.stockDocId||d.billId===b.id),fromTs=from&&(from.approvedAt||from.updatedAt||from.createdAt);
  const ts=fromTs&&String(b.createdAt)<=String(fromTs)?fromTs+'~':b.createdAt;
  events.push({at:b.date,ts,step:b.state==='Void'?'Bill voided':'Bill recorded',detail:(b.number?b.number+' · ':'')+'invoice '+b.reference+' · due '+dateLabel(b.due),amount:b.amount,who:b.createdBy,kind:'bill'});
  for(const x of (w.supplier_allocations||[]).filter((x:Item)=>x.billId===b.id&&!x.void)){
   const pay=byId(w.supplier_payments,x.paymentId);
   const back=pay?.kind==='Debit note'?(w.stock_docs||[]).find((d:Item)=>d.id===pay.stockDocId):null;
   if(pay)events.push({at:x.date||pay.date,ts:back?String(back.updatedAt||back.createdAt)+'~':x.createdAt,step:pay.kind==='Debit note'?'Debit note applied':'Payment',detail:(pay.number||'')+' · '+pay.method+(pay.reference?' · '+pay.reference:''),amount:x.amount,who:pay.createdBy,kind:'payment'});
  }
 }
 for(const r of returnsFor(w,docs))events.push({at:r.date,ts:r.updatedAt||r.createdAt,step:'Returned to supplier',detail:r.number+' · '+r.status+(r.resolution?' · '+r.resolution:''),amount:r.impact==null?null:-r.impact,who:r.requestedBy,kind:'return'});
 // Same-day steps keep the order they happened in.
 return events.sort((a,b)=>String(a.at).localeCompare(String(b.at))||String(a.ts||'').localeCompare(String(b.ts||'')));
}

/** A supplier's account: bills raise what we owe, payments and debit notes lower it. */
export function statement(w:Item,supplierId:string,f:Item={}){
 const entries:Item[]=[];
 for(const b of (w.bills||[]).filter((b:Item)=>b.supplierId===supplierId&&b.state!=='Void'))
  entries.push({date:b.date,type:'Bill',ref:(b.number?b.number+' · ':'')+b.reference,debit:0,credit:b.amount,note:'Due '+dateLabel(b.due)});
 for(const p of (w.supplier_payments||[]).filter((p:Item)=>p.supplierId===supplierId)){
  entries.push({date:p.date,type:p.kind==='Debit note'?'Debit note':'Payment',ref:[p.number,p.method,p.reference].filter(Boolean).join(' · '),debit:p.amount,credit:0,note:p.notes||''});
  if(p.reversed)entries.push({date:p.reversedOn||p.date,type:'Payment reversed',ref:p.number||'',debit:0,credit:p.amount,note:p.reverseReason||''});
 }
 entries.sort((a,b)=>a.date.localeCompare(b.date)||(a.type==='Bill'?-1:1));
 let balance=0,opening=0;const rows:Item[]=[];
 for(const e of entries){
  balance+=e.credit-e.debit;
  if(f.from&&e.date<f.from){opening=balance;continue}
  if(f.to&&e.date>f.to)continue;
  rows.push({...e,balance});
 }
 return {opening,rows,closing:rows.length?rows[rows.length-1].balance:opening,billed:sum(rows,r=>r.credit),paid:sum(rows,r=>r.debit)};
}

/** Supplier totals for lists and the payables report. */
export function supplierSummary(w:Item){
 const rec=receipts(w).filter((d:Item)=>d.status==='Posted');
 return (w.suppliers||[]).map((s:Item)=>{
  const bills=(w.bills||[]).filter((b:Item)=>b.supplierId===s.id&&b.state!=='Void');
  const credit=sum((w.supplier_payments||[]).filter((p:Item)=>p.supplierId===s.id),p=>p.unallocated||0);
  const mine=rec.filter((d:Item)=>d.supplierId===s.id);
  const last=[...mine.map((d:Item)=>d.date),...(w.purchases||[]).filter((p:Item)=>p.supplierId===s.id&&p.status!=='Cancelled').map((p:Item)=>p.date)].sort().pop()||'';
  return {...s,purchased:sum(mine,(d:Item)=>d.value||0),payable:sum(bills,b=>b.balance||0),credit,last,
   overdue:sum(bills.filter(b=>b.balance>0&&b.due<w.today),b=>b.balance),orders:(w.purchases||[]).filter((p:Item)=>p.supplierId===s.id).length};
 });
}

export const AGING=['Not due','1–30 days','31–60 days','61–90 days','90+ days'];
export function aging(w:Item){
 return supplierSummary(w).map((s:Item)=>{
  const row:Item={id:s.id,supplier:s.name,phone:s.phone,credit:s.credit,total:0};
  for(const k of AGING)row[k]=0;
  for(const b of (w.bills||[]).filter((b:Item)=>b.supplierId===s.id&&b.balance>0&&b.state!=='Void')){
   const late=daysBetween(b.due,w.today);
   const k=late<=0?AGING[0]:late<=30?AGING[1]:late<=60?AGING[2]:late<=90?AGING[3]:AGING[4];
   row[k]+=b.balance;row.total+=b.balance;
  }
  return row;
 }).filter((r:Item)=>r.total||r.credit);
}

/** Received purchases by supplier, by product, by month and every rate paid. */
export function purchaseReport(w:Item,f:Item){
 const docs=receipts(w).filter((d:Item)=>d.status==='Posted'&&inRange(d.date,f)&&(!f.supplier||d.supplierId===f.supplier));
 const returns=(w.stock_docs||[]).filter((d:Item)=>d.kind==='Purchase return'&&d.status==='Posted'&&inRange(d.date,f)&&(!f.supplier||d.supplierId===f.supplier));
 const lines=docs.flatMap((d:Item)=>(d.lines||[]).map((l:Item)=>({...l,date:d.date,supplierId:d.supplierId,supplier:d.supplier,doc:d.number,
  rate:l.purchaseCost??l.cost,value:Math.round(l.qty*(l.cost||0)*(1+(l.tax||0)/100))})))
  .filter((l:Item)=>!f.product||l.productId===f.product);
 const suppliers=[...new Set<string>(docs.map((d:Item)=>d.supplierId))].map(id=>{
  const mine=docs.filter((d:Item)=>d.supplierId===id),back=returns.filter((d:Item)=>d.supplierId===id);
  const all=mine.flatMap((d:Item)=>d.lines||[]);
  const received=total(all,'received'),rejected=total(all,'rejected');
  return {id,supplier:nameOf(w.suppliers||w.stockSuppliers,id),receipts:mine.length,value:sum(mine,(d:Item)=>d.value||0),
   returned:-sum(back,(d:Item)=>d.impact||0),net:sum(mine,(d:Item)=>d.value||0)+sum(back,(d:Item)=>d.impact||0),
   rejection:received?Math.round(rejected/received*1000)/10:0,last:mine.map((d:Item)=>d.date).sort().pop()};
 }).sort((a,b)=>b.value-a.value);
 const products=[...new Set<string>(lines.map((l:Item)=>l.productId))].map(id=>{
  const mine=lines.filter((l:Item)=>l.productId===id).sort((a:Item,b:Item)=>a.date.localeCompare(b.date));
  const qty=total(mine,'qty'),value=sum(mine,l=>l.value),rates=mine.map((l:Item)=>l.rate);
  return {id,name:mine[0].name||nameOf(w.products,id),unit:mine[0].unit,qty,value,avg:qty?Math.round(sum(mine,l=>l.qty*l.rate)/qty):0,
   min:Math.min(...rates),max:Math.max(...rates),last:rates[rates.length-1],lastDate:mine[mine.length-1].date,suppliers:new Set(mine.map((l:Item)=>l.supplierId)).size};
 }).sort((a,b)=>b.value-a.value);
 const months=[...new Set(docs.map((d:Item)=>d.date.slice(0,7)))].sort().map(m=>{
  const mine=docs.filter((d:Item)=>d.date.startsWith(m));
  return {id:m,month:m,receipts:mine.length,value:sum(mine,(d:Item)=>d.value||0),returned:-sum(returns.filter((d:Item)=>d.date.startsWith(m)),(d:Item)=>d.impact||0)};
 });
 const rates=lines.map((l:Item,i:number)=>({id:l.doc+'-'+i,date:l.date,name:l.name,supplier:l.supplier,doc:l.doc,qty:l.qty,unit:l.unit,rate:l.rate,discount:l.discount||0,tax:l.tax||0}))
  .sort((a:Item,b:Item)=>b.date.localeCompare(a.date));
 return {docs,suppliers,products,months,rates,value:sum(docs,(d:Item)=>d.value||0),returned:-sum(returns,(d:Item)=>d.impact||0)};
}

/** How reliably each supplier delivers: on time, in full, without rejections. */
export function supplierPerformance(w:Item,f:Item){
 const list=orders(w).filter((o:Item)=>o.status!=='Cancelled'&&o.status!=='Draft'&&inRange(o.date,f));
 return (w.suppliers||[]).map((s:Item)=>{
  const mine=list.filter((o:Item)=>o.supplierId===s.id);
  if(!mine.length)return null;
  const delivered=mine.filter((o:Item)=>o.grns.length);
  const onTime=delivered.filter((o:Item)=>o.grns[0].date<=o.expectedDate).length;
  const lines=mine.flatMap((o:Item)=>o.lines);
  const ordered=sum(lines,l=>l.qty),received=sum(lines,l=>l.received||0),rejected=sum(lines,l=>l.rejected||0);
  return {id:s.id,supplier:s.name,orders:mine.length,delivered:delivered.length,onTime:delivered.length?Math.round(onTime/delivered.length*100):null,
   fill:ordered?Math.round(received/ordered*100):0,rejection:received+rejected?Math.round(rejected/(received+rejected)*1000)/10:0,
   lead:delivered.length?Math.round(sum(delivered,(o:Item)=>daysBetween(o.date,o.grns[0].date))/delivered.length*10)/10:null};
 }).filter(Boolean);
}

/** Last rate paid for a product, preferring the chosen supplier. */
export function lastRate(w:Item,productId:string,supplierId:string){
 const fromDocs=receipts(w).filter((d:Item)=>d.status==='Posted').sort((a:Item,b:Item)=>b.date.localeCompare(a.date));
 for(const pass of [true,false])for(const d of fromDocs){
  if(pass&&d.supplierId!==supplierId)continue;
  const l=(d.lines||[]).find((l:Item)=>l.productId===productId);
  if(l)return l.purchaseCost??l.cost;
 }
 const ordered=(w.purchase_items||[]).filter((i:Item)=>i.productId===productId).slice(-1)[0];
 return ordered?.rate??byId(w.products,productId)?.costPaise??0;
}

/** Spread a payment over open bills, oldest due first. */
export function spread(bills:Item[],amount:number){
 let rest=amount;const out:Record<string,number>={};
 for(const b of [...bills].sort((a,b)=>String(a.due).localeCompare(String(b.due)))){
  const take=Math.max(0,Math.min(rest,b.balance));
  if(take)out[b.id]=take;rest-=take;
 }
 return {plan:out,advance:Math.max(0,rest)};
}
