import test from 'node:test';
import assert from 'node:assert/strict';
import {bills,filterBills,matchesStatus,noFilters,periodRange,readFilters,sortBills,summary} from '../src/app/billing-model.ts';

const today='2026-12-21';
const w:any={
  customers:[{id:'c1',name:'Fresh Mart',phone:'9000000001',code:'CUS-001'},{id:'c2',name:'Green Store',phone:'9000000002'}],
  products:[{id:'white6',family:'White Eggs'},{id:'duck6',family:'Duck Eggs'}],
  orders:[{id:'o1',number:'SO-1001',status:'Confirmed'},{id:'o2',number:'SO-1002',status:'Confirmed'},
    {id:'o3',number:'SO-1003',status:'Draft',customerId:'c2',date:'2026-12-20',amount:18000,createdAt:'2026-12-20T09:00:00Z'},
    {id:'o4',number:'SO-1004',status:'Cancelled',customerId:'c2',date:'2026-12-20',amount:500}],
  order_items:[{orderId:'o3',productId:'duck6',productName:'Duck Eggs 6 Pack',qty:2,rate:9000}],
  invoices:[
    {id:'i1',number:'INV-1001',orderId:'o1',customerId:'c1',customerName:'Fresh Mart',date:'2026-12-21',due:'2026-12-28',amount:30000,credit:0,paid:30000,balance:0,createdAt:'2026-12-21T05:00:00Z',items:[{productId:'white6',productName:'WHITE EGG 6Pcs Box'}]},
    {id:'i2',number:'INV-1002',orderId:'o2',customerId:'c1',customerName:'Fresh Mart',date:'2026-11-10',due:'2026-11-20',amount:7500,credit:0,paid:2500,balance:5000,createdAt:'2026-11-10T05:00:00Z',items:[{productId:'white6'}]}],
  payments:[{id:'p1',method:'UPI'},{id:'p2',method:'Cash',reversed:true}],
  allocations:[{paymentId:'p1',invoiceId:'i1'},{paymentId:'p2',invoiceId:'i2'}]
};

test('Bills combine invoices with open drafts, mark overdue balances and ignore cancelled drafts',()=>{
  const list=bills(w,today);
  assert.deepEqual(list.map(b=>[b.kind,b.number||b.orderNumber,b.status,b.overdue]),
    [['invoice','INV-1001','Paid',false],['invoice','INV-1002','Partial',true],['draft','SO-1003','Draft',false]]);
  assert.deepEqual(list[0].methods,['UPI']);
  assert.equal(list[1].method,'Restricted');
  assert.deepEqual(list[2].products,['Duck Eggs']);
  assert.deepEqual(summary(list),{billed:37500,invoices:2,collected:32500,outstanding:5000,overdue:1,drafts:1,draftValue:18000});
});

test('Date ranges cover today, yesterday, rolling windows, calendar months and a custom range',()=>{
  const r=(period:string,from='',to='')=>periodRange({period,from,to},today);
  assert.deepEqual(r('today'),[today,today]);
  assert.deepEqual(r('yesterday'),['2026-12-20','2026-12-20']);
  assert.deepEqual(r('7d'),['2026-12-15',today]);
  assert.deepEqual(r('month'),['2026-12-01',today]);
  assert.deepEqual(r('lastmonth'),['2026-11-01','2026-11-30']);
  assert.deepEqual(periodRange({period:'lastmonth',from:'',to:''},'2027-01-05'),['2026-12-01','2026-12-31']);
  assert.deepEqual(r('custom','2026-11-01',''),['2026-11-01','9999-12-31']);
});

test('Filters narrow by search, customer, product, payment, amount and status, and sort as chosen',()=>{
  const list=bills(w,today),ids=(f:any)=>filterBills(list,{...noFilters,...f},today).map(b=>b.id);
  assert.deepEqual(ids({period:'month'}),['i1','o3']);
  assert.deepEqual(ids({q:'green'}),['o3']);
  assert.deepEqual(ids({q:'duck'}),['o3']);
  assert.deepEqual(ids({customer:'c1'}),['i1','i2']);
  assert.deepEqual(ids({product:'White Eggs'}),['i1','i2']);
  assert.deepEqual(ids({method:'UPI'}),['i1']);
  assert.deepEqual(ids({method:'Not paid'}),[]);
  assert.deepEqual(ids({min:'100',max:'200'}),['o3']);
  assert.deepEqual(list.filter(b=>matchesStatus(b,'Overdue')).map(b=>b.id),['i2']);
  assert.deepEqual(list.filter(b=>matchesStatus(b,'Draft')).map(b=>b.id),['o3']);
  assert.deepEqual(sortBills(list,'high').map(b=>b.id),['i1','o3','i2']);
  assert.deepEqual(sortBills(list,'oldest').map(b=>b.id),['i2','o3','i1']);
  assert.deepEqual(sortBills(list,'balance')[0].id,'i2');
});

test('Saved filters are restored safely, falling back to defaults for unknown values',()=>{
  assert.deepEqual(readFilters(null),noFilters);
  const f=readFilters({status:'Hacked',period:'month',sort:'bogus',from:'2026-1-1',to:'2026-12-31',q:7,customer:'c1'} as any);
  assert.deepEqual([f.status,f.period,f.sort,f.from,f.to,f.q,f.customer],['All','month','newest','','2026-12-31','','c1']);
});
