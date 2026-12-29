// POS checkout and simple deliveries.
// One checkout saves the order, the bill and the money taken at the counter together:
// paid in full, paid in part (the rest goes on the customer's account) or all on credit.
// A delivery order then moves To dispatch → Dispatched (date, time, vehicle) → Delivered. Stock Head Office sends
// a franchise is a delivery order that starts Dispatched, by courier.
import {requireThat,integer,text,today,DomainError,type Row} from './db.ts';
import {consume,local} from './inventory.ts';

export const PAY_METHODS=['Cash','UPI','Bank','Credit'];
/** Set only by checkout: the part of a new bill paid at the counter, so the credit check covers the rest. */
export const PREPAID=Symbol('prepaid');

const rupees=(paise:number)=>'₹'+(paise/100).toLocaleString('en-IN',{maximumFractionDigits:2});
const optional=(v:any,label:string,max:number)=>{
 if(v==null||String(v).trim()==='')return '';
 requireThat(typeof v==='string'&&v.length<=max,`${label} can be at most ${max} characters`);
 return v.trim();
};
// Dispatch and delivery times are typed in India time as YYYY-MM-DDTHH:mm; empty means now.
/** An Indian mobile number: 10 digits, a leading +91 or 0 is dropped. */
export function phone10(v:any,label:string){
 const digits=String(v??'').replace(/\D/g,'').replace(/^(91|0)(?=\d{10}$)/,'');
 requireThat(/^\d{10}$/.test(digits),`Enter the ${label.toLowerCase()} (10 digits)`);
 return digits;
}
function moment(v:any,label:string){
 if(v==null||v==='')return new Date().toISOString();
 requireThat(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v),`Enter the ${label} date and time`);
 const at=new Date(v+':00+05:30');
 requireThat(!isNaN(at.getTime()),`Enter the ${label} date and time`);
 requireThat(at.getTime()<=Date.now()+5*60_000,`The ${label} time cannot be in the future`);
 return at.toISOString();
}

/** The stock location a sale uses: the one chosen, the only one, or, with none set up yet, a new "Main store". */
function saleLocation(b:any,actor:Row,id:any){
 if(typeof id==='string'&&id&&id!=='pending')return id;
 const active=b.all('warehouses').filter((w:Row)=>w.active!==false&&w.id!=='pending');
 if(active.length===1)return active[0].id;
 requireThat(!active.length,'Choose a stock location');
 requireThat(!local(actor),'Choose a stock location');
 return b.add('warehouses',{name:'Main store',area:'Main',kind:'Store',ownership:'Company',active:true,createdBy:actor.name}).id;
}

export function checkout(b:any,actor:Row,p:any){
 const c=b.get('customers',p.customerId);
 requireThat(c.active!==false,'Restore this customer before billing');
 const method=String(p.method||'');
 requireThat(PAY_METHODS.includes(method),'Choose how the customer pays: Cash, UPI, Bank or Credit');
 const deliver=p.deliver===true;
 const address=deliver?text(p.address,'Delivery address',300):'';
 const deliveryDate=deliver?String(p.deliveryDate||today()):today();
 requireThat(deliveryDate>=today(),'Delivery date cannot be in the past');
 requireThat(Array.isArray(p.items)&&p.items.length>0&&p.items.length<=30,'Add 1–30 items');
 const draft=p.replacesDraft?b.get('orders',p.replacesDraft):null;
 if(draft)requireThat(draft.status==='Draft'&&draft.customerId===c.id,'That draft is already billed, cancelled or for another customer');
 const warehouseId=saleLocation(b,actor,p.warehouseId);
 const items=p.items.map((i:any)=>({productId:i.productId,qty:i.qty,rate:i.rate,warehouseId}));
 // Worked out as the order does, to size the payment before the bill exists.
 const subtotal=items.reduce((n:number,i:any)=>n+integer(i.qty,'Quantity',1)*integer(i.rate,'Rate',1),0);
 const amount=subtotal-integer(p.discount||0,'Discount')+integer(p.charges||0,'Charges')+integer(p.tax||0,'Tax');
 const old=b.exposure(c.id);
 const paid=method==='Credit'?0:integer(p.paid??amount,'Amount paid',0);
 if(method!=='Credit')requireThat(paid>0,'Enter the amount paid, or choose Credit');
 requireThat(paid<=amount+old,`Amount paid is more than this bill and ${c.name}'s old dues (${rupees(amount+old)})`);
 const onCredit=Math.max(0,amount-paid);
 const owner=actor.role==='Owner';
 if(c.creditLimit!=null&&onCredit>0&&old+onCredit>c.creditLimit&&!(owner&&p.overrideReason))
  throw new DomainError(`${c.name} can owe up to ${rupees(c.creditLimit)} and already owes ${rupees(old)}. Collect at least ${rupees(old+onCredit-c.creditLimit)} now${owner?', or give a reason to allow it':''}.`);
 const order=b.execute(actor,'order',{customerId:c.id,items,discount:p.discount||0,charges:p.charges||0,tax:p.tax||0,
  notes:optional(p.notes,'Notes',500),date:today(),deliveryDate,address:deliver?address:(c.address||''),
  counterSale:!deliver,overrideReason:owner?optional(p.overrideReason,'Reason',300):'',[PREPAID]:Math.min(paid,amount)});
 const invoice=b.all('invoices').find((i:Row)=>i.orderId===order.id);
 let payment:Row|null=null;
 if(paid>0){
  // This bill first; anything more pays the oldest open bills.
  const allocations=[{invoiceId:invoice.id,amount:Math.min(paid,invoice.amount)}];
  let left=paid-allocations[0].amount;
  for(const i of b.all('invoices').filter((x:Row)=>x.customerId===c.id&&x.id!==invoice.id).sort((x:Row,y:Row)=>x.date.localeCompare(y.date))){
   if(left<=0)break;
   const take=Math.min(left,b.invoiceBalance(i));
   if(take>0){allocations.push({invoiceId:i.id,amount:take});left-=take}
  }
  payment=b.postPayment({customerId:c.id,amount:paid,method,date:today(),reference:optional(p.reference,'Reference',80),allocations},actor);
 }
 b.update('orders',order.id,{channel:'POS',payMethod:method,paidNow:paid,onCredit,
  delivery:deliver?{status:'To dispatch',address,date:deliveryDate}:{status:'Handed over',at:new Date().toISOString(),by:actor.name}});
 // An old draft billed through checkout is closed, pointing at the bill that replaced it.
 if(draft){b.execute(actor,'cancelOrder',{id:draft.id,reason:'Billed as '+order.number});b.update('orders',draft.id,{replacedByOrderId:order.id})}
 if(deliver&&p.saveAddress===true&&address!==c.address)b.update('customers',c.id,{address,version:(c.version||0)+1});
 return {...b.get('orders',order.id),invoiceId:invoice.id,invoiceNumber:invoice.number,paymentId:payment?.id||null,owes:b.exposure(c.id)};
}

