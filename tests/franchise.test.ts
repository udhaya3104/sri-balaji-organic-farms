import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Store,today,addDays} from '../backend/db.ts';
import {Business} from '../backend/service.ts';
import {initialize,importRecords} from '../backend/import-client.ts';
import {setPassword} from '../backend/auth.ts';
import {Tenants,describe,copyProducts,slug,place} from '../backend/franchise.ts';
import {dump,verifyRestore} from '../backend/backup.ts';
process.env.NODE_ENV='test';
const {createApp}=await import('../backend/server.ts');

// Head Office as it runs live: client records, a loose egg and a box of 6 that uses the loose stock, 600 eggs counted in.
async function server(){
 const store=new Store(':memory:');initialize(store);
 const products=[['7ZANUY46','WHITE EGG',5.3],['RASFVIVS','WHITE EGG 6Pcs Box',75]].map(([productId,name,price])=>({name,productId,price,category:'Eggs',status:'ACTIVE',stockQuantity:100}));
 store.tx(()=>importRecords(store,products,[]));
 store.update('users','owner',{phone:'9876543210',email:'owner@farm.in'});setPassword(store,'owner','Farm@Test99');
 const b=new Business(store),owner=store.get('users','owner');
 const cmd=(action:string,p:any)=>b.command(owner,action,p,randomUUID());
 const warehouseId=cmd('warehouse',{name:'Farm',area:'Redhills'}).id;
 const d=cmd('inventoryDoc',{op:'submit',kind:'Opening',warehouseId,verifiedBy:'Owner',date:today(),division:'Unallocated',
  lines:[{productId:'7ZANUY46',unit:'Piece',qty:600,batch:'A1',packedOn:today(),bestBefore:addDays(today(),20),cost:450}]});
 cmd('inventoryDoc',{id:d.id,version:d.version,op:'approve'});
 const tenants=new Tenants(store);
 const http=createApp(store,{demo:false,ipHeader:'cf-connecting-ip',tenants}).listen(0,'127.0.0.1');
 await new Promise<void>(r=>http.once('listening',()=>r()));
 const base=`http://127.0.0.1:${(http.address() as any).port}`;
 let ip=0;
 const call=async(path:string,{method='GET',body,cookie='',csrf=''}:{method?:string;body?:any;cookie?:string;csrf?:string}={})=>{
  const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','CF-Connecting-IP':`198.51.100.${++ip%250}`,...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const set=r.headers.get('set-cookie');
  return {status:r.status,json:await r.json().catch(()=>({})) as any,cookie:set?set.split(';')[0]:''};
 };
 const signIn=async(login:string,password='Farm@Test99')=>{const r=await call('/api/login',{method:'POST',body:{login,password,force:true}});return {status:r.status,cookie:r.cookie,csrf:r.json.csrf as string,error:r.json.error}};
 const command=(who:{cookie:string;csrf:string},action:string,payload:any)=>call('/api/commands',{method:'POST',body:{action,payload},cookie:who.cookie,csrf:who.csrf});
 const text=async(path:string,cookie:string)=>(await fetch(base+path,{headers:{Cookie:cookie,'CF-Connecting-IP':`198.51.100.${++ip%250}`}})).text();
 const close=()=>new Promise<void>(r=>{http.close(()=>r());tenants.close();store.close()});
 return {store,b,tenants,warehouseId,call,text,signIn,command,close};
}

test('Login IDs come from the business name',()=>{
 assert.equal(slug('Anna Nagar'),'annanagar');assert.equal(slug(' T. Nagar - 2 '),'tnagar2');
});

