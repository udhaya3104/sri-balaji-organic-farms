// Purchasing: purchase orders, supplier bills, supplier payments and debit notes.
// Goods are received through inventory receipts (stock_docs kind Receipt), which
// move stock and update the purchase order lines they are linked to.
import {requireThat,integer,text,today,addDays,type Row} from './db.ts';
import type {Business} from './service.ts';
import {checkLocation} from './catalogue.ts';
import {numberInput,validateUnit,dateField,owner} from './inventory.ts';
import {roundQty,value} from '../src/app/stock-model.ts';

export const PO_STATUSES=['Draft','Ordered','Partially received','Received','Closed','Cancelled'];
export const receivable=(po:Row)=>['Ordered','Partially received'].includes(po.status);
const METHODS=['Cash','UPI','Bank','Cheque','Other'];
const handled=(i:Row)=>roundQty((i.received||0)+(i.rejected||0)+(i.damaged||0));

/** The next free number for a prefix such as PO or PAY, never reused after a gap. */
export function nextNumber(rows:Row[],prefix:string,start=1001){
 const used=rows.map(r=>Number(String(r.number||'').replace(prefix+'-',''))).filter(Number.isFinite);
 return prefix+'-'+(Math.max(start-1,...used)+1);
}
function stamp(r:any,a:Row,status:string,note=''){
 return [...(r.history||[]),{status,actor:a.name,actorId:a.id,at:new Date().toISOString(),...(note?{note}:{})}];
}
const reason=(v:any)=>text(v,'Reason',300);

function poLines(b:Business,p:any,warehouse:Row){
 requireThat(Array.isArray(p.lines)&&p.lines.length>0&&p.lines.length<=100,'Add 1–100 products');
 const seen=new Set<string>();
 return p.lines.map((l:any)=>{
  const product=b.get('products',String(l?.productId||''));
  requireThat(!product.stockId||product.stockId===product.id,'Order the loose stock product for '+product.name);
  requireThat(!['ARCHIVED','INACTIVE'].includes(product.status),product.name+' is archived');
  checkLocation(product,warehouse);
  requireThat(!seen.has(product.id),product.name+' is listed twice');seen.add(product.id);
  const qty=numberInput(l.qty,'quantity for '+product.name);
  if(product.baseUnit)validateUnit(product,qty);
  const rate=integer(l.rate,'Purchase rate for '+product.name,1);
  const tax=Number(l.tax||0);
  requireThat(Number.isFinite(tax)&&tax>=0&&tax<=40,'Check the tax % for '+product.name);
  const unit=product.baseUnit||text(l.unit||'units','Unit',30);
  const base=value(qty,rate),taxPaise=Math.round(base*tax/100);
  requireThat(Number.isSafeInteger(base+taxPaise),'Order value is too large');
  return {productId:product.id,warehouseId:warehouse.id,name:product.name,unit,qty,rate,tax,base,taxPaise,amount:base+taxPaise};
 });
}