const openStops=(b:any,orderId:string)=>b.all('stops').some((s:Row)=>s.orderId===orderId&&['Assigned','In transit'].includes(s.status));

export function dispatchOrder(b:any,actor:Row,p:any){
 const o=b.get('orders',p.id);
 requireThat(o.status==='Confirmed','Only a confirmed order waiting for delivery can be dispatched');
 requireThat(!openStops(b,o.id),'This order is already on a delivery trip');
 const vehicle=text(p.vehicle,'Vehicle number',20).toUpperCase().replace(/\s+/g,' ');
 const driver=text(p.driver,'Driver name',80);
 const driverPhone=phone10(p.driverPhone,'Driver mobile number');
 const driverId=p.driverId?b.get('drivers',String(p.driverId)).id:null;
 const at=moment(p.at,'dispatch');
 sendOut(b,actor,o,{dispatchedAt:at,vehicle,driver,driverPhone,driverId});
 b.notify('delivery',o.customerId,`Order ${o.number} is on the way. Vehicle ${vehicle}.`,'dispatch:'+o.id);
 return b.get('orders',o.id);
}
/** Takes an order's held stock out and marks it on its way. The details say how: a vehicle and driver, or (stock
 *  sent to a franchise, backend/franchise.ts) a courier, with where it went from and to. */
export function sendOut(b:any,actor:Row,o:Row,details:Record<string,any>){
 for(const i of b.all('order_items').filter((x:Row)=>x.orderId===o.id)){
  const q=i.qty-(i.delivered||0)-(i.cancelled||0)-(i.inTransit||0);
  if(q<=0)continue;
  const r=b.reservation(i.id);
  if(r){
   requireThat(r.remaining>=q,'Stock held for '+i.productName+' is short. Check Inventory.');
   b.update('reservations',r.id,{remaining:r.remaining-q});
   consume(b,actor,i,q,'Dispatch',o.number);
  }else requireThat(i.untracked,'Stock was not held for '+i.productName);
  b.update('order_items',i.id,{inTransit:(i.inTransit||0)+q});
 }
 b.deriveOrder(o.id);
 b.update('orders',o.id,{delivery:{...(o.delivery||{address:o.address,date:o.deliveryDate}),status:'Dispatched',dispatchedBy:actor.name,...details}});
}

export function deliverOrder(b:any,actor:Row,p:any){
 const o=b.get('orders',p.id);
 requireThat(['Dispatched','Partially dispatched'].includes(o.status)&&o.delivery?.status==='Dispatched','Dispatch this order before marking it delivered');
 requireThat(!openStops(b,o.id),'This order is on a delivery trip. Complete it there.');
 const at=moment(p.at,'delivery');
 // Times are entered to the minute; a send stamped by the server (stock to a franchise) carries seconds, so compare minutes.
 requireThat(at.slice(0,16)>=String(o.delivery.dispatchedAt).slice(0,16),'Delivery time is before the dispatch time');
 for(const i of b.all('order_items').filter((x:Row)=>x.orderId===o.id))
  if(i.inTransit)b.update('order_items',i.id,{delivered:(i.delivered||0)+i.inTransit,inTransit:0});
 b.deriveOrder(o.id);
 b.update('orders',o.id,{delivery:{...o.delivery,status:'Delivered',deliveredAt:at,deliveredBy:actor.name,note:optional(p.note,'Note',200)}});
 b.notify('delivery',o.customerId,`Order ${o.number} delivered. Thank you.`,'delivered:'+o.id);
 return b.get('orders',o.id);
}
