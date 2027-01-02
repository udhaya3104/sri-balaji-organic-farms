import {consume,restore,finishSale,writeMove,inventoryDoc,receiveWholeOrder,inventorySnapshot,local,scope,lots,rules,canCost} from './inventory.ts';
import {pnlDays} from './pnl.ts';
import {saveCustomer,archiveCustomer,restoreCustomer,addNote,scheduleFollowup,updateFollowup,withinCredit,isOpen} from './customers.ts';
import {projectLots,roundQty,total} from '../src/app/stock-model.ts';
import {todayBoard} from '../src/app/dashboard-model.ts';
import {saveVariant,checkLocation,inventoryUnit,deleteProducts,restoreProducts,bulkEditProducts} from './catalogue.ts';
import {Store,DomainError,requireThat,integer,text,today,addDays,type Row,tables} from './db.ts';
import {checkout,dispatchOrder,deliverOrder,PREPAID,phone10} from './checkout.ts';
import {addExpenses,editExpense,saveExpenseCategories,voidExpense,cashEntry,cashCount,voidCashEntry} from './finance.ts';
import {purchaseOrder,supplierBill,voidBill,paySupplier,applyCredit,reverseSupplierPayment,billBalance,purchasingSnapshot,nextNumber,receivable,refreshOrder} from './purchasing.ts';
import {mobile,loginId,checkPassword,setPassword,endSessions,canSignIn} from './auth.ts';

export const modules=['dashboard','customers','orders','deliveries','inventory','purchases','suppliers','payments','expenses','follow-ups','whatsapp','campaigns','automations','reports','staff','settings','franchises'];

export const roles:Record<string,{view:string[];write:string[]}>={

 'Franchise Admin':{view:['dashboard','orders','inventory','customers'],write:['orders','inventory','customers']},
 Owner:{view:modules,write:modules},

 'Sales Manager':{view:modules.filter(x=>!['staff','settings','franchises'].includes(x)),write:['customers','orders','follow-ups','whatsapp','campaigns','automations']},

 'Sales Staff':{view:['dashboard','customers','orders','inventory','follow-ups','whatsapp'],write:['customers','orders','follow-ups','whatsapp']},

 'Purchase Manager':{view:['dashboard','inventory','purchases','suppliers','reports'],write:['purchases','suppliers']},

 'Warehouse Staff':{view:['dashboard','inventory','orders','deliveries'],write:['inventory']},

 'Dispatch Manager':{view:['dashboard','customers','orders','inventory','deliveries'],write:['deliveries']},

 Accountant:{view:['dashboard','customers','orders','purchases','suppliers','payments','expenses','reports'],write:['payments','expenses']},

 'Support Staff':{view:['dashboard','customers','follow-ups','whatsapp'],write:['follow-ups','whatsapp']}

};

const actionModule:Record<string,string>={franchise:'franchises',franchiseMember:'franchises',franchiseSettings:'franchises',franchiseProducts:'franchises',stockRequestDispatch:'franchises',stockRequestDecline:'franchises',stockRequest:'inventory',checkout:'orders',dispatchOrder:'deliveries',deliverOrder:'deliveries',subscriptionOrder:'orders',inventoryDoc:'inventory',inventoryRules:'settings',product:'settings',deleteProducts:'settings',restoreProducts:'settings',bulkEditProducts:'settings',warehouse:'settings',driver:'deliveries',reviseOrder:'orders',customer:'customers',customerArchive:'customers',customerRestore:'customers',customerNote:'customers',order:'orders',confirmOrder:'orders',cancelOrder:'orders',purchase:'purchases',purchaseOrder:'purchases',receive:'purchases',bill:'purchases',voidBill:'purchases',paySupplier:'payments',applyCredit:'payments',reverseSupplierPayment:'payments',supplier:'suppliers',supplierPayment:'payments',stock:'inventory',transfer:'inventory',trip:'deliveries',dispatch:'deliveries',completeStop:'deliveries',closeTrip:'deliveries',payment:'payments',allocate:'payments',reversePayment:'payments',reconcile:'payments',expense:'expenses',editExpense:'expenses',expenseCategories:'expenses',voidExpense:'expenses',cashEntry:'payments',cashCount:'payments',voidCashEntry:'payments',task:'follow-ups',taskUpdate:'follow-ups',generateFollowups:'follow-ups',message:'whatsapp',simulateMessage:'whatsapp',campaign:'campaigns',campaignRun:'campaigns',campaignPause:'campaigns',automation:'automations',settings:'settings',staff:'staff',return:'inventory',approveCredit:'payments'};

// The owner can switch features on or off for each person; without that, the role decides.
// Team, Settings and Franchises stay with the owner.
export const OWNER_ONLY=['staff','settings','franchises'];
/** What a person may open and change. Two limits are added by the server for the request, never stored:
 *  tenantOff (sections switched off for a whole franchise, and Franchises itself outside Head Office) and
 *  readOnly (the Head Office owner looking inside a franchise). */
export function accessOf(user:Row):{view:string[];write:string[]}{
 const base=roles[user.role]||{view:[],write:[]};
 const own=user.role==='Owner'||!user.access?base:user.access;
 const off:string[]=Array.isArray(user.tenantOff)?user.tenantOff:[];
 if(!off.length&&!user.readOnly)return own;
 return {view:own.view.filter(m=>!off.includes(m)),write:user.readOnly?[]:own.write.filter(m=>!off.includes(m))};
}
export function cleanAccess(role:string,access:any){
 if(access==null)return null;
 requireThat(typeof access==='object'&&Array.isArray(access.view)&&Array.isArray(access.write),'Invalid feature list');
 const allowed=modules.filter(m=>!OWNER_ONLY.includes(m));
 const view=[...new Set(['dashboard',...access.view.map(String).filter((m:string)=>allowed.includes(m))])];
 const write=[...new Set(access.write.map(String).filter((m:string)=>allowed.includes(m)&&view.includes(m)))];
 const base=roles[role];
 // Same as the role: keep following the role.
 if(base&&[...view].sort().join()===[...base.view].sort().join()&&[...write].sort().join()===[...base.write].sort().join())return null;
 return {view:modules.filter(m=>view.includes(m)),write:modules.filter(m=>write.includes(m))};
}
export function can(user:Row,module:string,write=false){return user.active!==false&&!!accessOf(user)[write?'write':'view'].includes(module)}

/** Told of every customer event (order, payment, delivery): WhatsApp's automatic messages listen here. */
const listeners:((b:Business,event:string,customerId:string,key:string)=>void)[]=[];
export function onCustomerEvent(f:(b:Business,event:string,customerId:string,key:string)=>void){listeners.push(f);return()=>{const i=listeners.indexOf(f);if(i>=0)listeners.splice(i,1)}}
export class Business {

 store:Store;
 /** Extra operations plugged in by the server: franchise management at Head Office, stock requests in a franchise. */
 hooks:Record<string,(b:Business,actor:Row,p:any)=>Row>={};

 constructor(store:Store){this.store=store}

 all=(t:string)=>this.store.all(t);

 get=(t:string,id:string)=>this.store.get(t,id);

 add=(t:string,d:any)=>this.store.add(t,d);

 update=(t:string,id:string,d:any)=>this.store.update(t,id,d);

 settings(){return this.get('settings','business')}
 reorderInterval(c:Row){if(c.scheduleMode!=='History')return c.interval||7;const dates=[...new Set<string>(this.all('orders').filter(o=>o.customerId===c.id&&['Delivered','Closed (partial cancellation)'].includes(o.status)).map(o=>o.date))].sort();const gaps=dates.slice(1).map((d,n)=>(Date.parse(d)-Date.parse(dates[n]))/86400000).filter(n=>n>0).sort((a,b)=>a-b);return gaps.length?Math.max(1,Math.round(gaps[Math.floor(gaps.length/2)])):c.interval||7;}

 audit(actor:Row,action:string,record:Row,before:any=null){this.add('audits',{actorId:actor.id,actor:actor.name,action,recordId:record.id,before,after:record,at:new Date().toISOString()})}

