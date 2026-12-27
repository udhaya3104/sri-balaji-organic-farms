import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,today} from '../backend/db.ts';
import {Business} from '../backend/service.ts';
import {initialize,importRecords} from '../backend/import-client.ts';
import {randomUUID} from 'node:crypto';

// Client-records data, as the live system runs: imported customers and packs, no stock posted yet.
function fixture(withBranch=true){
 const s=new Store(':memory:');
 initialize(s);
 const b=new Business(s),owner=s.get('users','owner');
 const cmd=(name:string,data:any,actor:any=owner)=>b.command(actor,name,data,randomUUID());
 const products=[['7ZANUY46','WHITE EGG',5.3],['RASFVIVS','WHITE EGG 6Pcs Box',75]].map(([productId,name,price])=>({name,productId,price,category:'Eggs',status:'ACTIVE',stockQuantity:100}));
 s.tx(()=>importRecords(s,products,[{row:6,phone:'9000000000',raw:['Test Shop','9000000000',10,100,5,90]}]));
 const branch=withBranch?cmd('warehouse',{name:'Farm',area:'Farm'}).id:'pending';
 const egg=(qty:number,rate=530)=>({productId:'7ZANUY46',qty,rate});
 const sale=(extra:any={},actor:any=owner)=>cmd('checkout',{customerId:'client-6',warehouseId:branch,items:[egg(10)],method:'Cash',...extra},actor);
 const invoice=(o:any)=>s.all('invoices').find((i:any)=>i.orderId===o.id)!;
 const open={productId:'7ZANUY46',warehouseId:branch,type:'Opening balance',costPaise:360,qty:50,cutoff:today(),verified:'on',packedOn:today(),bestBefore:today(),reason:'Counted',batch:'ABC'};
 return {s,b,cmd,owner,branch,egg,sale,invoice,open};
}

test('A counter sale saves the bill and the cash in one step; before any stock is posted it leaves stock alone',()=>{
 const {s,b,sale,invoice,cmd,open}=fixture();
 const o=sale();
 assert.equal(o.status,'Delivered');
 assert.equal(o.amount,5300);
 assert.equal(o.delivery.status,'Handed over');
 assert.equal(o.paidNow,5300);
 assert.equal(o.onCredit,0);
 assert.equal(b.invoiceBalance(invoice(o)),0);
 assert.equal(s.all('payments')[0].method,'Cash');
 assert.equal(s.all('movements').length,0);
 assert.equal(s.all('reservations').length,0);
 assert.equal(s.all('order_items')[0].untracked,true);
 // The opening count can still be posted afterwards.
 cmd('stock',open);
 assert.equal(b.stock('7ZANUY46',open.warehouseId).onHand,50);
 s.close();
});

test('With no stock location yet, the first sale sets up a Main store',()=>{
 const {s,sale}=fixture(false);
 const o=sale();
 const store=s.all('warehouses').find((w:any)=>w.name==='Main store');
 assert.ok(store&&store.active);
 assert.equal(s.all('order_items').find((i:any)=>i.orderId===o.id)!.warehouseId,store!.id);
 sale({warehouseId:'pending'});
 assert.equal(s.all('warehouses').filter((w:any)=>w.name==='Main store').length,1);
 s.close();
});

test('Part payment puts the rest on the customer account; Credit puts all of it there',()=>{
 const {s,b,sale,invoice}=fixture();
 const part=sale({method:'UPI',paid:2000,reference:'UPI-778'});
 assert.equal(part.onCredit,3300);
 assert.equal(b.invoiceBalance(invoice(part)),3300);
 assert.equal(s.all('payments')[0].method,'UPI');
 assert.equal(s.all('payments')[0].reference,'UPI-778');
 const credit=sale({method:'Credit'});
 assert.equal(credit.paidNow,0);
 assert.equal(credit.owes,3300+5300);
 assert.equal(s.all('payments').length,1);
 assert.equal(b.exposure('client-6'),8600);
 assert.throws(()=>sale({method:'Cheque'}),/Cash, UPI, Bank or Credit/);
 assert.throws(()=>sale({method:'Cash',paid:0}),/amount paid/);
 s.close();
});

test('Money beyond the new bill pays the oldest dues, but never more than is owed',()=>{
 const {s,b,sale,invoice}=fixture();
 const first=sale({method:'Credit'});
 const second=sale({method:'Bank',paid:5300+5300});
 assert.equal(b.invoiceBalance(invoice(first)),0);
 assert.equal(b.invoiceBalance(invoice(second)),0);
 assert.equal(b.exposure('client-6'),0);
 assert.throws(()=>sale({paid:5301}),/more than this bill/);
 assert.equal(s.all('orders').length,2);
 s.close();
});

