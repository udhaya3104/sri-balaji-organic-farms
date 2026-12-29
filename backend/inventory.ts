import {randomUUID} from 'node:crypto';
import {Store,requireThat,integer,text,today,addDays,type Row} from './db.ts';
import {inventoryUnit,saveVariant} from './catalogue.ts';
import type {Business} from './service.ts';
import {receivable,refreshOrder,debitNote} from './purchasing.ts';
import {defaults,projectLots,receiptTotals,roundQty,total,value,type Item} from '../src/app/stock-model.ts';
import {wholeUnit} from '../src/app/stock-sheet.ts';

export const owner=(a:Row)=>a.role==='Owner';
export const local=(a:Row)=>a.role==='Franchise Admin';
export const canCost=(a:Row)=>['Owner','Accountant','Purchase Manager'].includes(a.role);
export const scope=(a:Row,id:string)=>!local(a)||!!a.warehouseId&&id===a.warehouseId;
export const allowedDoc=(a:Row,d:Item)=>scope(a,d.warehouseId)||d.kind==='Transfer'&&scope(a,d.destination);
export const config=(store:Store)=>({...defaults,...store.get('settings','business').inventory});
export const lots=(s:Store,id?:string,location?:string)=>projectLots(s.all('movements').filter(m=>(!id||id===m.productId)&&(!location||location===m.warehouseId)),s.all('stock_docs'),today());
function authorized(a:Row,id:string){requireThat(scope(a,id),'Location access denied',403)}

export function inventorySnapshot(data:any,s:Store,a:Row){
 const visible=data.permissions.view;
 const finance=canCost(a);
 const canRead=visible.includes('inventory')||visible.includes('reports');
 data.stockRules=config(s);
 data.canCost=finance;
 data.stock_docs=canRead?s.all('stock_docs').filter(d=>allowedDoc(a,d)):[];
 if(canRead){
  data.movements=s.all('movements').filter(m=>scope(a,m.warehouseId));
  data.stockSuppliers=s.all('suppliers').map(({id,name})=>({id,name}));
 }
 if(local(a)){
  data.stock_docs=data.stock_docs.filter(d=>d.warehouseId===a.warehouseId||['In transit','Exceptions','Completed'].includes(d.status));
  const here=(r:Item)=>scope(a,r.warehouseId);
  data.warehouses=data.warehouses.filter((r:Row)=>scope(a,r.id));
  data.products=data.products.filter((p:Row)=>!p.branchId||scope(a,p.branchId));
  data.stock=data.stock.filter((p:Row)=>data.products.some(x=>x.id===p.id)).map(p=>{
   const locations=p.locations.filter(l=>scope(a,l.id)),l=locations[0];
   return {...p,locations,onHand:l?.onHand||0,reserved:l?.reserved||0,available:l?.available||0,staged:null};
  });
  // A split order carries the totals and invoice lines of every location.
  const mixed=new Set(data.order_items.filter(i=>!here(i)).map(i=>i.orderId));
  data.order_items=data.order_items.filter(i=>here(i)&&!mixed.has(i.orderId));
  const orders=new Set(data.order_items.map(i=>i.orderId));
  data.orders=data.orders.filter(o=>orders.has(o.id));
  data.invoices=data.invoices.filter(i=>orders.has(i.orderId));
  data.reservations=data.reservations.filter(r=>data.order_items.some(i=>i.id===r.itemId));
  data.returns=data.returns.filter(r=>orders.has(r.orderId));
  data.customers=data.customers.filter(c=>here(c)||data.orders.some(o=>o.customerId===c.id));
  data.trend=[];data.metrics={orders:data.orders.length,lowStock:0,followups:0,available:total(data.stock,'available'),reserved:total(data.stock,'reserved')};
  data.stockSuppliers=[];
  for(const doc of data.stock_docs)if(doc.kind==='Transfer'&&doc.destination===a.warehouseId)doc.origin=s.get('warehouses',doc.warehouseId).name;
 }
 if(!finance){
  data.stock_docs=data.stock_docs.filter(d=>!['Receipt','Purchase return'].includes(d.kind));
  const strip=(r:any)=>{
   if(Array.isArray(r))return r.map(strip);
   if(!r||typeof r!=='object')return r;
   return Object.fromEntries(Object.entries(r).filter(([k])=>!['cost','purchaseCost','costPaise','stockCost','value','impact','varianceValue','gross','recovery','expectedRecovery','net','chargesPaise','totalPaise','fileId','basePrice','ledger','unitCost','cogs','taxPaise','discountPaise','costValue','lotCost'].includes(k)&&!(k==='source'&&typeof r[k]==='object')&&!(local(a)&&k==='staged')).map(([k,v])=>[k,strip(v)]));
  };
  for(const k of ['products','stock','movements','stock_docs','invoices','order_items','returns','customers'])data[k]=strip(data[k]);
  delete data.reportRows;
  delete data.inventoryFinance;
  for(const k of ['gross','profit','payable','expenses'])data.metrics[k]=null;
 }
 return data;
}

