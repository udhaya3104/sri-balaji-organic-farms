import {integer,requireThat,text,type Row,type Store} from './db.ts';

export function saveVariant(store:Store,p:any){
  const old=p.id?store.get('products',p.id):null;
  requireThat(!old?.deletedAt,'This product is in Trash. Restore it first.');
  const fields:Record<string,any>={};
  for(const key of ['family','sku','barcode','description','category','subcategory','sellingUnit','baseUnit','purchaseUnit','hsn','netQuantity','fssai','packedBy','address','storage','nutrition','basis','template','branchId','image','labelImage']){
    fields[key]=String(p[key]??old?.[key]??'').trim();
    requireThat(fields[key].length<=2000,'Field too long');
  }
  for(const key of ['pricePaise','costPaise','pack','conversion','minimum','reorder','shelfDays','retailPaise','wholesalePaise','distributorPaise','franchisePaise','mrp','gst','memberDiscount']){
    const value=p[key]===undefined?old?.[key]:p[key];
    fields[key]=value==null||value===''?null:Number(value);
    if(fields[key]!=null){
      requireThat(Number.isFinite(fields[key])&&fields[key]>=0,'Invalid '+key);
      if(!['mrp','gst','memberDiscount'].includes(key))integer(fields[key],key,['conversion','pack','pricePaise'].includes(key)?1:0);
      if(['gst','memberDiscount'].includes(key))requireThat(fields[key]<=100,'Percentage exceeds 100');
    }
  }
  for(const key of ['batchTracking','shelfTracking','wastageTracking','gstIncluded'])fields[key]=p[key]===undefined?old?.[key]:p[key]===true;
  const name=text(p.name,'Product name',120);
  const status=p.status||'PENDING';
  requireThat(['PENDING','ACTIVE','INACTIVE','ARCHIVED','SOLDOUT'].includes(status),'Unknown status');
  // Products in Trash do not block a SKU, barcode or variant; restoring checks again.
  const products=store.all('products').filter(x=>!x.deletedAt);
  if(fields.branchId)requireThat(store.get('warehouses',fields.branchId).active!==false,'Choose an active branch');
  for(const key of ['image','labelImage'])requireThat(!fields[key]||/^\/farm\/(photo\/)?[a-z0-9.-]+$/i.test(fields[key]),'Choose a local farm asset');
  requireThat(!fields.barcode||/^[ -~]{1,64}$/.test(fields.barcode),'Use a printable barcode');
  if(/^\d{13}$/.test(fields.barcode)){
    const checksum=Array.from(String(fields.barcode)).reduce((sum,digit,i)=>sum+Number(digit)*(i%2?3:1),0);
    requireThat(checksum%10===0,'Invalid EAN-13 check digit');
  }
  for(const key of ['sku','barcode'])requireThat(!fields[key]||!products.some(x=>x.id!==p.id&&x[key]===fields[key]),'Duplicate '+key);
  if(old&&old.baseUnit!==fields.baseUnit)requireThat(!store.all('movements').some(m=>m.productId===old.id),'Posted units cannot be changed. Create a new SKU.');
  const sourceId=p.stockId===undefined?old?.stockId:p.stockId;
  fields.stockId=sourceId||old?.id||null;
  if(old&&fields.stockId!==(old.stockId||old.id)){
    requireThat(!store.all('movements').some(x=>x.productId===old.id)&&
      !store.all('order_items').some(x=>x.productId===old.id)&&
      !store.all('purchase_items').some(x=>x.productId===old.id)&&
      !products.some(x=>x.id!==old.id&&x.stockId===old.id),'Cannot switch stock source after use');
    requireThat(!old.stockId||old.stockId===old.id,'This pack already has a stock source');
  }
  if(sourceId&&sourceId!==old?.id){
    const source=store.get('products',sourceId);
    requireThat((!source.stockId||source.stockId===source.id)&&source.conversion===1&&source.configured&&
      source.baseUnit===fields.baseUnit&&source.family===fields.family,'Choose the base item of the same family and unit');
    requireThat(fields.conversion===fields.pack&&fields.pack>1,'Shared packs must deduct their pack quantity');
  }
  const configured=!!(fields.baseUnit&&fields.sellingUnit&&fields.category&&fields.pack&&fields.conversion&&!old?.review);
  const active=status==='ACTIVE'&&configured&&fields.pricePaise>0;
  if(active&&fields.family)requireThat(!products.some(x=>x.id!==p.id&&x.active&&x.family===fields.family&&x.pack===fields.pack&&x.sellingUnit===fields.sellingUnit),'Matching variant already exists');
  if(old&&old.stockId!==old.id&&old.stockId){
    requireThat(fields.conversion===old.conversion&&fields.pack===old.pack&&fields.baseUnit===old.baseUnit,'Shared stock conversion cannot be changed here');
  }else if(old&&products.some(x=>x.stockId===old.id&&x.id!==old.id)){
    requireThat(fields.family===old.family&&fields.baseUnit===old.baseUnit&&fields.pack===1&&fields.conversion===1,'Loose stock is shared by other packs');
  }
  const data={...fields,name,status,active,configured,variety:fields.subcategory||fields.category};
  return old?store.update('products',old.id,data):store.add('products',data);
}

export function checkLocation(product:Row,location:Row){
  requireThat(location.active!==false,'Choose an active stock location');
  requireThat(!product.branchId||product.branchId===location.id,'Product unavailable at this branch');
}

export function inventoryUnit(store:Store,id:string,location:string){
  const product=store.get('products',id);
  requireThat(product.configured!==false,'Confirm the inventory unit in Product Masters');
  requireThat(!product.stockId||product.stockId===id,'Use the linked loose stock product');
  checkLocation(product,store.get('warehouses',location));
  return product;
}