test('A credit limit covers only what is left unpaid',()=>{
 const {s,sale}=fixture();
 s.update('customers','client-6',{creditLimit:3000});
 assert.throws(()=>sale({method:'Credit'}),/Collect at least ₹23/);
 assert.equal(sale({method:'Cash'}).status,'Delivered');
 assert.equal(sale({method:'Cash',paid:2500}).onCredit,2800);
 assert.equal(sale({method:'Credit',overrideReason:'Known shop, pays Friday'}).onCredit,5300);
 const staff={id:'sales',role:'Sales Staff',name:'Counter'};
 assert.throws(()=>sale({method:'Credit',overrideReason:'Please'},staff),/Collect at least/);
 s.close();
});

test('A delivery order goes To dispatch, Dispatched with time and vehicle, then Delivered',()=>{
 const {s,b,cmd,sale}=fixture();
 assert.throws(()=>sale({deliver:true}),/Delivery address/);
 const o=sale({deliver:true,address:'12 Market Road',saveAddress:true,method:'Credit'});
 assert.equal(o.status,'Confirmed');
 assert.equal(o.delivery.status,'To dispatch');
 assert.equal(s.get('customers','client-6').address,'12 Market Road');
 assert.throws(()=>cmd('deliverOrder',{id:o.id}),/Dispatch this order/);
 assert.throws(()=>cmd('dispatchOrder',{id:o.id}),/Vehicle number/);
 assert.throws(()=>cmd('dispatchOrder',{id:o.id,vehicle:'TN01',at:'2999-01-01T10:00'}),/future/);
 const sent=cmd('dispatchOrder',{id:o.id,vehicle:'tn 01  ab 1234',driver:'Ravi'});
 assert.equal(sent.status,'Dispatched');
 assert.equal(sent.delivery.vehicle,'TN 01 AB 1234');
 assert.equal(sent.delivery.driver,'Ravi');
 assert.throws(()=>cmd('dispatchOrder',{id:o.id,vehicle:'TN01'}),/confirmed order/);
 const done=cmd('deliverOrder',{id:o.id});
 assert.equal(done.status,'Delivered');
 assert.equal(done.delivery.status,'Delivered');
 assert.ok(done.delivery.deliveredAt>=done.delivery.dispatchedAt);
 assert.throws(()=>cmd('deliverOrder',{id:o.id}),/Dispatch this order/);
 assert.equal(b.exposure('client-6'),5300);
 s.close();
});

test('Once opening stock is posted, sales are checked, held and taken from stock',()=>{
 const {s,b,cmd,sale,egg,open,branch}=fixture();
 cmd('stock',open);
 const o=sale({deliver:true,address:'Shop',items:[egg(10)]});
 assert.deepEqual(b.stock('7ZANUY46',branch),{onHand:50,reserved:10,available:40});
 assert.throws(()=>sale({items:[egg(41)]}),/Insufficient available stock/);
 cmd('dispatchOrder',{id:o.id,vehicle:'TN 02'});
 assert.deepEqual(b.stock('7ZANUY46',branch),{onHand:40,reserved:0,available:40});
 sale({items:[egg(5)]});
 assert.deepEqual(b.stock('7ZANUY46',branch),{onHand:35,reserved:0,available:35});
 const pack=cmd('checkout',{customerId:'client-6',warehouseId:branch,items:[{productId:'RASFVIVS',qty:2,rate:7500}],method:'Cash'});
 assert.equal(pack.status,'Delivered');
 assert.deepEqual(b.stock('7ZANUY46',branch),{onHand:23,reserved:0,available:23});
 s.close();
});

test('Counter staff bill and take money; dispatch belongs to delivery roles',()=>{
 const {s,cmd,sale}=fixture();
 const staff={id:'sales',role:'Sales Staff',name:'Counter'};
 const o=sale({deliver:true,address:'Shop'},staff);
 assert.equal(o.paidNow,5300);
 assert.throws(()=>cmd('dispatchOrder',{id:o.id,vehicle:'TN 03'},staff),/Access denied/);
 const dispatcher={id:'dispatch',role:'Dispatch Manager',name:'Dispatch'};
 assert.equal(cmd('dispatchOrder',{id:o.id,vehicle:'TN 03'},dispatcher).status,'Dispatched');
 assert.throws(()=>cmd('checkout',{customerId:'client-6',items:[],method:'Cash'},{id:'acc',role:'Accountant',name:'A'}),/Access denied/);
 s.close();
});

test('An old draft billed through checkout is closed and points at its bill',()=>{
 const {s,cmd,sale,egg,branch}=fixture();
 const draft=cmd('order',{customerId:'client-6',draft:true,items:[{...egg(4),warehouseId:branch}]});
 assert.equal(draft.status,'Draft');
 const bill=sale({items:[egg(4)],replacesDraft:draft.id});
 const old=s.get('orders',draft.id);
 assert.equal(old.status,'Cancelled');
 assert.equal(old.replacedByOrderId,bill.id);
 assert.match(old.cancelReason,/Billed as SO-/);
 assert.throws(()=>sale({replacesDraft:draft.id}),/already billed/);
 s.close();
});