/** Create, edit, place, cancel or short-close a purchase order. */
export function purchaseOrder(b:Business,a:Row,p:any){
 const op=String(p.op||'save');
 const old=p.id?b.get('purchases',p.id):null;
 const items=old?b.all('purchase_items').filter(i=>i.purchaseId===old.id&&!i.removed):[];
 const touched=items.some(i=>handled(i)>0);
 if(old)requireThat(p.version==null||p.version===(old.version||0),'This purchase order changed. Reopen it before continuing.',409);
 if(op==='save'){
  requireThat(!old||['Draft','Ordered'].includes(old.status)&&!touched,'Only an order with nothing received can be edited');
  const supplier=b.get('suppliers',String(p.supplierId||''));
  requireThat(supplier.active!==false,'Select an active supplier');
  const warehouse=b.get('warehouses',String(p.warehouseId||''));
  requireThat(warehouse.active!==false,'Choose an active delivery location');
  const date=dateField(p.date||today());
  requireThat(date<=addDays(today(),1),'Order date cannot be in the future');
  const expectedDate=dateField(p.expectedDate||date);
  requireThat(expectedDate>=date,'Expected delivery cannot be before the order date');
  const lines=poLines(b,p,warehouse);
  const status=old?.status==='Ordered'||p.place===true?'Ordered':'Draft';
  const head={supplierId:supplier.id,warehouseId:warehouse.id,date,expectedDate,status,
   notes:String(p.notes||'').slice(0,1000),terms:String(p.terms||'').slice(0,300),reference:String(p.reference||'').slice(0,100),
   base:lines.reduce((n,l)=>n+l.base,0),tax:lines.reduce((n,l)=>n+l.taxPaise,0),amount:lines.reduce((n,l)=>n+l.amount,0),
   lineCount:lines.length,version:(old?.version||0)+1};
  const po=old?b.update('purchases',old.id,{...head,history:stamp(old,a,old.status===status?'Edited':status)}):
   b.add('purchases',{...head,number:nextNumber(b.all('purchases'),'PO'),createdBy:a.name,history:stamp({},a,status)});
  // Keep line ids stable so receipts that later link to them stay valid.
  lines.forEach((l,i)=>{
   const row={...l,purchaseId:po.id,received:0,rejected:0,damaged:0,removed:false};
   if(items[i])b.update('purchase_items',items[i].id,row);else b.add('purchase_items',row);
  });
  for(const extra of items.slice(lines.length))b.update('purchase_items',extra.id,{qty:0,removed:true});
  return b.get('purchases',po.id);
 }
 requireThat(old,'Choose a purchase order');
 const po=old!;
 const version=(po.version||0)+1;
 if(op==='place'){
  requireThat(po.status==='Draft','Only a draft can be placed');
  requireThat(b.get('suppliers',po.supplierId).active!==false,'This supplier is inactive');
  return b.update('purchases',po.id,{status:'Ordered',version,history:stamp(po,a,'Ordered')});
 }
 if(op==='cancel'){
  requireThat(['Draft','Ordered'].includes(po.status)&&!touched,'Only an order with nothing received can be cancelled. Close it instead.');
  const why=reason(p.reason);
  return b.update('purchases',po.id,{status:'Cancelled',cancelReason:why,cancelledOn:today(),version,history:stamp(po,a,'Cancelled',why)});
 }
 if(op==='close'){
  requireThat(po.status==='Partially received','Only a partly received order can be closed short');
  const why=reason(p.reason);
  for(const i of items)b.update('purchase_items',i.id,{shortClosed:roundQty(i.qty-handled(i))});
  return b.update('purchases',po.id,{status:'Closed',closeReason:why,closedOn:today(),version,history:stamp(po,a,'Closed',why)});
 }
 requireThat(false,'Unknown purchase order action');
}

/** Called by a posted receipt: moves the order to Partially received or Received. */
export function refreshOrder(b:Business,purchaseId:string,a?:Row){
 const po=b.get('purchases',purchaseId);
 const lines=b.all('purchase_items').filter(i=>i.purchaseId===po.id&&!i.removed);
 const done=lines.every(i=>handled(i)>=i.qty);
 const status=done?'Received':'Partially received';
 if(po.status===status)return po;
 return b.update('purchases',po.id,{status,version:(po.version||0)+1,history:a?stamp(po,a,status):po.history});
}

