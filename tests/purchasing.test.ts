import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import {Store,today,addDays} from '../backend/db.ts';
import {initialize} from '../backend/import-client.ts';
import {Business} from '../backend/service.ts';
import {lots} from '../backend/inventory.ts';

function setup(){
 const s=new Store(':memory:');initialize(s);
 const b=new Business(s),a=s.get('users','owner');
 const cmd=(action:string,p:any,user=a,key=randomUUID())=>b.command(user,action,p,key);
 const warehouseId=cmd('warehouse',{name:'Farm store',area:'Main'}).id;
 const product=(name:string)=>cmd('product',{name,category:'Eggs',baseUnit:'Piece',sellingUnit:'Piece',pack:1,conversion:1,pricePaise:700,status:'ACTIVE'}).id;
 const white=product('White'),brown=product('Brown');
 const supplierId=cmd('supplier',{name:'Green Farm',phone:'9000000001',person:'Ravi',area:'Hosur',terms:10}).id;
 const order=(extra:any={})=>({supplierId,warehouseId,date:today(),expectedDate:addDays(today(),2),lines:[{productId:white,qty:300,rate:550},{productId:brown,qty:120,rate:650,tax:5}],...extra});
 const line=(itemId:string,productId:string,qty:number,rejected=0)=>({productId,itemId,unit:'Piece',qty,received:qty+rejected,rejected,tax:0,discount:0,cost:550,batch:'B-'+qty+'-'+productId.slice(0,4),packedOn:today(),bestBefore:addDays(today(),20)});
 const receive=(po:any,lines:any[],invoice='INV-'+randomUUID().slice(0,6),extra:any={})=>cmd('inventoryDoc',{kind:'Receipt',op:'receive',date:today(),warehouseId,division:'Unallocated',supplierId,purchaseId:po.id,invoice,lines,...extra});
 const items=(po:any)=>s.all('purchase_items').filter(i=>i.purchaseId===po.id&&!i.removed);
 const staff=(role:string)=>s.add('users',{name:role,role,active:true});
 return {s,b,a,cmd,warehouseId,white,brown,supplierId,order,line,receive,items,staff};
}

test('Purchase order: draft, edit, place, partial receipt, short close',()=>{
 const {s,cmd,order,items,receive,line,white,brown}=setup();
 const draft=cmd('purchaseOrder',{op:'save',...order()});
 assert.equal(draft.status,'Draft');
 assert.equal(draft.number,'PO-1001');
 assert.equal(draft.amount,300*550+120*650+Math.round(120*650*.05));
 assert.throws(()=>receive(draft,[line(items(draft)[0].id,white,10)]),/not open for receiving/);

 // Editing keeps line ids stable and drops removed lines.
 const first=items(draft)[0].id;
 const edited=cmd('purchaseOrder',{op:'save',id:draft.id,version:draft.version,...order({lines:[{productId:white,qty:360,rate:540}]})});
 assert.equal(items(edited).length,1);
 assert.equal(items(edited)[0].id,first);
 assert.equal(edited.amount,360*540);
 assert.throws(()=>cmd('purchaseOrder',{op:'save',id:draft.id,version:draft.version,...order()}),/changed/);

 const placed=cmd('purchaseOrder',{op:'place',id:edited.id,version:edited.version});
 assert.equal(placed.status,'Ordered');
 receive(placed,[line(first,white,200,10)]);
 const partial=s.get('purchases',placed.id);
 assert.equal(partial.status,'Partially received');
 assert.equal(items(partial)[0].received,200);
 assert.equal(items(partial)[0].rejected,10);
 assert.throws(()=>cmd('purchaseOrder',{op:'save',id:partial.id,...order()}),/nothing received/);
 assert.throws(()=>cmd('purchaseOrder',{op:'cancel',id:partial.id,reason:'x'}),/Close it instead/);
 assert.throws(()=>cmd('purchaseOrder',{op:'close',id:partial.id}),/Reason/);

 const closed=cmd('purchaseOrder',{op:'close',id:partial.id,reason:'Supplier short of stock'});
 assert.equal(closed.status,'Closed');
 assert.equal(items(closed)[0].shortClosed,150);
 assert.throws(()=>receive(closed,[line(first,white,10)]),/closed, not open/);
 assert.deepEqual(closed.history.map((h:any)=>h.status),['Draft','Edited','Ordered','Partially received','Closed']);
 assert.equal(brown.length>0,true);
});

