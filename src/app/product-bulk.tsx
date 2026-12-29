// Tick products (or a whole category) to edit them together, delete them, or restore them from Trash.
// Delete moves products to Trash: restorable for 60 days, then removed if they were never used.
import React,{useState} from 'react';
import {Pencil,Trash2,X,Check,Undo2,AlertTriangle,Info,RotateCcw} from 'lucide-react';
import {Btn,Modal} from './kit';
import {displayUnit} from './catalogue';
import {rupees,type Command,type RecordData,type Workspace} from './types';
import './product-bulk.css';

export const TRASH_DAYS=60;
export function useSelection(){
 const [ids,setIds]=useState<Set<string>>(new Set());
 const toggle=(id:string)=>setIds(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next});
 const setAll=(list:string[],on:boolean)=>setIds(old=>{const next=new Set(old);for(const id of list)if(on)next.add(id);else next.delete(id);return next});
 return {ids,toggle,setAll,clear:()=>setIds(new Set())};
}
type Selection=ReturnType<typeof useSelection>;

/** The header box: ticks or clears every product shown with the current filters. */
export function SelectAll({sel,shown,label='Select all shown'}:{sel:Selection;shown:RecordData[];label?:string}){
 const ids=shown.map(v=>v.id),on=ids.length>0&&ids.every(id=>sel.ids.has(id));
 return <input type="checkbox" className="pb-check" aria-label={label} checked={on} ref={el=>{if(el)el.indeterminate=!on&&ids.some(id=>sel.ids.has(id))}}
  onClick={e=>e.stopPropagation()} onChange={()=>sel.setAll(ids,!on)}/>;
}
export function RowCheck({sel,v}:{sel:Selection;v:RecordData}){
 return <input type="checkbox" className="pb-check" aria-label={'Select '+v.name} checked={sel.ids.has(v.id)} onClick={e=>e.stopPropagation()} onChange={()=>sel.toggle(v.id)}/>;
}

async function send(command:Command,action:string,payload:any,setBusy:(b:boolean)=>void,setError:(s:string)=>void){
 setBusy(true);setError('');
 try{const r=await command(action,payload);if(r?.failed){setError(r.error||'Not saved');return null}return r}
 catch(e){setError((e as Error).message);return null}
 finally{setBusy(false)}
}
const names=(rows:RecordData[])=><div className="pb-names">{rows.slice(0,12).map(v=><span key={v.id}>{v.name}<small>{displayUnit(v)}</small></span>)}
 {rows.length>12&&<span className="pb-more">and {rows.length-12} more</span>}</div>;

/** Appears when at least one product is ticked. */
export function BulkBar({w,command,sel,shown,category}:{w:Workspace;command:Command;sel:Selection;shown:RecordData[];category?:string}){
 const [open,setOpen]=useState<''|'edit'|'delete'>('');
 const rows=(w.products as RecordData[]).filter(v=>sel.ids.has(v.id)&&!v.deletedAt);
 if(!rows.length)return null;
 const allShown=shown.length>rows.length&&category;
 return <>
  <div className="pb-bar" role="region" aria-label="Selected products">
   <b>{rows.length} selected</b>
   {allShown&&<button type="button" className="pb-link" onClick={()=>sel.setAll(shown.map(v=>v.id),true)}>Select all {shown.length} in {category}</button>}
   <span className="pb-gap"/>
   <Btn icon={Pencil} onClick={()=>setOpen('edit')}>Edit selected</Btn>
   <Btn icon={Trash2} className="pb-danger" onClick={()=>setOpen('delete')}>Delete</Btn>
   <Btn icon={X} onClick={sel.clear}>Clear</Btn>
  </div>
  {open&&<div className="iv pu cu">
   {open==='edit'?<BulkEdit w={w} command={command} rows={rows} done={()=>{setOpen('');sel.clear()}} close={()=>setOpen('')}/>
    :<DeleteProducts w={w} command={command} rows={rows} done={()=>{setOpen('');sel.clear()}} close={()=>setOpen('')}/>}
  </div>}
 </>;
}