 stock(productId:string,warehouseId?:string){const moves=this.all('movements').filter(x=>x.productId===productId&&(!warehouseId||x.warehouseId===warehouseId));const onHand=moves.reduce((a,x)=>a+x.qty,0);const items=this.all('order_items');const reserved=this.all('reservations').filter(r=>{const i=items.find(x=>x.id===r.itemId);return (i?.stockId||i?.productId)===productId&&(!warehouseId||i?.warehouseId===warehouseId)}).reduce((a,x)=>a+x.remaining*(items.find(i=>i.id===x.itemId)?.conversion||1),0);const pool=lots(this.store,productId,warehouseId);
 const expired=total(pool.filter(l=>l.expired),'qty'),held=total(pool,'held');
 return {onHand:roundQty(onHand),reserved:roundQty(reserved+held),available:roundQty(onHand-reserved-expired-held)};}

 cost(productId:string){const p=this.get('products',productId);const incoming=this.all('movements').filter(x=>x.productId===productId&&x.costPaise!==undefined);const qty=incoming.reduce((a,x)=>a+x.qty,0);return qty>0?Math.max(0,Math.round(incoming.reduce((a,x)=>a+x.qty*x.costPaise,0)/qty)):p.costPaise;}

 movement(productId:string,warehouseId:string,qty:number,type:string,ref:string,costPaise?:number){this.get('products',productId);this.get('warehouses',warehouseId);return this.add('movements',{productId,warehouseId,qty,type,ref,costPaise:costPaise??this.cost(productId),date:today()})}

 invoicePaid(invoiceId:string){return this.all('allocations').filter(x=>x.invoiceId===invoiceId&&!this.get('payments',x.paymentId).reversed).reduce((a,x)=>a+x.amount,0)}

 invoiceBalance(i:Row){return i.amount-(i.credit||0)-this.invoicePaid(i.id)}

 supplierBalance(b:Row){return billBalance(this,b)}

 exposure(customerId:string){return this.all('invoices').filter(i=>i.customerId===customerId).reduce((a,i)=>a+this.invoiceBalance(i),0)}

 reservation(itemId:string){return this.all('reservations').find(x=>x.itemId===itemId)}

 // Client records: a product's stock is checked and held only once stock has been posted for it at that location.
 // Until then sales are billed without touching stock, so billing can start before the opening count.
 tracked(stockId:string,warehouseId:string){return this.settings().mode!=='Client records'||this.all('movements').some(m=>m.productId===stockId&&m.warehouseId===warehouseId)}

 message(customerId:string,body:string,eventKey:string,extra:any={}){const c=this.get('customers',customerId);if(!c.consent||c.active===false||c.paused)return null;if(this.all('messages').some(x=>x.eventKey===eventKey))return null;return this.add('messages',{customerId,body,eventKey,direction:'outbound',status:'Simulated queued',date:today(),...extra})}

 notify(event:string,customerId:string,body:string,key:string){const config=this.settings();if(config.automations?.[event]!==false)this.message(customerId,body,key,{event});for(const f of listeners)f(this,event,customerId,key)}

 deriveOrder(orderId:string){const o=this.get('orders',orderId),items=this.all('order_items').filter(i=>i.orderId===orderId);if(o.status==='Draft')return o;const qty=items.reduce((a,i)=>a+i.qty,0),del=items.reduce((a,i)=>a+(i.delivered||0),0),cancelled=items.reduce((a,i)=>a+(i.cancelled||0),0),transit=items.reduce((a,i)=>a+(i.inTransit||0),0);let status='Confirmed';if(cancelled===qty)status='Cancelled';else if(del+cancelled===qty&&transit===0)status=cancelled?'Closed (partial cancellation)':'Delivered';else if(del>0)status='Partially delivered';else if(transit>0)status=transit+del+cancelled===qty?'Dispatched':'Partially dispatched';return this.update('orders',orderId,{status})}

 command(actor:Row,action:string,p:any,key:string){requireThat(action in actionModule,'Unknown operation');requireThat(can(actor,actionModule[action],true)||action==='inventoryDoc'&&can(actor,'purchases',true),'Access denied for this role',403);requireThat(typeof key==='string'&&key.length>=8&&key.length<=100,'An idempotency key is required');return this.store.tx(()=>{if(local(actor)){
 requireThat(actor.warehouseId&&this.get('warehouses',actor.warehouseId).kind==='Franchise','Franchise access denied',403);
 if(action==='customer'&&p.id||action==='order'||action==='checkout')requireThat(scope(actor,this.get('customers',action==='customer'?p.id:p.customerId).warehouseId),'Customer access denied',403);
 if(['confirmOrder','cancelOrder','reviseOrder'].includes(action))requireThat(this.all('order_items').filter(i=>i.orderId===p.id).every(i=>scope(actor,i.warehouseId)),'Order access denied',403);
 requireThat(['customer','order','checkout','confirmOrder','cancelOrder','inventoryDoc','return'].includes(action),'Action denied',403);
 if(action==='return'){
  const line=this.get('order_items',p.itemId);
  requireThat(this.all('order_items').filter(i=>i.orderId===line.orderId).every(i=>scope(actor,i.warehouseId)),'Return access denied',403);
 }
 }
 // A replay check needs the request, but never the password in it.
 const request=JSON.stringify(p?.password?{...p,password:'[hidden]'}:p);
 const cached=this.store.db.prepare('SELECT * FROM idempotency WHERE id=?').get(key) as any;if(cached){requireThat(cached.actor===actor.id&&cached.action===action&&cached.request===request,'Idempotency key was already used with a different request',409);return JSON.parse(cached.response)}const beforeTables:Record<string,string>={inventoryDoc:'stock_docs',purchaseOrder:'purchases',voidBill:'bills',reverseSupplierPayment:'supplier_payments',customer:'customers',customerArchive:'customers',customerRestore:'customers',customerNote:'customers',task:'tasks',dispatchOrder:'orders',deliverOrder:'orders',supplier:'suppliers',product:'products',warehouse:'warehouses',driver:'drivers',staff:'users',confirmOrder:'orders',cancelOrder:'orders',reviseOrder:'orders',dispatch:'trips',completeStop:'stops',closeTrip:'trips',reversePayment:'payments',reconcile:'cash',editExpense:'expenses',voidExpense:'expenses',voidCashEntry:'cash_book',taskUpdate:'tasks',campaignRun:'campaigns',campaignPause:'campaigns',approveCredit:'returns'};const before=p.id&&beforeTables[action]?this.get(beforeTables[action],p.id):action==='settings'||action==='automation'?this.settings():null;const result=this.execute(actor,action,p);this.audit(actor,action,result,before);this.store.db.prepare('INSERT INTO idempotency VALUES(?,?,?,?,?)').run(key,actor.id,action,request,JSON.stringify(result));return result})}

