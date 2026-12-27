import test from 'node:test';
import assert from 'node:assert/strict';
import {dayBook,totals,cashBook,receivableRows,teamBilling,memberDays,periodRange,paymentRows,expenseRows} from '../src/app/finance-model.ts';

const today='2026-12-27';
function workspace(){
 return {today,
  team:[{id:'owner',name:'Anandaraj',role:'Owner'},{id:'k',name:'Kumar',role:'Sales Staff'}],
  customers:[{id:'c1',name:'Velmurugan Store',code:'CUS-001',phone:'9043198177'},{id:'c2',name:'Fresh To Home',code:'CUS-004'}],
  orders:[
   {id:'o1',number:'SO-1',status:'Delivered',actorId:'k',paidNow:5000,payMethod:'Cash',amount:5000},
   {id:'o2',number:'SO-2',status:'Confirmed',actorId:'k',paidNow:0,payMethod:'Credit',amount:12000},
   {id:'o3',number:'SO-3',status:'Delivered',actorId:'owner',paidNow:3000,payMethod:'UPI',amount:8000},
   {id:'o4',number:'SO-4',status:'Cancelled',actorId:'k',amount:999}],
  invoices:[
   {id:'i1',orderId:'o1',number:'INV-1',customerId:'c1',customerName:'Velmurugan Store',date:today,amount:5000,balance:0,paid:5000,createdAt:today+'T04:30:00Z'},
   {id:'i2',orderId:'o2',number:'INV-2',customerId:'c2',customerName:'Fresh To Home',date:'2026-11-20',due:'2026-11-27',amount:12000,balance:12000,paid:0,createdAt:'2026-11-20T05:00:00Z'},
   {id:'i3',orderId:'o3',number:'INV-3',customerId:'c1',customerName:'Velmurugan Store',date:today,amount:8000,balance:5000,paid:3000,createdAt:today+'T06:00:00Z'},
   {id:'i4',orderId:'o4',number:'INV-4',customerId:'c1',date:today,amount:999,balance:999}],
  payments:[
   {id:'p1',customerId:'c1',amount:5000,method:'Cash',date:today,actorId:'k',createdAt:today+'T04:30:00Z'},
   {id:'p2',customerId:'c1',amount:3000,method:'UPI',reference:'UPI-9',date:today,actorId:'owner',createdAt:today+'T06:00:00Z'},
   {id:'p3',customerId:'c2',amount:700,method:'Cash',date:today,reversed:true,createdAt:today+'T07:00:00Z'},
   {id:'p4',customerId:'c1',amount:2000,method:'Cash',date:'2026-12-26',actorId:'k',createdAt:'2026-12-26T10:00:00Z'}],
  allocations:[{paymentId:'p1',invoiceId:'i1',amount:5000},{paymentId:'p2',invoiceId:'i3',amount:3000}],
  expenses:[
   {id:'e1',category:'Diesel & fuel',amount:1500,method:'Cash',date:today,actorId:'owner',createdAt:today+'T08:00:00Z'},
   {id:'e2',category:'Rent',amount:10000,method:'Bank',date:today},
   {id:'e3',category:'Tea & food',amount:200,method:'Cash',date:today,status:'Void'},
   {id:'e4',category:'Inventory wastage',amount:400,date:today,stockDocId:'d1'}],
  supplier_payments:[{id:'s1',supplierId:'x',amount:2500,method:'Cash',date:today,kind:'Payment',createdAt:today+'T09:00:00Z'},{id:'s2',supplierId:'x',amount:900,method:'Debit note',date:today,kind:'Debit note'}],
  suppliers:[{id:'x',name:'Namakkal Farms'}],
  cash_book:[
   {id:'b1',kind:'Opening cash',amount:10000,date:'2026-12-26',status:'Posted',actorId:'owner',createdAt:'2026-12-26T03:00:00Z'},
   {id:'b2',kind:'To bank',amount:4000,date:today,status:'Posted',createdAt:today+'T10:00:00Z'},
   {id:'b3',kind:'Owner took',amount:999,date:today,status:'Void'},
   {id:'b4',kind:'Count',amount:8900,date:today,status:'Posted',createdAt:today+'T12:00:00Z'}],
 };
}

test('Payments and expenses: reversed and voided stay listed but not counted; wastage is not money spent',()=>{
 const w=workspace();
 const pays=paymentRows(w);
 assert.equal(pays.find(p=>p.id==='p1')!.by,'Kumar');
 assert.deepEqual(pays.find(p=>p.id==='p2')!.applied.map((a:any)=>a.number),['INV-3']);
 assert.equal(pays.find(p=>p.id==='p3')!.status,'Reversed');
 assert.deepEqual(expenseRows(w).map(e=>e.id).sort(),['e1','e2','e3']);
});

test('The day book adds up each day: sales, money in by method, money out',()=>{
 const w=workspace();
 const days=dayBook(w,periodRange('Last 7 days',today));
 const d=days.find(x=>x.date===today)!;
 assert.equal(d.bills,2,'the cancelled order is not a sale');
 assert.equal(d.sales,13000);
 assert.equal(d.Cash,5000);assert.equal(d.UPI,3000);assert.equal(d.received,8000);
 assert.equal(d.expenses,11500,'void and wastage left out');
 assert.equal(d.suppliers,2500,'debit notes are not payments');
 assert.equal(d.net,8000-11500-2500);
 assert.equal(days[0].date,today,'newest day first');
 assert.equal(totals(days).received,10000);
});

