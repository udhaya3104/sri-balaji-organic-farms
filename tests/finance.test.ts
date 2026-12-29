import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,today,addDays} from '../backend/db.ts';
import {Business} from '../backend/service.ts';
import {initialize,importRecords,removeSampleTeam} from '../backend/import-client.ts';
import {setPassword} from '../backend/auth.ts';
import {randomUUID} from 'node:crypto';

function fixture(){
 const s=new Store(':memory:');
 initialize(s);
 const b=new Business(s),owner=s.get('users','owner');
 const cmd=(name:string,data:any,actor:any=owner)=>b.command(actor,name,data,randomUUID());
 s.tx(()=>importRecords(s,[{name:'WHITE EGG',productId:'7ZANUY46',price:5.3,category:'Eggs',status:'ACTIVE',stockQuantity:100}],[{row:6,phone:'9000000000',raw:['Test Shop','9000000000',10,100,5,90]}]));
 return {s,b,cmd,owner};
}
const counter={id:'counter',role:'Sales Staff',name:'Counter',active:true};
const accounts={id:'acc',role:'Accountant',name:'Accounts',active:true};

test('Several expenses for one day are saved together; a bad row saves none',()=>{
 const {s,cmd}=fixture();
 const r=cmd('expense',{date:today(),rows:[{category:'Diesel',amount:150000,method:'Cash',payee:'Bharat Petroleum'},{category:'Loading & unloading',amount:30000,method:'UPI'}]});
 assert.equal(r.saved.length,2);
 assert.deepEqual(s.all('expenses').map((e:any)=>[e.category,e.amount,e.method,e.status,e.actorId]),[['Diesel',150000,'Cash','Approved','owner'],['Loading & unloading',30000,'UPI','Approved','owner']]);
 assert.throws(()=>cmd('expense',{date:today(),rows:[{category:'Tea',amount:5000},{category:'',amount:100}]}),/Category is required/);
 assert.throws(()=>cmd('expense',{date:addDays(today(),1),rows:[{category:'Tea',amount:5000}]}),/cannot be in the future/);
 assert.throws(()=>cmd('expense',{rows:[{category:'Tea',amount:0}]}),/Amount/);
 assert.throws(()=>cmd('expense',{rows:[{category:'Tea',amount:100,method:'Credit'}]}),/how it was paid/);
 assert.equal(s.all('expenses').length,2);
 // A single expense still works the old way.
 cmd('expense',{category:'Tea',amount:4000,method:'Cash'});
 assert.equal(s.all('expenses').length,3);
});

test('An expense can be corrected or voided with a reason; voided ones leave the totals',()=>{
 const {s,b,cmd,owner}=fixture();
 const e=cmd('expense',{category:'Diesel',amount:100000,method:'Cash'}).saved[0];
 const fixed=cmd('editExpense',{id:e.id,category:'Diesel',amount:120000,method:'UPI',date:today(),payee:'Pump'});
 assert.equal(fixed.amount,120000);assert.equal(fixed.method,'UPI');assert.equal(fixed.editedBy,'owner');
 assert.throws(()=>cmd('voidExpense',{id:e.id,reason:''}),/Reason is required/);
 cmd('voidExpense',{id:e.id,reason:'Entered twice'});
 assert.equal(s.get('expenses',e.id).status,'Void');
 assert.throws(()=>cmd('editExpense',{id:e.id,category:'Diesel',amount:1,method:'Cash'}),/voided/);
 assert.throws(()=>cmd('voidExpense',{id:e.id,reason:'Again'}),/already voided/);
 cmd('expense',{category:'Tea',amount:5000,method:'Cash'});
 assert.equal(b.snapshot(owner).metrics.expenses,5000);
 // Sales staff cannot touch expenses; the accountant can.
 assert.throws(()=>cmd('expense',{category:'Tea',amount:100},counter),/Access denied|denied/i);
 assert.equal(cmd('expense',{category:'Tea',amount:100},accounts).saved[0].actorId,'acc');
});