 execute(actor:Row,action:string,p:any):Row {

 if(Object.hasOwn(this.hooks,action))return this.hooks[action](this,actor,p);
 const cfg=this.settings();
 if(action==='inventoryDoc')return inventoryDoc(this,actor,p);
 if(action==='inventoryRules')return rules(this.store,p);
 if(action==='deleteProducts')return deleteProducts(this.store,actor,p);
 if(action==='restoreProducts')return restoreProducts(this.store,actor,p);
 if(action==='bulkEditProducts')return bulkEditProducts(this.store,actor,p);
 if(action==='product'&&(cfg.mode==='Client records'||p.status||p.id&&this.get('products',p.id).status))return saveVariant(this.store,p);
 if(action==='product'){const data={name:text(p.name,'Product name',100),variety:text(p.variety,'Variety',100),pricePaise:integer(p.pricePaise,'Selling price',1),costPaise:integer(p.costPaise,'Default cost',1),reorder:integer(p.reorder,'Reorder threshold'),active:p.active!==false};return p.id?this.update('products',p.id,data):this.add('products',data)}

 if(action==='warehouse'){requireThat(p.id!=='pending','Reserved for unallocated drafts');const old=p.id?this.get('warehouses',p.id):null;
 const kind=p.kind||old?.kind||'Warehouse',ownership=p.ownership||old?.ownership||'Company';
 requireThat(['Store','Warehouse','Franchise'].includes(kind)&&['Company','Independent'].includes(ownership),'Choose location type and ownership');
 if(old&&this.all('users').some(u=>u.warehouseId===p.id&&u.active))requireThat(kind==='Franchise','Reassign franchise users before changing location type');
 if(old&&this.all('movements').some(m=>m.warehouseId===p.id))requireThat((old.ownership||'Company')===ownership,'Cannot change ownership after posting');
 const data={name:text(p.name,'Warehouse name',120),area:text(p.area,'Warehouse area',120),kind,ownership,active:true};return p.id?this.update('warehouses',p.id,data):this.add('warehouses',data)}

 if(action==='driver'){
  // A vehicle with its usual driver. Dispatch picks it from a list and fills the driver's name and mobile.
  const old=p.id?this.get('drivers',p.id):null;
  if(old&&p.active===false)return this.update('drivers',old.id,{active:false});
  const vehicle=text(p.vehicle,'Vehicle number',20).toUpperCase().replace(/\s+/g,' ');
  requireThat(!this.all('drivers').some(d=>d.id!==old?.id&&d.active!==false&&String(d.vehicle||'').replace(/\s/g,'')===vehicle.replace(/\s/g,'')),'This vehicle is already in the list');
  const data={vehicle,name:text(p.name,'Driver name',80),phone:phone10(p.phone,'Driver mobile number'),label:String(p.label||'').trim().slice(0,40),active:true};
  return old?this.update('drivers',old.id,data):this.add('drivers',data);
 }

 if(action==='reviseOrder'){const old=this.get('orders',p.id);requireThat(['Draft','Confirmed'].includes(old.status),'Only an unfulfilled draft or confirmed order may be revised');requireThat(this.all('order_items').filter(i=>i.orderId===old.id).every(i=>!i.inTransit&&!i.delivered),'Order already has fulfillment history');const reason=text(p.revisionReason,'Revision reason');this.execute(actor,'cancelOrder',{id:old.id,reason:'Superseded: '+reason});const replacement=this.execute(actor,'order',{...p,customerId:p.customerId||old.customerId});this.update('orders',replacement.id,{replacesOrderId:old.id,revisionReason:reason});return this.update('orders',old.id,{replacedByOrderId:replacement.id})}

 if(action==='customer')return saveCustomer(this,actor,p,local(actor)?{warehouseId:actor.warehouseId}:{});
 if(action==='supplier'){

  const table='suppliers';const name=text(p.name,'Business name',120),phone=text(p.phone,'Phone',30).replace(/\D/g,'');requireThat(phone.length>=10&&phone.length<=15,'Enter a 10–15 digit phone');requireThat(!this.all(table).some(x=>x.id!==p.id&&x.phone===phone),'A record with this phone already exists',409);

  const duplicate=this.all(table).find(x=>x.id!==p.id&&x.name.toLowerCase()===name.toLowerCase());requireThat(!duplicate,'A business with this name already exists',409);

  const d={...(local(actor)?{warehouseId:actor.warehouseId}:{}),name,phone,person:text(p.person,'Contact person',120),area:text(p.area,'Area',100),address:p.address||p.area,addresses:Array.isArray(p.addresses)?p.addresses:[p.address||p.area],category:p.category||'Shop',consent:p.consent===true,active:p.active!==false,creditLimit:integer(p.creditLimit??10000000,'Credit limit'),terms:integer(p.terms??7,'Payment term days'),interval:integer(p.interval??7,'Reorder interval',1),scheduleMode:p.scheduleMode==='History'?'History':'Manual',notes:String(p.notes||'').slice(0,2000),defaultPrice:integer(p.defaultPrice??650,'Default selling price',1),gst:String(p.gst||'').slice(0,30),paused:p.paused===true};

  if(p.id){const before=this.get(table,p.id);this.audit(actor,'Before '+action,before);return this.update(table,p.id,d)}return this.add(table,d);

 }

 if(action==='customerArchive')return archiveCustomer(this,actor,p);
 if(action==='customerRestore')return restoreCustomer(this,actor,p);
 if(action==='customerNote')return addNote(this,actor,p);

 if(action==='subscriptionOrder'){
  const run=JSON.stringify([text(p.subscriptionId,'Subscription ID',100),validDate(p.occurrence)]);
  const previous=this.all('orders').find(o=>o.subscriptionRun===run);
  if(previous){requireThat(previous.customerId===p.customerId,'Subscription occurrence already processed');return previous}
  const order=this.execute(actor,'order',{...p,draft:false,counterSale:false});
  return this.update('orders',order.id,{subscriptionRun:run});
 }
 if(action==='order'){

  const c=this.get('customers',p.customerId);requireThat(c.active!==false,'Customer is inactive');requireThat(Array.isArray(p.items)&&p.items.length>0&&p.items.length<=30,'Add 1–30 order items');const draft=p.draft===true;

  const its=p.items.map((i:any)=>{const prod=this.get('products',i.productId);
    // A client pack still awaiting unit or price setup may be billed into a draft at an entered rate.
    const setupPending=!!prod.status&&!prod.review&&['ACTIVE','PENDING'].includes(prod.status);
    requireThat(prod.active!==false||setupPending,'Product is inactive');
    requireThat(prod.active!==false||draft,'Finish setting up '+prod.name+' in Product Masters, or save this order as a draft');
    const location=this.get('warehouses',i.warehouseId);requireThat(scope(actor,location.id),'Location access denied',403);
    if(!draft||location.active!==false){
      checkLocation(prod,location);
      if(prod.stockId&&prod.stockId!==prod.id)checkLocation(this.get('products',prod.stockId),location);
    }
    // Staff may bill any positive rate. A rate outside the configured price lists is flagged for audit.
    const rate=integer(i.rate??c.defaultPrice??prod.pricePaise,'Rate for '+prod.name,1);
    const manualRate=![prod.pricePaise,prod.retailPaise,prod.wholesalePaise,prod.distributorPaise,prod.franchisePaise].includes(rate);
    const conversion=prod.conversion||1;
    const unitCost=this.cost(prod.stockId||prod.id);
    return {productId:prod.id,productName:prod.name,description:prod.description,stockId:prod.stockId||prod.id,
      conversion,stockCost:unitCost,sellingUnit:prod.sellingUnit,pack:prod.pack,warehouseId:i.warehouseId,qty:integer(i.qty,'Quantity',1),rate,manualRate,listRate:prod.pricePaise??null,delivered:0,inTransit:0,cancelled:0,costPaise:unitCost==null?null:unitCost*conversion,traySize:prod.sellingUnit?1:cfg.traySize}});

  const subtotal=its.reduce((a:number,i:any)=>a+i.qty*i.rate,0),discount=integer(p.discount||0,'Discount'),charges=integer(p.charges||0,'Charges'),tax=integer(p.tax||0,'Tax');requireThat(discount<=subtotal,'Discount cannot exceed subtotal');const amount=subtotal-discount+charges+tax;

  const override=actor.role==='Owner'&&!!p.overrideReason;const counterPaid=Math.min(amount,Number(p[PREPAID])||0);requireThat(withinCredit(this,c,amount-counterPaid)||(actor.role==='Owner'&&override)||draft,'Customer credit limit exceeded. Owner approval with a reason is required');

  const o=this.add('orders',{customerId:c.id,number:`SO-${Math.max(1000,...this.all('orders').map(o=>Number(o.number.replace('SO-',''))||1000))+1}`,date:validDate(p.date||today()),deliveryDate:validDate(p.deliveryDate||today()),status:'Draft',subtotal,discount,charges,tax,amount,notes:String(p.notes||''),address:p.address||c.address,terms:c.terms,actorId:actor.id,counterPaid,overrideReason:override?text(p.overrideReason,'Override reason'):null});

  for(const i of its)this.add('order_items',{...i,orderId:o.id});

  if(!draft){this.confirm(o.id,actor);if(p.counterSale===true)finishSale(this,actor,o.id)}return this.get('orders',o.id);

 }

 if(action==='checkout')return checkout(this,actor,p);
 if(action==='dispatchOrder')return dispatchOrder(this,actor,p);
 if(action==='deliverOrder')return deliverOrder(this,actor,p);
 if(action==='confirmOrder'){this.confirm(p.id,actor);return this.get('orders',p.id)}

 if(action==='cancelOrder'){

  const o=this.get('orders',p.id);requireThat(!['Cancelled','Delivered','Closed (partial cancellation)'].includes(o.status),'This order cannot be cancelled');const reason=text(p.reason,'Cancellation reason');const items=this.all('order_items').filter(i=>i.orderId===o.id);requireThat(items.every(i=>!i.inTransit),'Reconcile all in-transit quantities before cancelling remaining items');let cancelValue=0;

  for(const i of items){const q=i.qty-i.delivered-i.cancelled;cancelValue+=q*i.rate;this.update('order_items',i.id,{cancelled:i.cancelled+q});const r=this.reservation(i.id);if(r)this.update('reservations',r.id,{remaining:0});if(r)writeMove(this.store,actor,{productId:i.stockId||i.productId,warehouseId:i.warehouseId,qty:0,type:'Reservation release',ref:o.number,reserveDelta:-q*(i.conversion||1),itemId:i.id,orderId:o.id})}

  const inv=this.all('invoices').find(i=>i.orderId===o.id);if(inv){const credit=Math.round(o.amount*(cancelValue/o.subtotal));requireThat(inv.amount-(inv.credit||0)-credit>=this.invoicePaid(inv.id),'Reverse allocated payments before cancelling this amount');this.update('invoices',inv.id,{credit:(inv.credit||0)+credit,creditReason:reason})}this.update('orders',o.id,{cancelReason:reason});if(o.status==='Draft')return this.update('orders',o.id,{status:'Cancelled'});this.deriveOrder(o.id);this.notify('order',o.customerId,`Order ${o.number}: remaining eggs cancelled. ${reason}`,'cancel:'+o.id);return this.get('orders',o.id);

 }

 if(action==='stock'){
  if(cfg.mode==='Client records')requireThat(actor.role==='Owner'&&p.type==='Opening balance','Use a stock document for approval',403);
  inventoryUnit(this.store,p.productId,p.warehouseId);
  requireThat(p.costPaise!=null||this.cost(p.productId)!=null,'Confirm cost per base unit');

  const qty=integer(Math.abs(Number(p.qty)),'Quantity',1)*(Number(p.qty)<0?-1:1);requireThat(['Opening balance','Adjustment','Damage'].includes(p.type),'Invalid stock event');const reason=text(p.reason,'Stock movement reason');requireThat(p.type!=='Damage'||qty<0,'Damage must be a negative quantity');if(qty<0)requireThat(this.stock(p.productId,p.warehouseId).available>=-qty,'Cannot remove reserved or unavailable eggs');const cost=integer(p.costPaise??this.cost(p.productId),'Cost');
  if(cfg.mode==='Client records'&&p.type==='Opening balance'){
   const cutoff=validDate(p.cutoff),packedOn=validDate(p.packedOn),bestBefore=validDate(p.bestBefore);
   requireThat(p.verified==='on'&&qty>0&&cutoff<=today()&&packedOn<=cutoff&&bestBefore>=cutoff,'Verify positive count, branch, units and batch dates');
   const batch=text(p.batch,'Batch number');
   const prior=this.all('movements').filter(m=>m.productId===p.productId&&m.warehouseId===p.warehouseId);
   requireThat(!prior.some(m=>m.type!=='Opening balance'||m.batch===batch||m.date!==cutoff),'Opening balance already posted or stock has moved');
   const result=writeMove(this.store,actor,{productId:p.productId,warehouseId:p.warehouseId,qty,type:p.type,ref:reason,costPaise:cost,date:cutoff,batch,packedOn,bestBefore,source:'Opening',lot:crypto.randomUUID()});
   this.update('products',p.productId,{opened:true});
   return result;
  }
  return this.movement(p.productId,p.warehouseId,qty,p.type,reason,cost);

 }

 if(action==='transfer'){requireThat(cfg.mode!=='Client records','Use an approved transfer');inventoryUnit(this.store,p.productId,p.from);inventoryUnit(this.store,p.productId,p.to);const qty=integer(p.qty,'Transfer eggs',1);requireThat(p.from!==p.to,'Choose different warehouses');requireThat(this.stock(p.productId,p.from).available>=qty,'Insufficient available stock');this.movement(p.productId,p.from,-qty,'Transfer out',p.to);return this.movement(p.productId,p.to,qty,'Transfer in',p.from)}

 if(action==='purchase'){

  this.get('suppliers',p.supplierId);requireThat(Array.isArray(p.items)&&p.items.length,'Add purchase items');const its=p.items.map((i:any)=>({productId:inventoryUnit(this.store,i.productId,i.warehouseId).id,warehouseId:this.get('warehouses',i.warehouseId).id,qty:integer(i.qty,'Egg quantity',1),rate:integer(i.rate,'Purchase rate',1),received:0,rejected:0,damaged:0}));const po=this.add('purchases',{supplierId:p.supplierId,number:nextNumber(this.all('purchases'),'PO'),date:validDate(p.date||today()),expectedDate:validDate(p.expectedDate||today()),status:'Ordered',amount:its.reduce((a:number,i:any)=>a+i.qty*i.rate,0),notes:String(p.notes||''),invoiceRef:String(p.invoiceRef||'')});for(const i of its)this.add('purchase_items',{...i,purchaseId:po.id});return po;

 }

 if(action==='receive'){

  const i=this.get('purchase_items',p.itemId),po=this.get('purchases',i.purchaseId);requireThat(receivable(po)&&!i.removed,'This purchase order is not open for receiving');const accepted=integer(p.accepted,'Accepted eggs'),rejected=integer(p.rejected||0,'Rejected eggs'),damaged=integer(p.damaged||0,'Damaged eggs');const qty=accepted+rejected+damaged;requireThat(qty>0&&i.received+i.rejected+i.damaged+qty<=i.qty,'Receipt must not exceed remaining ordered quantity');const product=inventoryUnit(this.store,i.productId,i.warehouseId);
  const packedOn=p.packedOn?validDate(p.packedOn):null,bestBefore=p.bestBefore?validDate(p.bestBefore):null;
  requireThat(!product.status||(p.batch&&packedOn&&bestBefore),'Enter batch, packed-on and best-before dates');
  requireThat(!packedOn||!bestBefore||packedOn<=bestBefore,'Check batch dates');
  const r=this.add('receipts',{packedOn,bestBefore,purchaseId:po.id,itemId:i.id,accepted,rejected,damaged,batch:text(p.batch||'LOT-'+Date.now(),'Batch'),date:today()});this.update('purchase_items',i.id,{received:i.received+accepted,rejected:i.rejected+rejected,damaged:i.damaged+damaged});if(accepted)this.movement(i.stockId||i.productId,i.warehouseId,accepted,'Purchase receipt',r.id,i.rate);refreshOrder(this,po.id,actor);return r;

 }

 if(action==='bill')return supplierBill(this,actor,p);
 if(action==='purchaseOrder'){
  const po=purchaseOrder(this,actor,p);
  // "Add to stock now": the goods arrived with the order, so the stock goes in at once.
  if(p.receiveNow===true&&(p.op||'save')==='save'&&po.status==='Ordered'){receiveWholeOrder(this,actor,po.id,{invoice:p.reference,setup:can(actor,'settings',true)});return this.get('purchases',po.id)}
  return po;
 }
 if(action==='voidBill')return voidBill(this,actor,p);
 if(action==='paySupplier')return paySupplier(this,actor,p);
 if(action==='applyCredit')return applyCredit(this,actor,p);
 if(action==='reverseSupplierPayment')return reverseSupplierPayment(this,actor,p);

 if(action==='supplierPayment'){

  const b=this.get('bills',p.billId),amount=integer(p.amount,'Payment amount',1);requireThat(amount<=this.supplierBalance(b),'Payment exceeds supplier bill balance');const pay=this.add('supplier_payments',{supplierId:b.supplierId,amount,date:validDate(p.date||today()),method:validMethod(p.method),reference:String(p.reference||'')});this.add('supplier_allocations',{paymentId:pay.id,billId:b.id,amount});return pay;

 }

 if(action==='trip'){

  const driver=this.get('drivers',p.driverId);requireThat(Array.isArray(p.allocations)&&p.allocations.length>0,'Assign at least one order item');requireThat(!this.all('trips').some(t=>t.driverId===driver.id&&['Planned','In transit'].includes(t.status)),'Driver already has an open trip');const trip=this.add('trips',{driverId:driver.id,vehicle:p.vehicle||driver.vehicle,number:`TR-${String(this.all('trips').length+1).padStart(3,'0')}`,date:validDate(p.date||today()),departure:p.departure||'08:30',status:'Planned',notes:String(p.notes||'')});

  for(const [index,a] of p.allocations.entries()){const i=this.get('order_items',a.itemId),o=this.get('orders',i.orderId);requireThat(!['Draft','Cancelled','Delivered'].includes(o.status),'Order is not eligible for scheduling');const qty=integer(a.qty,'Allocated quantity',1);const scheduled=this.all('stops').filter(s=>s.itemId===i.id&&s.status==='Assigned').reduce((n,s)=>n+s.qty,0);requireThat(qty<=i.qty-i.delivered-i.inTransit-i.cancelled-scheduled,'Allocation exceeds remaining order quantity');this.add('stops',{tripId:trip.id,itemId:i.id,orderId:o.id,customerId:o.customerId,qty,sequence:index+1,status:'Assigned',address:a.address||o.address,plannedTime:a.time||'09:00',delivered:0,returned:0})}return trip;

 }

 if(action==='dispatch'){

  const t=this.get('trips',p.id);requireThat(t.status==='Planned','Only a planned trip can be dispatched');const stops=this.all('stops').filter(x=>x.tripId===t.id);for(const stop of stops){const i=this.get('order_items',stop.itemId),r=this.reservation(i.id);requireThat(r&&r.remaining>=stop.qty,'Insufficient reservation; reconcile this trip');requireThat(this.stock(i.stockId||i.productId,i.warehouseId).onHand>=stop.qty*(i.conversion||1),'Insufficient warehouse stock');this.update('reservations',r.id,{remaining:r.remaining-stop.qty});consume(this,actor,i,stop.qty,'Dispatch',t.number,stop.id);this.update('order_items',i.id,{inTransit:i.inTransit+stop.qty});this.update('stops',stop.id,{status:'In transit'});this.deriveOrder(i.orderId);this.notify('delivery',stop.customerId,`Your order ${this.get('orders',i.orderId).number} is out for delivery. Driver: ${this.get('drivers',t.driverId).name}. Vehicle ${t.vehicle}.`,'dispatch:'+stop.id)}

  this.add('messages',{customerId:null,recipient:'Driver '+this.get('drivers',t.driverId).name,body:stops.map(x=>`${x.sequence}. ${this.get('customers',x.customerId).name}, ${x.qty} eggs, ${x.address}, contact ${this.get('customers',x.customerId).phone}`).join('\n'),eventKey:'driver:'+t.id,direction:'outbound',status:'Simulated queued',date:today(),event:'driver'});return this.update('trips',t.id,{status:'In transit'});

 }

 if(action==='completeStop'){

  const stop=this.get('stops',p.id);requireThat(stop.status==='In transit','This stop is not in transit');const delivered=integer(p.delivered,'Delivered eggs');requireThat(delivered<=stop.qty,'Delivered quantity exceeds allocation');const reason=text(p.proof,'Recipient name / proof reason',500);const returned=stop.qty-delivered;const i=this.get('order_items',stop.itemId);this.update('order_items',i.id,{inTransit:i.inTransit-stop.qty,delivered:i.delivered+delivered});if(returned){restore(this,actor,i,returned,'Undelivered return',stop.id,stop.id);const r=this.reservation(i.id);if(r)this.update('reservations',r.id,{remaining:r.remaining+returned})}const result=this.update('stops',stop.id,{delivered,returned,status:delivered===stop.qty?'Delivered':delivered?'Partially delivered':'Failed',actualAt:new Date().toISOString()});this.add('proofs',{stopId:stop.id,type:'Authorized recipient / manual confirmation',recipient:reason,date:today()});this.deriveOrder(i.orderId);

  const collected=integer(p.collected||0,'Collection');if(collected){requireThat(collected<=this.exposure(stop.customerId)-this.all('cash').filter(c=>c.customerId===stop.customerId&&c.status==='Pending handover').reduce((n,c)=>n+c.amount,0),'Collection exceeds customer outstanding after pending cash');if(validMethod(p.method)==='Cash'){this.add('cash',{stopId:stop.id,customerId:stop.customerId,tripId:stop.tripId,amount:collected,status:'Pending handover',date:today()})}else this.postPayment({customerId:stop.customerId,amount:collected,method:p.method,date:today(),reference:'Delivery '+stop.id,allocate:true})}this.notify('delivery',stop.customerId,`${delivered} eggs delivered. ${returned?returned+' eggs returned for rescheduling.':''}`,'delivered:'+stop.id);return result;

 }

 if(action==='closeTrip'){const t=this.get('trips',p.id);requireThat(t.status==='In transit','Trip must be in transit');requireThat(this.all('stops').filter(x=>x.tripId===t.id).every(x=>!['Assigned','In transit'].includes(x.status)),'Complete or fail each stop first');requireThat(!this.all('cash').some(x=>x.tripId===t.id&&x.status==='Pending handover'),'Reconcile driver cash before closing trip');return this.update('trips',t.id,{status:'Closed'})}

 if(action==='payment')return this.postPayment(p,actor);

 if(action==='allocate'){const pay=this.get('payments',p.paymentId);requireThat(!pay.reversed,'Cannot allocate a reversed payment');this.allocate(pay,p.allocations);return pay}

 if(action==='reversePayment'){requireThat(actor.role==='Owner'||actor.role==='Accountant','Access denied',403);const pay=this.get('payments',p.id);requireThat(!pay.reversed,'Payment already reversed');return this.update('payments',pay.id,{reversed:true,reversalReason:text(p.reason,'Reversal reason'),reversedAt:new Date().toISOString()})}

 if(action==='reconcile'){const cash=this.get('cash',p.id);requireThat(cash.status==='Pending handover','Cash already reconciled');const verified=integer(p.verified,'Verified cash');requireThat(verified===cash.amount,'Cash difference must be resolved before posting; expected '+cash.amount+' paise');const pay=this.postPayment({customerId:cash.customerId,amount:cash.amount,method:'Cash',date:today(),allocate:true,reference:'Driver handover '+cash.id},actor);return this.update('cash',cash.id,{status:'Reconciled',paymentId:pay.id,verified,actorId:actor.id})}

 if(action==='expense')return addExpenses(this,actor,p);
 if(action==='editExpense')return editExpense(this,actor,p);
 if(action==='expenseCategories')return saveExpenseCategories(this,actor,p);
 if(action==='voidExpense')return voidExpense(this,actor,p);
 if(action==='cashEntry')return cashEntry(this,actor,p);
 if(action==='cashCount')return cashCount(this,actor,p);
 if(action==='voidCashEntry')return voidCashEntry(this,actor,p);

 if(action==='task')return scheduleFollowup(this,actor,p);

 if(action==='taskUpdate')return updateFollowup(this,actor,p);

 if(action==='generateFollowups')return this.generateFollowups(actor,p.force===true);

 if(action==='message'){const c=this.get('customers',p.customerId);requireThat(c.consent&&!c.paused&&c.active!==false,'Customer is opted out, inactive or paused');const m=this.message(c.id,text(p.body,'Message',4000),'manual:'+crypto.randomUUID());return m!;}

 if(action==='simulateMessage'){

  if(p.reply){const c=this.get('customers',p.customerId);const body=text(p.body,'Simulated reply',4000);if(body.toLowerCase().trim()==='stop')this.update('customers',c.id,{consent:false});for(const t of this.all('tasks').filter(x=>x.customerId===c.id&&!['Closed','Order Created'].includes(x.status)))this.update('tasks',t.id,{status:'Replied'});return this.add('messages',{customerId:c.id,body,direction:'inbound',status:'Simulated received',date:today(),eventKey:'reply:'+crypto.randomUUID()})}

  const m=this.get('messages',p.id);requireThat(m.direction==='outbound','Only outbound messages have delivery states');requireThat(['Simulated delivered','Simulated read','Simulated failed','Simulated queued'].includes(p.status),'Invalid simulation state');if(m.customerId){const c=this.get('customers',m.customerId);requireThat(c.consent||p.status==='Simulated failed','Customer opted out; delivery blocked')}return this.update('messages',m.id,{status:p.status});

 }

 if(action==='campaign')return this.add('campaigns',{name:text(p.name,'Campaign name',120),body:text(p.body,'Template body',4000),area:p.area||'',category:p.category||'',scheduledAt:p.scheduledAt||null,status:p.scheduledAt?'Scheduled':'Draft',actorId:actor.id});

 if(action==='campaignPause'){const c=this.get('campaigns',p.id);requireThat(c.status!=='Completed','Completed campaigns cannot be paused');return this.update('campaigns',c.id,{status:'Paused'})}

 if(action==='campaignRun'){const c=this.get('campaigns',p.id);requireThat(c.status!=='Completed','Campaign already completed');requireThat(!c.scheduledAt||new Date(c.scheduledAt).getTime()<=Date.now(),'Scheduled campaign is not due yet');let eligible=0;for(const customer of this.all('customers').filter(x=>x.active!==false&&x.consent&&!x.paused&&(!c.area||x.area===c.area)&&(!c.category||x.category===c.category))){if(this.message(customer.id,c.body.replaceAll('{{name}}',customer.person),'campaign:'+c.id+':'+customer.id,{campaignId:c.id}))eligible++}return this.update('campaigns',c.id,{status:'Completed',eligible,executedAt:new Date().toISOString()})}

 if(action==='automation'){requireThat(['order','delivery','payment','reorder'].includes(p.event),'Unknown automation');return this.update('settings','business',{automations:{...cfg.automations,[p.event]:p.enabled===true}})}

 if(action==='settings'){return this.update('settings','business',{name:text(p.name,'Company name',120),owner:text(p.owner,'Owner name',100),phone:String(p.phone||''),address:String(p.address||''),email:String(p.email||''),fssai:licence(p.fssai),traySize:integer(p.traySize,'Eggs per tray',1),quietStart:boundedHour(p.quietStart??20),quietEnd:boundedHour(p.quietEnd??8),timezone:'Asia/Kolkata',currency:'INR'})}

 if(action==='staff'){

  requireThat(actor.role==='Owner','Only owner can manage staff',403);requireThat(Object.hasOwn(roles,p.role),'Unknown role');const before=p.id?this.get('users',p.id):null;const active=p.active!==false;if(before?.role==='Owner'&&(!active||p.role!=='Owner'))requireThat(this.all('users').some(x=>x.id!==before.id&&x.role==='Owner'&&x.active),'Cannot remove the last active owner');if(p.role==='Franchise Admin')requireThat(this.get('warehouses',p.warehouseId).kind==='Franchise','Choose an authorized franchise');
 // Team members sign in with the login email (or mobile) and the password the owner sets. Fields not sent stay as they are.
 const phone=p.phone===undefined?before?.phone||'':mobile(p.phone),mail=p.email===undefined?before?.email||'':loginId(p.email),password=p.password?checkPassword(p.password):'';
 if(phone)requireThat(!this.all('users').some(u=>u.id!==before?.id&&u.phone===phone),'This mobile number is already used by another team member');
 if(mail)requireThat(!this.all('users').some(u=>u.id!==before?.id&&String(u.email||'').toLowerCase()===mail),'This email is already used by another team member');
 if(password)requireThat(phone||mail,'Add the login email so they can sign in');
 const access=p.role==='Owner'?null:p.access===undefined?(before&&before.role===p.role?before.access||null:null):cleanAccess(p.role,p.access);
 const data={...(before&&(before.role!==p.role||before.warehouseId!==p.warehouseId)?{views:{}}:{}),warehouseId:p.role==='Franchise Admin'?p.warehouseId:null,name:text(p.name,'Staff name',120),role:p.role,active,phone,email:mail,access,department:String(p.department||'Operations')};
 const saved=p.id?this.update('users',p.id,data):this.add('users',data);
 if(password){setPassword(this.store,saved.id,password);if(saved.id!==actor.id)endSessions(this.store,saved.id,'password')}
 if(!active)endSessions(this.store,saved.id,'inactive');
 return saved;

 }

 if(action==='return'){

  const i=this.get('order_items',p.itemId);const previous=this.all('returns').filter(x=>x.itemId===i.id).reduce((a,x)=>a+x.qty,0),qty=integer(p.qty,'Returned eggs',1);requireThat(qty<=i.delivered-previous,'Return exceeds delivered eggs');const damaged=p.damaged!==false;const r=this.add('returns',{itemId:i.id,orderId:i.orderId,qty,damaged,status:'Recorded',reason:text(p.reason,'Return reason'),date:today()});if(!i.untracked)restore(this,actor,i,qty,damaged?'Quarantined damaged return':'Verified saleable return',r.id,undefined,damaged);return r;

 }

 if(action==='approveCredit'){const r=this.get('returns',p.id);requireThat(!r.creditAmount,'Credit already approved');const i=this.get('order_items',r.itemId),inv=this.all('invoices').find(x=>x.orderId===i.orderId)!;const amount=integer(p.amount,'Credit amount',1);requireThat(amount<=r.qty*i.rate&&amount<=this.invoiceBalance(inv),'Credit exceeds eligible unallocated invoice balance');this.update('invoices',inv.id,{credit:(inv.credit||0)+amount});return this.update('returns',r.id,{creditAmount:amount,status:'Credit approved',approvedBy:actor.id})}

 throw new DomainError('Operation unavailable');

 }