test('Purchase order: cancel, receive in full, numbering and validation',()=>{
 const {s,cmd,order,items,receive,line,white,brown}=setup();
 const po=cmd('purchaseOrder',{op:'save',place:true,...order()});
 assert.equal(po.status,'Ordered');
 const cancelled=cmd('purchaseOrder',{op:'cancel',id:po.id,reason:'Ordered twice'});
 assert.equal(cancelled.status,'Cancelled');
 assert.throws(()=>cmd('purchaseOrder',{op:'place',id:po.id}),/Only a draft/);

 const next=cmd('purchaseOrder',{op:'save',place:true,...order()});
 assert.equal(next.number,'PO-1002');
 const [w,b]=items(next);
 receive(next,[line(w.id,white,300),line(b.id,brown,118,2)]);
 assert.equal(s.get('purchases',next.id).status,'Received');

 assert.throws(()=>cmd('purchaseOrder',{op:'save',...order({lines:[]})}),/1–100/);
 assert.throws(()=>cmd('purchaseOrder',{op:'save',...order({lines:[{productId:white,qty:1,rate:1},{productId:white,qty:2,rate:1}]})}),/twice/);
 assert.throws(()=>cmd('purchaseOrder',{op:'save',...order({lines:[{productId:white,qty:1.5,rate:100}]})}),/whole/);
 assert.throws(()=>cmd('purchaseOrder',{op:'save',...order({lines:[{productId:white,qty:10,rate:0}]})}),/rate/);
 assert.throws(()=>cmd('purchaseOrder',{op:'save',...order({expectedDate:addDays(today(),-3)})}),/before the order date/);
});

test('Bills from receipts, payments across bills, advances and reversal',()=>{
 const {s,b,cmd,order,items,receive,line,white,supplierId}=setup();
 const po=cmd('purchaseOrder',{op:'save',place:true,...order({lines:[{productId:white,qty:500,rate:550}]})});
 const [i]=items(po);
 const grn1=receive(po,[line(i.id,white,200)],'INV-1');
 const grn2=receive(po,[line(i.id,white,300)],'INV-2');

 const bill1=cmd('bill',{supplierId,stockDocId:grn1.id,reference:'INV-1',amount:grn1.totalPaise,date:addDays(today(),-5)});
 assert.equal(bill1.due,addDays(addDays(today(),-5),10),'due date follows the supplier terms');
 assert.equal(bill1.purchaseId,po.id);
 assert.equal(s.get('stock_docs',grn1.id).billId,bill1.id);
 assert.throws(()=>cmd('bill',{supplierId,stockDocId:grn1.id,reference:'INV-1b',amount:100}),/already has a bill/);
 assert.throws(()=>cmd('bill',{supplierId,reference:'inv-1',amount:100}),/already recorded/);
 const bill2=cmd('bill',{supplierId,stockDocId:grn2.id,reference:'INV-2',amount:grn2.totalPaise});

 // ₹2,000 + ₹500 advance: the oldest bill is settled first.
 const pay=cmd('paySupplier',{supplierId,amount:bill1.amount+50000,method:'UPI',reference:'UTR-1'});
 assert.equal(pay.number,'PAY-1001');
 assert.equal(b.supplierBalance(s.get('bills',bill1.id)),0);
 assert.equal(b.supplierBalance(s.get('bills',bill2.id)),bill2.amount-50000);
 assert.throws(()=>cmd('paySupplier',{supplierId,amount:100,method:'UPI',reference:'UTR-1'}),/already recorded/);

 // An advance stays as credit with the supplier and settles the next bill.
 const advance=cmd('paySupplier',{supplierId,amount:30000,method:'Cash',allocations:[]});
 const credit=()=>b.snapshot(s.get('users','owner')).supplier_payments.find((x:any)=>x.id===advance.id).unallocated;
 assert.equal(credit(),30000);
 const bill4=cmd('bill',{supplierId,reference:'INV-3',amount:30000});
 assert.equal(credit(),0);
 const snap=b.snapshot(s.get('users','owner'));
 assert.equal(snap.bills.find((x:any)=>x.id===bill4.id).state,'Paid');
 assert.equal(snap.bills.find((x:any)=>x.id===bill1.id).state,'Paid');
 assert.equal(snap.bills.find((x:any)=>x.id===bill2.id).state,'Partially paid');

 // Paying a chosen bill, then reversing the payment.
 const chosen=cmd('paySupplier',{supplierId,amount:10000,method:'Bank',allocations:[{billId:bill2.id,amount:10000}]});
 const before=b.supplierBalance(s.get('bills',bill2.id));
 assert.throws(()=>cmd('paySupplier',{supplierId,amount:100,method:'Bank',allocations:[{billId:bill2.id,amount:500}]}),/more than the payment/);
 cmd('reverseSupplierPayment',{id:chosen.id,reason:'Entered twice'});
 assert.equal(b.supplierBalance(s.get('bills',bill2.id)),before+10000);
 assert.throws(()=>cmd('reverseSupplierPayment',{id:chosen.id,reason:'again'}),/Already reversed/);

 // A void bill frees its receipt for a corrected bill.
 assert.throws(()=>cmd('voidBill',{id:bill2.id,reason:'Wrong amount'}),/Reverse the payments/);
 const bill3=cmd('bill',{supplierId,reference:'MISC-9',amount:12345});
 cmd('voidBill',{id:bill3.id,reason:'Not our invoice'});
 assert.equal(b.supplierBalance(s.get('bills',bill3.id)),0);
 assert.equal(b.snapshot(s.get('users','owner')).bills.find((x:any)=>x.id===bill3.id).state,'Void');
 assert.equal(cmd('bill',{supplierId,reference:'MISC-9',amount:12000}).reference,'MISC-9','a void invoice number can be used again');
});

