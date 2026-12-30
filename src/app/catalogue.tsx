import React,{useEffect,useRef,useState} from 'react';
import {Box,CheckCircle2,TriangleAlert,XCircle,Grid2X2,List,Layers,Plus,Download,FileSpreadsheet,Pencil,ShoppingBag,Printer,ArrowLeft,ChevronRight,Package,Barcode} from 'lucide-react';
import JsBarcode from 'jsbarcode';
import {PosSearch} from './pos-search';
import type {Props} from './pages';
import {rupees,type RecordData,type Workspace} from './types';
import {useSavedView} from './views';
import {apiFetch} from './api';
import {useSelection,SelectAll,RowCheck,BulkBar,TrashButton,DeleteButton} from './product-bulk';

export function groups(rows:RecordData[]){
 const families=new Map<string,RecordData[]>();
 for(const p of rows){
   const f=p.family||p.name;
   if(!families.has(f))families.set(f,[]);
   families.get(f)!.push(p);
 }
 return [...families.values()].map(g=>g.sort((a,b)=>Number(b.active)-Number(a.active)||(a.pack||0)-(b.pack||0)))
   .sort((a,b)=>Number(b[0].active)-Number(a[0].active)||Number(b[0].category==='Eggs')-Number(a[0].category==='Eggs')||Number(!!b[0].image)-Number(!!a[0].image));
}
export function displayUnit(v:RecordData){
 return v.pack>1?v.pack+' '+(v.category==='Eggs'?'eggs':v.baseUnit||'units'):v.pack===1?'1 '+(v.sellingUnit||'piece').toLowerCase():v.sellingUnit||'Unit pending';
}
export function stockFor(w:Workspace,v:RecordData,location:string){
 const source=w.products.find(x=>x.id===v.stockId);
 if((v.branchId&&v.branchId!==location)||(source?.branchId&&source.branchId!==location))return 0;
 return w.stock.find((s:RecordData)=>s.id===(v.stockId||v.id))?.locations.find((s:RecordData)=>s.id===location)?.available||0;
}
export const priceFor=(v:RecordData,tier:string)=>v[tier]||v.pricePaise;
// Configured packs sell normally. A pack still awaiting unit or price setup can be
// billed into a draft at a rate entered in the cart.
export const sellable=(v:RecordData)=>!!v.active||(['ACTIVE','PENDING'].includes(v.status)&&!v.review);
// Realistic photos: each bird on its nest with its eggs, the boxes and trays with the bird beside them, and the
// empty paper trays (public/farm/photo). The photo shows whose egg it is; the pack badge shows how many.
const eggPhotos=['white-hen','white-6','white-30','brown-hen','brown-6','country-hen','country-6','jumbo-hen','duck','duck-6','quail','quail-12',
 'kadaknath','sonali','damage-eggs','tray-30','tray-bundle-30','tray-bundle-6'].map(k=>`/farm/photo/${k}.webp`);
export function Photo({product:v,tag=false}:{product:RecordData,tag?:boolean}){
 const real=/^\/farm\/photo\//.test(v.image||'');
 return <span className={'farm-photo'+(real?' real':'')}>{v.image?<img className={/\/farm\/(duck|quail)\.png$/.test(v.image)?"round-photo":""} src={v.image} alt="" loading="lazy"/>:<Package size={42}/>}
  {tag&&<PackTag product={v}/>}</span>;
}
/** How many eggs or pieces one tap sells, as a bold badge: 1 PC, 6 PCS, 12 PCS, 30 PCS. Each size has its own colour
 *  so a 1 and a 6 never look alike; the number is always written. Nothing when the pack is not set up yet. */