 confirm(id:string,actor:Row){const o=this.get('orders',id);requireThat(o.status==='Draft','Only draft orders can be confirmed');const c=this.get('customers',o.customerId);requireThat(c.active!==false,'Customer is inactive');requireThat(withinCredit(this,c,o.amount-(o.counterPaid||0))||o.overrideReason,'Customer credit limit exceeded');for(const i of this.all('order_items').filter(x=>x.orderId===id)){const product=this.get('products',i.productId);checkLocation(product,this.get('warehouses',i.warehouseId));
    if(product.stockId&&product.stockId!==product.id)checkLocation(this.get('products',product.stockId),this.get('warehouses',i.warehouseId));
    requireThat(product.active!==false,'Finish setting up '+product.name+' in Product Masters before confirming');
    requireThat((product.conversion||1)===(i.conversion||1),'Pack conversion changed. Revise this draft.');const track=this.tracked(i.stockId||i.productId,i.warehouseId);requireThat(this.get('products',i.productId).active!==false&&this.get('warehouses',i.warehouseId).active!==false&&(!track||this.stock(i.stockId||i.productId,i.warehouseId).available>=i.qty*(i.conversion||1)),'Insufficient available stock for '+this.get('products',i.productId).name);if(!track){this.update('order_items',i.id,{untracked:true});continue}this.add('reservations',{itemId:i.id,remaining:i.qty,original:i.qty});writeMove(this.store,actor,{productId:i.stockId||i.productId,warehouseId:i.warehouseId,qty:0,type:'Reservation',ref:o.number,reserveDelta:i.qty*(i.conversion||1),itemId:i.id,orderId:o.id})}this.update('orders',id,{status:'Confirmed'});this.add('invoices',{customerId:o.customerId,orderId:id,number:`INV-${1001+this.all('invoices').length}`,amount:o.amount,credit:0,date:o.date,due:addDays(o.date,c.terms||0),status:'Finalized',businessName:this.settings().name,customerName:c.name,customerAddress:o.address,items:this.all('order_items').filter(x=>x.orderId===id),subtotal:o.subtotal,discount:o.discount,charges:o.charges,tax:o.tax});for(const t of this.all('tasks').filter(x=>x.customerId===c.id&&!['Closed','Order Created'].includes(x.status)))this.update('tasks',t.id,{status:'Order Created',outcome:'Order '+o.number+' placed',closedAt:new Date().toISOString()});this.update('customers',c.id,{nextExpected:addDays(o.date,this.reorderInterval(c))});this.notify('order',c.id,`Order ${o.number} confirmed: ₹${(o.amount/100).toFixed(2)}. Delivery ${o.deliveryDate}.`,'order:'+id)}

