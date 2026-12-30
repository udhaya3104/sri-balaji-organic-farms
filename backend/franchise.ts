// Franchises. Head Office creates each franchise, with a login for its owner. A franchise is a complete business of
// its own: team, products, stock, bills, money and reports, kept in a database space of its own (a PostgreSQL
// schema, or a SQLite file beside the main one), so nothing one franchise does can show up in another's books.
// Head Office keeps the list of franchises, a customer record for each (stock sent to a franchise is billed to it
// like any credit sale) and the stock requests. A franchise deals with Head Office in one way only: it asks for
// stock. What Head Office sends goes straight into the franchise's stock at the billed cost, so its profit & loss
// stays right; what the franchise owes is kept at Head Office, in Receivables.
import {randomBytes,randomUUID} from 'node:crypto';
import {join,dirname} from 'node:path';
import {Store,requireThat,text,integer,today,addDays,isPostgres,type Row} from './db.ts';
import {Business} from './service.ts';
import {setPassword,endSessions,checkPassword,loginId,mobile,canSignIn} from './auth.ts';
import {pnlDays} from './pnl.ts';
import {checkout,sendOut,phone10} from './checkout.ts';
import {writeMove,config} from './inventory.ts';
import {saveCustomer,nextCode} from './customers.ts';
import {nextNumber} from './purchasing.ts';
import {useRealPhotos} from './import-client.ts';
import {roundQty} from '../src/app/stock-model.ts';

export const HQ='main';
export const HQ_SUPPLIER='head-office';
const ID=/^[a-z0-9]{6,24}$/;
type Item=Record<string,any>;
/** Sections Head Office may switch off for every franchise. POS, stock, customers, money, reports, team and settings always stay. */
export const OPTIONAL_SECTIONS=['deliveries','purchases','suppliers','follow-ups','whatsapp','campaigns','automations'];
/** The price stock is charged at when Head Office sends it: the product's franchise rate, its cost, or its selling price. */
export const PRICE_RULES=['franchise','cost','selling'];
export const isSalary=(category:string)=>/salar|wage/i.test(String(category||''));

const optional=(v:any,label:string,max:number)=>{
 if(v==null||String(v).trim()==='')return '';
 requireThat(typeof v==='string'&&v.length<=max,`${label} can be at most ${max} characters`);
 return v.trim();
};
const dateOnly=(v:any,label:string)=>{requireThat(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v)),'Choose a valid '+label);return v as string};
/** "Anna Nagar" → "annanagar", for the suggested login ID. */
export const slug=(s:string)=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'');
const stamp=(r:Item,step:string,by:string,note='')=>[...(r.history||[]),{step,by,at:new Date().toISOString(),...(note?{note}:{})}];
const sum=(rows:Item[],key:string)=>rows.reduce((n,r)=>n+(Number(r[key])||0),0);
const owner=(a:Row)=>requireThat(a.role==='Owner'&&!a.readOnly&&!a.tenantOff?.includes('franchises'),'Only the Head Office owner can do this',403);

export type FranchiseConfig={prefix:string;price:string;off:string[]};
export function franchiseConfig(hq:Store):FranchiseConfig{
 let c:any={};try{c=hq.get('settings','business').franchise||{}}catch{/* no settings yet */}
 return {prefix:typeof c.prefix==='string'?c.prefix:'merchant.',price:PRICE_RULES.includes(c.price)?c.price:'franchise',
  off:Array.isArray(c.off)?c.off.filter((m:string)=>OPTIONAL_SECTIONS.includes(m)):[]};
}

