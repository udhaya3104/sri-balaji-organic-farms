import {createHash} from 'node:crypto';
import read from 'read-excel-file/node';
import {Store,requireThat,type Row} from './db.ts';
import {canSignIn} from './auth.ts';

const headers='productId name description basePrice price category tag attributes discount offerPrice stockQuantity unit GSTPercent GSTInc status'.split(' ');
const blank=(v:any)=>v==null||String(v).trim()===''||String(v).trim()==='--'?null:v;
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const address='2/392 VOC Street, M.A. Nagar, Padianallur, Chennai 600052';
export const company='SAI BALAJI ORGANIC FARMS';
/** Each egg product has a realistic photo of the bird that lays it, on its nest with its eggs; a box or tray shows the
 *  eggs in it with the bird beside them; the empty paper trays have their own (public/farm/photo). */
const packPhotos:Record<string,string>={'7ZANUY46':'white-hen',RASFVIVS:'white-6',white30:'white-30','3BL3UHSZ':'white-hen',
 ASBXOYHU:'white-hen',LA3YB0BT:'white-hen',TCE0KCX:'brown-hen',brown6:'brown-6',G5NYPAH:'duck',duck6:'duck-6',
 J8YOTEM0:'quail',JSCCMIPB:'quail-12','3IO3Y9AC':'quail-12',VF7MP75W:'quail',O6779A4Z:'quail-12',
 K3TX3ZV:'country-hen',SB9MBB5:'country-hen','7PC8GE6H':'country-hen',U2WCIENX:'country-hen',P41LLFEQ:'country-6',
 GUDLEZ2H:'jumbo-hen',G4BHFTD:'kadaknath',EDRYTJU:'sonali',Q2L6KI9S:'sonali',DAMAGEEGG:'damage-eggs',
 ORR2ZLO2:'tray-30',HHKVYE69:'tray-bundle-30','6PCT6IXJ':'tray-bundle-6'};
export const packPhoto=(id:string)=>packPhotos[id]?`/farm/photo/${packPhotos[id]}.webp`:'';
const sharedPhotos=['','/farm/white.png','/farm/brown.png','/farm/duck.png','/farm/quail.png','/farm/country.png','/farm/jumbo.png','/farm/kadaknath.png'];
/** Migration 4: products still showing the shared family photo get their pack photo. A photo chosen by hand is kept. */
export function usePackPhotos(store:Store){
  if(store.db.prepare('SELECT version FROM migrations WHERE version=4').get())return 0;
  let changed=0;
  store.tx(()=>{
    for(const p of store.all('products'))if(packPhoto(p.id)&&sharedPhotos.includes(p.image||'')){store.update('products',p.id,{image:packPhoto(p.id)});changed++}
    store.db.prepare('INSERT INTO migrations(version,applied_at) VALUES(4,?)').run(new Date().toISOString());
  });
  return changed;
}
/** Migration 6: the drawn egg pictures (and products with none) get the realistic photos. A photo chosen by hand is kept.
 *  Runs for Head Office and for each franchise's own copy of the products. */
const drawn=(image:string)=>!image||sharedPhotos.includes(image)||/^\/farm\/egg-[a-z0-9-]+\.webp$/.test(image);
export function useRealPhotos(store:Store){
  if(store.db.prepare('SELECT version FROM migrations WHERE version=6').get())return 0;
  let changed=0;
  store.tx(()=>{
    for(const p of store.all('products')){const photo=packPhoto(p.id);if(photo&&p.image!==photo&&drawn(p.image||'')){store.update('products',p.id,{image:photo});changed++}}
    store.db.prepare('INSERT INTO migrations(version,applied_at) VALUES(6,?)').run(new Date().toISOString());
  });
  return changed;
}
// The client database began as a copy of the demo, which carried six sample team members
// (no mobile, no password). The owner adds the real team, so the samples go: deleted when nothing
// refers to them, otherwise switched off so their history keeps a name.
const SAMPLE_TEAM:Record<string,string>={sales:'Divya',warehouse:'Selvam',accounts:'Revathi',dispatch:'Naveen',purchase:'Murugan',support:'Priya'};
export function removeSampleTeam(store:Store){
  if(store.db.prepare('SELECT version FROM migrations WHERE version=5').get())return {removed:0,inactive:0};
  let removed=0,inactive=0;
  store.tx(()=>{
    const hasPassword=canSignIn(store);
    const used=new Set<string>();
    for(const t of ['orders','payments','expenses','audits','cash_book'])for(const r of store.all(t))if(r.actorId)used.add(r.actorId);
    for(const u of store.all('users')){
      if(SAMPLE_TEAM[u.id]!==u.name||u.phone||hasPassword.has(u.id)||!String(u.email||'').endsWith('.invalid'))continue;
      if(used.has(u.id)){if(u.active!==false){store.update('users',u.id,{active:false});inactive++}continue}
      store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
      store.db.prepare('DELETE FROM users WHERE id=?').run(u.id);removed++;
    }
    store.db.prepare('INSERT INTO migrations(version,applied_at) VALUES(5,?)').run(new Date().toISOString());
  });
  return {removed,inactive};
}
export function initialize(store:Store){
  if(store.all('settings').length){usePackPhotos(store);useRealPhotos(store);if(store.get('settings','business').mode==='Client records')removeSampleTeam(store);return}
  store.tx(()=>{
    store.add('settings',{id:'business',name:company,owner:'Anandaraj',address,phone:'+91 93610 16665',email:'',
      timezone:'Asia/Kolkata',currency:'INR',traySize:30,quietStart:20,quietEnd:8,mode:'Client records',
      automations:{order:false,payment:false,delivery:false,reorder:false}});
    if(!store.all('users').length)store.add('users',{id:'owner',name:'Anandaraj',role:'Owner',active:true});
    store.add('warehouses',{id:'pending',name:'Unassigned • drafts only',active:false});
  });
}