 postPayment(p:any,actor?:Row){const c=this.get('customers',p.customerId);if(p.reference)requireThat(!this.all('payments').some(x=>x.reference===p.reference&&x.method===(p.method||'Cash')&&!x.reversed),'A payment with this reference already exists',409);const pay=this.add('payments',{customerId:c.id,amount:integer(p.amount,'Payment amount',1),date:validDate(p.date||today()),method:validMethod(p.method),reference:String(p.reference||''),notes:String(p.notes||''),reversed:false,...(actor?{actorId:actor.id}:{})});if(p.allocations)this.allocate(pay,p.allocations);else if(p.invoiceId&&p.allocate!==false){const invoice=this.get('invoices',p.invoiceId);requireThat(invoice.customerId===c.id,'Selected invoice belongs to another customer');const balance=this.invoiceBalance(invoice);requireThat(balance>0,'Selected invoice is already paid. Choose another invoice or record an advance.');this.allocate(pay,[{invoiceId:invoice.id,amount:Math.min(pay.amount,balance)}])}else if(p.allocate!==false){let left=pay.amount;const allocations:any[]=[];for(const inv of this.all('invoices').filter(x=>x.customerId===c.id).sort((a,b)=>a.date.localeCompare(b.date))){const amount=Math.min(left,this.invoiceBalance(inv));if(amount>0){allocations.push({invoiceId:inv.id,amount});left-=amount}}this.allocate(pay,allocations)}this.notify('payment',c.id,`Payment received: ₹${(pay.amount/100).toFixed(2)}. Thank you. Ref ${pay.reference||pay.id.slice(0,8)}.`,'payment:'+pay.id);return pay}