/** Every franchise's database, opened when first needed, plus one sign-in directory for Head Office and all franchises. */
export class Tenants{
 hq:Store;
 private stores=new Map<string,Store>();
 private logins=new Map<string,string>();
 private indexed=false;
 constructor(hq:Store){this.hq=hq}
 list():Row[]{return this.hq.all('franchises')}
 get(id:string):Row{requireThat(ID.test(String(id)),'Franchise not found',404);return this.hq.get('franchises',id)}
 store(id:string):Store{
  if(id===HQ)return this.hq;
  requireThat(ID.test(String(id)),'Franchise not found',404);
  let s=this.stores.get(id);
  if(!s){
   const t=this.hq.target;
   s=isPostgres(t)?new Store(t,{schema:'fr_'+id}):new Store(t===':memory:'?':memory:':join(dirname(t),'franchises',id+'.sqlite'));
   this.stores.set(id,s);
  }
  return s;
 }
 business(id:string):Business{
  const b=new Business(this.store(id));
  b.hooks=id===HQ?hqHooks(this):franchiseHooks(this,id);
  return b;
 }
 close(){for(const s of this.stores.values())s.close();this.stores.clear()}
 /** Once at start-up, for franchises made before stock from Head Office went straight into stock: Head Office stops
  *  being one of their suppliers (unless their books already use it), and stock it sent that nobody counted in yet
  *  is added now. */
 tidy(){
  for(const f of this.list())try{
   const s=this.store(f.id);
   useRealPhotos(s);
   const used=['stock_docs','bills','supplier_payments','purchases','movements'].some(k=>s.all(k).some(x=>x.supplierId===HQ_SUPPLIER));
   if(!used&&s.all('suppliers').some(x=>x.id===HQ_SUPPLIER))s.tx(()=>s.db.prepare('DELETE FROM suppliers WHERE id=?').run(HQ_SUPPLIER));
   for(const r of this.hq.all('stock_requests').filter(x=>x.franchiseId===f.id&&x.status==='Dispatched'))this.hq.tx(()=>{
    const delivered=deliver(this,f,r.lines,r.dispatch||{},r.number,r.dispatch?.by||'Head Office');
    this.hq.update('stock_requests',r.id,{status:'Sent',delivered,history:stamp(r,'Added to stock','')});
   });
  }catch(e){console.error(JSON.stringify({event:'franchise_tidy_failed',franchise:f.id,message:(e as Error).message}))}
 }
 // One sign-in page serves everyone, so each login (email or mobile) must belong to exactly one business.
 private keys(u:Row){const k:string[]=[];if(u.email)k.push('e:'+String(u.email).toLowerCase());if(u.phone)k.push('p:'+String(u.phone));return k}
 index(){
  this.logins.clear();
  const load=(id:string)=>{for(const u of this.store(id).all('users'))for(const k of this.keys(u))if(!this.logins.has(k))this.logins.set(k,id)};
  load(HQ);
  for(const f of this.list())load(f.id);
  this.indexed=true;
 }
 /** The business a login belongs to; Head Office when no franchise has it. Same order as findLogin: mobile first. */
 tenantOf(identifier:unknown):string{
  if(!this.indexed)this.index();
  const id=String(identifier??'').trim().toLowerCase();
  if(!id)return HQ;
  let phone='';try{phone=mobile(id)}catch{/* not a mobile number */}
  return (phone&&this.logins.get('p:'+phone))||this.logins.get('e:'+id)||HQ;
 }
 /** The name of the other business already using this login, or ''. */
 clash(login:string,tenant:string):string{
  if(!this.indexed)this.index();
  const holder=this.logins.get('e:'+String(login).toLowerCase());
  if(!holder||holder===tenant)return '';
  return holder===HQ?'Head Office':this.list().find(f=>f.id===holder)?.name||'another franchise';
 }
}

export function hqHooks(t:Tenants){
 return {
  franchise:(b:Business,a:Row,p:any)=>saveFranchise(t,b,a,p),
  franchiseMember:(b:Business,a:Row,p:any)=>member(t,a,p),
  franchiseSettings:(b:Business,a:Row,p:any)=>saveConfig(b,a,p),
  franchiseProducts:(b:Business,a:Row,p:any)=>shareProducts(t,b,a,p),
  stockRequestDispatch:(b:Business,a:Row,p:any)=>dispatchRequest(t,b,a,p),
  stockRequestDecline:(b:Business,a:Row,p:any)=>declineRequest(b,a,p),
 };
}
export function franchiseHooks(t:Tenants,id:string){
 return {
  stockRequest:(b:Business,a:Row,p:any)=>requestStock(t,id,a,p),
 };
}