test('A purchase return creates a debit note that reduces the bill; a replacement does not',()=>{
 const {s,b,cmd,order,items,receive,line,white,supplierId,warehouseId}=setup();
 const po=cmd('purchaseOrder',{op:'save',place:true,...order({lines:[{productId:white,qty:100,rate:550}]})});
 const grn=receive(po,[line(items(po)[0].id,white,100)],'INV-7',{makeBill:true,due:addDays(today(),7)});
 const bill=s.get('bills',grn.billId);
 assert.equal(bill.stockDocId,grn.id);
 assert.equal(bill.amount,55000);
 const lot=lots(s)[0].lot;
 const ret=(invoice:string,resolution:string,qty:number)=>{
  const d=cmd('inventoryDoc',{op:'submit',kind:'Purchase return',date:today(),warehouseId,division:'Unallocated',supplierId,invoice,reason:'Quality rejection',resolution,lines:[{productId:white,unit:'Piece',lot,qty}]});
  return cmd('inventoryDoc',{id:d.id,version:d.version,op:'approve'});
 };
 const credited=ret('RT-1','Debit note',10);
 const note=s.get('supplier_payments',credited.debitNoteId);
 assert.equal(note.kind,'Debit note');
 assert.equal(note.amount,5500);
 assert.equal(note.number,'DN-1001');
 assert.equal(b.supplierBalance(s.get('bills',bill.id)),55000-5500);

 const replaced=ret('RT-2','Replacement',5);
 assert.equal(replaced.debitNoteId,undefined);
 assert.equal(b.supplierBalance(s.get('bills',bill.id)),55000-5500);
 assert.throws(()=>cmd('reverseSupplierPayment',{id:note.id,reason:'x'}),/Debit notes/);
});

test('Purchase roles: buyers order, accountants pay, the owner voids and reverses',()=>{
 const {s,b,cmd,order,supplierId,staff}=setup();
 const buyer=staff('Purchase Manager'),accountant=staff('Accountant'),sales=staff('Sales Staff');
 const po=cmd('purchaseOrder',{op:'save',...order()},buyer);
 assert.equal(po.createdBy,'Purchase Manager');
 assert.throws(()=>cmd('purchaseOrder',{op:'save',...order()},accountant),/Access denied/);
 assert.throws(()=>cmd('purchaseOrder',{op:'save',...order()},sales),/Access denied/);
 const bill=cmd('bill',{supplierId,reference:'B-1',amount:10000},buyer);
 assert.throws(()=>cmd('paySupplier',{supplierId,amount:100,method:'Cash'},buyer),/Access denied/);
 const pay=cmd('paySupplier',{supplierId,amount:4000,method:'Cash'},accountant);
 assert.throws(()=>cmd('reverseSupplierPayment',{id:pay.id,reason:'x'},accountant),/Only the owner/);
 assert.throws(()=>cmd('voidBill',{id:bill.id,reason:'x'},buyer),/Only the owner/);
 // Buyers see what was paid to their suppliers, so they can answer supplier calls.
 const seen=b.snapshot(buyer);
 assert.equal(seen.supplier_payments.length,1);
 assert.equal(seen.bills[0].balance,6000);
 assert.equal(b.snapshot(sales).supplier_payments.length,0);
});

test('Add to stock now: placing a purchase order puts every line into stock at once',()=>{
 const {s,b,cmd,order,items,white,brown,warehouseId}=setup();
 const po=cmd('purchaseOrder',{op:'save',place:true,receiveNow:true,...order({reference:'GF-881'})});
 assert.equal(po.status,'Received');
 assert.deepEqual(items(po).map(i=>i.received),[300,120]);
 assert.equal(b.stock(white,warehouseId).onHand,300);
 assert.equal(b.stock(brown,warehouseId).onHand,120);
 const grn=s.all('stock_docs').find(d=>d.purchaseId===po.id)!;
 assert.equal(grn.status,'Posted');assert.equal(grn.invoice,'GF-881');
 assert.equal(grn.lines[0].batch,po.number,'the batch is the PO number');
 // A draft is not received, and an order without the tick waits for a Goods Receipt as before.
 const draft=cmd('purchaseOrder',{op:'save',receiveNow:true,...order()});
 assert.equal(draft.status,'Draft');
 const later=cmd('purchaseOrder',{op:'save',place:true,...order()});
 assert.equal(later.status,'Ordered');
 assert.equal(b.stock(white,warehouseId).onHand,300);
 // A product without a unit is set up from the order line (owner), then received.
 const loose=cmd('product',{name:'Nethili Dry Fish',category:'Seafood',status:'PENDING'}).id;
 const fish=cmd('purchaseOrder',{op:'save',place:true,receiveNow:true,...order({lines:[{productId:loose,qty:5,rate:40000,unit:'Kg'}]})});
 assert.equal(fish.status,'Received');
 assert.equal(s.get('products',loose).baseUnit,'Kg');
 assert.equal(b.stock(loose,warehouseId).onHand,5);
});