 allocate(pay:Row,allocations:any[]){requireThat(Array.isArray(allocations),'Invalid payment allocations');let used=this.all('allocations').filter(x=>x.paymentId===pay.id).reduce((a,x)=>a+x.amount,0);for(const a of allocations){const inv=this.get('invoices',a.invoiceId);requireThat(inv.customerId===pay.customerId,'Cannot allocate across customers');const amount=integer(a.amount,'Allocation amount',1);requireThat(amount<=this.invoiceBalance(inv),'Allocation exceeds invoice balance');requireThat(used+amount<=pay.amount,'Allocation exceeds payment amount');this.add('allocations',{paymentId:pay.id,invoiceId:inv.id,amount});used+=amount}}

 generateFollowups(actor:Row,force=false){const cfg=this.settings(),hour=Number(new Intl.DateTimeFormat('en-GB',{hour:'2-digit',hour12:false,timeZone:'Asia/Kolkata'}).format(new Date()));const quiet=cfg.quietStart>cfg.quietEnd?(hour>=cfg.quietStart||hour<cfg.quietEnd):(hour>=cfg.quietStart&&hour<cfg.quietEnd);let created=0,queued=0;for(const c of this.all('customers').filter(x=>x.active!==false&&!x.paused)){const orders=this.all('orders').filter(o=>o.customerId===c.id&&!['Draft','Cancelled'].includes(o.status));if(orders.some(o=>!['Delivered','Closed (partial cancellation)'].includes(o.status)))continue;const last=orders.sort((a,b)=>b.date.localeCompare(a.date))[0];const due=last?addDays(last.date,this.reorderInterval(c)):c.nextExpected||today();if(due>today())continue;let t=this.all('tasks').find(x=>x.customerId===c.id&&x.eventKey==='reorder:'+due);const other=this.all('tasks').find(x=>x.customerId===c.id&&isOpen(x)&&x.id!==t?.id);if(other)continue;if(!t){t=this.add('tasks',{customerId:c.id,title:'Reorder check-in',due,status:'Scheduled',assignedTo:actor.id,eventKey:'reorder:'+due});created++}if(cfg.automations.reorder&&!quiet&&c.consent&&!['Closed','Order Created','Snoozed'].includes(t.status)){const prior=this.all('messages').some(m=>m.customerId===c.id&&m.event==='reorder'&&m.date===today());if(!prior&&this.message(c.id,`Vanakkam ${c.person}, ready for fresh eggs? Reply with your tray quantity and we will arrange your next delivery.`,'reorder:'+c.id+':'+due,{event:'reorder'}))queued++}}

 return this.add('executions',{event:'reorder',created,queued,quietHours:quiet,date:today(),actorId:actor.id,status:quiet?'Tasks created; messages held for quiet hours':'Completed'})}