// ── Franchises ────────────────────────────────────────────────────────────────
function saveFranchise(t:Tenants,b:Business,a:Row,p:any){
 owner(a);
 const old=p.id?t.get(String(p.id)):null;
 if(old&&p.status!==undefined)return setStatus(t,b,a,old,p);
 const name=text(p.name,'Franchise name',80);
 requireThat(!t.list().some(f=>f.id!==old?.id&&f.name.toLowerCase()===name.toLowerCase()),'A franchise called '+name+' already exists');
 const fields={name,person:text(p.person,'Owner name',80),phone:p.phone?phone10(p.phone,'Mobile number'):'',
  area:optional(p.area,'Area',80),address:optional(p.address,'Address',300),gst:optional(p.gst,'GSTIN',20).toUpperCase(),
  notes:optional(p.notes,'Notes',500),openedOn:p.openedOn?dateOnly(p.openedOn,'opening date'):old?.openedOn||today()};
 if(old){
  if(old.customerId)b.update('customers',old.customerId,{name:fields.name+' (Franchise)',person:fields.person,area:fields.area});
  return b.update('franchises',old.id,fields);
 }
 const login=loginId(p.login||franchiseConfig(b.store).prefix+slug(name));
 const used=t.clash(login,'');
 requireThat(!used,`The login ID ${login} is already used at ${used}`);
 const password=checkPassword(p.password);
 let id='';
 do id='f'+randomBytes(5).toString('hex');while(t.list().some(f=>f.id===id));
 const customerId=franchiseCustomer(b,a,id,fields);
 const row=b.add('franchises',{id,...fields,status:'Active',login,customerId,createdBy:a.name,history:stamp({},'Created',a.name)});
 setUp(t,b,id,{...fields,login,password});
 return row;
}
/** Head Office bills stock to the franchise like any customer, so dues from franchises show in Receivables. */
function franchiseCustomer(b:Business,a:Row,id:string,f:Item){
 const fields={name:f.name+' (Franchise)',category:'Franchise',person:f.person,area:f.area,address:f.address,gst:f.gst,terms:7};
 // A franchise owner who already buys from Head Office keeps that customer record; the franchise gets its own.
 if(f.phone&&!b.all('customers').some(c=>c.phone===f.phone))return saveCustomer(b,a,{...fields,phone:f.phone},{franchiseId:id}).id;
 return b.add('customers',{...fields,addresses:f.address?[f.address]:[],franchiseId:id,code:nextCode(b.all('customers')),active:true,consent:false,paused:false,
  creditLimit:null,scheduleMode:'Manual',version:0,createdBy:a.id,log:[]}).id;
}
/** A new franchise starts with its owner's login, one store location and Head Office's products (no stock). */
function setUp(t:Tenants,hq:Business,id:string,f:Item){
 const s=t.store(id),head=hq.settings();
 requireThat(!s.all('settings').length,'This franchise already has records');
 s.tx(()=>{
  s.add('settings',{id:'business',name:f.name,owner:f.person,phone:f.phone,email:'',address:f.address||f.area||'',gst:f.gst,timezone:'Asia/Kolkata',currency:'INR',
   traySize:head.traySize||30,quietStart:20,quietEnd:8,mode:'Client records',automations:{order:false,payment:false,delivery:false,reorder:false},
   franchiseId:id,headOffice:head.name,...(head.inventory?{inventory:head.inventory}:{}),...(head.expenseCategories?{expenseCategories:head.expenseCategories}:{})});
  s.add('users',{id:'owner',name:f.person,role:'Owner',active:true,email:f.login,department:'Management'});
  setPassword(s,'owner',f.password);
  s.add('warehouses',{id:'pending',name:'Unassigned • drafts only',active:false});
  s.add('warehouses',{id:'main',name:f.name+' store',area:f.area||f.name,kind:'Store',ownership:'Company',active:true});
  copyProducts(hq.store,s,false);
  // The one-off clean-ups of the original database (pack photos, sample team) have nothing to do here: the
  // products come with Head Office's photos.
  for(const v of [4,5,6])s.db.prepare('INSERT INTO migrations(version,applied_at) VALUES(?,?) ON CONFLICT DO NOTHING').run(v,new Date().toISOString());
 });
}
function setStatus(t:Tenants,b:Business,a:Row,f:Row,p:any){
 requireThat(['Active','Paused'].includes(p.status),'Choose Active or Paused');
 if(p.status===f.status)return f;
 // Pausing signs everyone in the franchise out at once; they cannot sign in until it is resumed.
 if(p.status==='Paused'){const now=Date.now();t.store(f.id).db.prepare('UPDATE sessions SET expires=?, ended=? WHERE expires>?').run(now,'paused',now)}
 return b.update('franchises',f.id,{status:p.status,history:stamp(f,p.status==='Paused'?'Paused':'Resumed',a.name,optional(p.reason,'Reason',300))});
}
/** Head Office resets a franchise team member's password, or turns them off or on. The franchise's activity log records it. */
function member(t:Tenants,a:Row,p:any){
 owner(a);
 const f=t.get(String(p.franchiseId||'')),s=t.store(f.id),u=s.get('users',String(p.userId||''));
 const turn=typeof p.active==='boolean'&&p.active!==(u.active!==false);
 requireThat(p.password||turn,'Nothing to change');
 const fb=new Business(s),by={id:'head-office',name:'Head Office ('+a.name+')'};
 s.tx(()=>{
  if(p.password){setPassword(s,u.id,p.password);endSessions(s,u.id,'password');fb.audit(by,'Password reset by Head Office',{id:u.id,name:u.name})}
  if(turn){
   if(!p.active&&u.role==='Owner')requireThat(s.all('users').some(x=>x.id!==u.id&&x.role==='Owner'&&x.active!==false),`${u.name} is the franchise's only owner. Pause the franchise instead.`);
   s.update('users',u.id,{active:p.active});
   if(!p.active)endSessions(s,u.id,'inactive');
   fb.audit(by,p.active?'Turned on by Head Office':'Turned off by Head Office',{id:u.id,name:u.name,reason:optional(p.reason,'Reason',300)});
  }
 });
 return {id:u.id,name:u.name,franchiseId:f.id,active:turn?p.active:u.active!==false,passwordReset:!!p.password};
}
function saveConfig(b:Business,a:Row,p:any){
 owner(a);
 const prefix=String(p.prefix??'').trim().toLowerCase();
 requireThat(prefix.length<=30&&/^[a-z0-9._-]*$/.test(prefix),'The login start can use letters, numbers, dots and dashes (up to 30)');
 requireThat(PRICE_RULES.includes(p.price),'Choose the price for stock sent to franchises');
 requireThat(Array.isArray(p.off),'Choose the sections franchises can use');
 const off=[...new Set<string>(p.off.map(String))].filter(m=>OPTIONAL_SECTIONS.includes(m));
 const cfg={prefix,price:p.price,off};
 b.update('settings','business',{franchise:cfg});
 return {id:'franchise-settings',...cfg};
}