test('Head Office creates a franchise: its own login, its own empty books, Head Office products without stock',async()=>{
 const s=await server();
 try{
  const hq=await s.signIn('9876543210');assert.equal(hq.status,200);
  const made=await s.command(hq,'franchise',{name:'Anna Nagar',person:'Kumar',phone:'9123456780',area:'Anna Nagar',password:'Farm@Test99'});
  assert.equal(made.status,200,made.json.error);
  const f=made.json.result;
  assert.equal(f.login,'merchant.annanagar');assert.equal(f.status,'Active');
  // Head Office bills the franchise like any customer.
  assert.equal(s.store.get('customers',f.customerId).category,'Franchise');
  assert.equal((await s.command(hq,'franchise',{name:'anna nagar',person:'X',password:'Farm@Test99'})).status,400,'names are unique');
  assert.match((await s.command(hq,'franchise',{name:'Velachery',person:'X',login:'merchant.annanagar',password:'Farm@Test99'})).json.error,/already used/);

  const fo=await s.signIn('Merchant.AnnaNagar');assert.equal(fo.status,200,fo.error);
  const boot=(await s.call('/api/bootstrap',{cookie:fo.cookie})).json;
  assert.equal(boot.tenant.kind,'franchise');assert.equal(boot.tenant.name,'Anna Nagar');assert.equal(boot.user.role,'Owner');
  assert.ok(!boot.permissions.includes('franchises'));assert.ok(boot.permissions.includes('orders')&&boot.permissions.includes('staff'));
  const ws=(await s.call('/api/workspace?page=customers',{cookie:fo.cookie})).json;
  assert.equal(ws.customers.length,0,'none of Head Office\'s customers');
  assert.deepEqual(ws.products.map((p:any)=>p.id).sort(),['7ZANUY46','RASFVIVS'],'same products, same ids');
  assert.equal(ws.stock.find((p:any)=>p.id==='7ZANUY46').onHand,0,'no stock copied');
  assert.equal(ws.settings.name,'Anna Nagar');assert.equal(ws.franchise.headOffice,'SAI BALAJI ORGANIC FARMS');
  assert.equal((await s.call('/api/workspace?page=franchises',{cookie:fo.cookie})).status,403);
  assert.equal((await s.command(fo,'franchise',{name:'Mine',person:'Me',password:'Farm@Test99'})).status,403);
  assert.equal((await s.call('/api/system/backups',{cookie:fo.cookie})).status,403,'backups are Head Office only');

  // One login, one business: a franchise cannot take a Head Office login, nor Head Office a franchise one.
  assert.equal((await s.command(fo,'staff',{name:'Ravi',email:'owner@farm.in',role:'Sales Staff',password:'Farm@Test99'})).status,409);
  assert.equal((await s.command(fo,'staff',{name:'Ravi',email:'ravi.an',role:'Sales Staff',password:'Farm@Test99'})).status,200);
  assert.equal((await s.command(hq,'staff',{name:'Ravi HQ',email:'RAVI.AN',role:'Sales Staff',password:'Farm@Test99'})).status,409);
  const ravi=await s.signIn('ravi.an');assert.equal(ravi.status,200);
  assert.equal((await s.call('/api/bootstrap',{cookie:ravi.cookie})).json.tenant.name,'Anna Nagar');

  // The franchise bills its own customer; Head Office's books do not change.
  const c=(await s.command(fo,'customer',{name:'Lakshmi Stores',phone:'9000000001'})).json.result;
  const hqBills=s.store.all('invoices').length;
  const sale=await s.command(fo,'checkout',{customerId:c.id,items:[{productId:'RASFVIVS',qty:2,rate:7500}],method:'UPI'});
  assert.equal(sale.status,200,sale.json.error);
  assert.equal(s.store.all('invoices').length,hqBills);
  assert.equal(s.tenants.store(f.id).all('invoices').length,1);

  // The franchise pays a salary and the rent; Head Office sees them in that franchise's profit & loss, salaries by person.
  const paid=await s.command(fo,'expense',{date:today(),rows:[{category:'Salaries & wages',subcategory:'Ravi',amount:900000},{category:'Rent',amount:1500000}]});
  assert.equal(paid.status,200,paid.json.error);
  assert.equal(s.store.all('expenses').length,0,"Head Office's own expenses are untouched");

  // Head Office sees the franchise's day and its live activity.
  const board=(await s.call('/api/workspace?page=franchises',{cookie:hq.cookie})).json.franchiseBoard;
  assert.equal(board.length,1);assert.equal(board[0].today.billed,15000);assert.equal(board[0].today.bills,1);
  assert.deepEqual(board[0].salaries,[{date:today(),person:'Ravi',amount:900000}]);
  const day=board[0].pnl.find((d:any)=>d.date===today());
  assert.equal(day.sales,15000);assert.deepEqual(day.expenses,{'Salaries & wages':900000,Rent:1500000});
  assert.equal(board[0].team.length,2);
  const feed=(await s.call('/api/franchises/activity',{cookie:hq.cookie})).json.items;
  const billed=feed.find((x:any)=>x.kind==='sale');
  assert.equal(billed.branchName,'Anna Nagar');assert.match(billed.text,/Billed INV-\d+ to Lakshmi Stores · paid by UPI/);assert.equal(billed.amount,15000);
  assert.equal((await s.call('/api/franchises/activity',{cookie:fo.cookie})).status,403);
 }finally{await s.close()}
});