// ── Bills and payments ──────────────────────────────────────────────────────
const live=(x:Row)=>!x.void;
export function billPaid(b:Business,bill:Row){
 return b.all('supplier_allocations').filter(x=>x.billId===bill.id&&live(x)).reduce((n,x)=>n+x.amount,0);
}
export function billBalance(b:Business,bill:Row){return bill.status==='Void'?0:bill.amount-billPaid(b,bill)}
export function unallocated(b:Business,pay:Row){
 if(pay.reversed)return 0;
 return pay.amount-b.all('supplier_allocations').filter(x=>x.paymentId===pay.id&&live(x)).reduce((n,x)=>n+x.amount,0);
}
export function billState(b:Business,bill:Row){
 if(bill.status==='Void')return 'Void';
 const paid=billPaid(b,bill),balance=bill.amount-paid;
 if(balance<=0)return 'Paid';
 if(bill.due<today())return 'Overdue';
 return paid?'Partially paid':'Unpaid';
}
function openBills(b:Business,supplierId:string){
 return b.all('bills').filter(x=>x.supplierId===supplierId&&billBalance(b,x)>0)
  .sort((x,y)=>String(x.due).localeCompare(String(y.due))||String(x.date).localeCompare(String(y.date)));
}
/** Spread an amount over a supplier's bills, oldest due date first. */
function allocate(b:Business,pay:Row,list:{billId:string;amount:number}[]|null){
 let left=unallocated(b,pay);
 const plan=list??openBills(b,pay.supplierId).map(x=>({billId:x.id,amount:billBalance(b,x)}));
 for(const part of plan){
  if(left<=0)break;
  const bill=b.get('bills',part.billId);
  requireThat(bill.supplierId===pay.supplierId,'That bill belongs to another supplier');
  requireThat(bill.status!=='Void','That bill is void');
  const amount=list?integer(part.amount,'Amount for '+bill.reference,0):Math.min(part.amount,left);
  if(!amount)continue;
  requireThat(amount<=billBalance(b,bill),'Amount is more than the balance of bill '+bill.reference);
  requireThat(amount<=left,'Allocated amounts are more than the payment');
  b.add('supplier_allocations',{paymentId:pay.id,billId:bill.id,amount,date:pay.date,kind:pay.kind||'Payment'});
  left-=amount;
 }
 return b.get('supplier_payments',pay.id);
}

export function supplierBill(b:Business,a:Row,p:any){
 const supplier=b.get('suppliers',String(p.supplierId||''));
 let purchaseId=p.purchaseId||null;
 const doc=p.stockDocId?b.get('stock_docs',p.stockDocId):null;
 if(doc){
  requireThat(doc.kind==='Receipt'&&doc.status==='Posted'&&doc.supplierId===supplier.id,'Choose a posted receipt from this supplier');
  requireThat(!doc.billId||b.get('bills',doc.billId).status==='Void','This receipt already has a bill');
  purchaseId=doc.purchaseId||purchaseId;
 }
 if(purchaseId)requireThat(b.get('purchases',purchaseId).supplierId===supplier.id,'Bill supplier does not match purchase');
 const reference=text(p.reference,'Supplier invoice number',100);
 requireThat(!b.all('bills').some(x=>x.supplierId===supplier.id&&x.status!=='Void'&&x.reference.toLowerCase()===reference.toLowerCase()),'This supplier invoice is already recorded');
 const date=dateField(p.date||today());
 requireThat(date<=today(),'Bill date cannot be in the future');
 const due=dateField(p.due||addDays(date,Number(supplier.terms??7)));
 requireThat(due>=date,'Due date cannot be before the bill date');
 const bill=b.add('bills',{supplierId:supplier.id,purchaseId,stockDocId:doc?.id||null,amount:integer(p.amount,'Bill amount',1),reference,date,due,
  status:'Approved',notes:String(p.notes||'').slice(0,500),number:nextNumber(b.all('bills'),'BILL'),createdBy:a.name});
 if(doc)b.update('stock_docs',doc.id,{billId:bill.id});
 // A supplier credit (advance or debit note) settles a new bill automatically.
 for(const pay of b.all('supplier_payments').filter(x=>x.supplierId===supplier.id&&unallocated(b,x)>0)){
  if(billBalance(b,bill)<=0)break;
  allocate(b,pay,[{billId:bill.id,amount:Math.min(unallocated(b,pay),billBalance(b,bill))}]);
 }
 return bill;
}