// ── Products ─────────────────────────────────────────────────────────────────
// Head Office's own counts (staged: the quantity in its import file) mean nothing in a franchise's books.
const DROP=['createdAt','updatedAt','opened','branchId','deletedAt','deletedBy','deletedById','statusBeforeDelete','staged'];
const SHARED=['name','image','labelImage','pricePaise','mrp','retailPaise','wholesalePaise','distributorPaise','franchisePaise','gst','gstIncluded','memberDiscount'];
const cleanProduct=(p:Row)=>{const row:Row={...p};for(const k of DROP)delete row[k];return {...row,fromHeadOffice:true}};
/** Head Office products a franchise does not have yet are added with the same id (so stock requests match); with
 *  update, names, photos and prices of the ones it has follow Head Office. Stock is never copied. */
export function copyProducts(from:Store,to:Store,update:boolean){
 const all=from.all('products'),have=new Map(to.all('products').map(p=>[p.id,p]));
 // A pack whose loose stock item is in Trash still needs that item.
 const needed=new Set(all.filter(p=>!p.deletedAt&&p.stockId&&p.stockId!==p.id).map(p=>p.stockId));
 let added=0,updated=0;
 for(const p of all){
  if(p.deletedAt&&!needed.has(p.id))continue;
  const old=have.get(p.id);
  if(!old){to.add('products',cleanProduct(p));added++;continue}
  if(!update||old.deletedAt)continue;
  const patch=Object.fromEntries(SHARED.filter(k=>p[k]!==undefined&&JSON.stringify(p[k])!==JSON.stringify(old[k])).map(k=>[k,p[k]]));
  if(Object.keys(patch).length){to.update('products',p.id,patch);updated++}
 }
 return {added,updated};
}
function shareProducts(t:Tenants,b:Business,a:Row,p:any){
 owner(a);
 let added=0,updated=0,franchises=0;
 for(const f of t.list()){const s=t.store(f.id),r=s.tx(()=>copyProducts(b.store,s,p.prices===true));added+=r.added;updated+=r.updated;franchises++}
 return {id:'franchise-products',franchises,added,updated};
}
function copyMissing(from:Store,to:Store,ids:string[]){
 const have=new Set(to.all('products').map(p=>p.id)),want=new Set<string>();
 for(const id of ids){const p=from.get('products',id);want.add(id);if(p.stockId&&p.stockId!==id)want.add(p.stockId)}
 for(const id of want)if(!have.has(id))to.add('products',cleanProduct(from.get('products',id)));
}
const unitOf=(p:Row)=>p.sellingUnit||p.baseUnit||'units';
/** What a franchise can ask Head Office for: Head Office's sellable products. */
export function hqCatalogue(t:Tenants){
 return t.hq.all('products').filter(p=>!p.deletedAt&&p.active!==false&&!p.review&&!['ARCHIVED','INACTIVE'].includes(p.status))
  .map(p=>({id:p.id,name:p.name,unit:unitOf(p),image:p.image||'',category:p.category||'',subcategory:p.subcategory||'',pack:p.pack||1,family:p.family||''}));
}