test('Stock request: the franchise only asks; Head Office bills it, sends it by courier, and it is in the franchise\'s stock',async()=>{
 const s=await server();
 try{
  const hq=await s.signIn('9876543210');
  const f=(await s.command(hq,'franchise',{name:'Velachery',person:'Selvi',password:'Farm@Test99'})).json.result;
  const fs=s.tenants.store(f.id),fb=new Business(fs);
  assert.equal(fs.all('suppliers').length,0,'Head Office is not one of the franchise\'s suppliers');
  const fo=await s.signIn('merchant.velachery');
  assert.equal((await s.command(fo,'stockRequest',{lines:[]})).status,400);
  const asked=await s.command(fo,'stockRequest',{lines:[{productId:'RASFVIVS',qty:20},{productId:'7ZANUY46',qty:60}],note:'For the weekend',neededBy:today()});
  assert.equal(asked.status,200,asked.json.error);
  const r=asked.json.result;assert.equal(r.number,'SR-1001');assert.equal(r.status,'Requested');
  assert.equal((await s.call('/api/workspace?page=inventory',{cookie:fo.cookie})).json.hqRequests.length,1);
  assert.equal((await s.call('/api/workspace?page=franchises',{cookie:hq.cookie})).json.stockRequests[0].franchise,'Velachery');
  // Asking is the only thing a franchise does with Head Office.
  for(const action of ['stockRequestDispatch','stockRequestDecline','stockRequestReceive','stockRequestCancel'])
   assert.notEqual((await s.command(fo,action,{id:r.id})).status,200,action);

  // Head Office's app is told what is waiting, to sound the alert; a franchise cannot ask.
  const waitingNow=(await s.call('/api/franchises/waiting',{cookie:hq.cookie})).json.items;
  assert.equal(waitingNow.length,1);assert.equal(waitingNow[0].number,'SR-1001');assert.equal(waitingNow[0].franchise,'Velachery');assert.equal(waitingNow[0].units,80);
  assert.equal((await s.call('/api/franchises/waiting',{cookie:fo.cookie})).status,403);

  // Never more than was asked for.
  const greedy=await s.command(hq,'stockRequestDispatch',{id:r.id,warehouseId:s.warehouseId,courier:'ST Courier',lines:[{productId:'RASFVIVS',qty:21,rate:6000}]});
  assert.equal(greedy.status,400);assert.match(greedy.json.error,/Velachery asked for 20 Box of WHITE EGG 6Pcs Box/);

  // Loose eggs and boxes of 6 are one stock: the send is checked as a whole, and the refusal says what it adds up to.
  const hb=new Business(s.store),have=hb.stock('7ZANUY46',s.warehouseId).available;
  hb.movement('7ZANUY46',s.warehouseId,150-have,'Adjustment','Leave 150 eggs');
  const short=await s.command(hq,'stockRequestDispatch',{id:r.id,warehouseId:s.warehouseId,courier:'ST Courier',lines:[{productId:'RASFVIVS',qty:20,rate:6000},{productId:'7ZANUY46',qty:60,rate:1000}]});
  assert.equal(short.status,400);assert.match(short.json.error,/has 150 Piece of WHITE EGG\. This send needs 180 \(WHITE EGG 6Pcs Box 20 × 6, WHITE EGG 60\)\. Send less\./);
  hb.movement('7ZANUY46',s.warehouseId,have-150,'Adjustment','Put back');

  // Head Office sends 18 boxes and 60 eggs at the franchise rates, with ₹200 courier charges.
  const before=new Business(s.store).stock('7ZANUY46',s.warehouseId).onHand;
  const sent=await s.command(hq,'stockRequestDispatch',{id:r.id,warehouseId:s.warehouseId,courier:'ST Courier',tracking:'LR 4521',charges:20000,
   lines:[{productId:'RASFVIVS',qty:18,rate:6000},{productId:'7ZANUY46',qty:60,rate:1000}]});
  assert.equal(sent.status,200,sent.json.error);
  const d=sent.json.result;assert.equal(d.status,'Sent');assert.equal(d.dispatch.courier,'ST Courier');assert.equal(d.delivered.location,'Velachery store');
  const billed=18*6000+60*1000+20000;
  assert.equal(d.dispatch.amount,billed);
  assert.equal(new Business(s.store).stock('7ZANUY46',s.warehouseId).onHand,before-18*6-60,'Head Office stock left');
  assert.equal(new Business(s.store).exposure(f.customerId),billed,'the franchise owes it to Head Office');
  assert.equal((await s.command(hq,'stockRequestDispatch',{id:r.id,warehouseId:s.warehouseId,courier:'X',lines:[]})).status,400,'sent only once');
  assert.equal((await s.call('/api/franchises/waiting',{cookie:hq.cookie})).json.items.length,0,'nothing waiting once sent');
  // It shows in Head Office's Deliveries as on its way by courier, from which store to which franchise.
  const trip=s.store.get('orders',d.dispatch.orderId);
  assert.equal(trip.delivery.status,'Dispatched');assert.equal(trip.delivery.courier,'ST Courier');assert.equal(trip.delivery.tracking,'LR 4521');
  assert.equal(trip.delivery.from,'Farm');assert.equal(trip.delivery.to,'Velachery');assert.equal(trip.delivery.stockRequest,'SR-1001');
  assert.equal(d.dispatch.from,'Farm');
  // The form sends the time to the minute (India time), the same minute as the send.
  const arrived=await s.command(hq,'deliverOrder',{id:trip.id,at:new Date(Date.now()+330*60_000).toISOString().slice(0,16),note:'Courier confirmed'});
  assert.equal(arrived.status,200,arrived.json.error);assert.equal(arrived.json.result.delivery.status,'Delivered');

  // It is in the franchise's stock at once, boxes as loose eggs, costed at the bill with the courier charges spread over it.
  assert.equal(fb.stock('7ZANUY46').onHand,18*6+60);
  const moves=fs.all('movements');
  assert.equal(moves.length,1);assert.equal(moves[0].type,'Receipt from Head Office');assert.equal(moves[0].ref,'SR-1001');
  assert.ok(Math.abs(moves[0].value-billed)<moves[0].qty,'stock value is what Head Office billed');
  assert.equal(fs.all('bills').length+fs.all('stock_docs').length,0,'no supplier bill or goods receipt in the franchise\'s purchases');
  // Selling it carries that cost into the franchise's profit & loss.
  const c=(await s.command(fo,'customer',{name:'Lakshmi Stores',phone:'9000000001'})).json.result;
  assert.equal((await s.command(fo,'checkout',{customerId:c.id,items:[{productId:'RASFVIVS',qty:2,rate:7500}],method:'Cash'})).status,200);
  // The franchise's bill shows its own FSSAI licence, never the packing licence its copies of Head Office's products carry.
  s.store.update('products','RASFVIVS',{fssai:'12424023001453'});fs.update('products','RASFVIVS',{fssai:'12424023001453'});
  const slip=()=>s.text('/api/invoices/'+fs.all('invoices').at(-1)!.id+'/print',fo.cookie);
  assert.doesNotMatch(await slip(),/FSSAI/);
  const details={name:'Velachery',owner:'Selvi',phone:'',address:'',email:'',traySize:30,quietStart:20,quietEnd:8};
  assert.equal((await s.command(fo,'settings',{...details,fssai:'12345'})).status,400);
  assert.equal((await s.command(fo,'settings',{...details,fssai:'2233 4455 6677 88'})).status,200);
  assert.match(await slip(),/FSSAI Lic\. No\. 22334455667788/);
  assert.match(await s.text('/api/invoices/'+d.dispatch.invoiceId+'/print',hq.cookie),/FSSAI Lic\. No\. 12424023001453/,'Head Office still prints the licence on its labels');
  const board=(await s.call('/api/workspace?page=franchises',{cookie:hq.cookie})).json.franchiseBoard;
  assert.equal(board[0].pnl.find((x:any)=>x.date===today()).cogs,12*moves[0].costPaise);
  const feed=(await s.call('/api/franchises/activity',{cookie:hq.cookie})).json.items;
  assert.ok(feed.some((x:any)=>x.branch==='main'&&/Sent stock to Velachery · SR-1001 · ST Courier/.test(x.text)));
  assert.ok(feed.some((x:any)=>x.branch===f.id&&/Asked Head Office for stock · SR-1001/.test(x.text)));
  assert.ok(fs.all('audits').some(x=>x.action==='Stock from Head Office'&&x.actor.startsWith('Head Office (')),"the franchise's log records it");

  // Head Office can decline a request, with a reason the franchise sees.
  const second=(await s.command(fo,'stockRequest',{lines:[{productId:'7ZANUY46',qty:5}]})).json.result;
  assert.equal((await s.command(hq,'stockRequestDecline',{id:second.id})).status,400,'a reason is needed');
  assert.equal((await s.command(hq,'stockRequestDecline',{id:second.id,reason:'Out of stock'})).json.result.status,'Declined');

  // Franchises from before this rule: stock sent but not yet counted in goes in at start-up, and Head Office stops
  // being their supplier.
  const old=(await s.command(fo,'stockRequest',{lines:[{productId:'7ZANUY46',qty:5}]})).json.result;
  s.store.update('stock_requests',old.id,{status:'Dispatched',lines:[{...old.lines[0],sent:5,rate:1000}],
   dispatch:{courier:'Own van',charges:0,amount:5000,invoiceNumber:'INV-OLD',at:new Date().toISOString(),by:'Owner',lots:[]}});
  fs.add('suppliers',{id:'head-office',name:'SAI BALAJI ORGANIC FARMS',headOffice:true,active:true});
  s.tenants.tidy();
  assert.equal(s.store.get('stock_requests',old.id).status,'Sent');
  assert.equal(fb.stock('7ZANUY46').onHand,18*6+60-12+5);
  assert.equal(fs.all('suppliers').length,0);
  s.tenants.tidy();
  assert.equal(fb.stock('7ZANUY46').onHand,18*6+60-12+5,'only once');

  // The nightly backup carries the franchise's own database and restores it.
  const all=dump(s.store);all.franchises={[f.id]:dump(fs)};
  const check=verifyRestore(all);
  assert.equal(check.ok,true,check.mismatches.join());
 }finally{await s.close()}
});