test('Expense categories: the owner keeps the list with sub-categories; each expense can name its sub-category',()=>{
 const {s,cmd}=fixture();
 const saved=cmd('expenseCategories',{categories:[{name:' Diesel  & fuel ',subs:['TN 05 AB 1234','tn 05 ab 1234','Generator',' ']},{name:'Rent',subs:[]}]});
 assert.deepEqual(saved.expenseCategories,[{name:'Diesel & fuel',subs:['TN 05 AB 1234','Generator']},{name:'Rent',subs:[]}]);
 assert.deepEqual(s.get('settings','business').expenseCategories,saved.expenseCategories);
 assert.ok(s.get('settings','business').name,'other settings stay');
 assert.throws(()=>cmd('expenseCategories',{categories:[]}),/between 1 and 60/);
 assert.throws(()=>cmd('expenseCategories',{categories:[{name:'Rent'},{name:'rent'}]}),/twice/);
 assert.throws(()=>cmd('expenseCategories',{categories:[{name:'Other'}]}),/always there/);
 assert.throws(()=>cmd('expenseCategories',{categories:[{name:''}]}),/Category name is required/);
 // Sales staff cannot change the list; the accountant can.
 assert.throws(()=>cmd('expenseCategories',{categories:[{name:'Tea'}]},counter),/denied/i);
 assert.equal(cmd('expenseCategories',{categories:[{name:'Tea',subs:['Staff']}]},accounts).expenseCategories[0].name,'Tea');
 const e=cmd('expense',{date:today(),rows:[{category:'Diesel & fuel',subcategory:' TN 05 AB 1234 ',amount:200000,method:'Cash'},{category:'Rent',amount:500000,method:'Bank'}]}).saved;
 assert.equal(e[0].subcategory,'TN 05 AB 1234');assert.equal(e[1].subcategory,'');
 assert.equal(cmd('editExpense',{id:e[0].id,category:'Diesel & fuel',subcategory:'Generator',amount:200000,method:'Cash',date:today()}).subcategory,'Generator');
});

test('Petty cash: money in and out of the drawer, counts and voids',()=>{
 const {s,cmd}=fixture();
 cmd('cashEntry',{kind:'Opening cash',amount:200000,date:today()});
 cmd('cashEntry',{kind:'To bank',amount:50000,note:'SBI deposit'});
 const count=cmd('cashCount',{counted:149000,note:'Evening count'});
 assert.equal(count.kind,'Count');assert.equal(count.amount,149000);
 assert.throws(()=>cmd('cashEntry',{kind:'Lunch',amount:100}),/Choose what this cash entry is/);
 assert.throws(()=>cmd('cashEntry',{kind:'To bank',amount:0}),/Amount/);
 assert.throws(()=>cmd('cashEntry',{kind:'To bank',amount:100,date:addDays(today(),2)}),/future/);
 const wrong=cmd('cashEntry',{kind:'Owner took',amount:1000});
 cmd('voidCashEntry',{id:wrong.id,reason:'Typed by mistake'});
 assert.equal(s.get('cash_book',wrong.id).status,'Void');
 assert.throws(()=>cmd('cashEntry',{kind:'To bank',amount:100},counter),/denied/i);
 assert.equal(cmd('cashCount',{counted:0},accounts).amount,0);
});

test('Each payment records who took it: at the counter and from Finance',()=>{
 const {s,cmd}=fixture();
 const branch=cmd('warehouse',{name:'Farm',area:'Farm'}).id;
 const o=cmd('checkout',{customerId:'client-6',warehouseId:branch,items:[{productId:'7ZANUY46',qty:10,rate:530}],method:'UPI',paid:2000},counter);
 assert.equal(o.actorId,'counter');
 assert.equal(s.get('payments',o.paymentId).actorId,'counter');
 const later=cmd('payment',{customerId:'client-6',amount:3300,method:'Cash'},accounts);
 assert.equal(later.actorId,'acc');
});

test('The workspace names who billed, without sharing team logins',()=>{
 const {b,s,owner}=fixture();
 s.add('users',counter);
 const snap=b.snapshot({...accounts});
 assert.deepEqual(snap.team.find((u:any)=>u.id==='counter'),{id:'counter',name:'Counter',role:'Sales Staff',active:true});
 assert.equal(snap.users.length,0,'only the owner sees the team list itself');
 assert.ok(b.snapshot(owner).users.length>=2);
 assert.ok(!('phone' in snap.team[0]));
});

test('Sample team members from the demo copy are removed once; real ones stay',()=>{
 const s=new Store(':memory:');
 initialize(s);
 s.db.prepare('DELETE FROM migrations WHERE version=5').run();
 for(const [id,name] of [['sales','Divya'],['warehouse','Selvam'],['accounts','Revathi']])s.add('users',{id,name,role:'Sales Staff',active:true,email:id+'@example.invalid'});
 s.add('users',{id:'real',name:'Kumar',role:'Sales Staff',active:true,phone:'9876543210'});
 setPassword(s,'real','Farm@Test99');
 s.add('audits',{actorId:'warehouse',action:'stock',at:new Date().toISOString()});
 const r=removeSampleTeam(s);
 assert.deepEqual(r,{removed:2,inactive:1});
 assert.deepEqual(s.all('users').map((u:any)=>[u.id,u.active!==false]).sort(),[['owner',true],['real',true],['warehouse',false]]);
 assert.deepEqual(removeSampleTeam(s),{removed:0,inactive:0},'runs only once');
});