export function packTag(v:RecordData){
 const n=Number(v.pack);
 if(!Number.isInteger(n)||n<1)return null;
 return {n,word:n===1?'PC':'PCS',tone:n===1?'one':n<=6?'six':n<=12?'dozen':'tray'};
}
export function PackTag({product:v,inline=false}:{product:RecordData,inline?:boolean}){
 const t=packTag(v);
 if(!t)return inline?<>{displayUnit(v)}</>:null;
 return <span className={'pack-tag '+t.tone+(inline?' inline':'')} title={displayUnit(v)}><span className="pack-n">{t.n}</span>{t.word}</span>;
}
function Stats({stats}){
 return <div className="bill-stats">{stats.map(([label,value,Icon])=><div key={label} className="pos-panel"><span><Icon size={27}/></span><div>{label}<strong>{value}</strong></div></div>)}</div>;
}
function pairs(rows:any[][]){
 return <dl className="farm-pairs">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v===null||v===undefined||v===''?'Pending':String(v)}</dd></div>)}</dl>;
}
const tones=['amber','clay','sea','sage','plum'];
// Products without a photo get a small initials badge instead of an empty picture frame.
export function Thumb({product:v,tag=false}:{product:RecordData,tag?:boolean}){
 if(v.image)return <Photo product={v} tag={tag}/>;
 const name=String(v.family||v.name||'');
 const tone=tones[[...String(v.category||name)].reduce((n,c)=>n+c.charCodeAt(0),0)%tones.length];
 return <span className={'mono-thumb '+tone} aria-hidden>{name.replace(/[^A-Za-z0-9 ]/g,' ').split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase()}</span>;
}
// Stock counts once opening stock is posted for the product at the location; before that sales are not checked.
export function tracked(w:Workspace,v:RecordData,location:string){
 return !!w.stock.find((s:RecordData)=>s.id===(v.stockId||v.id))?.locations?.find((s:RecordData)=>s.id===location)?.tracked;
}
export function stockState(w:Workspace,v:RecordData,location:string){
 if(v.status==='SOLDOUT')return 'Sold out';
 if(!v.active)return 'Setup pending';
 if(location==='pending'||!tracked(w,v,location))return 'Stock not entered';
 const n=stockFor(w,v,location);
 return n<(v.conversion||1)?'Out of stock':v.reorder&&n<v.reorder?'Low stock':'In stock';
}
export const stateClass=(s:string)=>s.toLowerCase().replace(/\s+/g,'-');
const perUnit=(v:RecordData,rate:number)=>v.pack>1&&rate>0?rupees(Math.round(rate/v.pack))+' / '+(v.category==='Eggs'?'egg':(v.baseUnit||'unit').toLowerCase()):'';
const tiers:[string,string][]=[['pricePaise','Selling'],['retailPaise','Retail'],['wholesalePaise','Wholesale'],['distributorPaise','Distributor'],['franchisePaise','Franchise']];
type CatalogueView={q:string;category:string;state:string;layout:'list'|'grid'};