test('Petty cash follows the drawer: opening, cash in, cash out, and the count difference',()=>{
 const w=workspace();
 const book=cashBook(w);
 const y=book.days.find(d=>d.date==='2026-12-26')!,t=book.days.find(d=>d.date===today)!;
 assert.deepEqual([y.opening,y.cashIn,y.cashOut,y.expected,y.closing],[10000,2000,0,12000,12000],'opening cash is the opening balance, not cash in');
 // Today: +5000 cash payment, −1500 diesel, −2500 supplier, −4000 to bank. UPI, bank rent and voids do not touch the drawer.
 assert.deepEqual([t.opening,t.cashIn,t.cashOut,t.expected],[12000,5000,8000,9000]);
 assert.equal(t.counted,8900);assert.equal(t.difference,-100);
 assert.equal(t.closing,8900,'the counted cash is what the drawer holds');
 assert.equal(book.balance,8900);
 assert.equal(book.startsOn,'2026-12-26');
});

test('Petty cash: the next day opens from the counted cash, so a shortage is not repeated every day',()=>{
 const w=workspace();
 w.cash_book.push({id:'b5',kind:'Count',amount:11800,date:'2026-12-26',status:'Posted',createdAt:'2026-12-26T13:00:00Z'});
 const book=cashBook(w),y=book.days.find(d=>d.date==='2026-12-26')!,t=book.days.find(d=>d.date===today)!;
 assert.equal(y.difference,-200);
 assert.deepEqual([t.opening,t.expected,t.difference],[11800,8800,100]);
});

test('Petty cash starts on the opening cash day: older cash sales are not in the drawer',()=>{
 const w=workspace();
 w.payments.push({id:'old',customerId:'c1',amount:7000,method:'Cash',date:'2026-12-20',actorId:'k',createdAt:'2026-12-20T05:00:00Z'});
 assert.equal(cashBook(w).days.find(d=>d.date===today)!.expected,9000);
 assert.equal(cashBook(w).days.at(-1)!.date,'2026-12-26');
 w.cash_book=w.cash_book.filter(c=>c.kind!=='Opening cash');
 const before=cashBook(w);
 assert.equal(before.startsOn,'','no opening cash yet: the page asks for it');
 assert.equal(before.days.find(d=>d.date===today)!.expected,7000+2000+5000-8000,'without an opening entry every cash movement counts');
});

test('Receivables: who owes, how old the oldest bill is, and when they last paid',()=>{
 const w=workspace();
 const rows=receivableRows(w);
 const fresh=rows.find(r=>r.id==='c2')!,vel=rows.find(r=>r.id==='c1')!;
 assert.equal(fresh.due,12000);assert.equal(fresh.overdue,12000);assert.equal(fresh.oldest,37);assert.equal(fresh.age,'31–60 days');
 assert.equal(fresh.lastPaid,'','a reversed payment is not a payment');
 assert.equal(vel.due,5000+999,'the cancelled-order invoice still shows its own balance');
 assert.equal(vel.lastPaid,today);
});

test('Team billing: bills, credit given and money taken, under each name',()=>{
 const w=workspace();
 const t=teamBilling(w,periodRange('Today',today));
 const k=t.find(x=>x.id==='k')!,o=t.find(x=>x.id==='owner')!;
 assert.deepEqual([k.bills,k.billed,k.credit,k.Cash,k.collected],[1,5000,0,5000,5000]);
 assert.deepEqual([o.bills,o.billed,o.paidNow,o.credit,o.UPI],[1,8000,3000,5000,3000]);
 const month=teamBilling(w,periodRange('Last month',today)).find(x=>x.id==='k')!;
 assert.equal(month.credit,12000,'a bill on credit counts fully as credit given');
 assert.deepEqual(memberDays(w,'k',periodRange('Last 7 days',today)).map(d=>[d.date,d.bills,d.collected]),[[today,1,5000],['2026-12-26',0,2000]]);
});

test('Older payments saved without a name go to the person who made the bill they paid',()=>{
 const w=workspace();
 delete (w.payments[1] as any).actorId;
 const p2=paymentRows(w).find(p=>p.id==='p2')!;
 assert.equal(p2.actorId,'owner');assert.equal(p2.by,'Anandaraj');
 assert.equal(teamBilling(w,periodRange('Today',today)).find(x=>x.id==='owner')!.UPI,3000);
 assert.equal(paymentRows(w).find(p=>p.id==='p3')!.by,'','an unlinked payment stays unnamed');
});

test('Date ranges: the financial year starts in April',()=>{
 assert.deepEqual(periodRange('This year','2026-12-27'),{from:'2026-04-01',to:'2026-12-27'});
 assert.deepEqual(periodRange('This year','2027-02-10'),{from:'2026-04-01',to:'2027-02-10'});
 assert.deepEqual(periodRange('Last month','2026-03-05'),{from:'2026-02-01',to:'2026-02-28'});
});