// ── Stock requests ───────────────────────────────────────────────────────────
// Requested (by the franchise) → Sent (Head Office bills it to the franchise, sends it by courier, and it goes into
// the franchise's stock at once). Head Office can also decline. Requests sent before this rule were "Dispatched"
// (waiting to be counted in) or "Received"; Tenants.tidy finishes the first kind.
function requestStock(t:Tenants,id:string,a:Row,p:any){
 const f=t.get(id),hq=t.hq;
 requireThat(f.status==='Active','This franchise is paused');
 requireThat(Array.isArray(p.lines)&&p.lines.length>=1&&p.lines.length<=30,'Add 1–30 products to one request');
 const merged=new Map<string,number>();
 for(const l of p.lines){
  const qty=integer(l?.qty,'Quantity',1);requireThat(qty<=1000000,'That quantity is too large');
  const productId=String(l?.productId||'');merged.set(productId,(merged.get(productId)||0)+qty);
 }
 const lines=[...merged].map(([productId,qty])=>{
  const prod=hq.get('products',productId);
  requireThat(!prod.deletedAt&&prod.active!==false,prod.name+' is not available from Head Office');
  return {productId,name:prod.name,unit:unitOf(prod),image:prod.image||'',qty};
 });
 const neededBy=p.neededBy?dateOnly(p.neededBy,'needed-by date'):'';
 if(neededBy)requireThat(neededBy>=today(),'The needed-by date cannot be in the past');
 const note=optional(p.note,'Note',500);
 return hq.tx(()=>hq.add('stock_requests',{number:nextNumber(hq.all('stock_requests'),'SR'),franchiseId:id,franchise:f.name,status:'Requested',
  date:today(),neededBy,note,lines,requestedBy:a.name,requestedById:a.id,history:stamp({},'Requested',a.name,note)}));
}
function declineRequest(b:Business,a:Row,p:any){
 owner(a);
 const r=b.get('stock_requests',String(p.id||''));
 requireThat(r.status==='Requested','Only a new request can be declined');
 const reason=text(p.reason,'Reason',300);
 return b.update('stock_requests',r.id,{status:'Declined',declined:{reason,by:a.name,at:new Date().toISOString()},history:stamp(r,'Declined',a.name,reason)});
}
function dispatchRequest(t:Tenants,b:Business,a:Row,p:any){
 owner(a);
 const r=b.get('stock_requests',String(p.id||''));
 requireThat(r.status==='Requested','This request is already '+String(r.status).toLowerCase());
 const f=t.get(r.franchiseId);
 const courier=text(p.courier,'Courier or transport name',80),tracking=optional(p.tracking,'Tracking or LR number',60);
 const given=new Map<string,any>((Array.isArray(p.lines)?p.lines:[]).map((l:any)=>[String(l?.productId),l]));
 const lines=r.lines.map((l:Row)=>{
  const x=given.get(l.productId)||{};
  const sent=integer(x.qty??0,'Quantity to send for '+l.name,0);
  // Never more than the franchise asked for; whether Head Office has that much is checked by the bill itself.
  requireThat(sent<=l.qty,`${f.name} asked for ${l.qty} ${l.unit} of ${l.name}. Send that many or fewer.`);
  return {...l,sent,rate:sent?integer(x.rate,'Rate for '+l.name,1):0};
 });
 const items=lines.filter((l:Row)=>l.sent>0).map((l:Row)=>({productId:l.productId,qty:l.sent,rate:l.rate}));
 requireThat(items.length,'Enter how many to send');
 enough(b,lines,p.warehouseId);
 const charges=integer(p.charges||0,'Courier charges');
 // An ordinary credit bill to the franchise, so the amount shows in Receivables. It is a delivery that leaves at
 // once by courier, so POS → Deliveries shows it on the way, from which store to which franchise, until it is marked delivered.
 const to=place(f.address,f.area)||f.name;
 const sale=checkout(b,a,{customerId:f.customerId,method:'Credit',deliver:true,address:to,deliveryDate:today(),items,warehouseId:p.warehouseId,charges,
  notes:`Stock request ${r.number} for ${f.name} · ${courier}${tracking?' · '+tracking:''}`});
 const from=b.get('warehouses',b.all('order_items').find((i:Row)=>i.orderId===sale.id)!.warehouseId);
 const at=new Date().toISOString();
 sendOut(b,a,b.get('orders',sale.id),{dispatchedAt:at,courier,tracking,from:from.name,fromId:from.id,to:f.name,franchiseId:f.id,stockRequest:r.number});
 b.update('orders',sale.id,{franchiseId:f.id,stockRequestId:r.id});
 // The batch dates of the stock that left, so the franchise's stock keeps the same freshness dates.
 const lots=b.all('movements').filter(m=>m.orderId===sale.id&&m.qty<0).map(m=>({productId:m.productId,packedOn:m.packedOn||'',bestBefore:m.bestBefore||''}));
 const dispatch={courier,tracking,at,by:a.name,charges,from:from.name,fromId:from.id,to,orderId:sale.id,orderNumber:sale.number,
  invoiceId:sale.invoiceId,invoiceNumber:sale.invoiceNumber,amount:sale.amount,lots};
 // Last, so a franchise that cannot take the stock leaves Head Office's bill unmade too.
 const delivered=deliver(t,f,lines,dispatch,r.number,a.name);
 return b.update('stock_requests',r.id,{status:'Sent',lines,dispatch,delivered,history:stamp(r,'Sent',a.name,courier+(tracking?' · '+tracking:''))});
}
/** Loose eggs and boxes of 6 are one stock, so a send that has both is checked as a whole, and the refusal says
 *  what it adds up to. (The bill checks each line again; this only gives the plain answer first.) */