test('The Head Office owner can look inside a franchise, read only, and pausing a franchise signs everyone out',async()=>{
 const s=await server();
 try{
  const hq=await s.signIn('9876543210');
  const f=(await s.command(hq,'franchise',{name:'Adyar',person:'Mani',password:'Farm@Test99'})).json.result;
  const fo=await s.signIn('merchant.adyar');
  assert.equal((await s.call('/api/franchises/view',{method:'POST',body:{id:f.id},cookie:fo.cookie,csrf:fo.csrf})).status,403);
  assert.equal((await s.call('/api/franchises/view',{method:'POST',body:{id:f.id},cookie:hq.cookie,csrf:hq.csrf})).status,200);
  const boot=(await s.call('/api/bootstrap',{cookie:hq.cookie})).json;
  assert.equal(boot.tenant.viewing,true);assert.equal(boot.tenant.name,'Adyar');assert.ok(!boot.permissions.includes('franchises'));
  const ws=(await s.call('/api/workspace?page=orders',{cookie:hq.cookie})).json;
  assert.equal(ws.settings.name,'Adyar');assert.deepEqual(ws.permissions.write,[]);
  const blocked=await s.command(hq,'customer',{name:'Nope',phone:'9000000002'});
  assert.equal(blocked.status,403);assert.match(blocked.json.error,/read only/);
  assert.equal((await s.call('/api/franchises/view',{method:'POST',body:{id:null},cookie:hq.cookie,csrf:hq.csrf})).status,200);
  assert.equal((await s.call('/api/bootstrap',{cookie:hq.cookie})).json.tenant.kind,'hq');

  // Head Office resets the franchise owner's password; the franchise's log says so.
  const reset=await s.command(hq,'franchiseMember',{franchiseId:f.id,userId:'owner',password:'New@Pass123'});
  assert.equal(reset.status,200,reset.json.error);
  assert.equal((await s.call('/api/bootstrap',{cookie:fo.cookie})).status,401,'old sessions end');
  assert.equal((await s.signIn('merchant.adyar')).status,401);
  const back=await s.signIn('merchant.adyar','New@Pass123');assert.equal(back.status,200);
  assert.ok(s.tenants.store(f.id).all('audits').some(a=>a.action==='Password reset by Head Office'));
  assert.match((await s.command(hq,'franchiseMember',{franchiseId:f.id,userId:'owner',active:false})).json.error,/only owner/);

  // Pause: signed out at once, cannot sign in; resume brings them back.
  assert.equal((await s.command(hq,'franchise',{id:f.id,status:'Paused',reason:'Fees pending'})).json.result.status,'Paused');
  const out=await s.call('/api/bootstrap',{cookie:back.cookie});
  assert.equal(out.status,401);assert.match(out.json.error,/paused/);
  assert.equal((await s.signIn('merchant.adyar','New@Pass123')).status,403);
  await s.command(hq,'franchise',{id:f.id,status:'Active'});
  assert.equal((await s.signIn('merchant.adyar','New@Pass123')).status,200);

  // Switches in Franchise Settings apply to every franchise.
  const cfg=await s.command(hq,'franchiseSettings',{prefix:'shop.',price:'cost',off:['whatsapp','campaigns','bogus']});
  assert.deepEqual(cfg.json.result.off,['whatsapp','campaigns']);
  const again=await s.signIn('merchant.adyar','New@Pass123');
  const perms=(await s.call('/api/bootstrap',{cookie:again.cookie})).json.permissions;
  assert.ok(!perms.includes('whatsapp')&&!perms.includes('campaigns')&&perms.includes('orders'));
  assert.equal((await s.command(hq,'franchise',{name:'Porur',person:'Arun',password:'Farm@Test99'})).json.result.login,'shop.porur');
 }finally{await s.close()}
});