export function voidBill(b:Business,a:Row,p:any){
 requireThat(owner(a),'Only the owner can void a bill',403);
 const bill=b.get('bills',p.id);
 requireThat(bill.status!=='Void','This bill is already void');
 requireThat(billPaid(b,bill)===0,'Reverse the payments on this bill first');
 const why=reason(p.reason);
 if(bill.stockDocId){const doc=b.get('stock_docs',bill.stockDocId);if(doc.billId===bill.id)b.update('stock_docs',doc.id,{billId:null})}
 return b.update('bills',bill.id,{status:'Void',voidReason:why,voidedBy:a.name,voidedOn:today()});
}

export function paySupplier(b:Business,a:Row,p:any){
 const supplier=b.get('suppliers',String(p.supplierId||''));
 const amount=integer(p.amount,'Amount paid',1);
 const date=dateField(p.date||today());
 requireThat(date<=today(),'Payment date cannot be in the future');
 const method=p.method||'Cash';
 requireThat(METHODS.includes(method),'Choose a payment method');
 const reference=String(p.reference||'').trim().slice(0,100);
 if(reference)requireThat(!b.all('supplier_payments').some(x=>!x.reversed&&x.supplierId===supplier.id&&x.method===method&&x.reference===reference),'A payment with this reference is already recorded');
 const pay=b.add('supplier_payments',{supplierId:supplier.id,amount,date,method,reference,notes:String(p.notes||'').slice(0,500),kind:'Payment',
  number:nextNumber(b.all('supplier_payments').filter(x=>x.kind!=='Debit note'),'PAY'),createdBy:a.name});
 const list=Array.isArray(p.allocations)?p.allocations.filter((x:any)=>x&&Number(x.amount)>0):null;
 return allocate(b,pay,list);
}

export function applyCredit(b:Business,a:Row,p:any){
 const pay=b.get('supplier_payments',p.paymentId);
 requireThat(unallocated(b,pay)>0,'Nothing left to apply from '+(pay.number||'this credit'));
 return allocate(b,pay,p.billId?[{billId:p.billId,amount:p.amount??Math.min(unallocated(b,pay),billBalance(b,b.get('bills',p.billId)))}]:null);
}

export function reverseSupplierPayment(b:Business,a:Row,p:any){
 requireThat(owner(a),'Only the owner can reverse a payment',403);
 const pay=b.get('supplier_payments',p.id);
 requireThat(!pay.reversed,'Already reversed');
 requireThat(pay.kind!=='Debit note','Debit notes follow their purchase return');
 const why=reason(p.reason);
 for(const x of b.all('supplier_allocations').filter(x=>x.paymentId===pay.id&&live(x)))b.update('supplier_allocations',x.id,{void:true});
 return b.update('supplier_payments',pay.id,{reversed:true,reverseReason:why,reversedBy:a.name,reversedOn:today()});
}

/** A posted purchase return reduces what we owe the supplier. */
export function debitNote(b:Business,a:Row,d:any){
 const amount=Math.max(0,-Number(d.impact||0));
 if(!amount)return null;
 const note=b.add('supplier_payments',{supplierId:d.supplierId,amount,date:d.date,method:'Debit note',kind:'Debit note',reference:d.number,
  stockDocId:d.id,notes:String(d.invoice||'').slice(0,100),number:nextNumber(b.all('supplier_payments').filter(x=>x.kind==='Debit note'),'DN'),createdBy:a.name});
 allocate(b,note,null);
 return note;
}

/** Bill and payment figures the screens need, added to the workspace snapshot. */
export function purchasingSnapshot(b:Business,data:any){
 data.bills=(data.bills||[]).map((x:Row)=>{const paid=billPaid(b,x);return {...x,paid,balance:billBalance(b,x),state:billState(b,x)}});
 data.supplier_payments=(data.supplier_payments||[]).map((x:Row)=>({...x,unallocated:unallocated(b,x)}));
 data.purchase_items=(data.purchase_items||[]).filter((i:Row)=>!i.removed);
 return data;
}
