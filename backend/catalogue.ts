import {integer,requireThat,text,type Row,type Store} from './db.ts';

export function saveVariant(store:Store,p:any){
  const old=p.id?store.get('products',p.id):null;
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
  const products=store.all('products');
  if(fields.branchId)requireThat(store.get('warehouses',fields.branchId).active!==false,'Choose an active branch');
  for(const key of ['image','labelImage'])requireThat(!fields[key]||/^\/farm\/[a-z0-9.-]+$/i.test(fields[key]),'Choose a local farm asset');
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

