import test from 'node:test';
import assert from 'node:assert/strict';
import {sellingUnits,orderItems,invoiceLines,net,statusOf} from '../src/app/pos-model.ts';

test('Wholesale trays split across warehouses without rounding or overselling',()=>{
  const stock=[
    {id:'white',name:'White Eggs',pricePaise:650,locations:[
      {id:'a',available:105},{id:'b',available:499},{id:'c',available:0}
    ]},
    {id:'inactive',active:false},
  ];
  const products=sellingUnits(stock,30);
  assert.equal(products.length,1);
  const [product]=products;
  assert.equal(product.available,20);
  assert.equal(product.price,19500);
  const items=orderItems([{...product,trays:20}]);
  assert.deepEqual(items.map(i=>[i.warehouseId,i.qty]),[['b',499],['a',101]]);
  assert.deepEqual(invoiceLines(items.map(i=>({...i,traySize:30}))),[
    {id:'white',qty:20,unit:'trays',rate:19500,amount:390000}
  ]);
  assert.throws(()=>orderItems([{...product,trays:21}]),/Insufficient stock/);
});

test('Invoices keep the original rate and pack size and support loose eggs',()=>{
  assert.deepEqual(invoiceLines([
    {id:'a',productId:'white',qty:50,traySize:25,rate:625},
    {id:'b',productId:'white',qty:20,traySize:25,rate:600}
  ]),[
    {id:'white',qty:2,unit:'trays',rate:15625,amount:31250},
    {id:'white',qty:20,unit:'eggs',rate:600,amount:12000},
  ]);
});

test('Invoice states distinguish customer payments from credited orders',()=>{
  const i={id:'invoice',amount:390000,paid:300000,balance:90000,credit:0};
  assert.equal(statusOf(i),'Partial');
  assert.equal(net(i),390000);
  assert.equal(statusOf({...i,paid:0,balance:390000}),'Unpaid');
  assert.equal(statusOf({...i,paid:390000,balance:0}),'Paid');
  assert.equal(statusOf({...i,credit:390000,paid:0,balance:0}),'Credited');
  assert.equal(net({...i,credit:90000}),300000);
});

