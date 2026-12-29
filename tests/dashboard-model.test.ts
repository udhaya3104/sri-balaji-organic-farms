import test from 'node:test';
import assert from 'node:assert/strict';
import {todayBoard,trendPoints,rangeOf} from '../src/app/dashboard-model.ts';

const today='2026-12-29',yesterday='2026-12-28';
const w={
 orders:[{id:'o1',date:today,status:'Confirmed'},{id:'o2',date:today,status:'Delivered'},{id:'o3',date:today,status:'Cancelled'},{id:'o4',date:today,status:'Draft'},{id:'o5',date:yesterday,status:'Confirmed'}],
 invoices:[
  {id:'i1',orderId:'o1',date:today,amount:100000,balance:0,paid:100000},              // paid in full: ₹600 cash + ₹400 UPI
  {id:'i2',orderId:'o2',date:today,amount:50000,credit:10000,balance:15000,paid:25000},// part paid by bank, ₹100 credited
  {id:'i3',orderId:'o9',date:today,amount:20000,balance:20000,paid:0},                // not paid
  {id:'i4',orderId:'o5',date:yesterday,amount:30000,balance:0,paid:30000},            // yesterday, paid today
 ],
 payments:[{id:'p1',date:today,method:'Cash',amount:60000},{id:'p2',date:today,method:'UPI',amount:40000},{id:'p3',date:today,method:'Bank',amount:25000},
  {id:'p4',date:today,method:'Cash',amount:30000},{id:'p5',date:today,method:'Cash',amount:99999,reversed:true}],
 allocations:[{paymentId:'p1',invoiceId:'i1',amount:60000},{paymentId:'p2',invoiceId:'i1',amount:40000},{paymentId:'p3',invoiceId:'i2',amount:25000},
  {paymentId:'p4',invoiceId:'i4',amount:30000},{paymentId:'p5',invoiceId:'i3',amount:20000}],
};

test("Today's board: billed, paid by method, not paid, old dues and orders",()=>{
 const t=todayBoard(w,today);
 assert.equal(t.billed,160000);           // 1000 + (500-100) + 200
 assert.equal(t.unpaid,35000);
 assert.equal(t.paid,125000);
 assert.deepEqual(t.by,{Cash:60000,UPI:40000,Bank:25000,Other:0},'the reversed payment does not count');
 assert.equal(t.earlier,30000,'money taken today for yesterday\'s bill');
 assert.equal(t.collected,155000);
 assert.equal(t.orders,2,'drafts and cancelled orders are not counted');
 assert.deepEqual(t.count,{bills:3,paid:1,part:1,unpaid:1});
 assert.equal(t.days.length,14);assert.equal(t.days.at(-1)!.date,today);assert.equal(t.days.at(-1)!.orders,2);
 assert.equal(t.yesterday.orders,1);assert.equal(t.yesterday.billed,30000);
});

test('Paid money no payment explains shows as Other, so the parts add up',()=>{
 const t=todayBoard({...w,allocations:[]},today);
 assert.equal(t.by.Other,t.paid);
});

test('The trend line widens a short period to the last 14 days',()=>{
 const t=trendPoints(w,rangeOf('Today',today));
 assert.equal(t.widened,true);assert.equal(t.buckets.length,14);assert.equal(t.buckets.at(-1)!.sales,160000);
 const m=trendPoints(w,rangeOf('This month',today));
 assert.equal(m.widened,false);assert.equal(m.buckets.length,29);
});

import {pnlOf,previousRange,pnlByMonth} from '../src/app/pnl-model.ts';
test('Profit & loss adds up the days in the period: sales less credit, cost of goods, write-offs and expenses',()=>{
 const days=[
  {date:'2026-11-30',sales:50000,credit:0,cogs:30000,loss:0,count:0,uncosted:0,expenses:{Rent:10000}},
  {date:'2026-12-01',sales:100000,credit:5000,cogs:60000,loss:2000,count:-1000,uncosted:1,expenses:{'Diesel & fuel':8000,Rent:20000}},
  {date:'2026-12-15',sales:200000,credit:0,cogs:120000,loss:0,count:500,uncosted:0,expenses:{'Diesel & fuel':4000}},
 ];
 const p=pnlOf(days,{from:'2026-12-01',to:'2026-12-31'});
 assert.equal(p.net,295000);assert.equal(p.cogs,180000);assert.equal(p.gross,115000);
 assert.deepEqual(p.expenses,[['Rent',20000],['Diesel & fuel',12000]]);assert.equal(p.totalExpenses,32000);
 assert.equal(p.profit,115000-2000-500-32000);assert.equal(p.uncosted,1);assert.equal(p.margin,39);
 assert.deepEqual(previousRange({from:'2026-12-01',to:'2026-12-31'}),{from:'2026-10-31',to:'2026-11-30'});
 assert.equal(previousRange({from:'0000-01-01',to:'9999-12-31'}),null);
 const m=pnlByMonth(days,{from:'2026-11-01',to:'2026-12-31'});
 assert.deepEqual(m.map(x=>[x.month,x.profit]),[['2026-11',10000],['2026-12',p.profit]]);
 assert.equal(pnlOf([],{from:'2026-12-01',to:'2026-12-31'}).margin,null);
});
