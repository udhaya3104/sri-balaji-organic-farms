import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import {Store,today,addDays} from '../backend/db.ts';
import {initialize} from '../backend/import-client.ts';
import {Business} from '../backend/service.ts';

function setup(){
 const s=new Store(':memory:');initialize(s);
 const b=new Business(s),a=s.get('users','owner');
 const cmd=(action:string,p:any,user=a,key=randomUUID())=>b.command(user,action,p,key);
 const warehouseId=cmd('warehouse',{name:'Farm store',area:'Main'}).id;
 const productId=cmd('product',{name:'White',category:'Eggs',baseUnit:'Piece',sellingUnit:'Piece',pack:1,conversion:1,pricePaise:530,status:'ACTIVE'}).id;
 const d=cmd('inventoryDoc',{op:'submit',kind:'Opening',warehouseId,verifiedBy:'Owner',date:today(),division:'Unallocated',
  lines:[{productId,unit:'Piece',qty:5000,batch:'A1',packedOn:today(),bestBefore:addDays(today(),20),cost:450}]});
 cmd('inventoryDoc',{id:d.id,version:d.version,op:'approve'});
 // Imported customers carry only a name and a mobile number.
 const imported=(name:string,phone:string)=>s.add('customers',{code:'CUS-00'+phone.slice(-1),name,phone,person:'',area:'',address:'',category:'',consent:false,paused:true,active:true,
  legacy:{totalOrders:3,orderAmount:900,loyaltyPoints:0,ledger:'0.00'},creditLimit:null,terms:null,defaultPrice:null,interval:null,notes:''});
 const sale=(customerId:string,qty:number,extra:any={})=>cmd('order',{customerId,items:[{productId,qty,rate:530,warehouseId}],counterSale:true,...extra});
 const staff=(role:string)=>s.add('users',{name:role,role,active:true});
 return {s,b,a,cmd,imported,sale,staff};
}

test('Imported customers can be edited, may share a name, and keep their old totals',()=>{
 const {s,cmd,imported}=setup();
 const one=imported('Murugan Store','9876500001'),two=imported('Murugan Store','9876500002');
 const edited=cmd('customer',{id:two.id,name:'Murugan Store',phone:'+91 98765 00002',category:'Shop',area:'Perambur'});
 assert.equal(edited.area,'Perambur');
 assert.equal(edited.phone,'9876500002');
 assert.equal(edited.legacy.totalOrders,3);
 assert.equal(edited.code,two.code);
 assert.throws(()=>cmd('customer',{id:two.id,name:'Other',phone:'98765 00001'}),/belongs to Murugan Store/);
 assert.throws(()=>cmd('customer',{name:'',phone:'9876500009'}),/Customer name is required/);
 assert.throws(()=>cmd('customer',{name:'Short',phone:'12345'}),/10–15 digit/);
 const fresh=cmd('customer',{name:'New Bakery',phone:'9876500003',category:'Bakery'});
 assert.equal(fresh.code,'CUS-003');
 assert.equal(fresh.creditLimit,null);
 assert.equal(s.get('customers',one.id).name,'Murugan Store');
 // A stale form cannot overwrite a newer edit.
 assert.throws(()=>cmd('customer',{id:two.id,version:0,name:'Murugan Store',phone:'9876500002'}),/changed by someone else/);
});

test('Credit is checked only when a limit is set',()=>{
 const {cmd,imported,sale}=setup();
 const c=imported('Velan Store','9876500011');
 assert.equal(sale(c.id,100).status,'Delivered');
 cmd('customer',{id:c.id,name:c.name,phone:c.phone,creditLimit:60000});
 assert.throws(()=>sale(c.id,100),/credit limit exceeded/);
 assert.equal(sale(c.id,100,{overrideReason:'Owner approved'}).status,'Delivered');
});

