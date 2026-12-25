import React,{useRef,useState} from 'react';
import {Box,Warehouse,ArrowRight,ArrowLeft,Check,Download,FileSpreadsheet,Search,Info,X,Save,Paperclip,Plus,Trash2,ListChecks} from 'lucide-react';
import {Btn,Modal,Selector,Thumb,Grid,money,num,nameOf} from './inventory';
import {baseItems,units,roundQty,receiptTotals,value,match,total,type Item} from './stock-model';
import {stockUnits,tracked,autoBatch,toPaise,toRupees,sheetRow,sheetLines,sheetIssues,filled,unitClash,sellableAfterSetup,type Entry,type SheetRow} from './stock-sheet';
import {viewToken} from './views';
import {downloadReport} from './stock-export';
import {apiFetch} from './api';

const template=['SKU','Quantity','Unit','Cost','Batch','Packed on','Best before'];
const headerKeys=['id','version','kind','number','status','authorId','date','warehouseId','division','verifiedBy','supplierId','purchaseId','invoice','charges','makeBill','due','notes','fileId','custom'];

export async function postFile(url:string,f:File){
 if(f.size>10*1024*1024)throw Error('The maximum file size is 10 MB');
 const res=await apiFetch('/api/stock/'+url,{method:'POST',headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':viewToken()},body:f});
 if(!res.ok)throw Error(res.status===413?'File is too large':(await res.json()).error);
 return res.json();
}
// A saved draft or a purchase-order line reopens as sheet edits.
function editsFrom(lines:Item[]){
 const edits:Record<string,Partial<SheetRow>>={},extra:Record<string,number>={},seen:Record<string,number>={};
 const batch=lines[0]?.batch||'';
 for(const l of lines){
  const n=seen[l.productId]=(seen[l.productId]||0)+1;
  const key=l.itemId?'po:'+l.itemId:n===1?l.productId:l.productId+'#'+n;
  if(n>1&&!l.itemId)extra[l.productId]=n;
  edits[key]={qty:l.qty==null?'':String(l.qty),cost:toRupees(l.cost),unit:l.unit||'',bestBefore:l.bestBefore||'',packedOn:l.packedOn||'',
   batch:l.batch&&l.batch!==batch?l.batch:'',rejected:String(l.rejected??0),tax:String(l.tax??0),discount:String(l.discount??0)};
 }
 return {edits,extra,batch};
}

// Opening stock and supplier receipts in bulk: one row per product, only the
// quantity is typed. Rows left empty are ignored.
export function AddStock({w,command,initial,close,form,navigate}:any){
 const owner=w.user.role==='Owner',perms=w.permissions.write;
 const canReceive=perms.includes('purchases')&&w.canCost&&w.user.role!=='Accountant';
 const canSetup=perms.includes('settings');
 const kinds=[...(canReceive?[{id:'Receipt',name:'Received from supplier'}]:[]),...(owner?[{id:'Opening',name:'Opening stock (first count)'}]:[])];
 const locations=w.warehouses.filter(h=>h.active!==false);
 const draft=initial.id?initial:null;
 const poLine=w.purchase_items.find(i=>i.id===initial.itemId);
 const left=(i:Item)=>Math.max(0,roundQty(i.qty-i.received-i.rejected-(i.damaged||0)-(i.shortClosed||0)));
 const orderEdits=(purchaseId:string,location:string)=>Object.fromEntries(w.purchase_items.filter(i=>i.purchaseId===purchaseId&&i.warehouseId===location).map(i=>['po:'+i.id,{qty:String(left(i))}]));
 const start=draft?editsFrom(draft.lines||[]):poLine?{edits:orderEdits(poLine.purchaseId,poLine.warehouseId),extra:{},batch:''}:{edits:{},extra:{},batch:''};
 const [h,setH]=useState<Item>(()=>({kind:kinds.some(k=>k.id===initial.kind)?initial.kind:kinds[0]?.id,date:w.today,warehouseId:locations.length===1?locations[0].id:'',
  division:w.stockRules.divisions[0],verifiedBy:w.user.name,supplierId:'',invoice:'',purchaseId:'',charges:0,makeBill:false,due:'',notes:'',custom:{},batch:start.batch,packedOn:'',
  ...Object.fromEntries(headerKeys.filter(k=>initial[k]!==undefined).map(k=>[k,initial[k]])),
  ...(poLine?{warehouseId:poLine.warehouseId,purchaseId:poLine.purchaseId,supplierId:w.purchases.find(o=>o.id===poLine.purchaseId)?.supplierId||''}:{})}));
 const [edits,setEdits]=useState<Record<string,Partial<SheetRow>>>(start.edits);
 const [extra,setExtra]=useState<Record<string,number>>(start.extra);
 const [category,setCategory]=useState(''),[show,setShow]=useState('all'),[search,setSearch]=useState('');
 const [wide,setWide]=useState(false),[review,setReview]=useState(false),[error,warn]=useState(''),[busy,lock]=useState(false),[preview,setPreview]=useState<Item[]>([]);
 const key=useRef(crypto.randomUUID()),last=useRef('');
 const opening=h.kind==='Opening',receipt=h.kind==='Receipt';
 const set=(fields:Item)=>{setH(v=>({...v,...fields}));warn('')};
 const edit=(k:string,fields:Partial<SheetRow>)=>{setEdits(v=>({...v,[k]:{...v[k],...fields}}));warn('')};
 const batch=(h.batch||'').trim()||autoBatch(h.kind,h.date||w.today,h.invoice||'');
 const all=baseItems(w.products).filter(p=>!p.review&&!['ARCHIVED','INACTIVE'].includes(p.status)&&(!p.branchId||!h.warehouseId||p.branchId===h.warehouseId));
 const product=(id:string)=>all.find(p=>p.id===id)||w.products.find(p=>p.id===id)||{id,name:'Unavailable product'};
 const moved=(id:string)=>!!h.warehouseId&&w.movements.some(m=>m.productId===id&&m.warehouseId===h.warehouseId&&m.qty);
 const openPOs=w.purchases.filter(o=>['Ordered','Partially received'].includes(o.status)&&(!h.supplierId||o.supplierId===h.supplierId)&&w.purchase_items.some(i=>i.purchaseId===o.id&&i.warehouseId===h.warehouseId&&i.qty>i.received+i.rejected+(i.damaged||0)));
 const poMode=receipt&&!!h.purchaseId;

 // Every row the sheet can hold, with defaults applied.
 const entries:Entry[]=poMode?w.purchase_items.filter(i=>i.purchaseId===h.purchaseId&&i.warehouseId===h.warehouseId).map(i=>{
   const p=product(i.productId),k='po:'+i.id;
   return {product:p,row:sheetRow(p,h.date,{cost:toRupees(i.rate),tax:String(i.tax??0),itemId:i.id,ordered:i.qty,left:left(i),...(p.baseUnit||!i.unit?{}:{unit:i.unit}),...edits[k]},k)};
  }).filter(e=>e.row.left>0):
  all.filter(p=>!opening||!moved(p.id)).sort((a,b)=>Number(opening&&b.staged!=null)-Number(opening&&a.staged!=null)||Number(!!b.baseUnit)-Number(!!a.baseUnit)||a.name.localeCompare(b.name)).flatMap(p=>{
   const base=sheetRow(p,h.date,edits[p.id]);
   const more=Array.from({length:Math.max(0,(extra[p.id]||1)-1)},(_,i)=>{const k=p.id+'#'+(i+2);
    return {product:p,row:sheetRow(p,h.date,{batch:batch+'-'+(i+2),...edits[k],unit:base.unit},k)}});
   return [{product:p,row:base},...more];
  });
 const header={kind:h.kind,date:h.date,batch,packedOn:h.packedOn||h.date};
 const lines=sheetLines(h.kind,entries,header);
 const setup=[...new Map(filled(entries).filter(e=>!e.product.baseUnit&&e.row.unit).map(e=>[e.product.id,e])).values()];
 const planned=setup.map(e=>({product:e.product,unit:e.row.unit}));
 const clashes=setup.flatMap(e=>{const other=unitClash(e.product,e.row.unit,w.products,planned.slice(0,planned.findIndex(x=>x.product.id===e.product.id)));
  return other?[{key:e.row.key,name:e.product.name,message:other.name+' already sells per '+e.row.unit+'. Pick another unit, or set this pack up in Product Masters'}]:[]});
 const issues=[...sheetIssues(h.kind,entries,header,canSetup),...clashes];
 const bad=new Set(issues.map(i=>i.key));
 const sellable=setup.filter(e=>sellableAfterSetup(e.product));
 const totals=receiptTotals(lines.map(l=>({...l,cost:l.cost||0})),h.charges||0);
 const stockValue=receipt?totals.amount:total(lines.map(l=>({v:value(l.qty,l.cost||0)})),'v');
 const visible=entries.filter(({row,product:p})=>(!category||p.category===category)&&match(p,search)&&
  (show==='all'||show==='entered'&&row.qty.trim()!==''||show==='report'&&p.staged!=null||show==='ready'&&!!p.baseUnit||show==='setup'&&!p.baseUnit));
 const categories=[...new Set<string>(all.map(p=>p.category).filter(Boolean))];
 // Products the stock report counted as zero have nothing to post.
 const report=entries.filter(e=>Number(e.product.staged)>0&&!e.row.key.includes('#')&&(e.product.baseUnit||canSetup));
 const datedRows=entries.some(e=>tracked(e.product));

 function fillReport(){
  setEdits(v=>Object.fromEntries([...Object.entries(v),...report.map(e=>[e.row.key,{...v[e.row.key],qty:String(e.product.staged)}])]));
  setShow('entered');
 }
 function clearAll(){setEdits(v=>Object.fromEntries(Object.entries(v).map(([k,x])=>[k,{...x,qty:''}])));setExtra({})}
 function nextQty(e:React.KeyboardEvent<HTMLInputElement>){
  if(e.key!=='Enter')return;
  e.preventDefault();
  const boxes=[...document.querySelectorAll<HTMLInputElement>('.iv-sheet input[data-qty]')];
  boxes[boxes.indexOf(e.currentTarget)+1]?.focus();
 }
 async function attach(f:File){
  lock(true);
  try{set({fileId:(await postFile('files?name='+encodeURIComponent(f.name),f)).id})}catch(e){warn((e as Error).message)}finally{lock(false)}
 }
 async function importExcel(f:File){
  lock(true);
  try{
   const rows:Item[]=(await postFile('preview?location='+h.warehouseId+'&date='+h.date,f)).preview;
   if(rows.some(r=>r.error)){setPreview(rows);return}
   const {edits:next,extra:more,batch:first}=editsFrom(rows);
   setEdits(next);setExtra(more);set({batch:first});setPreview([]);setShow('entered');
  }catch(e){warn((e as Error).message)}finally{lock(false)}
 }
 function problem(){
  if(!h.kind)return 'Your role cannot add stock.';
  if(!h.warehouseId)return 'Choose the stock location.';
  if(!h.date||h.date>w.today)return 'Choose an entry date that is not in the future.';
  if(receipt&&!h.supplierId)return 'Choose the supplier.';
  if(receipt&&!String(h.invoice||'').trim())return 'Enter the supplier invoice number.';
  if(opening&&!String(h.verifiedBy||'').trim())return 'Enter who verified the count (More details).';
  if(receipt&&h.makeBill&&!h.due)return 'Choose the supplier bill due date (More details).';
  if((h.packedOn||h.date)>h.date&&datedRows)return 'Packed on cannot be after the entry date.';
  if(!lines.length)return 'Enter a quantity for at least one product.';
  if(issues.length)return issues.length+' row'+(issues.length>1?'s need':' needs')+' attention: '+issues.slice(0,3).map(i=>i.name+' – '+i.message).join(' · ');
  return '';
 }
 async function send(op:'draft'|'post'){
  if(busy)return;
  if(op==='post'){
   const p=problem();
   if(p){warn(p);setReview(false);return}
   if(!review){setReview(true);warn('');document.querySelector('.iv-scroll')?.scrollTo(0,0);return}
  }
  lock(true);warn('');
  try{
   if(op==='post')for(const {product:p,row} of setup){
    const r=await command('product',{id:p.id,name:p.name,status:p.status||'PENDING',baseUnit:row.unit,sellingUnit:row.unit,pack:1,conversion:1},'unit-'+p.id+'-'+row.unit+'-'+key.current);
    if(r?.failed)throw Error(p.name+': '+r.error);
   }
   const doc={...(draft?{id:draft.id,version:draft.version}:{}),kind:h.kind,op:op==='draft'?'draft':receipt?'receive':'submit',date:h.date,warehouseId:h.warehouseId,division:h.division,
    verifiedBy:h.verifiedBy,notes:h.notes,fileId:h.fileId,custom:h.custom,lines,
    ...(receipt?{supplierId:h.supplierId,purchaseId:h.purchaseId||'',invoice:String(h.invoice||'').trim(),charges:h.charges||0,makeBill:!!h.makeBill,due:h.due}:{})};
   const request=JSON.stringify(doc);
   if(last.current!==request){key.current=crypto.randomUUID();last.current=request}
   const saved=await command('inventoryDoc',doc,key.current);
   if(saved?.failed)throw Error(saved.error);
   // Only the owner records opening stock, so the review above is the approval.
   if(opening&&op==='post'){
    const done=await command('inventoryDoc',{id:saved.id,version:(draft?.version||0)+1,op:'approve'},key.current+'-approve');
    if(done?.failed){close();return}
   }
   close();
  }catch(e){warn((e as Error).message);setReview(false)}finally{lock(false)}
 }

 const qtyCell=(row:SheetRow,p:Item)=><input data-qty inputMode="decimal" aria-label={'Quantity of '+p.name} placeholder={opening&&p.staged!=null?String(p.staged):'0'}
  value={row.qty} onChange={e=>edit(row.key,{qty:e.target.value})} onKeyDown={nextQty}/>;
 const unitCell=(row:SheetRow,p:Item)=>p.baseUnit?p.baseUnit:row.key.includes('#')?row.unit:canSetup?
  <span className="iv-unit"><select aria-label={'Unit of '+p.name} value={row.unit} onChange={e=>edit(row.key,{unit:e.target.value})}><option value="">Choose</option>{stockUnits.map(u=><option key={u}>{u}</option>)}</select><small>new</small></span>:
  <button type="button" className="iv-tag" onClick={()=>navigate('masters/products','product='+encodeURIComponent(p.sku||p.name))}>Needs setup</button>;
 const sheet=<div className="iv-table-wrap"><table className="iv-entry iv-sheet"><thead><tr>
  <th>Product</th><th>Unit</th>{opening&&<th>Stock report</th>}{poMode&&<><th>Ordered</th><th>Left</th></>}
  <th>{receipt?'Qty accepted':'Quantity'}</th><th>Cost / unit ₹</th>{datedRows&&<th>Best before</th>}
  {receipt&&wide&&<><th>Rejected</th><th>Disc %</th><th>Tax %</th></>}<th>Value</th><th/></tr></thead>
  <tbody>{visible.map(({row,product:p})=>{
   const child=row.key.includes('#'),locked=!p.baseUnit&&!canSetup;
   return <tr key={row.key} className={(bad.has(row.key)?'has-error ':'')+(child?'child ':'')+(row.qty.trim()?'entered':'')} title={issues.filter(i=>i.key===row.key).map(i=>i.message).join('\n')||undefined}>
    <td>{child?<label className="iv-batch">Batch<input aria-label={'Batch of '+p.name} value={row.batch} onChange={e=>edit(row.key,{batch:e.target.value})}/></label>:
     <div className="iv-product"><Thumb p={p}/><div>{p.name}<small>{p.sku||'—'} · {p.category||'Uncategorised'}</small></div></div>}</td>
    <td>{unitCell(row,p)}</td>
    {opening&&<td>{child?'':num(p.staged)}</td>}
    {poMode&&<><td>{row.ordered}</td><td>{row.left}</td></>}
    <td>{locked?'—':qtyCell(row,p)}</td>
    <td>{locked?'—':<input inputMode="decimal" aria-label={'Cost of '+p.name} placeholder="0.00" value={row.cost} onChange={e=>edit(row.key,{cost:e.target.value})}/>}</td>
    {datedRows&&<td>{tracked(p)&&!locked?<input type="date" aria-label={'Best before for '+p.name} min={h.date} value={row.bestBefore} onChange={e=>edit(row.key,{bestBefore:e.target.value})}/>:'—'}</td>}
    {receipt&&wide&&<>{(['rejected','discount','tax'] as const).map(k=><td key={k}><input inputMode="decimal" aria-label={k+' '+p.name} value={row[k]} onChange={e=>edit(row.key,{[k]:e.target.value})}/></td>)}</>}
    <td>{row.qty.trim()&&toPaise(row.cost)!=null?money(value(Number(row.qty)||0,toPaise(row.cost)||0)):'—'}</td>
    <td>{child?<button type="button" aria-label="Remove batch" title="Remove this batch" onClick={()=>{edit(row.key,{qty:''});setExtra(v=>({...v,[p.id]:Math.max(1,(v[p.id]||2)-1)}))}}><Trash2/></button>:
     !poMode&&row.qty.trim()&&!locked&&<button type="button" className="iv-mini" title="Add another batch of this product" onClick={()=>setExtra(v=>({...v,[p.id]:(v[p.id]||1)+1}))}><Plus/>Batch</button>}</td>
   </tr>})}
  {!visible.length&&<tr><td colSpan={12}><div className="iv-empty">{entries.length?'No products match these filters.':opening&&h.warehouseId?'Every product already has stock at this location. Use Adjust Stock to correct a balance.':poMode?'Nothing left to receive on this order.':'No products available.'}</div></td></tr>}
  </tbody></table></div>;
 const sum=<div className="iv-note iv-sheet-sum"><ListChecks/><b>{lines.length} {lines.length===1?'product':'products'}</b>{lines.length>0&&<span>{units(lines)}</span>}
  {receipt&&lines.length>0&&<span>Subtotal {money(totals.base)} · Discount {money(totals.discount)} · Tax {money(totals.tax)}{h.charges?' · Charges '+money(h.charges):''}</span>}
  <b>{receipt?'Receipt total':'Stock value'}　{money(stockValue)}</b></div>;

 const more=<details className="iv-box iv-more"><summary>More details <small>Batch {batch}{datedRows?' · Packed '+(h.packedOn||h.date):''} · {h.division}{receipt&&h.makeBill?' · Supplier bill':''}{h.fileId?' · Attachment':''}</small></summary>
  <div className="iv-fields">
   <Selector title="Business allocation" options={w.stockRules.divisions} value={h.division} onChange={e=>set({division:e.target.value})}/>
   <label>{opening?'Verified by *':'Received by'}<input value={h.verifiedBy||''} onChange={e=>set({verifiedBy:e.target.value})}/></label>
   <label>Batch no.<input placeholder={autoBatch(h.kind,h.date||w.today,h.invoice||'')} value={h.batch||''} onChange={e=>set({batch:e.target.value})}/></label>
   {datedRows&&<label>Packed on<input type="date" max={h.date} value={h.packedOn||h.date} onChange={e=>set({packedOn:e.target.value})}/></label>}
   {receipt&&<label>Additional charges ₹<input inputMode="decimal" value={toRupees(h.charges||'')} onChange={e=>set({charges:toPaise(e.target.value)??0})}/></label>}
   <label>Remarks<input value={h.notes||''} maxLength={500} onChange={e=>set({notes:e.target.value})}/></label>
   <label><span><Paperclip size={15}/> {h.fileId?'Attachment added':'Attach invoice or count sheet (PDF, JPG, PNG · 10 MB)'}</span><input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)attach(f)}}/></label>
   {w.stockRules.fields.map(k=><label key={k}>{k}<input maxLength={250} value={h.custom?.[k]||''} onChange={e=>set({custom:{...h.custom,[k]:e.target.value}})}/></label>)}
  </div>
  {receipt&&<div className="iv-buttons">
   <label className="iv-check"><input type="checkbox" checked={wide} onChange={e=>setWide(e.target.checked)}/>Enter rejected quantity, discount and tax per product</label>
   <label className="iv-check"><input type="checkbox" checked={!!h.makeBill} onChange={e=>set({makeBill:e.target.checked})}/>Create a supplier bill for this invoice</label>
   {h.makeBill&&<label>Bill due date *<input type="date" min={h.date} value={h.due||''} onChange={e=>set({due:e.target.value})}/></label>}
  </div>}
  {opening&&<div className="iv-buttons"><Btn icon={Download} onClick={()=>downloadReport('Excel','Opening stock',template.map(t=>[t,t]),[],true)}>Excel template</Btn>
   <label className={'iv-btn'+(!h.warehouseId?' off':'')}><FileSpreadsheet/>Import filled template<input hidden disabled={busy||!h.warehouseId||!h.date} type="file" accept=".xlsx" onChange={e=>{if(e.target.files?.[0])importExcel(e.target.files[0]);e.target.value=''}}/></label>
   {!h.warehouseId&&<span>Choose the location first.</span>}</div>}
 </details>;

 const fields=<div className="iv-fields iv-sheet-head">
  {kinds.length>1&&!draft&&<Selector title="Entry type" options={kinds} value={h.kind} onChange={e=>{set({kind:e.target.value,purchaseId:''});setReview(false)}}/>}
  <Selector title="Stock location *" options={locations} blank={locations.length?'Choose location':'No location yet'} value={h.warehouseId} onChange={e=>set({warehouseId:e.target.value,purchaseId:''})}/>
  <label>{opening?'Count date *':'Received on *'}<input type="date" max={w.today} value={h.date||''} onChange={e=>set({date:e.target.value})}/></label>
  {receipt&&<>
   <Selector title="Supplier *" options={w.stockSuppliers} blank={w.stockSuppliers.length?'Choose supplier':'No supplier yet'} value={h.supplierId} onChange={e=>set({supplierId:e.target.value,purchaseId:''})}/>
   <label>Supplier invoice no. *<input value={h.invoice||''} maxLength={100} onChange={e=>set({invoice:e.target.value})}/></label>
   {openPOs.length>0&&<Selector title="Purchase order" options={openPOs.map(o=>({id:o.id,name:o.number}))} blank="Not linked" value={h.purchaseId} onChange={e=>{set({purchaseId:e.target.value});setEdits(e.target.value?orderEdits(e.target.value,h.warehouseId):{})}}/>}
  </>}
 </div>;
 const setupNotes=<>
  {!locations.length&&<div className="iv-note"><Info/>Add a stock location before adding stock.{owner&&<Btn onClick={()=>{close();form({type:'warehouse'})}}>Add location</Btn>}</div>}
  {receipt&&!w.stockSuppliers.length&&<div className="iv-note"><Info/>Add the supplier first.{perms.includes('suppliers')&&<Btn onClick={()=>{close();form({type:'supplier'})}}>Add supplier</Btn>}</div>}
 </>;
 const tools=<div className="iv-row iv-sheet-tools">
  <Selector options={categories} blank="All categories" value={category} onChange={e=>setCategory(e.target.value)}/>
  <Selector options={[{id:'all',name:'All products'},{id:'entered',name:'Entered only'},...(opening?[{id:'report',name:'In stock report'}]:[]),{id:'ready',name:'Unit set'},{id:'setup',name:'Unit not set'}]} value={show} onChange={e=>setShow(e.target.value)}/>
  <label className="iv-search"><Search/><input placeholder="Find product or SKU" value={search} onChange={e=>setSearch(e.target.value)}/></label>
  {opening&&report.length>0&&<Btn icon={ListChecks} onClick={fillReport}>Fill from stock report ({report.length})</Btn>}
  {lines.length>0&&<Btn icon={X} onClick={clearAll}>Clear</Btn>}
 </div>;
 const previewBox=preview.length>0&&<div className="iv-box"><div className="iv-error" role="alert">{preview.filter(r=>r.error).length} rows in the workbook need fixing. Nothing was imported.</div>
  <Grid title="Workbook check" rows={preview.map(r=>({...r,id:r.row}))} cols={[['row','Row'],['sku','SKU'],['qty','Qty'],['unit','Unit'],['batch','Batch'],['error','Problem']]}/>
  <div className="iv-buttons"><Btn icon={Download} onClick={()=>downloadReport('CSV','Workbook problems',[['row','Row'],['sku','SKU'],['error','Problem']],preview.filter(r=>r.error),true)}>Download problems</Btn><Btn icon={X} onClick={()=>setPreview([])}>Dismiss</Btn></div></div>;

 const reviewBody=<>
  <div className="iv-note"><Info/><b>{opening?'Opening stock':'Received from '+nameOf(w.stockSuppliers,h.supplierId)}</b>{nameOf(w.warehouses,h.warehouseId)} · {h.date}{receipt&&' · Invoice '+h.invoice} · Batch {batch}</div>
  {setup.length>0&&<div className="iv-review-note"><Info/><span>The stock unit will also be saved in Product Masters for {setup.length} {setup.length===1?'product':'products'}: {setup.map(e=>e.product.name+' ('+e.row.unit+')').join(', ')}.
   {sellable.length>0&&<> {sellable.length===setup.length?'They':sellable.length+' of them'} can then be sold in Orders at their list price per unit: {sellable.map(e=>e.product.name+' '+money(e.product.pricePaise)+'/'+e.row.unit).join(', ')}.</>}</span></div>}
  <Grid title="Check before posting" limit={60} rows={lines.map((l,i)=>({...l,id:i,name:product(l.productId).name,value:value(l.qty,l.cost||0)}))}
   cols={[['name','Product'],['qty','Quantity',l=>num(l.qty)+' '+l.unit],['batch','Batch'],['bestBefore','Best before',l=>l.bestBefore||'—'],...(receipt?[['rejected','Rejected'],['tax','Tax %']]:[]),['cost','Cost / unit',l=>money(l.cost)],['value','Value',l=>money(l.value)]]}/>
  {sum}
  <div className="iv-note"><Check/>{opening?'Confirming posts this opening stock now. It cannot be posted twice for the same product and location.':'Confirming adds the accepted quantities to stock now.'}{receipt&&h.makeBill&&' A supplier bill of '+money(totals.amount)+' due '+h.due+' is created.'}</div>
 </>;
 const actions=<>
  <Btn icon={review?ArrowLeft:null} disabled={busy} onClick={()=>review?setReview(false):close()}>{review?'Back to edit':'Close'}</Btn>
  {!review&&<Btn icon={Save} disabled={busy||!h.kind} onClick={()=>send('draft')}>Save draft</Btn>}
  <Btn primary icon={review?Check:ArrowRight} disabled={busy||!h.kind} onClick={()=>send('post')}>{busy?'Please wait…':review?(opening?'Confirm & post stock':'Confirm & receive'):'Review '+lines.length+' '+(lines.length===1?'product':'products')}</Btn>
 </>;
 return <Modal title={draft?.number?draft.number+' · Draft':'Add Stock'} desc={opening?'First count of stock at a location. Type the quantities you counted.':'Goods received from a supplier. Type what you accepted.'}
  Icon={opening?Box:Warehouse} light onClose={()=>!busy&&close()} actions={actions}>
  {error&&<div className="iv-error" role="alert">{error}</div>}
  {review?reviewBody:<>{fields}{setupNotes}{previewBox}{tools}{sheet}{sum}{more}</>}
 </Modal>;
}