/** The address with the area added, unless the address already names it ("12 Arcot Road, Porur" + "Porur" is not "Porur, Porur"). */
export function place(address:unknown,area:unknown){
 const parts=String(address||'').split(',').map(x=>x.trim()).filter(Boolean),have=new Set(parts.map(x=>x.toLowerCase()));
 for(const x of String(area||'').split(',').map(x=>x.trim()).filter(Boolean))if(!have.has(x.toLowerCase())){parts.push(x);have.add(x.toLowerCase())}
 return parts.join(', ');
}
function enough(b:Business,lines:Row[],warehouseId:any){
 if(typeof warehouseId!=='string'||!warehouseId||warehouseId==='pending')return;
 const need=new Map<string,{qty:number;parts:string[]}>();
 for(const l of lines.filter((x:Row)=>x.sent>0)){
  const prod=b.get('products',l.productId),shared=prod.stockId&&prod.stockId!==prod.id;
  const stockId=shared?prod.stockId:prod.id,per=shared?Number(prod.conversion)||1:1;
  const x=need.get(stockId)||{qty:0,parts:[]};
  x.qty+=l.sent*per;x.parts.push(per>1?`${l.name} ${l.sent} × ${per}`:`${l.name} ${l.sent}`);need.set(stockId,x);
 }
 const where=b.get('warehouses',warehouseId);
 for(const [stockId,x] of need){
  if(!b.tracked(stockId,where.id))continue;
  const have=b.stock(stockId,where.id).available,base=b.get('products',stockId);
  requireThat(have>=x.qty,`${where.name} has ${have} ${base.baseUnit||base.sellingUnit||''} of ${base.name}. This send needs ${x.qty}${x.parts.length>1?' ('+x.parts.join(', ')+')':''}. Send less.`.replace(/  +/g,' '));
 }
}
/** Stock Head Office sends goes straight into the franchise's store, at the billed rate with the courier charges
 *  spread over it, so the franchise's profit & loss carries the right cost. Packs that share loose stock (a box of
 *  6 eggs) arrive as that loose stock. */
function deliver(t:Tenants,f:Row,lines:Row[],d:Item,number:string,by:string){
 const s=t.store(f.id),sent=lines.filter((l:Row)=>l.sent>0);
 return s.tx(()=>{
  copyMissing(t.hq,s,sent.map((l:Row)=>l.productId));
  const byStock=new Map<string,{productId:string;qty:number;value:number}>();
  for(const l of sent){
   const prod=s.get('products',l.productId),shared=prod.stockId&&prod.stockId!==prod.id;
   const stockId=shared?prod.stockId:prod.id,conversion=shared?Number(prod.conversion)||1:1;
   const x=byStock.get(stockId)||{productId:stockId,qty:0,value:0};
   x.qty+=l.sent*conversion;x.value+=l.sent*l.rate;byStock.set(stockId,x);
  }
  const location=s.all('warehouses').find(w=>w.id==='main'&&w.active!==false)||s.all('warehouses').find(w=>w.active!==false&&w.id!=='pending');
  requireThat(location,f.name+' has no stock location. Ask them to add one in Settings → Branch Management.');
  const date=today(),division=config(s).divisions[0],goods=[...byStock.values()].reduce((n,x)=>n+x.value,0),charges=Number(d.charges)||0;
  const actor={id:'head-office',name:'Head Office ('+by+')',role:'Owner'};
  for(const x of byStock.values()){
   const prod=s.get('products',x.productId),dated=prod.category==='Eggs'||!!prod.shelfTracking;
   const lots=(d.lots||[]).filter((m:Row)=>m.productId===x.productId);
   const packed=lots.map((m:Row)=>m.packedOn).filter(Boolean).sort()[0]||date;
   const expiry=lots.map((m:Row)=>m.bestBefore).filter(Boolean).sort()[0]||addDays(date,Number(prod.shelfDays)||21);
   const cost=Math.round((x.value+(goods?charges*x.value/goods:0))/x.qty);
   writeMove(s,actor,{productId:x.productId,warehouseId:location!.id,lot:randomUUID(),batch:number,date,division,source:'Head Office',
    type:'Receipt from Head Office',ref:number,reason:'Stock request '+number+' · '+d.invoiceNumber,qty:roundQty(x.qty),costPaise:cost,
    ...(dated?{packedOn:packed<=date?packed:date,bestBefore:expiry>=date?expiry:date}:{})});
  }
  new Business(s).audit(actor,'Stock from Head Office',{id:number,number,invoiceNumber:d.invoiceNumber,amount:d.amount,products:sent.length});
  return {at:new Date().toISOString(),location:location!.name,amount:d.amount};
 });
}