test('Products are shared with franchises by id; the activity log reads in plain words',()=>{
 const hq=new Store(':memory:'),fr=new Store(':memory:');
 try{
  hq.add('products',{id:'a',name:'Egg',pricePaise:500,staged:26567});hq.add('products',{id:'b',name:'Old',deletedAt:'2026-01-01'});
  hq.add('products',{id:'base',name:'Loose',deletedAt:'2026-01-01'});hq.add('products',{id:'pack',name:'Box',stockId:'base',pricePaise:3000});
  assert.deepEqual(copyProducts(hq,fr,false),{added:3,updated:0});
  assert.deepEqual(fr.all('products').map(p=>p.id).sort(),['a','base','pack'],'a pack keeps its loose stock item; trash stays behind');
  assert.equal(fr.get('products','base').deletedAt,undefined);
  assert.equal(fr.get('products','a').staged,undefined,"Head Office's import counts stay at Head Office");
  hq.update('products','a',{pricePaise:550});
  assert.deepEqual(copyProducts(hq,fr,false),{added:0,updated:0});
  assert.deepEqual(copyProducts(hq,fr,true),{added:0,updated:1});assert.equal(fr.get('products','a').pricePaise,550);
 }finally{hq.close();fr.close()}
 const name=()=> 'Lakshmi';
 assert.equal(describe({action:'checkout',after:{invoiceNumber:'INV-1001',customerId:'c',amount:900,paidNow:400,onCredit:500,payMethod:'Cash'}},name)!.text,'Billed INV-1001 to Lakshmi · Cash ₹4, rest on credit');
 assert.equal(describe({action:'Before checkout',after:{}},name),null);
 assert.equal(describe({action:'reversePayment',after:{amount:5}},name)!.text,'Payment reversed');
 assert.equal(describe({action:'closeTrip',after:{number:'T-1'}},name)!.text,'Close trip T-1');
});