test('Archive closes open follow-ups and restore brings the customer back, both written to notes',()=>{
 const {s,cmd,imported}=setup();
 const c=imported('Anbu Traders','9876500021');
 cmd('task',{customerId:c.id,title:'Call for reorder',due:today()});
 cmd('customerArchive',{id:c.id,reason:'Shop closed'});
 const archived=s.get('customers',c.id);
 assert.equal(archived.active,false);
 assert.equal(s.all('tasks')[0].status,'Closed');
 assert.throws(()=>cmd('task',{customerId:c.id,title:'Call',due:today()}),/Restore this customer/);
 assert.throws(()=>cmd('customerArchive',{id:c.id}),/already archived/);
 cmd('customerRestore',{id:c.id});
 cmd('customerNote',{customerId:c.id,text:'Reopened at the new address'});
 const log=s.get('customers',c.id).log.map((e:any)=>e.kind+': '+e.text);
 assert.equal(s.all('tasks')[0].outcome,'Customer archived');
 assert.deepEqual(log,['archive: Archived: Shop closed','restore: Restored to active customers','note: Reopened at the new address']);
});

test('One open follow-up per customer: replacing it asks what happened and logs the answer',()=>{
 const {s,b,a,cmd,imported,sale}=setup();
 const c=imported('Selvi Mess','9876500031');
 const first=cmd('task',{customerId:c.id,title:'Ask about weekly order',due:today()});
 assert.throws(()=>cmd('task',{customerId:c.id,title:'Price update',due:addDays(today(),2)}),/already has a follow-up: “Ask about weekly order”/);
 const second=cmd('task',{customerId:c.id,title:'Price update',due:addDays(today(),2),outcome:'No answer, try again Friday'});
 assert.equal(s.get('tasks',first.id).status,'Closed');
 assert.equal(s.get('tasks',first.id).outcome,'No answer, try again Friday');
 assert.equal(second.replaces,first.id);
 assert.equal(s.all('tasks').filter((t:any)=>!['Closed','Order Created'].includes(t.status)).length,1);
 assert.match(s.get('customers',c.id).log.at(-1).text,/No answer, try again Friday/);

 assert.throws(()=>cmd('taskUpdate',{id:second.id,op:'reschedule',due:addDays(today(),-3)}),/today or a later date/);
 assert.equal(cmd('taskUpdate',{id:second.id,op:'reschedule',due:addDays(today(),5),note:'Busy this week'}).due,addDays(today(),5));
 assert.throws(()=>cmd('taskUpdate',{id:second.id,op:'done',outcome:''}),/What happened is required/);
 const next=cmd('taskUpdate',{id:second.id,op:'done',outcome:'Agreed new rate',next:{title:'Confirm first order',due:addDays(today(),7)}});
 assert.equal(next.title,'Confirm first order');
 assert.equal(s.get('tasks',second.id).status,'Closed');

 // A sale closes the open follow-up with the order number.
 const o=sale(c.id,30);
 assert.equal(s.get('tasks',next.id).status,'Order Created');
 assert.match(s.get('tasks',next.id).outcome,new RegExp(o.number));

 // The reorder check never adds a second open follow-up.
 cmd('task',{customerId:c.id,title:'Manual call',due:today()});
 cmd('customer',{id:c.id,name:c.name,phone:c.phone,interval:1});
 s.update('customers',c.id,{paused:false});
 b.generateFollowups(a,true);
 assert.equal(s.all('tasks').filter((t:any)=>t.customerId===c.id&&!['Closed','Order Created'].includes(t.status)).length,1);
});

test('Customer roles: sales can edit and plan follow-ups, accounts can only read',()=>{
 const {cmd,imported,staff}=setup();
 const c=imported('Kavin Store','9876500041');
 const sales=staff('Sales Staff'),accounts=staff('Accountant'),support=staff('Support Staff');
 assert.equal(cmd('customerNote',{customerId:c.id,text:'Prefers evening delivery'},sales).log.length,1);
 assert.ok(cmd('task',{customerId:c.id,title:'Call',due:today()},support).id);
 assert.throws(()=>cmd('customerNote',{customerId:c.id,text:'x'},accounts),/Access denied/);
 assert.throws(()=>cmd('customerArchive',{id:c.id},support),/Access denied/);
});