// ── What Head Office sees ────────────────────────────────────────────────────
/** Stock requests not yet sent or declined, oldest first: the app polls this to sound an alert at Head Office. */
export function waiting(t:Tenants){
 return t.hq.all('stock_requests').filter(r=>r.status==='Requested').map(r=>({id:r.id,number:r.number,franchise:r.franchise,franchiseId:r.franchiseId,
  date:r.date,neededBy:r.neededBy||'',note:r.note||'',products:r.lines.length,units:sum(r.lines,'qty'),by:r.requestedBy||'',at:r.createdAt}));
}
/** Per franchise: today's bills, dues, day-by-day sales and P&L, salaries by person and the team. */
export function board(t:Tenants){
 const day=today(),month=day.slice(0,7),hq=t.business(HQ);
 return t.list().map(f=>{
  const info={id:f.id,name:f.name,person:f.person,phone:f.phone,area:f.area,address:f.address,gst:f.gst,notes:f.notes,openedOn:f.openedOn,status:f.status,
   login:f.login,customerId:f.customerId,createdAt:f.createdAt,history:f.history||[],owesHeadOffice:f.customerId?hq.exposure(f.customerId):0};
  try{
   const s=t.store(f.id),b=new Business(s);
   const orders=new Map(s.all('orders').map(o=>[o.id,o])),pays=new Map(s.all('payments').map(p=>[p.id,p])),paid=new Map<string,number>();
   for(const x of s.all('allocations')){const p=pays.get(x.paymentId);if(p&&!p.reversed)paid.set(x.invoiceId,(paid.get(x.invoiceId)||0)+x.amount)}
   const bills=s.all('invoices').filter(i=>orders.get(i.orderId)?.status!=='Cancelled').map(i=>{const net=i.amount-(i.credit||0);
    return {date:i.date,net,balance:net-(paid.get(i.id)||0),actorId:orders.get(i.orderId)?.actorId||''}});
   const days=new Map<string,Item>();
   const at=(date:string):Item=>{let x=days.get(date);if(!x){x={date,bills:0,billed:0,collected:0};days.set(date,x)}return x};
   for(const i of bills){const x=at(i.date);x.bills++;x.billed+=i.net}
   for(const p of pays.values())if(!p.reversed&&p.date)at(p.date).collected+=p.amount;
   const todays=bills.filter(i=>i.date===day),ready=canSignIn(s);
   const team=s.all('users').map(u=>{
    const mine=bills.filter(i=>i.actorId===u.id),td=mine.filter(i=>i.date===day),mo=mine.filter(i=>i.date.startsWith(month));
    return {id:u.id,name:u.name,role:u.role,active:u.active!==false,login:u.email||u.phone||'',lastSignIn:u.lastSignIn||'',signIn:ready.has(u.id),
     custom:u.role!=='Owner'&&!!u.access,todayBills:td.length,todayBilled:sum(td,'net'),monthBills:mo.length,monthBilled:sum(mo,'net')};
   });
   const last=s.recent('audits',8).find(x=>!String(x.action).startsWith('Before '));
   return {...info,
    today:{bills:todays.length,billed:sum(todays,'net'),unpaid:todays.reduce((n,i)=>n+Math.max(0,i.balance),0),collected:days.get(day)?.collected||0,
     orders:[...orders.values()].filter(o=>o.date===day&&!['Draft','Cancelled'].includes(o.status)).length},
    dues:bills.reduce((n,i)=>n+Math.max(0,i.balance),0),
    days:[...days.values()].sort((x,y)=>x.date.localeCompare(y.date)),
    pnl:pnlDays(b),
    salaries:s.all('expenses').filter(e=>e.status!=='Void'&&!e.stockDocId&&isSalary(e.category)).map(e=>({date:e.date,person:e.subcategory||'',amount:e.amount||0})),
    team,lastActivity:last?.at||''};
  }catch(e){return {...info,error:(e as Error).message}}
 });
}
export function hqFranchiseData(t:Tenants){
 return {franchiseBoard:board(t),stockRequests:t.hq.all('stock_requests'),franchiseConfig:franchiseConfig(t.hq),franchiseSections:OPTIONAL_SECTIONS};
}
/** What a franchise sees of Head Office: its own stock requests and who Head Office is. */
export function franchiseData(t:Tenants,id:string){
 const f=t.get(id);
 let headOffice='Head Office';try{headOffice=t.hq.get('settings','business').name||headOffice}catch{/* no settings */}
 return {franchise:{id:f.id,name:f.name,status:f.status,headOffice},hqRequests:t.hq.all('stock_requests').filter(r=>r.franchiseId===id)};
}