// Live layout: Head Office in one PostgreSQL schema, each franchise in its own "fr_<id>" schema of the same database.
test('On PostgreSQL each franchise gets its own schema, found again after a restart',{skip:!process.env.TEST_DATABASE_URL&&'set TEST_DATABASE_URL to run on PostgreSQL'},()=>{
 const url=process.env.TEST_DATABASE_URL!,hqSchema='t_'+randomUUID().replaceAll('-','');
 const hq=new Store(url,{schema:hqSchema});initialize(hq);setPassword(hq,'owner','Farm@Test99');
 let tenants=new Tenants(hq),id='';
 try{
  const owner=hq.get('users','owner');
  const f=tenants.business('main').command(owner,'franchise',{name:'Porur',person:'Selvi',password:'Farm@Test99'},randomUUID());
  id=f.id;
  const s=tenants.store(id);
  assert.equal(s.dialect,'postgres');assert.equal(s.schema,'fr_'+id);
  assert.equal(s.get('users','owner').email,'merchant.porur');
  assert.equal(hq.all('users').some(u=>u.email==='merchant.porur'),false,'the login lives only in the franchise schema');
  // A restart opens the same schema again and the sign-in directory finds the franchise login.
  tenants.close();tenants=new Tenants(hq);
  assert.equal(tenants.tenantOf('merchant.porur'),id);
  assert.equal(tenants.store(id).get('settings','business').name,'Porur');
 }finally{
  tenants.close();
  hq.db.exec(`DROP SCHEMA IF EXISTS "fr_${id||'none'}" CASCADE`);
  hq.db.exec(`DROP SCHEMA IF EXISTS "${hqSchema}" CASCADE`);
  hq.close();
 }
});

test('A delivery address names the area once',()=>{
 assert.equal(place('12, Arcot Road, Porur','Porur'),'12, Arcot Road, Porur');
 assert.equal(place('12, Arcot Road, Porur','porur, Chennai'),'12, Arcot Road, Porur, Chennai');
 assert.equal(place('12, Arcot Road','Porur'),'12, Arcot Road, Porur');
 assert.equal(place('','Anna Nagar, Chennai'),'Anna Nagar, Chennai');
 assert.equal(place('',''),'');
});