// Products tab: a price list and stock view. Selling happens only in the Orders tab,
// and product changes only in Product Masters, so each screen has one job.
export function Catalogue({w,warehouse,tier,products,navigate,command}:{w:Workspace;warehouse:string;tier:string;products:RecordData[];navigate:Props['navigate'];command:Props['command']}){
 const saved=w.user?.views?.catalogue||{};
 const [view,setView]=useState<CatalogueView>({q:typeof saved.q==='string'?saved.q:'',category:typeof saved.category==='string'?saved.category:'',
   state:typeof saved.state==='string'?saved.state:'',layout:saved.layout==='grid'?'grid':'list'});
 const [detail,open]=useState<RecordData|null>(null);
 useSavedView('catalogue',view);
 const set=(patch:Partial<CatalogueView>)=>setView(old=>({...old,...patch}));
 const state=(v:RecordData)=>stockState(w,v,warehouse);
 const rate=(v:RecordData)=>priceFor(v,tier)||0;
 const categories=[...new Set<string>(products.map(v=>v.category).filter(Boolean))];
 const states=['Ready to sell',...['Setup pending','Stock pending','In stock','Low stock','Out of stock','Sold out'].filter(s=>products.some(v=>state(v)===s))];
 const matches=(v:RecordData)=>(!view.category||v.category===view.category)
   &&(!view.state||(view.state==='Ready to sell'?!!v.active:state(v)===view.state))
   &&[v.name,v.family,v.sku,v.barcode,v.category].join(' ').toLowerCase().includes(view.q.trim().toLowerCase());
 const families=groups(products).map(g=>g.filter(matches)).filter(g=>g.length);
 const rows=families.flat();
 const manage=w.permissions.view.includes('settings');
 const edit=w.permissions.write.includes('settings'),sel=useSelection();
 if(detail){
   const n=warehouse==='pending'?null:stockFor(w,detail,warehouse);
   return <section className="pos-panel cat-detail"><button onClick={()=>open(null)}><ArrowLeft/>Back to products</button>
     <div className="cat-detail-head"><Thumb product={detail}/><div><h2>{detail.family||detail.name}</h2><span>{detail.name} · {displayUnit(detail)}</span>
       <span className={'state-chip '+stateClass(state(detail))}>{state(detail)}</span></div></div>
     <h3>Prices</h3>
     {pairs(tiers.map(([k,name])=>[name+' rate',detail[k]?rupees(detail[k])+(perUnit(detail,detail[k])?' · '+perUnit(detail,detail[k]):''):null]))}
     <h3>Product</h3>
     {pairs([['SKU',detail.sku],['Category',detail.category],['Selling unit',displayUnit(detail)],['Stock at this location',n===null?'Stock pending':Math.floor(n/(detail.conversion||1))+' '+(detail.pack>1?'packs':'units')],
       ['Barcode',detail.barcode],['GST %',detail.gst],['Description',detail.description]])}
     {detail.labelImage&&<img className="label-preview" src={detail.labelImage} alt={detail.name+' packaging'}/>}
     <div className="cat-buttons"><button className="pos-outline" onClick={()=>navigate('orders')}><ShoppingBag size={18}/>Sell in Orders</button>
       {edit&&<DeleteButton w={w} command={command} v={detail} done={()=>open(null)}/>}
       {manage&&<button className="pos-primary" onClick={()=>navigate('masters/products')}><Pencil size={17}/>Edit in Product Masters</button>}</div>
   </section>;
 }
 const counts=[['Items',products.length,Box],['Ready to sell',products.filter(v=>v.active).length,CheckCircle2],
   ['Setup pending',products.filter(v=>!v.active&&v.status!=='SOLDOUT').length,TriangleAlert],['Sold out',products.filter(v=>state(v)==='Sold out'||state(v)==='Out of stock').length,XCircle]];
 return <>
   <Stats stats={counts}/>
   <div className="cat-controls">
    <PosSearch value={view.q} change={q=>set({q})} placeholder="Search product, SKU or barcode"/>
    <select aria-label="Category" value={view.category} onChange={e=>set({category:e.target.value})}><option value="">All categories</option>
     {categories.map(c=><option key={c}>{c}</option>)}</select>
    <select aria-label="Status" value={view.state} onChange={e=>set({state:e.target.value})}><option value="">All statuses</option>
      {states.map(s=><option key={s}>{s}</option>)}</select>
    <div className="pack-picker" role="group" aria-label="Layout"><button aria-pressed={view.layout==='list'} onClick={()=>set({layout:'list'})}><List size={17}/>List</button>
      <button aria-pressed={view.layout==='grid'} onClick={()=>set({layout:'grid'})}><Grid2X2 size={17}/>Grid</button></div>
   </div>
   {warehouse==='pending'&&<p className="pending-msg">Stock counts are pending, so items sell as drafts. Sell from the Orders tab.</p>}
   <p className="cat-count" aria-live="polite">{rows.length} of {products.length} items{view.q||view.category||view.state?<> · <button onClick={()=>set({q:'',category:'',state:''})}>Clear filters</button></>:null}
    {edit&&<span className="cat-trash"><TrashButton w={w} command={command}/></span>}</p>
   {edit&&<BulkBar w={w} command={command} sel={sel} shown={rows} category={view.category}/>}
   {view.layout==='list'?<div className="pos-panel price-list" role="table" aria-label="Price list">
     <div className="price-row price-head" role="row">{['Product','Category','Pack','Rate','Stock','Status',''].map(h=><span key={h} role="columnheader">{h==='Product'&&edit?<span className="price-name"><SelectAll sel={sel} shown={rows}/>Product</span>:h}</span>)}</div>
     {rows.map(v=><div key={v.id} className="price-row" role="row" onClick={()=>open(v)}>
       <span className="price-name">{edit&&<RowCheck sel={sel} v={v}/>}<Thumb product={v}/><span><b>{v.family||v.name}</b><small>{v.sku?'SKU '+v.sku:'SKU pending'}</small></span></span>
       <span>{v.category}</span><span className="price-pack"><PackTag product={v} inline/></span>
       <span className="price-rate"><b>{rate(v)?rupees(rate(v)):'Rate pending'}</b><small>{perUnit(v,rate(v))}</small></span>
       <span>{warehouse==='pending'||!v.active?'—':Math.floor(stockFor(w,v,warehouse)/(v.conversion||1))}</span>
       <span><span className={'state-chip '+stateClass(state(v))}>{state(v)}</span></span>
       <button aria-label={'Details for '+v.name} onClick={e=>{e.stopPropagation();open(v)}}><ChevronRight size={18}/></button>
     </div>)}
   </div>:<div className="cat-grid">
    {families.map(group=><section key={group[0].family||group[0].id} className="pos-panel cat-card">
      <div className="cat-card-head"><Thumb product={group[0]}/><div><h2>{group[0].family||group[0].name}</h2><span>{group[0].category}</span></div></div>
      <ul className="cat-prices">{group.map(v=><li key={v.id}><button onClick={()=>open(v)}>
        <span className="price-pack"><PackTag product={v} inline/></span><span className="price-rate"><b>{rate(v)?rupees(rate(v)):'Rate pending'}</b><small>{perUnit(v,rate(v))}</small></span>
        <span className={'state-chip '+stateClass(state(v))}>{state(v)}</span></button></li>)}</ul>
    </section>)}
   </div>}
   {!rows.length&&<p className="pos-empty">No products match these filters.</p>}
 </>;
}
const sections={
 'General Information':{name:'Product name',family:'Parent product',image:'Product image',description:'Description',category:'Category',subcategory:'Subcategory',status:'Status'},
 'Units & Variants':{sku:'SKU',barcode:'Barcode',baseUnit:'Base inventory unit',purchaseUnit:'Purchase unit',sellingUnit:'Selling unit',pack:'Net pack quantity',conversion:'Base units deducted per sale',stockId:'Stock source'},
 'Pricing & GST':{pricePaise:'Selling price',mrp:'MRP',costPaise:'Purchase cost per base unit',retailPaise:'Retail rate',wholesalePaise:'Wholesale rate',distributorPaise:'Distributor rate',franchisePaise:'Franchise rate',memberDiscount:'Membership discount %',gst:'GST %',gstIncluded:'GST included',hsn:'HSN code'},
 'Packaging & Label Details':{labelImage:'Original packaging',netQuantity:'Net quantity',fssai:'FSSAI licence',packedBy:'Packed and marketed by',address:'Company address',storage:'Storage',shelfDays:'Best before in days',nutrition:'Nutrition',basis:'Measurement basis',template:'Label template'},
 'Inventory Rules':{minimum:'Minimum stock',reorder:'Reorder level',batchTracking:'Batch tracking',shelfTracking:'Shelf life tracking',wastageTracking:'Wastage tracking',branchId:'Available at'}
};
const tabs=Object.keys(sections);
const choices=['ACTIVE','INACTIVE','SOLDOUT','ARCHIVED','PENDING'];
const amount=(v:any)=>v==null?'—':rupees(v);
const value=(r:RecordData,k:string)=>k.endsWith('Paise')&&r[k]!=null?r[k]/100:r[k]??'';
function exportList(rows:RecordData[]){
 const keys=['externalId',...Object.values(sections).flatMap(s=>Object.keys(s)),'staged'];
 const csv=[keys.map(k=>k.replace('Paise','INR')),...rows.map(r=>keys.map(k=>value(r,k)))].map(row=>row.map(v=>{
   const s=String(v);return '"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
 }).join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));a.download='product-masters.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function Label({r}:{r:RecordData}){
 const ref=useRef<SVGSVGElement>(null);
 const code=r.barcode||r.sku;
 useEffect(()=>{if(code&&ref.current)JsBarcode(ref.current,code,{format:r.barcode&&/^\d{13}$/.test(code)?'EAN13':'CODE128',width:2,height:64,valid:ok=>{if(!ok&&ref.current)ref.current.setAttribute('aria-label','Invalid barcode')}})},[code]);
 return <div className="print-pack">
   <b>SAI BALAJI ORGANIC FARMS</b><h2>{r.name}</h2><span>{r.netQuantity||displayUnit(r)}</span>
   {code?<svg ref={ref}/>:<p>Set a barcode or SKU first.</p>}
   {r.labelImage&&<img className="label-preview" alt="Original packaging" src={r.labelImage}/>}
   <button disabled={!code} className="pos-outline" onClick={()=>window.print()}><Printer size={18}/>Print label</button>
 </div>;
}
export function ProductMasters({w,command,navigate,params}:Props){
 const [query,filter]=useState(params.get('product')||''),[category,setCat]=useState(''),[status,setStatus]=useState('');
 const [id,select]=useState(''),[tab,change]=useState(tabs[0]),[draft,edit]=useState<RecordData|null>(null);
 const [message,notify]=useState(''),[busy,lock]=useState(false),[print,preview]=useState(false);
 const file=useRef<HTMLInputElement>(null);
 const records:RecordData[]=w.products.filter((v:RecordData)=>!v.deletedAt);
 const sel=useSelection();
 const categories=[...new Set(records.map(v=>v.category).filter(Boolean))];
 const rows=records.filter(v=>(!category||category===v.category)&&(!status||v.status===status)&&[v.name,v.sku,v.barcode,v.family].join(' ').toLowerCase().includes(query.toLowerCase()))
    .sort((a,b)=>Number(b.active)-Number(a.active)||Number(!!b.image)-Number(!!a.image));
 const r=rows.find(v=>v.id===id)||rows[0];
 const write=w.permissions.write.includes('settings');
 function start(v?:RecordData){
   const x=v||{id:'',status:'PENDING'};
   edit({...x,...Object.fromEntries(Object.keys(x).filter(k=>k.endsWith('Paise')).map(k=>[k,value(x,k)]))});change(tabs[0]);notify('');preview(false);window.scrollTo(0,0);
 }
 async function save(){
   if(!draft||busy)return;
   lock(true);
   const payload=Object.fromEntries(Object.entries(draft).map(([k,v])=>[k,k.endsWith('Paise')?(v===''||v==null?null:Math.round(+v*100)):v]));
   payload.family=payload.family||payload.name;
   const result=await command('product',payload);
   lock(false);
   if(!result.failed){edit(null);filter('');setStatus('');setCat('');select(result.id)}
 }
 async function upload(f:File){
   lock(true);
   try{
     const {csrf}=await (await apiFetch('/api/bootstrap')).json();
     const response=await apiFetch('/api/products/import',{method:'POST',body:f,headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':csrf}});
     const report=await response.json();
     if(!response.ok)throw Error(report.error);
     window.location.reload();
   }catch(e){notify((e as Error).message);lock(false)}
 }
 const fields=Object.entries(sections[tab]) as [string,string][];
 const switches=['batchTracking','shelfTracking','wastageTracking','gstIncluded'];
 const field=(k:string,label:string)=>{
   if(k==='stockId')return <label key={k}>{label}
    <select value={draft?.stockId===draft?.id?'':draft?.stockId||''} disabled={!!draft?.id&&!!draft.stockId&&draft.stockId!==draft.id}
      onChange={e=>edit({...draft!,stockId:e.target.value})}>
      <option value="">Separate stock</option>
      {records.filter(x=>x.id!==draft?.id&&x.configured&&x.conversion===1&&(!x.stockId||x.stockId===x.id)&&(x.family===draft?.family||x.id===draft?.stockId)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
    </select></label>;
   const props={value:draft?.[k]??'',onChange:(e:any)=>edit({...draft!,[k]:e.target.value})};
   const numeric=k.endsWith('Paise')||['gst','memberDiscount','mrp','pack','conversion','minimum','reorder','shelfDays'].includes(k);
   const options=k==='status'?choices:k==='branchId'?['',...w.warehouses.filter(l=>l.active!==false).map(l=>l.id)]:k==='image'?['',...new Set([...eggPhotos,...records.map(v=>v.image).filter(Boolean)])]:k==='labelImage'?['',...new Set(records.map(v=>v[k]).filter(Boolean))]:null;
   return <label key={k}>{label}{k.endsWith('Paise')||k==='mrp'?' (₹)':''}
   {options?<select {...props}>{options.map(v=><option key={v} value={v}>{k==='branchId'?w.warehouses.find(l=>l.id===v)?.name||'All locations':v||'None'}</option>)}</select>:
    switches.includes(k)?<input type="checkbox" checked={!!draft?.[k]} onChange={e=>edit({...draft!,[k]:e.target.checked})}/>:
    <input {...props} type={numeric?'number':'text'} min={numeric?0:undefined} step={numeric?'any':undefined} list={k==='category'?'product-categories':undefined}/>}</label>;
 };
 const sectionsNav=<div className="master-tabs">{tabs.map(t=><button key={t} aria-pressed={tab===t&&!print} onClick={()=>{preview(false);change(t)}}>{t}</button>)}</div>;
 return <div className="pos masters">
  <div className="master-head"><div><h1>Product Masters</h1><p>Configure products, units, pricing and inventory rules</p></div>
    {!draft&&write&&<div className="cat-actions"><TrashButton w={w} command={command}/><button className="pos-primary" onClick={()=>start()}><Plus/>Add Product</button>
    <input hidden type="file" ref={file} accept=".xlsx" onChange={e=>{const f=e.target.files?.[0];if(f)upload(f);e.target.value=''}}/>
    <button className="pos-outline" disabled={busy} title="Import new STOCK REPORT rows. Existing records are preserved." onClick={()=>file.current?.click()}><FileSpreadsheet size={20}/>Import Excel</button></div>}
  </div>
  {message&&<p role="alert">{message}</p>}
  {draft?<section className="review-order pos-panel">
    <div className="review-head"><h2>{draft.id?'Edit product':'Add product'}</h2><button onClick={()=>edit(null)}>Cancel</button></div>
    {sectionsNav}<div className="review-fields">{fields.map(([key,label])=>field(key,label))}</div>
    <datalist id="product-categories">{categories.map(c=><option key={c}>{c}</option>)}</datalist>
    {draft.review&&<p>This item is held for special handling.</p>}
    {tab===tabs[4]&&<p>Excel count {draft.staged??'pending'}. Post opening stock separately after verifying the location, date and unit.</p>}
    <div className="cat-buttons"><button disabled={busy} className="pos-primary" onClick={save}>Save product</button>
    {tab!==tabs.at(-1)&&<button onClick={()=>change(tabs[tabs.indexOf(tab)+1])}>Next <ChevronRight size={18}/></button>}</div>
  </section>:<>
   <Stats stats={[[ 'Total Products',records.length,Box],['Active',records.filter(x=>x.status==='ACTIVE').length,CheckCircle2],['Categories',categories.length,Layers],['Inactive',records.filter(x=>x.status==='INACTIVE').length,XCircle]]}/>
   <div className="cat-controls"><PosSearch value={query} change={filter} placeholder="Search product name or SKU..."/>
    <select aria-label="Category" value={category} onChange={e=>setCat(e.target.value)}><option value="">Category: All</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
    <select aria-label="Status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Status: All</option>{choices.map(s=><option key={s}>{s}</option>)}</select>
    <button className="pos-outline" onClick={()=>exportList(rows)}><Download size={18}/>Export</button>
   </div>
   {write&&<BulkBar w={w} command={command} sel={sel} shown={rows} category={category}/>}
   <div className="master-layout">
    <div className="pos-panel master-list"><div className="master-row"><span>{write?<SelectAll sel={sel} shown={rows}/>:'#'}</span><span>Product</span><span>Category</span><span>Unit</span><span>Price</span><span>Status</span><span>Edit</span></div>
      {rows.map((v,i)=><div key={v.id} className={'master-row'+(v===r?' current':'')} onClick={()=>{select(v.id);preview(false);if(innerWidth<1000)document.querySelector('.config-card')?.scrollIntoView({block:'start'})}}>
       <span>{write?<RowCheck sel={sel} v={v}/>:i+1}</span><button onClick={()=>select(v.id)}><Photo product={v}/><span><b>{v.name}</b><small>{v.sku||'SKU pending'}</small></span></button>
       <span>{v.category}</span><span>{v.baseUnit||'—'}</span><em>{amount(v.pricePaise)}</em><span className={'stock-tag '+v.status}>{v.status}</span>
       {write&&<button aria-label={'Edit '+v.name} onClick={e=>{e.stopPropagation();start(v)}}><Pencil size={17}/></button>}
      </div>)}
      {!rows.length&&<p>No matching products</p>}
    </div>
    {r&&<section className="config-card pos-panel">
      <h2>Product Configuration</h2>
      <div className="master-intro"><Photo product={r}/><div><b>{r.name}</b><small>SKU {r.sku||'pending'}</small><span className={'stock-tag '+r.status}>{r.status}</span></div></div>
      {sectionsNav}
      {print?<Label r={r}/>:<>
        {tab===tabs[0]&&pairs([['Product ID',r.externalId||r.id],['Category',r.category],['Subcategory',r.subcategory],['Base unit',r.baseUnit],['Selling unit',displayUnit(r)],['Selling price',amount(r.pricePaise)],['Barcode',r.barcode],['POS',r.active?'Configured':r.review?'Special review':'Unavailable'],['Description',r.description]])}
        {tab!==tabs[0]&&pairs(fields.filter(([k])=>k!=='labelImage'&&k!=='stockId').map(([k,label])=>[label,k.endsWith('Paise')?amount(r[k]):k==='branchId'?w.warehouses.find(l=>l.id===r[k])?.name||'All locations':r[k]]))}
        {tab===tabs[1]&&pairs([['Stock source',records.find(x=>x.id===r.stockId)?.name||r.name]])}
        {tab===tabs[3]&&r.labelImage&&<img className="label-preview" src={r.labelImage} alt={r.name+' packaging'}/>}
        {tab===tabs[4]&&<><p>Source count {r.staged??'not supplied'} · {r.opened?'posted':'not posted'}</p>
          <button onClick={()=>navigate('inventory')}>Inventory <ChevronRight size={17}/></button></>}
      </>}
      <div className="cat-buttons"><button className="pos-outline" onClick={()=>preview(!print)}><Barcode size={19}/>{print?'Close label':'Label preview'}</button>
      {write&&<DeleteButton w={w} command={command} v={r} done={()=>select('')}/>}
      {write&&<button className="pos-primary" onClick={()=>start(r)}><Pencil size={18}/>Edit Product</button>}</div>
    </section>}
   </div>
   {w.imports?.[0]&&<p>Latest import • {w.imports[0].sourceProducts} source rows, {w.imports[0].importedProducts} products added, {w.imports[0].conflicts.length} conflicts held for review.</p>}
  </>}
 </div>;
}