// ── Live activity ────────────────────────────────────────────────────────────
const rupees=(p:number)=>'₹'+(p/100).toLocaleString('en-IN',{maximumFractionDigits:2});
const words=(action:string)=>action.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/^./,c=>c.toUpperCase());
const QUIET=new Set(['Database initialized','Opened franchise view','Demo role switch','Stock from Head Office']);
/** One activity-log entry in plain words, or null for the ones not worth showing. */
export function describe(a:Item,customer:(id:string)=>string):{kind:string;text:string;amount?:number}|null{
 const r=a.after||{},act=String(a.action||'');
 if(act.startsWith('Before ')||QUIET.has(act))return null;
 const to=(id:string)=>{const n=customer(id);return n?' to '+n:''};
 switch(act){
  case 'checkout':{
   const how=!r.paidNow?'on credit':r.onCredit?`${r.payMethod} ${rupees(r.paidNow)}, rest on credit`:'paid by '+r.payMethod;
   return {kind:'sale',text:`Billed ${r.invoiceNumber||r.number||''}${to(r.customerId)} · ${how}`,amount:r.amount};
  }
  case 'order':return {kind:'sale',text:`Order ${r.number||''}${to(r.customerId)}`,amount:r.amount};
  case 'cancelOrder':return {kind:'sale',text:`Cancelled ${r.number||'an order'}`};
  case 'payment':{const n=customer(r.customerId);return {kind:'payment',text:`Payment received${n?' from '+n:''} · ${r.method||''}`,amount:r.amount}}
  case 'reversePayment':return {kind:'payment',text:'Payment reversed',amount:r.amount};
  case 'expense':{const rows:Row[]=Array.isArray(r.saved)?r.saved:[r];
   return {kind:'expense',text:'Expense: '+[...new Set(rows.map(x=>[x.category,x.subcategory].filter(Boolean).join(' · ')))].join(', '),amount:sum(rows,'amount')}}
  case 'voidExpense':return {kind:'expense',text:'Expense cancelled: '+(r.category||''),amount:r.amount};
  case 'cashEntry':return {kind:'payment',text:'Petty cash: '+(r.kind||'entry'),amount:r.amount};
  case 'dispatchOrder':return {kind:'delivery',text:`Dispatched ${r.number||''}${r.delivery?.vehicle?' · '+r.delivery.vehicle:''}`};
  case 'deliverOrder':return {kind:'delivery',text:`Delivered ${r.number||''}`};
  case 'inventoryDoc':return {kind:'stock',text:`${r.kind||'Stock'} ${r.number||''} · ${r.status||''}`};
  case 'purchaseOrder':return {kind:'stock',text:`Purchase order ${r.number||''} · ${r.status||''}`,amount:r.amount};
  case 'customer':return {kind:'customer',text:'Customer saved: '+(r.name||'')};
  case 'staff':return {kind:'team',text:'Team member saved: '+(r.name||'')};
  case 'stockRequest':return {kind:'request',text:`Asked Head Office for stock · ${r.number} · ${r.lines?.length||0} products`};
  case 'stockRequestCancel':return {kind:'request',text:`Cancelled stock request ${r.number}`};
  case 'stockRequestDispatch':return {kind:'request',text:`Sent stock to ${r.franchise} · ${r.number} · ${r.dispatch?.courier||''}`,amount:r.dispatch?.amount};
  case 'stockRequestDecline':return {kind:'request',text:`Declined stock request ${r.number} from ${r.franchise}`};
  case 'stockRequestReceive':return {kind:'request',text:`Received Head Office stock · ${r.number}${r.receipt?.short?' · some items missing':''}`,amount:r.receipt?.amount};
  case 'franchise':return {kind:'franchise',text:`Franchise ${r.status==='Paused'?'paused':'saved'}: ${r.name||''}`};
  case 'franchiseMember':return {kind:'team',text:`${r.passwordReset?'Password reset':'Access changed'} for ${r.name||''}`};
 }
 if(act.startsWith('Signed in'))return {kind:'login',text:'Signed in'+(r.device?' on '+r.device:'')+(act.includes('other device')?', the other device was signed out':'')};
 if(/by Head Office$/.test(act))return {kind:'team',text:`${act}: ${r.name||''}`};
 return {kind:'other',text:words(act)+(r.number?' '+r.number:r.name?' · '+r.name:'')};
}
/** The newest entries across Head Office and every franchise (or one of them), newest first. */
export function activity(t:Tenants,{branch='',limit=50}:{branch?:string;limit?:number}={}){
 const n=Math.max(1,Math.min(200,limit|0||50));
 const sources=([[HQ,'Head Office'],...t.list().map(f=>[f.id,f.name])] as [string,string][]).filter(([id])=>!branch||branch===id);
 const out:Row[]=[];
 for(const [id,name] of sources){
  const s=t.store(id),names=new Map<string,string>();
  const customer=(cid:string)=>{if(!cid)return '';if(!names.has(cid)){let v='';try{v=s.get('customers',cid).name}catch{/* removed */}names.set(cid,v)}return names.get(cid)!};
  for(const a of s.recent('audits',n*2)){
   const d=describe(a,customer);
   if(d)out.push({id:id+':'+a.id,at:a.at,branch:id,branchName:name,who:a.actor||'',...d});
  }
 }
 return out.sort((x,y)=>String(y.at).localeCompare(String(x.at))).slice(0,n);
}