const families:Record<string,[string,string,number]> = {
 '7ZANUY46':['White Eggs','white',1],RASFVIVS:['White Eggs','white',6],
 'white30':['White Eggs','white',30],brown6:['Brown Eggs','brown',6],
 G5NYPAH:['Duck Eggs','duck',1],duck6:['Duck Eggs','duck',6],
 JSCCMIPB:['Quail Eggs','quail',12],J8YOTEM0:['Quail Eggs','quail',1],
 K3TX3ZV:['Country Chicken Eggs','country',1],P41LLFEQ:['Country Chicken Eggs','country',6],
 GUDLEZ2H:['Farm Nattu kozhi Jumbo','jumbo',1],G4BHFTD:['Kadaknath Egg','kadaknath',1]
};
const nutrition='72 kcal, fat 5 g, iron 1 mg, carbohydrate 0.99 g, protein 7 g, calcium 50 mg, phosphorus 180 mg';
const labels:Record<string,[string,number|null,string]>={
 brown6:['0679723020932',90,'148.7 kcal, fat 22 g, iron 23.21 mg, carbohydrate 0.53 g, protein 13.65 g, calcium 0.5 g'],
 white6:['0679723020918',null,nutrition],white30:['0679723020925',300,nutrition],
 duck6:['0679723020956',null,'184.1 kcal, protein 13.65 g, fat 13.90 g, carbohydrate 1 g, calcium 53.45 mg, iron 225.11 mg'],
 quail12:['0679723020963',null,'156.004 kcal, protein 14.98 g, fat 10.76 g, carbohydrate 0.71 g, calcium 353.24 mg, iron 31.67 mg'],
 country6:['0679723020949',null,'152.4 kcal, protein 14.54 g, fat 10 g, carbohydrate 3.39 g, phosphorus 213.97 mg, calcium 113.25 mg, iron 4.28 mg']
};
function variant(id:string,r:any){
  const [family,image,pack]=Object.hasOwn(families,id)?families[id]:[r.name,null,null];
  const key=image+String(pack),label=labels[key];
  const category=/^eggs?$/i.test(r.category)?'Eggs':r.category==='EGG TRAY'?'Egg Trays':r.category;
  const white=image==='white',review=/^(transport|damage egg|offer )/i.test(r.name);
  const pricePaise=r.price==null?null:Math.round(Number(r.price)*100);
  const configured=!!(white||r.unit)&&!review;
  const status=r.status;
  return {id,externalId:r.productId||null,source:r,category,family,name:r.name,sku:r.productId||'',image:packPhoto(id)||(image?'/farm/'+image+'.png':''),
    status,active:status==='ACTIVE'&&configured&&(pricePaise??0)>0,configured,review,description:r.description||'',variety:category,
    pack,baseUnit:white?'Piece':r.unit,sellingUnit:(pack??0)>1?'Box':white?'Piece':r.unit,stockId:white?'7ZANUY46':id,
    conversion:white?pack:1,pricePaise,costPaise:null,reorder:null,gst:r.GSTPercent,gstIncluded:r.GSTInc,
    staged:r.stockQuantity,barcode:label?.[0]||'',mrp:label?.[1]??null,
    ...(label?{labelImage:'/farm/'+key+'.jpg',netQuantity:pack+' eggs',fssai:'12424023001453',packedBy:company,address,
      storage:'Store at room temperature',shelfDays:21,nutrition:label[2],basis:white?'50 g':'100 g',template:'Original pack'}:{})};
}
export function mapProducts(rows:any[][]){
  requireThat(rows[0]?.join('|')===headers.join('|'),'Expected the STOCK REPORT export columns');
  const all=rows.slice(1).filter(row=>row.some(v=>blank(v)!=null)).map(row=>Object.fromEntries(headers.map((h,i)=>[h,blank(row[i])])));
  requireThat(all.length>0&&all.every(r=>r.productId&&r.name&&['ACTIVE','ARCHIVED','INACTIVE','SOLDOUT'].includes(r.status)
    &&(r.price==null||Number.isFinite(Number(r.price))&&Number(r.price)>=0)),'Check product IDs, names, prices and statuses');
  requireThat(new Set(all.map(r=>r.productId)).size===all.length,'Duplicate source product ID');
  return all;
}
export async function readProducts(file:Buffer|string){
  return mapProducts(await read(file,{sheet:'STOCK REPORT'}));
}
export async function readCustomers(file:Buffer|string){
  const table=await read(file,{sheet:'Customer_Report'});
  const idx=table.findIndex(row=>row[0]==='Name'&&row[1]==='Contact number');
  requireThat(idx>=0&&table[idx].join('|')==='Name|Contact number|Total orders|Order amount (₹)|LoyaltyPoints|Ledger Amount (₹)','Unexpected customer export');
  return table.slice(idx+1).map((r,index)=>{
    const raw=r.map(blank);
    const phone=String(raw[1]??'').replace(/[ ()-]/g,'').replace(/^(\+?91|0)(?=[6-9]\d{9}$)/,'');
    return {row:idx+2+index,raw,phone};
  });
}
export function importRecords(store:Store,products:any[],customers:Awaited<ReturnType<typeof readCustomers>>=[]){
  // Caller holds one immediate transaction including audit and all operational records.
  const key=digest([products,customers]);
  const old=store.db.prepare('SELECT data FROM imports WHERE id=?').get(key) as any;
  if(old)return JSON.parse(old.data);
  const excluded=products.filter(r=>/^demo product$/i.test(r.name));
  const rows=products.filter(r=>!excluded.includes(r));
  const originals=store.all('products');
  const mapped=rows.map(r=>variant(String(r.productId),r));
  if(customers.length){
    requireThat(!store.all('customers').length&&!originals.length,'Initial client migration requires an empty workspace');
    for(const [id,name,price] of [['white30','White Eggs 30 Pack',300],['brown6','Brown Eggs 6 Pack',null],['duck6','Duck Eggs 6 Pack',null]] as const){
      mapped.push(variant(id,{name,price,category:'Eggs',status:price?'ACTIVE':'PENDING',stockQuantity:null}));
    }
  }
  const conflicts:string[]=[];
  for(const p of mapped){
    const prior=originals.find(o=>o.id===p.id||o.sku===p.sku&&p.sku||o.barcode&&o.barcode===p.barcode||
      o.name.toLowerCase()===p.name.toLowerCase()&&o.status==='ACTIVE'&&p.status==='ACTIVE');
    if(prior){if(digest(prior.source)!==digest(p.source))conflicts.push(p.id);continue}
    if(!customers.length&&p.stockId!==p.id&&!originals.some(o=>o.id===p.stockId)&&!mapped.some(o=>o.id===p.stockId)){conflicts.push(p.id);continue}
    store.add('products',p);
  }
  const duplicates:number[]=[],missingNames:number[]=[],invalidNumbers:number[]=[];
  let resolved=0;
  for(const {row,raw,phone} of customers){
    const reasons:string[]=[];
    if(!raw[0]){missingNames.push(row);reasons.push('Missing name')}
    if(!/^[6-9]\d{9}$/.test(phone)){invalidNumbers.push(row);reasons.push('Invalid mobile')}
    if(phone&&customers.filter(c=>c.phone===phone).length>1){duplicates.push(row);reasons.push('Duplicate mobile')}
    const legacy={totalOrders:raw[2],orderAmount:raw[3],loyaltyPoints:raw[4],ledger:raw[5]};
    const id='client-'+row;
    store.db.prepare('INSERT INTO customer_stage(id,data) VALUES(?,?)').run(id,JSON.stringify({row,raw,reasons}));
    if(reasons.length)continue;
    store.add('customers',{id,code:'CUS-'+String(row-5).padStart(3,'0'),name:String(raw[0]).trim(),phone,person:'',area:'',address:'',
      category:'',consent:false,paused:true,active:true,legacy,creditLimit:null,terms:null,defaultPrice:null,interval:null,notes:''});
    resolved++;
  }
  const report={id:key,sourceProducts:products.length,importedProducts:store.all('products').length-originals.length-(customers.length?3:0),
    excluded,archived:products.filter(r=>r.status==='ARCHIVED').length,inactive:products.filter(r=>r.status==='INACTIVE').length,
    soldOut:rows.filter(r=>r.status==='SOLDOUT').length,variants:store.all('products').length,conflicts,
    missingPrices:rows.filter(r=>r.price==null).length,missingUnits:rows.filter(r=>!r.unit).length,
    missingStock:rows.filter(r=>r.stockQuantity==null).length,stagedCounts:rows.filter(r=>r.stockQuantity!=null).length,
    fractionalStock:rows.filter(r=>r.stockQuantity!=null&&!Number.isInteger(r.stockQuantity)).map(r=>r.productId),
    held:mapped.filter(p=>p.review).map(p=>p.name),pending:mapped.filter(p=>!p.configured).map(p=>p.id),
    barcodes:mapped.filter(p=>p.barcode).length,sourceCustomers:customers.length,resolved,duplicates,missingNames,invalidNumbers,
    customersHeld:customers.length-resolved,createdAt:new Date().toISOString()};
  store.db.prepare('INSERT INTO imports(id,data) VALUES(?,?)').run(key,JSON.stringify(report));
  store.add('audits',{action:'Client import',actorId:'owner',actor:store.get('users','owner').name,recordId:key,at:report.createdAt,after:report});
  return report;
}