// ── Delete, restore and bulk edit ───────────────────────────────────────────
// Delete moves products to Trash: hidden everywhere you pick products, kept for
// old bills and stock history, restorable for 60 days, then removed if unused.
export const TRASH_DAYS=60;
function idList(v:any){
  requireThat(Array.isArray(v)&&v.length>0&&v.length<=500,'Select 1–500 products');
  const ids=[...new Set(v.map((x:any)=>String(x)))] as string[];
  return ids;
}
const onHand=(store:Store,id:string)=>store.all('movements').filter(m=>m.productId===id).reduce((n,m)=>n+Number(m.qty||0),0);
const OPEN=['Draft','Confirmed','Partially dispatched','Dispatched','Partially delivered'];

export function deleteProducts(store:Store,actor:Row,p:any){
  const ids=idList(p.ids),chosen=new Set(ids);
  const rows=ids.map(id=>store.get('products',id));
  const blocked:string[]=[];
  const openOrders=new Set(store.all('orders').filter(o=>OPEN.includes(o.status)).map(o=>o.id));
  const openPOs=new Set(store.all('purchases').filter(o=>['Draft','Ordered','Partially received'].includes(o.status)).map(o=>o.id));
  for(const r of rows){
    if(r.deletedAt)continue;
    const stock=Math.round(onHand(store,r.id)*1000)/1000;
    if(stock)blocked.push(`${r.name} has ${stock} ${r.baseUnit||'units'} in stock`);
    else if(store.all('order_items').some(i=>i.productId===r.id&&openOrders.has(i.orderId)&&i.qty-(i.delivered||0)-(i.cancelled||0)>0))blocked.push(r.name+' is on an open order');
    else if(store.all('purchase_items').some(i=>i.productId===r.id&&!i.removed&&openPOs.has(i.purchaseId)))blocked.push(r.name+' is on an open purchase order');
    else{
      const pack=store.all('products').find(x=>!x.deletedAt&&x.id!==r.id&&x.stockId===r.id&&!chosen.has(x.id));
      if(pack)blocked.push(`${r.name} is the stock source of ${pack.name}; delete that pack too`);
    }
  }
  requireThat(!blocked.length,blocked.slice(0,5).join(' · ')+(blocked.length>5?` · and ${blocked.length-5} more`:''));
  const at=new Date().toISOString();
  let moved=0;
  for(const r of rows)if(!r.deletedAt){
    store.update('products',r.id,{deletedAt:at,deletedBy:actor.name,deletedById:actor.id,statusBeforeDelete:r.status,status:'ARCHIVED',active:false});moved++;
  }
  return {id:ids[0],deleted:moved};
}

export function restoreProducts(store:Store,actor:Row,p:any){
  const ids=idList(p.ids);
  let restored=0;
  for(const id of ids){
    const r=store.get('products',id);
    if(!r.deletedAt)continue;
    store.update('products',id,{deletedAt:null,deletedBy:null,deletedById:null,status:'INACTIVE',active:false});
    // Back to how it was before; saveVariant checks SKU, barcode and duplicate packs again.
    saveVariant(store,{id,name:r.name,status:r.statusBeforeDelete||'PENDING'});
    store.update('products',id,{statusBeforeDelete:null,restoredBy:actor.name,restoredAt:new Date().toISOString()});
    restored++;
  }
  return {id:ids[0],restored};
}

const BULK_TEXT=['category','subcategory'],BULK_NUMBER=['pricePaise','retailPaise','wholesalePaise','distributorPaise','franchisePaise','gst','reorder','minimum'];
export function bulkEditProducts(store:Store,actor:Row,p:any){
  const ids=idList(p.ids);
  const patch:Record<string,any>={};
  const src=p.patch&&typeof p.patch==='object'?p.patch:{};
  for(const k of BULK_TEXT)if(src[k]!=null&&String(src[k]).trim()!=='')patch[k]=text(src[k],k==='category'?'Category':'Subcategory',80);
  for(const k of BULK_NUMBER)if(src[k]!=null&&src[k]!=='')patch[k]=Number(src[k]);
  if(src.status)requireThat(['ACTIVE','INACTIVE','SOLDOUT'].includes(src.status),'Choose Active, Inactive or Sold out');
  requireThat(Object.keys(patch).length||src.status,'Choose at least one thing to change');
  let changed=0;
  for(const id of ids){
    const old=store.get('products',id);
    requireThat(!old.deletedAt,old.name+' is in Trash');
    saveVariant(store,{id,name:old.name,status:src.status||old.status,...patch});
    changed++;
  }
  return {id:ids[0],changed};
}

/** Removes products that have been in Trash for 60 days and were never used. Used ones stay hidden for their history. */
export function purgeTrash(store:Store,now=Date.now()){
  const cutoff=new Date(now-TRASH_DAYS*86400000).toISOString();
  const old=store.all('products').filter(x=>x.deletedAt&&x.deletedAt<cutoff);
  if(!old.length)return 0;
  const used=new Set<string>();
  for(const t of ['movements','order_items','purchase_items'])for(const r of store.all(t))used.add(r.productId);
  for(const d of store.all('stock_docs'))for(const l of d.lines||[])used.add(l.productId);
  for(const x of store.all('products'))if(x.stockId&&x.stockId!==x.id)used.add(x.stockId);
  let removed=0;
  for(const x of old)if(!used.has(x.id)){store.db.prepare('DELETE FROM products WHERE id=?').run(x.id);removed++}
  return removed;
}