const STATUS=[['','Keep as it is'],['ACTIVE','Active (ready to sell)'],['INACTIVE','Inactive (hidden from billing)'],['SOLDOUT','Sold out']];
function BulkEdit({w,command,rows,done,close}:{w:Workspace;command:Command;rows:RecordData[];done:()=>void;close:()=>void}){
 const [f,set]=useState<Record<string,string>>({category:'',subcategory:'',status:'',pricePaise:'',retailPaise:'',wholesalePaise:'',gst:'',reorder:''});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const categories=[...new Set((w.products as RecordData[]).filter(v=>!v.deletedAt).map(v=>v.category).filter(Boolean))].sort();
 const money=(k:string)=>f[k]===''?undefined:Math.round(Number(f[k])*100);
 const patch:Record<string,any>={category:f.category.trim()||undefined,subcategory:f.subcategory.trim()||undefined,
  pricePaise:money('pricePaise'),retailPaise:money('retailPaise'),wholesalePaise:money('wholesalePaise'),gst:f.gst===''?undefined:Number(f.gst),reorder:f.reorder===''?undefined:Number(f.reorder)};
 const changes=Object.values(patch).filter(v=>v!==undefined).length+(f.status?1:0);
 const bad=['pricePaise','retailPaise','wholesalePaise','gst','reorder'].find(k=>f[k]!==''&&!(Number(f[k])>=0))||(f.gst!==''&&Number(f.gst)>100?'gst':'');
 const problem=!changes?'Fill in at least one thing to change':bad?'Check the numbers':'';
 async function save(){if(await send(command,'bulkEditProducts',{ids:rows.map(v=>v.id),patch:{...patch,status:f.status||undefined}},setBusy,setError))done()}
 const num=(k:string,label:string,hint='Keep')=><label>{label}<input inputMode="decimal" value={f[k]} placeholder={hint} onChange={e=>set({...f,[k]:e.target.value.replace(/[^\d.]/g,'')})}/></label>;
 return <Modal title={'Edit '+rows.length+' product'+(rows.length===1?'':'s')} Icon={Pencil} desc="Only what you fill in changes; empty fields stay as they are" onClose={close}
  actions={<><Btn icon={X} onClick={close}>Cancel</Btn><Btn primary icon={Check} disabled={!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':'Save changes'}</Btn></>}>
  <div className="pb-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   {names(rows)}
   <div className="pb-grid">
    <label>Category<input list="pb-categories" value={f.category} placeholder="Keep" onChange={e=>set({...f,category:e.target.value})}/></label>
    <datalist id="pb-categories">{categories.map(c=><option key={c} value={c}/>)}</datalist>
    <label>Subcategory<input value={f.subcategory} placeholder="Keep" onChange={e=>set({...f,subcategory:e.target.value})}/></label>
    <label>Status<select value={f.status} onChange={e=>set({...f,status:e.target.value})}>{STATUS.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
    {num('pricePaise','Selling price (₹)')}
    {num('retailPaise','Retail rate (₹)')}
    {num('wholesalePaise','Wholesale rate (₹)')}
    {num('gst','GST %')}
    {num('reorder','Reorder level')}
   </div>
   <div className="iv-note"><Info/><span>Prices are per pack as sold. A product becomes Active only when its unit and price are set.</span></div>
  </div>
 </Modal>;
}

function DeleteProducts({w,command,rows,done,close}:{w:Workspace;command:Command;rows:RecordData[];done:()=>void;close:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const stock=new Map<string,number>();
 for(const m of (w.movements||[]) as RecordData[])stock.set(m.productId,(stock.get(m.productId)||0)+Number(m.qty||0));
 const withStock=rows.filter(v=>Math.round((stock.get(v.id)||0)*1000)!==0);
 const ok=rows.filter(v=>!withStock.includes(v));
 async function remove(list:RecordData[]){if(await send(command,'deleteProducts',{ids:list.map(v=>v.id)},setBusy,setError))done()}
 return <Modal title={'Delete '+rows.length+' product'+(rows.length===1?'':'s')+'?'} Icon={Trash2} desc={`They move to Trash. Restore them within ${TRASH_DAYS} days.`} onClose={close}
  actions={<><Btn icon={X} onClick={close}>Cancel</Btn>
   {withStock.length>0&&ok.length>0&&<Btn icon={Trash2} disabled={busy} onClick={()=>remove(ok)}>Delete the {ok.length} without stock</Btn>}
   <Btn primary icon={Trash2} className="pb-danger-solid" disabled={busy||withStock.length>0} title={withStock.length?'Some products still have stock':''} onClick={()=>remove(rows)}>{busy?'Deleting…':'Move to Trash'}</Btn></>}>
  <div className="pb-form">
   {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
   {names(rows)}
   {withStock.length>0&&<div className="iv-error"><AlertTriangle/><span>Still in stock: {withStock.map(v=>`${v.name} (${Math.round((stock.get(v.id)||0)*1000)/1000})`).join(', ')}. Sell, adjust or write off the stock first, or delete the others.</span></div>}
   <div className="iv-note"><Info/><span>Deleted products disappear from billing, stock entry and purchase orders. Old bills and stock history keep their names.</span></div>
  </div>
 </Modal>;
}

/** Delete one product, from its details. */
export function DeleteButton({w,command,v,done}:{w:Workspace;command:Command;v:RecordData;done?:()=>void}){
 const [open,setOpen]=useState(false);
 return <>
  <button type="button" className="pos-outline pb-delete" onClick={()=>setOpen(true)}><Trash2 size={18}/>Delete</button>
  {open&&<div className="iv pu cu"><DeleteProducts w={w} command={command} rows={[v]} done={()=>{setOpen(false);done?.()}} close={()=>setOpen(false)}/></div>}
 </>;
}

/** Deleted products, newest first, with Restore. */
export function TrashButton({w,command}:{w:Workspace;command:Command}){
 const [open,setOpen]=useState(false);
 const count=(w.products as RecordData[]).filter(v=>v.deletedAt).length;
 if(!count)return null;
 return <>
  <button type="button" className="pos-outline pb-trash" onClick={()=>setOpen(true)}><Trash2 size={18}/>Trash ({count})</button>
  {open&&<div className="iv pu cu"><Trash w={w} command={command} close={()=>setOpen(false)}/></div>}
 </>;
}
function Trash({w,command,close}:{w:Workspace;command:Command;close:()=>void}){
 const sel=useSelection();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const rows=(w.products as RecordData[]).filter(v=>v.deletedAt).sort((a,b)=>String(b.deletedAt).localeCompare(String(a.deletedAt)));
 const until=(v:RecordData)=>new Date(Date.parse(v.deletedAt)+TRASH_DAYS*86400000).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});
 async function restore(ids:string[]){if(await send(command,'restoreProducts',{ids},setBusy,setError))sel.clear()}
 if(!rows.length)return <Modal title="Trash" Icon={Trash2} onClose={close} actions={<Btn icon={X} onClick={close}>Close</Btn>}><p className="pb-empty">Trash is empty.</p></Modal>;
 return <Modal wide title={'Trash · '+rows.length+' product'+(rows.length===1?'':'s')} Icon={Trash2} desc={`Restore within ${TRASH_DAYS} days. After that, products never used on a bill or in stock are removed for good.`} onClose={close}
  actions={<><Btn icon={X} onClick={close}>Close</Btn><Btn primary icon={RotateCcw} disabled={busy||!sel.ids.size} onClick={()=>restore([...sel.ids])}>{busy?'Restoring…':'Restore '+(sel.ids.size||'')+' selected'}</Btn></>}>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  <div className="pb-trash-list" role="table" aria-label="Deleted products">
   <div role="row" className="pb-trash-head"><span><SelectAll sel={sel} shown={rows} label="Select all in Trash"/></span><span>Product</span><span>Category</span><span>Price</span><span>Deleted</span><span>Removed on</span><span/></div>
   {rows.map(v=><div role="row" key={v.id}>
    <span><RowCheck sel={sel} v={v}/></span>
    <span><b>{v.name}</b><small>{displayUnit(v)}{v.sku?' · '+v.sku:''}</small></span>
    <span>{v.category||'—'}</span><span>{v.pricePaise?rupees(v.pricePaise):'—'}</span>
    <span>{new Date(v.deletedAt).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}<small>by {v.deletedBy||'—'}</small></span>
    <span>{until(v)}</span>
    <span><button type="button" className="pb-link" disabled={busy} onClick={()=>restore([v.id])}><Undo2 size={15}/>Restore</button></span>
   </div>)}
  </div>
 </Modal>;
}
