import React,{useEffect,useRef,useState} from 'react';
import {Box,CheckCircle2,TriangleAlert,XCircle,Grid2X2,List,Layers,Plus,Download,FileSpreadsheet,Pencil,ShoppingBag,Printer,ArrowLeft,ChevronRight,Package,Barcode} from 'lucide-react';
import JsBarcode from 'jsbarcode';
import {PosSearch} from './pos-search';
import type {Props} from './pages';
import {rupees,type RecordData,type Workspace} from './types';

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
export function Photo({product:v}:{product:RecordData}){
 return <span className="farm-photo">{v.image?<img className={v.image.includes("duck")||v.image.includes("quail")?"round-photo":""} src={v.image} alt="" loading="lazy"/>:<Package size={42}/>}</span>;
}
export function PackPicker({group,v,select,filter}){
 return <div className="pack-picker">{group.map((x:RecordData)=><button key={x.id} aria-pressed={x.id===v.id}
  title={x.name} onClick={()=>{select(old=>({...old,[x.family]:x.id}));filter('')}}>{displayUnit(x)}</button>)}</div>;
}
function Stats({stats}){
 return <div className="bill-stats">{stats.map(([label,value,Icon])=><div key={label} className="pos-panel"><span><Icon size={27}/></span><div>{label}<strong>{value}</strong></div></div>)}</div>;
}
function pairs(rows:any[][]){
 return <dl className="farm-pairs">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v===null||v===undefined||v===''?'Pending':String(v)}</dd></div>)}</dl>;
}
export function Catalogue(a){
 const {families,query,filter,category,categorySet,selected,w,warehouse,tier,cart,add,products,scan}=a;
 const [list,toggle]=useState(false),[stock,setStock]=useState(''),[detail,view]=useState<RecordData|null>(null);
 const state=(v:RecordData)=>{
   if(v.status==='SOLDOUT')return 'Out of stock';
   if(!v.active||warehouse==='pending')return 'Pending';
   const n=stockFor(w,v,warehouse);
   return n<v.conversion?'Out of stock':n<v.reorder?'Low stock':'Available';
 };
 const count=(s:string)=>families.filter(group=>group.some(v=>state(v)===s)).length;
 const visible=families.map(group=>group.filter(v=>(!category||category===v.category)&&(!stock||state(v)===stock)
    &&[v.name,v.family,v.sku,v.barcode].join(' ').toLowerCase().includes(query.toLowerCase()))).filter(g=>g.length);
 if(detail)return <section className="pos-panel cat-detail"><button onClick={()=>view(null)}><ArrowLeft/>Back to catalogue</button><Photo product={detail}/><h2>{detail.name}</h2>
  {pairs([['SKU',detail.sku],['Category',detail.category],['Selling unit',displayUnit(detail)],['Price',detail.pricePaise?rupees(detail.pricePaise):null],['Stock',state(detail)],['Barcode',detail.barcode],['Description',detail.description]])}
  {detail.labelImage&&<img className="label-preview" src={detail.labelImage} alt={detail.name+' packaging'}/>}</section>;
 return <>
   <Stats stats={[[ 'Total Products',families.length,Box],['Available',count('Available'),CheckCircle2],['Low Stock',count('Low stock'),TriangleAlert],['Out of Stock',count('Out of stock'),XCircle]]}/>
   <div className="cat-controls" onKeyDown={scan}>
    <PosSearch value={query} change={filter} placeholder="Search by product name or SKU..."/>
    <select aria-label="Category" value={category} onChange={e=>categorySet(e.target.value)}><option value="">All Products</option>
     {[...new Set<string>(products.map(v=>v.category))].map(c=><option key={c}>{c}</option>)}</select>
    <select aria-label="Stock status" value={stock} onChange={e=>setStock(e.target.value)}><option value="">Stock Status: All</option>
      {['Available','Low stock','Out of stock','Pending'].map(s=><option key={s}>{s}</option>)}</select>
    <div className="pack-picker"><button aria-pressed={!list} onClick={()=>toggle(false)}><Grid2X2 size={17}/>Grid</button><button aria-pressed={list} onClick={()=>toggle(true)}><List size={17}/>List</button></div>
   </div>
   {warehouse==='pending'&&<p className="pending-msg">Stock counts await approval. Configured packs can be added to drafts.</p>}
   <div className={'cat-grid'+(list?' as-list':'')}>
    {visible.map(group=>{
      const v=group.find(x=>selected[x.family]===x.id)||group[0];
      const stateLabel=state(v);
      return <section key={v.family} className="pos-panel cat-card">
        <Photo product={v}/><div className="cat-info"><h2>{v.family}</h2><span>SKU {v.sku||'pending'}</span>
         <span><Box size={17}/>{displayUnit(v)}</span><em>{v.pricePaise?rupees(priceFor(v,tier)):'Price pending'}</em>
         <span><Layers size={17}/>{stateLabel==='Available'?Math.floor(stockFor(w,v,warehouse)/v.conversion)+' available':stateLabel}</span></div>
        {group.length>1&&<PackPicker {...a} group={group} v={v}/>}
        <div className="cat-buttons"><button onClick={()=>view(v)}>View details <ChevronRight size={17}/></button>
        <button className="pos-primary" disabled={!v.active||!w.permissions.write.includes('orders')} onClick={()=>add(v)}><ShoppingBag size={18}/>{v.active?(warehouse==='pending'?'Add to draft':'Add to Order'):stateLabel}{cart[v.id]?' ('+cart[v.id]+')':''}</button></div>
      </section>;
    })}
   </div>
   {!visible.length&&<p>No products match the selected filters.</p>}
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
export function ProductMasters({w,command,navigate}:Props){
 const [query,filter]=useState(''),[category,setCat]=useState(''),[status,setStatus]=useState('');
 const [id,select]=useState(''),[tab,change]=useState(tabs[0]),[draft,edit]=useState<RecordData|null>(null);
 const [message,notify]=useState(''),[busy,lock]=useState(false),[print,preview]=useState(false);
 const file=useRef<HTMLInputElement>(null);
 const records:RecordData[]=w.products;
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
     const {csrf}=await (await fetch('/api/bootstrap')).json();
     const response=await fetch('/api/products/import',{method:'POST',body:f,headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':csrf}});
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
   const options=k==='status'?choices:k==='branchId'?['',...w.warehouses.filter(l=>l.active!==false).map(l=>l.id)]:k==='image'||k==='labelImage'?['',...new Set(records.map(v=>v[k]).filter(Boolean))]:null;
   return <label key={k}>{label}{k.endsWith('Paise')||k==='mrp'?' (₹)':''}
   {options?<select {...props}>{options.map(v=><option key={v} value={v}>{k==='branchId'?w.warehouses.find(l=>l.id===v)?.name||'All locations':v||'None'}</option>)}</select>:
    switches.includes(k)?<input type="checkbox" checked={!!draft?.[k]} onChange={e=>edit({...draft!,[k]:e.target.checked})}/>:
    <input {...props} type={numeric?'number':'text'} min={numeric?0:undefined} step={numeric?'any':undefined} list={k==='category'?'product-categories':undefined}/>}</label>;
 };
 const sectionsNav=<div className="master-tabs">{tabs.map(t=><button key={t} aria-pressed={tab===t&&!print} onClick={()=>{preview(false);change(t)}}>{t}</button>)}</div>;
 return <div className="pos masters">
  <div className="master-head"><div><h1>Product Masters</h1><p>Configure products, units, pricing and inventory rules</p></div>
    {!draft&&write&&<div className="cat-actions"><button className="pos-primary" onClick={()=>start()}><Plus/>Add Product</button>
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
   <div className="master-layout">
    <div className="pos-panel master-list"><div className="master-row"><span>#</span><span>Product</span><span>Category</span><span>Unit</span><span>Price</span><span>Status</span><span>Edit</span></div>
      {rows.map((v,i)=><div key={v.id} className={'master-row'+(v===r?' current':'')} onClick={()=>{select(v.id);preview(false);if(innerWidth<1000)document.querySelector('.config-card')?.scrollIntoView({block:'start'})}}>
       <span>{i+1}</span><button onClick={()=>select(v.id)}><Photo product={v}/><span><b>{v.name}</b><small>{v.sku||'SKU pending'}</small></span></button>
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
      {write&&<button className="pos-primary" onClick={()=>start(r)}><Pencil size={18}/>Edit Product</button>}</div>
    </section>}
   </div>
   {w.imports?.[0]&&<p>Latest import • {w.imports[0].sourceProducts} source rows, {w.imports[0].importedProducts} products added, {w.imports[0].conflicts.length} conflicts held for review.</p>}
  </>}
 </div>;
}