export function writeMove(s:Store,a:Row,m:Item){
 const product=s.get('products',m.productId),warehouse=s.get('warehouses',m.warehouseId);
 authorized(a,warehouse.id);
 const previous=total(s.all('movements').filter(x=>x.productId===m.productId&&x.warehouseId===m.warehouseId),'qty');
 const closing=roundQty(previous+m.qty);
 requireThat(closing>=0,'Insufficient physical stock');
 const id=randomUUID();
 return s.add('movements',{id,number:'MV-'+id.slice(0,8).toUpperCase(),productName:product.name,sku:product.sku,unit:product.baseUnit,
  category:product.category,location:warehouse.name,actor:a.name,actorId:a.id,date:today(),status:'Posted',
  source:'Orders',division:'Unallocated',...m,previous,closing,
  value:m.costPaise==null?null:value(m.qty,m.costPaise)});
}
export function numberInput(n:any,label:string,zero=false){
 const v=Number(n);
 requireThat(n!=null&&String(n).trim()!==''&&Number.isFinite(v)&&roundQty(v)===v&&v<=1e9&&(zero?v>=0:v>0),'Check '+label+' (up to 3 decimal places)');
 return v;
}
export function validateUnit(p:Row,n:number){
 if(wholeUnit(p.baseUnit))requireThat(Number.isInteger(n),'Enter whole '+p.baseUnit+' quantities');
}
// Draft fields are stored as typed but never as objects or unbounded text.
const dates=['date','arrival','dispatchDate','due'];
function draftField(k:string,v:any){
 if(v==null||v==='')return k==='charges'?0:v===''?'':null;
 if(k==='makeBill')return v===true;
 if(k==='charges'||k==='expectedRecovery'){const n=Number(v);requireThat(Number.isFinite(n)&&n>=0&&n<=1e9,'Check '+k);return n}
 requireThat(['string','number'].includes(typeof v),'Check '+k);
 const s=String(v).trim().slice(0,k==='notes'?500:200);
 if(dates.includes(k))requireThat(/^\d{4}-\d\d-\d\d$/.test(s),'Choose a valid date');
 return s;
}
export function dateField(v:string){
 requireThat(typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Choose a valid date');
 return v;
}
export function rules(s:Store,p:any){
 const next={};
 for(const [k,original] of Object.entries(defaults)){
  const list=p[k]??original;
  requireThat(Array.isArray(list)&&list.length<=50,'Check '+k);
  next[k]=[...new Set(list.map(v=>text(v,k,90)))];
  requireThat(next[k].length||k==='fields','Enter at least one '+k);
 }
 return s.update('settings','business',{inventory:next});
}
const prefixes={Opening:'OP',Receipt:'GRN',Transfer:'TR',Adjustment:'ADJ',Wastage:'WS','Purchase return':'PR'};
function moneyInput(n:any){
 requireThat(n!=null&&n!==''&&Number(n)<=100000000,'Enter a valid unit cost or amount');
 return integer(n,'Amount in paise');
}
function stamp(d:Item,a:Row,status:string){
 d.status=status;
 d.history=[...(d.history||[]),{status,actor:a.name,actorId:a.id,at:new Date().toISOString()}];
}
function validateHeader(s:Store,a:Row,d:Item){
 authorized(a,d.warehouseId);
 const h=s.get('warehouses',d.warehouseId);
 requireThat(h.active!==false,'Choose an active location');
 requireThat(dateField(d.date)<=today(),'Posting date cannot be in the future');
 requireThat(config(s).divisions.includes(d.division),'Choose a business allocation');
 if(d.kind==='Receipt'||d.kind==='Purchase return'){
  requireThat(canCost(a)&&s.get('suppliers',d.supplierId).active!==false,'Select an active supplier');
  d.invoice=text(d.invoice,'Supplier document reference',100);
 }
 if(d.kind==='Purchase return'){
  // Drafts saved before this choice existed default to a debit note.
  if(!['Debit note','Replacement'].includes(d.resolution))d.resolution='Debit note';
 }
 if(d.kind==='Transfer'){
  const to=s.get('warehouses',d.destination);
  requireThat(to.id!==h.id&&to.active!==false,'Choose two different locations');
  requireThat((to.ownership||'Company')==='Company'&&(h.ownership||'Company')==='Company','Use invoiced supply for independently owned stock');
  requireThat(dateField(d.arrival)>=(d.dispatchDate?dateField(d.dispatchDate):d.date)&&(!d.dispatchDate||d.dispatchDate>=d.date),'Check dispatch and arrival dates');
 }
 if(d.kind==='Opening')text(d.verifiedBy,'Verified by',120);
 if(['Adjustment','Wastage'].includes(d.kind)){
  requireThat(config(s)[d.kind.toLowerCase()].includes(d.reason),'Choose an approved reason');
  if(d.kind==='Adjustment')requireThat(['Increase','Decrease','Physical Count'].includes(d.direction),'Choose a count direction');
 }
}
function validateLines(b:Business,d:Item){
 const s=b.store,seen=new Set<string>();
 requireThat(Array.isArray(d.lines)&&d.lines.length>0&&d.lines.length<=300,'Select 1–300 products');
 for(const l of d.lines){
  const p=inventoryUnit(s,l.productId,d.warehouseId);
  requireThat(p.baseUnit&&p.baseUnit===l.unit&&!p.review&&!['ARCHIVED','INACTIVE'].includes(p.status),'Verify unit and status in Product Masters for '+p.name);
  Object.assign(l,{name:p.name,sku:p.sku,category:p.category});
  const incoming=['Receipt','Opening'].includes(d.kind);
  const physical=d.kind==='Adjustment'&&d.direction==='Physical Count';
  const q=numberInput(l.qty,p.name,physical||d.kind==='Receipt');
  validateUnit(p,q);l.qty=q;
  if(incoming){
   l.cost=moneyInput(l.cost);l.purchaseCost=l.cost;
   l.batch=text(l.batch,'Batch',90);
   if(p.category==='Eggs'||p.shelfTracking||l.packedOn||l.bestBefore)
    requireThat(dateField(l.packedOn)<=d.date&&dateField(l.bestBefore)>=d.date,'Check packing and expiry dates');
   if(d.kind==='Receipt'){
    l.rejected=numberInput(l.rejected||0,'rejected quantity',true);
    validateUnit(p,l.rejected);
    requireThat(roundQty(q+l.rejected)===numberInput(l.received,'received quantity'),'Accepted + rejected must equal received');
    for(const k of ['tax','discount']){
     requireThat(l[k]!=null&&l[k]!==''&&Number(l[k])>=0&&Number(l[k])<=100,'Confirm tax and discount percentages');
     l[k]=Number(l[k]);
    }
   }
   l.lot=randomUUID();
  }else{
   const lot=lots(s,p.id,d.warehouseId).find(x=>x.lot===l.lot);
   requireThat(lot&&lot.division===d.division,'Select a posted batch in this allocation');
   if(d.kind==='Transfer')inventoryUnit(s,p.id,d.destination);
   if(d.kind==='Purchase return')requireThat(lot.supplierId===d.supplierId,'Batch supplier does not match');
   if(d.kind==='Wastage'||d.kind==='Purchase return')requireThat(lot.qty-lot.held>=q,'Insufficient stock in this batch');
   if(d.kind==='Transfer')requireThat(lot.available>=q,'Insufficient sellable stock');
   if(d.kind==='Adjustment'){
    requireThat(l.system!=null&&Number(l.system)===lot.qty,'Stock has changed. Refresh the physical count.',409);
    l.delta=physical?roundQty(q-lot.qty):d.direction==='Increase'?q:-q;
    requireThat(l.delta!==0&&roundQty(lot.qty+l.delta)>=lot.held,'No variance or insufficient unreserved stock');
   }else l.delta=-q;
   Object.assign(l,{batch:lot.batch,packedOn:lot.packedOn,bestBefore:lot.bestBefore,cost:moneyInput(lot.costPaise),supplierId:lot.supplierId});
  }
  const key=JSON.stringify([p.id,incoming?l.batch.toLowerCase():l.lot]);
  requireThat(!seen.has(key),'Duplicate product and batch');
  seen.add(key);
  if(incoming)l.delta=q;
  l.impact=value(l.delta,l.cost);
  requireThat(Number.isSafeInteger(l.impact),'Stock value is too large');
 }
 d.impact=total(d.lines,'impact');requireThat(Number.isSafeInteger(d.impact),'Invalid stock value');
 if(d.kind==='Receipt'){
  d.charges=moneyInput(d.charges??0);
  const totals=receiptTotals(d.lines,d.charges);
  d.totalPaise=totals.amount;
  d.lines.forEach((l,i)=>{l.cost=l.qty?Math.round((totals.rows[i].base-totals.rows[i].discount)/l.qty):l.cost;l.impact=value(l.qty,l.cost)});d.impact=total(d.lines,'impact');
 }
}
function receivePurchase(b:Business,a:Row,d:Item,l:Item){
 if(!d.purchaseId)return;
 const po=b.get('purchases',d.purchaseId);
 requireThat(po.supplierId===d.supplierId,'Supplier does not match the purchase order');
 requireThat(receivable(po),'Purchase order '+po.number+' is '+po.status.toLowerCase()+', not open for receiving');
 const i=b.get('purchase_items',l.itemId);
 requireThat(i.purchaseId===po.id&&!i.removed&&i.productId===l.productId&&i.warehouseId===d.warehouseId,'Select a matching purchase order line');
 requireThat(roundQty(i.received+i.rejected+i.damaged+l.received)<=i.qty,'Receipt exceeds remaining order');
 b.update('purchase_items',i.id,{received:roundQty(i.received+l.qty),rejected:roundQty(i.rejected+l.rejected)});
 b.add('receipts',{purchaseId:po.id,itemId:i.id,stockDocId:d.id,accepted:l.qty,rejected:l.rejected,damaged:0,batch:l.batch,packedOn:l.packedOn,bestBefore:l.bestBefore,date:d.date});
 refreshOrder(b,po.id,a);
}
function postLine(b:Business,a:Row,d:Item,l:Item,qty:number,type:string,location=d.warehouseId){
 return writeMove(b.store,a,{productId:l.productId,warehouseId:location,lot:l.lot,batch:l.batch,packedOn:l.packedOn,bestBefore:l.bestBefore,
   date:d.kind==='Transfer'?today():d.date,division:d.division,source:d.kind,ref:d.number,docId:d.id,qty,type,costPaise:l.cost,supplierId:l.supplierId||d.supplierId});
}
function post(b:Business,a:Row,d:Item){
 const s=b.store;
 validateHeader(s,a,d);validateLines(b,d);
 if(d.kind==='Receipt'){
  requireThat(!s.all('stock_docs').some(x=>x.kind==='Receipt'&&x.status==='Posted'&&x.supplierId===d.supplierId&&x.invoice.toLowerCase()===d.invoice.toLowerCase()),'Supplier invoice already received');
  if(d.makeBill){
    requireThat(!s.all('bills').some(x=>x.supplierId===d.supplierId&&x.status!=='Void'&&x.reference.toLowerCase()===d.invoice.toLowerCase()),'Invoice already in payables');
    const bill=b.execute(a,'bill',{supplierId:d.supplierId,purchaseId:d.purchaseId||null,date:d.date,reference:d.invoice,amount:d.totalPaise,due:dateField(d.due)});
    b.update('bills',bill.id,{stockDocId:d.id});
    d.billId=bill.id;
  }
 }
 const prior=s.all('movements');
 for(const l of d.lines){
  const old=prior.filter(m=>m.productId===l.productId&&m.warehouseId===d.warehouseId);
  if(d.kind==='Opening'){
   requireThat(!old.some(m=>m.qty!==0),'Opening stock already posted or stock has moved');
   s.update('products',l.productId,{opened:true});
  }else requireThat(!old.some(m=>m.date>d.date&&m.qty),'Later stock activity exists. Use a current entry.');
  if(d.kind==='Receipt')receivePurchase(b,a,d,l);
  if(l.delta){
   const type=({Opening:'Opening balance',Receipt:'Purchase receipt',Wastage:'Wastage',Adjustment:l.delta>0?'Positive Adjustment':'Negative Adjustment'})[d.kind]||d.kind;
   postLine(b,a,d,l,l.delta,type);
   requireThat(b.stock(l.productId,d.warehouseId).available>=0,'Cannot consume reserved stock');
  }
 }
 if(d.kind==='Wastage'){
  requireThat(['Write off','Supplier Replacement','Credit Note','Recovery Pending'].includes(d.resolution),'Choose a resolution');
  b.add('expenses',{category:'Inventory wastage',amount:-d.impact,stockDocId:d.id,date:d.date,notes:d.number+' · '+d.reason});
 }
 if(d.kind==='Purchase return')requireThat(!s.all('stock_docs').some(x=>x.kind===d.kind&&x.invoice.toLowerCase()===d.invoice.toLowerCase()&&x.supplierId===d.supplierId&&x.status==='Posted'&&x.id!==d.id),'Return already posted');
 // Unless the supplier replaces the goods, the return reduces what we owe them.
 if(d.kind==='Purchase return'&&d.resolution!=='Replacement')d.debitNoteId=debitNote(b,a,d)?.id||null;
 d.approvedBy=a.name;d.approvedOn=today();stamp(d,a,'Posted');
}
export function inventoryDoc(b:Business,a:Row,p:any):Row{
 const s=b.store;
 const old=p.id?s.get('stock_docs',p.id):null;
 const kind=old?.kind||p.kind;
 requireThat(Object.hasOwn(prefixes,kind),'Unknown document');
 requireThat(!old||allowedDoc(a,old),'Location access denied',403);
 requireThat(!old||p.version===old.version,'This record changed. Reopen it before continuing.',409);
 if(local(a)&&kind==='Transfer')requireThat(old&&old.destination===a.warehouseId&&p.op==='arrive','Only incoming transfers can be received',403);
 const purchase=['Receipt','Purchase return'].includes(kind);
 if(kind==='Opening')requireThat(owner(a),'Owner approval is required for opening stock',403);
 requireThat(purchase?canCost(a)&&a.role!=='Accountant':['Owner','Warehouse Staff','Franchise Admin'].includes(a.role),'Access denied',403);
 const d:Item=old||{id:randomUUID(),kind,number:prefixes[kind]+'-'+String(s.all('stock_docs').length+1001),requestedBy:a.name,authorId:a.id,status:'Draft'};
 d.version=(d.version||0)+1;
 const op=p.op;
 if(['draft','submit','receive'].includes(op)){
  requireThat(d.status==='Draft'&&(owner(a)||d.authorId===a.id),'Only your own drafts can be edited');
  const fields=['date','warehouseId','verifiedBy','supplierId','purchaseId','invoice','division','reason','direction','destination','arrival','vehicle','driver','phone','dispatchDate','notes','reference','resolution','expectedRecovery','charges','makeBill','due','stage'];
  for(const k of fields)d[k]=draftField(k,p[k]);
  d.custom=Object.fromEntries(config(s).fields.map(k=>[k,String(p.custom?.[k]??'').slice(0,250)]));
  if(p.fileId){
   requireThat(s.db.prepare('SELECT id FROM stock_files WHERE id=? AND owner=?').get(p.fileId,a.id)||p.fileId===d.fileId,'Unknown attachment');
   d.fileId=p.fileId;
  }
  if(d.warehouseId||local(a))authorized(a,d.warehouseId);
  requireThat(!Array.isArray(p.lines)||p.lines.length<=300,'Select 1–300 products');
  d.lines=(Array.isArray(p.lines)?p.lines:[]).map(l=>Object.fromEntries(['productId','qty','cost','received','rejected','discount','tax','itemId','unit','batch','packedOn','bestBefore','lot','system'].map(k=>[k,l?.[k]!=null&&typeof l[k]==='object'?null:l?.[k]])));
  if(op==='submit'){
   requireThat(kind!=='Receipt','Confirm the receipt');
   validateHeader(s,a,d);validateLines(b,d);
   stamp(d,a,'Pending approval');
  }else if(op==='receive'){
   requireThat(kind==='Receipt','Only purchases can be received');
   post(b,a,d);
  }else stamp(d,a,'Draft');
 }else if(op==='approve'){
  requireThat(owner(a)&&d.status==='Pending approval','Owner approval required',403);
  if(kind==='Transfer')approveTransfer(b,a,d);
  else post(b,a,d);
 }else if(op==='cancel'){
  requireThat((owner(a)||d.authorId===a.id&&d.status==='Draft')&&['Draft','Pending approval','Approved'].includes(d.status),'Cannot cancel this document');
  d.cancelledOn=today();stamp(d,a,'Cancelled');
 }else advance(b,a,d,p);
 const saved=old?b.update('stock_docs',old.id,d):b.add('stock_docs',d);
 return saved;
}
function approveTransfer(b:Business,a:Row,d:Item){
 validateHeader(b.store,a,d);
 validateLines(b,d);
 for(const id of new Set<string>(d.lines.map(l=>l.productId))){
  requireThat(b.stock(id,d.warehouseId).available>=total(d.lines.filter(l=>l.productId===id),'qty'),'Transfer would consume reserved stock');
 }
 d.approvedBy=a.name;d.approvedOn=today();stamp(d,a,'Approved');
}
function advance(b:Business,a:Row,d:Item,p:any){
 if(d.kind==='Transfer'&&p.op==='dispatch'&&d.status==='Approved'){
  authorized(a,d.warehouseId);
  for(const l of d.lines){
   const lot=lots(b.store,l.productId,d.warehouseId).find(x=>x.lot===l.lot);
   requireThat(lot&&!lot.expired&&lot.qty>=l.qty,'Batch expired or unavailable');
   postLine(b,a,d,l,-l.qty,'Transfer out');
   Object.assign(l,{arrived:0,rejected:0,remaining:l.qty});
  }
  d.dispatchedOn=today();
  stamp(d,a,'Dispatched');stamp(d,a,'In transit');return;
 }
 if(d.kind==='Transfer'&&p.op==='arrive'&&['In transit','Exceptions'].includes(d.status)){
  authorized(a,d.destination);
  let changed=false;
  d.lines.forEach((l,i)=>{
   const qty=numberInput(p['accept'+i]||0,'received',true),rejected=numberInput(p['reject'+i]||0,'rejected',true);
   const product=inventoryUnit(b.store,l.productId,d.destination);
   validateUnit(product,qty);validateUnit(product,rejected);
   requireThat(roundQty(qty+rejected)<=l.remaining,'Cannot receive more than the quantity in transit');
   if(qty)postLine(b,a,d,{...l,lot:randomUUID()},qty,'Transfer in',d.destination);
   if(rejected){
    requireThat(owner(a),'Only the owner can verify physical returns at the source');
    text(p.discrepancy,'Rejection and return reason');
    postLine(b,a,d,l,rejected,'Transfer returned');
   }
   changed ||= qty+rejected>0;
   l.arrived=roundQty(l.arrived+qty);l.rejected=roundQty(l.rejected+rejected);
   l.remaining=roundQty(l.remaining-qty-rejected);
  });
  requireThat(changed||p.discrepancy,'Enter a received quantity or discrepancy');
  d.discrepancy=String(p.discrepancy||'').slice(0,500);
  if(total(d.lines,'remaining')>0)stamp(d,a,'Exceptions');
  else {stamp(d,a,'Received');stamp(d,a,'Completed')}
  return;
 }
 if(d.kind==='Wastage'&&owner(a)&&d.status==='Posted'&&d.resolution!=='Write off'&&p.op==='recover'){
  const recovered=moneyInput(Math.round(Number(p.confirmed)*100));
  requireThat(recovered>0&&recovered<=-d.impact,'Recovery must be positive and cannot exceed the gross loss');
  d.recovery=recovered;d.recoveryDate=today();
  b.add('expenses',{category:'Inventory recovery',amount:-recovered,stockDocId:d.id,date:today(),notes:d.number});
  stamp(d,a,'Recovered');return;
 }
 requireThat(false,'Action unavailable in this state');
}

export function consume(b:Business,a:Row,i:Row,qty:number,type:string,ref:string,stopId?:string){
 const productId=i.stockId||i.productId,warehouseId=i.warehouseId;
 const moves:Row[]=[];
 const pool=lots(b.store,productId,warehouseId);
 let need=qty*(i.conversion||1);
 for(const lot of pool){
  const used=Math.min(need,lot.available);
  if(used<=0)continue;
  moves.push(writeMove(b.store,a,{productId,warehouseId,lot:lot.lot,batch:lot.batch,packedOn:lot.packedOn,bestBefore:lot.bestBefore,division:lot.division,
   supplierId:lot.supplierId,type,ref,orderId:i.orderId,itemId:i.id,stopId,qty:-used,costPaise:lot.costPaise,reserveDelta:-used,source:type==='POS sale'?'POS':'Orders'}));
  need=roundQty(need-used);
  if(!need)break;
 }
 requireThat(!need,'Insufficient unexpired stock');
 return moves;
}
export function restore(b:Business,a:Row,i:Row,qty:number,type:string,ref:string,stopId?:string,damaged=false){
 let need=qty*(i.conversion||1);
 const rows=b.all('movements').filter(m=>m.itemId===i.id);
 const outgoing=rows.filter(m=>m.qty<0&&(!stopId||stopId===m.stopId)).reverse();
 if(!outgoing.length){
  return b.movement(i.stockId||i.productId,i.warehouseId,damaged?0:need,type,ref,i.stockCost??i.costPaise);
 }
 for(const l of outgoing){
  const used=Math.min(need,roundQty(-l.qty-total(rows.filter(m=>m.returnOf===l.id),'returnQty')));
  if(used<=0)continue;
  writeMove(b.store,a,{productId:l.productId,warehouseId:l.warehouseId,lot:l.lot,batch:l.batch,packedOn:l.packedOn,bestBefore:l.bestBefore,
   division:l.division,supplierId:l.supplierId,type,ref,source:l.source,itemId:i.id,orderId:i.orderId,returnOf:l.id,returnQty:used,
   qty:damaged?0:used,costPaise:l.costPaise,reserveDelta:stopId?used:0});
  need=roundQty(need-used);
  if(!need)break;
 }
 requireThat(!need,'Return exceeds dispatched stock');
}
export function finishSale(b:Business,a:Row,id:string){
 const order=b.get('orders',id);
 requireThat(order.status==='Confirmed','Already fulfilled or unconfirmed sale');
 for(const i of b.all('order_items').filter(i=>i.orderId===id)){
  if(i.untracked){
   requireThat(!b.all('stops').some(x=>x.itemId===i.id),'An existing trip or dispatch is linked');
   b.update('order_items',i.id,{delivered:i.qty});
   continue;
  }
  const r=b.reservation(i.id);
  requireThat(r&&r.remaining===i.qty&&!b.all('stops').some(x=>x.itemId===i.id),'An existing trip or dispatch is linked');
  consume(b,a,i,i.qty,'POS sale',order.number);
  b.update('reservations',r.id,{remaining:0});
  b.update('order_items',i.id,{delivered:i.qty});
 }
 b.deriveOrder(id);
}


/** A purchase order saved with "Add to stock now": every line is received in full, at the order rate, in one receipt.
 *  The receipt is an ordinary Goods Receipt (batch = PO number), so returns and reports work as before. */
export function receiveWholeOrder(b:Business,a:Row,poId:string,opt:{invoice?:string;setup?:boolean}={}){
 const s=b.store;
 const po=b.get('purchases',poId);
 requireThat(po.status==='Ordered','Only a placed order can go to stock');
 const items=s.all('purchase_items').filter(i=>i.purchaseId===po.id&&!i.removed&&i.qty>0);
 const lines=items.map(i=>{
  let p=s.get('products',i.productId);
  if(!p.baseUnit){
   requireThat(!!opt.setup,'Set the unit for '+p.name+' in Product Masters first, or untick “Add to stock now”');
   p=saveVariant(s,{id:p.id,name:p.name,status:p.status||'PENDING',baseUnit:i.unit,sellingUnit:i.unit,pack:1,conversion:1});
  }
  const dated=p.category==='Eggs'||!!p.shelfTracking;
  return {productId:p.id,unit:p.baseUnit,qty:i.qty,received:i.qty,rejected:0,cost:i.rate,tax:i.tax||0,discount:0,itemId:i.id,batch:po.number,
   ...(dated?{packedOn:po.date,bestBefore:addDays(po.date,Number(p.shelfDays)||21)}:{})};
 });
 return inventoryDoc(b,a,{kind:'Receipt',op:'receive',date:po.date,warehouseId:po.warehouseId,division:config(s).divisions[0],supplierId:po.supplierId,
  purchaseId:po.id,invoice:String(opt.invoice||'').trim()||po.reference||po.number,charges:0,makeBill:false,lines,notes:'Added to stock with '+po.number});
}