 snapshot(actor:Row,from='0000-01-01',to='9999-12-31'){

  const view=(m:string)=>can(actor,m);const data:any={user:actor,permissions:accessOf(actor),settings:this.settings(),today:today(),roles};

  const map:Record<string,string>={customers:'customers',suppliers:'suppliers',products:'inventory',warehouses:'inventory',drivers:'deliveries',orders:'orders',order_items:'orders',invoices:'payments',payments:'payments',allocations:'payments',purchases:'purchases',purchase_items:'purchases',receipts:'purchases',bills:'suppliers',supplier_payments:'payments',supplier_allocations:'payments',trips:'deliveries',stops:'deliveries',proofs:'deliveries',cash:'payments',returns:'inventory',expenses:'expenses',cash_book:'payments',tasks:'follow-ups',campaigns:'campaigns',messages:'whatsapp',executions:'automations',audits:'staff',users:'staff',movements:'inventory',reservations:'inventory'};

  // Read dependencies are explicit. Financial postings remain restricted to finance roles.

  for(const [table,module] of Object.entries(map)){const dependency=['products','warehouses'].includes(table)&&(view('orders')||view('purchases')||view('deliveries'));const contact=table==='customers'&&(view('orders')||view('whatsapp')||view('deliveries')||view('follow-ups')||view('payments'));const supplierMoney=['supplier_payments','supplier_allocations','bills'].includes(table)&&(view('purchases')||view('suppliers'));data[table]=view(module)||dependency||contact||supplierMoney||(table==='invoices'&&view('orders'))||(view('reports')&&['customers','orders','order_items','invoices','payments','expenses','allocations','suppliers','bills','trips','stops','products','warehouses'].includes(table))?this.all(table):[]}
  // The team list shows who can sign in; the password hashes themselves never leave the server.
  if(data.users.length){const ready=canSignIn(this.store);data.users=data.users.map((u:Row)=>({...u,signIn:ready.has(u.id)}))}
  // Names on bills, payments and expenses ("billed by"): only the name and role leave the server.
  if(['orders','payments','expenses','reports','staff'].some(view))data.team=this.all('users').map((u:Row)=>({id:u.id,name:u.name,role:u.role,active:u.active!==false}));
  // Sales staff see today's bills but not the payments themselves. For the dashboard's "paid or not" chart they get
  // only today's totals by method (Cash, UPI, Bank), worked out exactly as the owner's chart does.
  if(view('orders')&&!view('payments')&&!view('reports')){const t=todayBoard({invoices:this.all('invoices').map(i=>i.date===data.today?{...i,balance:this.invoiceBalance(i)}:i),payments:this.all('payments'),allocations:this.all('allocations')},data.today,1);data.todayPaid={by:t.by,earlier:t.earlier}}

  // Compute the snapshot from one ledger read, independent of catalogue size.
  const inventoryMoves=this.all('movements'),orderItems=new Map(this.all('order_items').map(i=>[i.id,i]));
  const holds=this.all('reservations').map(r=>({item:orderItems.get(r.itemId),qty:r.remaining}));
  const projected=projectLots(inventoryMoves,this.all('stock_docs'),today());
  const aggregate=(id:string,location?:string)=>{
    const pool=projected.filter(l=>l.productId===id&&(!location||l.warehouseId===location));
    const reserved=roundQty(total(pool,'held')+holds.reduce((n,h)=>n+((h.item?.stockId||h.item?.productId)===id&&(!location||h.item?.warehouseId===location)?h.qty*(h.item?.conversion||1):0),0));
    const onHand=total(pool,'qty');
    return {onHand,reserved,available:roundQty(onHand-reserved-total(pool.filter(l=>l.expired),'qty'))};
  };
  data.stock=data.products.map(p=>{
    const qty=aggregate(p.id);
    const inventoryCost=inventoryMoves.filter(m=>m.productId===p.id).reduce((n,m)=>n+m.qty*(m.costPaise||0),0);
    return {...p,...qty,costPaise:qty.onHand>0?Math.round(inventoryCost/qty.onHand):p.costPaise,locations:data.warehouses.map(w=>({...w,...aggregate(p.id,w.id),tracked:inventoryMoves.some(m=>m.productId===p.id&&m.warehouseId===w.id)}))};
  });

  if(view('settings'))data.imports=this.store.db.prepare(`SELECT data FROM imports ORDER BY ${this.store.order} DESC LIMIT 5`).all().map((r:any)=>JSON.parse(r.data));
  data.customers=data.customers.map((c:Row)=>({...c,effectiveInterval:this.reorderInterval(c)}));data.invoices=data.invoices.map((i:Row)=>({...i,paid:this.invoicePaid(i.id),balance:this.invoiceBalance(i)}));purchasingSnapshot(this,data);

  const inRange=(x:Row)=>x.date>=from&&x.date<=to;const orders=this.all('orders').filter(o=>!['Draft','Cancelled'].includes(o.status));const invoices=this.all('invoices');const selected=invoices.filter(inRange);const payments=this.all('payments').filter(p=>!p.reversed&&inRange(p));const expenses=this.all('expenses').filter(e=>e.status!=='Void'&&inRange(e));const sales=selected.reduce((a,i)=>a+i.amount-(i.credit||0),0);const estimatedCogs=selected.reduce((a,inv)=>a+this.all('order_items').filter(i=>i.orderId===inv.orderId).reduce((sum:number,i:Row)=>sum+(i.qty-i.cancelled-this.all('returns').filter(r=>r.itemId===i.id&&!r.damaged).reduce((n,r)=>n+r.qty,0))*i.costPaise,0),0);const financial=view('payments')||view('reports');
  const client=data.settings.mode==='Client records';
  const moves=this.all('movements').filter(inRange);
  const cogs=client?-total(moves.filter(m=>m.orderId),'value'):estimatedCogs;
  const adjustment=total(moves.filter(m=>m.source==='Adjustment'),'value');
  if(can(actor,'reports')&&canCost(actor))data.pnl=pnlDays(this);
  if(can(actor,'payments')||actor.role==='Owner')data.inventoryFinance={cogs,adjustment,received:total(moves.filter(m=>m.source==='Receipt'||m.source==='Head Office'),'value'),returned:-total(moves.filter(m=>m.source==='Purchase return'),'value'),loss:-total(moves.filter(m=>m.source==='Wastage'),'value')};


  data.metrics={booked:orders.filter(inRange).reduce((a,o)=>a+o.amount,0),sales:financial?sales:null,collected:financial?payments.reduce((a,p)=>a+p.amount,0):null,outstanding:financial?invoices.reduce((a,i)=>a+this.invoiceBalance(i),0):null,payable:financial?this.all('bills').reduce((a,b)=>a+this.supplierBalance(b),0):null,orders:orders.filter(inRange).length,awaiting:orders.filter(o=>o.status==='Confirmed'||o.status==='Partially dispatched').length,available:data.stock.reduce((a:number,p:Row)=>a+p.available,0),reserved:data.stock.reduce((a:number,p:Row)=>a+p.reserved,0),delivered:this.all('stops').filter(s=>s.status==='Delivered'&&this.get('trips',s.tripId).date>=from&&this.get('trips',s.tripId).date<=to).length,trips:this.all('trips').filter(inRange).length,expenses:financial?expenses.reduce((a,e)=>a+e.amount,0):null,gross:financial?sales-cogs:null,profit:financial?sales-cogs+adjustment-expenses.reduce((a,e)=>a+e.amount,0):null,lowStock:data.stock.filter((p:Row)=>p.active!==false&&p.reorder!=null&&p.available<p.reorder).length,followups:this.all('tasks').filter(t=>t.due<=today()&&!['Closed','Order Created','Contacted','Replied'].includes(t.status)).length};

  const end=to==='9999-12-31'?today():to;const start=from==='0000-01-01'?addDays(end,-6):from;const span=Math.max(1,Math.min(3660,Math.floor((Date.parse(end)-Date.parse(start))/86400000)+1));const size=Math.ceil(span/7),buckets=Math.ceil(span/size);
  data.trend=Array.from({length:buckets},(_,n)=>{const first=addDays(start,n*size),last=addDays(start,Math.min(span-1,(n+1)*size-1));return {id:first,date:last,from:first,sales:financial?invoices.filter(i=>i.date>=first&&i.date<=last).reduce((a,i)=>a+i.amount-(i.credit||0),0):0,collections:financial?this.all('payments').filter(p=>p.date>=first&&p.date<=last&&!p.reversed).reduce((a,p)=>a+p.amount,0):0}});const productTotals=this.all('products').map(p=>({id:p.id,name:p.name,qty:0,amount:0}));for(const inv of selected){const lines=this.all('order_items').filter(i=>i.orderId===inv.orderId&&i.qty>i.cancelled);const base=lines.reduce((n,i)=>n+(i.qty-i.cancelled)*i.rate,0);let remaining=inv.amount-(inv.credit||0);for(const [index,i] of lines.entries()){const group=productTotals.find(p=>p.id===i.productId)!;const part=index===lines.length-1?remaining:Math.round((inv.amount-(inv.credit||0))*(i.qty-i.cancelled)*i.rate/base);group.amount+=part;group.qty+=i.qty-i.cancelled;remaining-=part;}}
  data.reportRows={customers:this.all('customers').map(c=>({id:c.id,name:c.name,area:c.area,orders:selected.filter(i=>i.customerId===c.id).length,amount:selected.filter(i=>i.customerId===c.id).reduce((n,i)=>n+i.amount-(i.credit||0),0)})),products:productTotals,areas:[...new Set(this.all('customers').map(c=>c.area))].map(area=>({id:area,name:area,amount:selected.filter(i=>this.get('customers',i.customerId).area===area).reduce((n,i)=>n+i.amount-(i.credit||0),0)})),aging:invoices.filter(i=>this.invoiceBalance(i)>0).map(i=>({id:i.id,name:this.get('customers',i.customerId).name,amount:this.invoiceBalance(i),days:Math.max(0,Math.floor((Date.parse(today())-Date.parse(i.due))/86400000))}))};if(!financial)delete data.reportRows;return inventorySnapshot(data,this.store,actor);

 }

}

export function validDate(v:any){requireThat(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Invalid calendar date');return v}

function validMethod(v:any){requireThat(['Cash','UPI','Bank','Cheque','Other'].includes(v||'Cash'),'Invalid payment method');return v||'Cash'}



/** An FSSAI licence number is 14 digits; empty means none is printed. */
function licence(v:any){const n=String(v??'').replace(/\s+/g,'');requireThat(!n||/^\d{14}$/.test(n),'The FSSAI licence number has 14 digits');return n}
function boundedHour(v:any){const n=integer(v,'Quiet hour');requireThat(n<=23,'Quiet hour must be 0–23');return n}

