import React,{useState,useEffect,useRef} from 'react';
import {Package,Boxes,Box,Coins,ShoppingBag,SlidersHorizontal,Plus,Download,Layers,Warehouse,Info,ChevronDown,ArrowRight,ChevronLeft,ChevronRight,X,Search,Settings2,FileText,Truck,CheckCircle2,ClipboardCheck,Trash2,BookOpen,ArrowDownToLine,ArrowUpFromLine,Hourglass,Repeat2,Store,Printer,ArrowLeftRight,Check,AlertTriangle} from 'lucide-react';
import {type Props} from './pages';
import {rupees,count} from './types';
import {roundQty,overview,units,value,match,total,projectLots,type Item} from './stock-model';
import {StockDialog} from './stock-dialog';
import {downloadReport} from './stock-export';

const art={'Eggs':'eggs',Seafood:'fish','Spices & Masala Powders':'spices','Egg Trays':'trays',Batter:'batter'};
export const money=(n:any)=>n==null?'—':n<0?'−'+rupees(-n):rupees(n||0);
export const num=(n:any)=>n==null?'—':count(n);
export const nameOf=(rows,id)=>rows.find(r=>r.id===id)?.name||'—';
export function Thumb({p}){
 const img=p?.image||(art[p?.category]?'/farm/inv-'+art[p.category]+'.png':'');
 return img?<img className="iv-thumb" src={img} alt=""/>:<Box/>;
}
export function Btn({children,primary=false,icon:Icon=Plus,...rest}:any){
 return <button type="button" className={'iv-btn'+(primary?' solid':'')} {...rest}>{Icon&&<Icon size={18}/>} {children}</button>;
}
export function Selector({title,options,blank,...rest}:any){
 const id=React.useId();
 const [query,setQuery]=useState<string|null>(null);
 if(blank&&options.length>25){
  const labels=options.map(o=>String(o.name??o));
  const entries=options.map((o,i)=>({id:o.id??o,text:labels.indexOf(labels[i])===labels.lastIndexOf(labels[i])?labels[i]:labels[i]+' · '+(o.id??i)}));
  const chosen=entries.find(o=>o.id===rest.value);
  return <label>{title}<input type="search" autoComplete="off" list={id} aria-label={title||blank}
   placeholder={blank} value={query??chosen?.text??''} onFocus={e=>e.target.select()}
   onBlur={()=>setQuery(null)} onChange={e=>{
    const v=e.target.value,option=entries.find(o=>o.text===v);
    setQuery(option?null:v);
    if(option||!v)rest.onChange({target:{value:option?.id||''}});
   }}/><datalist id={id}>{entries.map(o=><option key={o.id} value={o.text}/>)}</datalist></label>;
 }
 return <label>{title}<select aria-label={title||blank} {...rest}>{blank&&<option value="">{blank}</option>}{options.map(o=><option key={o.id??o} value={o.id??o}>{o.name??o}</option>)}</select></label>;
}
export function Tabs({choices,current,change}:any){
 return <div className="iv-tabs">{choices.map(t=><button type="button" key={t} aria-pressed={current===t} onClick={()=>change(t)}>{t}</button>)}</div>;
}
export function Hero({stats,title='',desc='',Icon=Package,children=null}:any){
 return <section className={'iv-hero'+(title?' titled':'')}><div className="iv-eggs"/>
 {title&&<div className="iv-title"><Icon/><div><h2>{title}</h2>{desc}</div></div>}
 {stats.map(([label,n,Symbol=Coins,sub])=><div className="iv-stat" key={label}><Symbol/><div>{label}<strong>{n}</strong>{sub&&<small>{sub}</small>}</div></div>)}
 {children}</section>;
}
export function Modal({title,desc='',Icon=Package,children,onClose,actions,light=false}:any){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close()},[]);
 return <dialog className="iv-modal" ref={ref} onCancel={e=>{e.preventDefault();onClose()}} aria-label={title}>
  <div className={'iv-modal-head'+(light?' light':'')}>{!light&&<div className="iv-eggs"/>}<Icon/><div><h2>{title}</h2>{desc}</div><button type="button" aria-label="Close" onClick={onClose}><X/></button></div>
  <div className="iv-scroll">{children}</div>{actions&&<div className="iv-foot">{actions}</div>}
 </dialog>;
}
export function Grid({title,cols,rows,group='',open,empty,tools,limit=12}:any){
 const [page,setPage]=useState(0),[closed,toggle]=useState<string[]>([]);
 const [hidden,hide]=useState<string[]>(()=>JSON.parse(localStorage.getItem('iv-cols-'+title)||'null')||cols.filter(c=>c[3]).map(c=>c[0]));
 const visible=cols.filter(c=>!hidden.includes(c[0]));
 const groups=[...new Set<string>(rows.map(r=>r[group]||'Other'))];
 const name=(r:Item)=>r[group]||'Other';
 const results=group?groups.flatMap(g=>{const list=rows.filter(r=>name(r)===g);return closed.includes(g)?[{fold:g}]:list}):rows;
 const pages=Math.max(1,Math.ceil(results.length/limit)),index=Math.min(page,pages-1);
 const shown=results.slice(index*limit,(index+1)*limit);
 useEffect(()=>setPage(0),[rows.length,group]);
 function cell(c,r){return c[2]?c[2](r):r[c[0]]??'—'}
 return <section className="iv-box iv-grid"><div className="iv-row"><h2>{title}</h2>{tools}
 <details className="iv-columns"><summary title="Customize columns"><Settings2 size={18}/></summary><div>
 {cols.slice(1).map(c=><label key={c[0]}><input type="checkbox" checked={!hidden.includes(c[0])} onChange={()=>{const next=hidden.includes(c[0])?hidden.filter(k=>k!==c[0]):[...hidden,c[0]];hide(next);localStorage.setItem('iv-cols-'+title,JSON.stringify(next))}}/>{c[1]}</label>)}</div></details></div>
 <div className="iv-table-wrap"><table><thead><tr>{visible.map(c=><th key={c[0]}>{c[1]}</th>)}</tr></thead><tbody>
 {shown.map((r,i)=>{
  const g=r.fold||name(r),items=rows.filter(x=>name(x)===g);
  return <React.Fragment key={r.id||g}>{group&&(i===0||g!==(shown[i-1].fold||name(shown[i-1])))&&<tr className="iv-group"><td colSpan={visible.length}><button onClick={()=>toggle(closed.includes(g)?closed.filter(x=>x!==g):[...closed,g])}>{closed.includes(g)?<ChevronRight/>:<ChevronDown/>}<Box/>{g} ({new Set(items.map(x=>x.productId)).size} products) <span>{units(items,'available')}{items.some(x=>x.cost!=null)&&' · '+money(total(items,'cost'))}</span></button></td></tr>}
  {!r.fold&&<tr tabIndex={open?0:undefined} onKeyDown={e=>{if(e.key==='Enter')open?.(r)}} onClick={()=>open?.(r)}>{visible.map(c=><td key={c[0]}>{cell(c,r)}</td>)}</tr>}</React.Fragment>
 })}</tbody></table></div>
 {!rows.length?(empty||<div className="iv-empty">No matching records</div>):<div className="iv-pager">{rows.length} records <button aria-label="Previous page" disabled={!index} onClick={()=>setPage(index-1)}><ChevronLeft/></button>{index+1} / {pages}<button aria-label="Next page" disabled={index+1>=pages} onClick={()=>setPage(index+1)}><ChevronRight/></button></div>}
 </section>
}
export const statusCol=['status','Status',r=><span className={'iv-tag '+(/Posted|Available|Completed|Approved|Received/.test(r.status)?'ok':'')}>{r.status}</span>];
const productCol=['name','Product / SKU',r=><div className="iv-product"><Thumb p={r}/><div>{r.name}<small>SKU · {r.sku||'—'}</small></div></div>];
// The same product can be stocked at several locations: say which row is which.
const stockProductCol=['name','Product / SKU',r=><div className="iv-product"><Thumb p={r}/><div>{r.name}<small>SKU · {r.sku||'—'}{r.location&&r.location!=='—'?' · '+r.location:''}</small></div></div>];
const overviewCols=[stockProductCol,['unit','Unit'],['staged','Source Qty',r=>num(r.staged)],['received','Received'],['sold','Sold'],['adjusted','Adjusted'],['onHand','On Hand'],['reserved','Reserved'],['available','Available'],['unitCost','Unit Cost',r=>money(r.unitCost)],['cost','Stock Cost Value',r=>money(r.cost)],statusCol,
 ...Object.entries({barcode:'Barcode',category:'Category',subcategory:'Subcategory',location:'Warehouse',opening:'Opening',out:'Outgoing',damage:'Damaged',reorder:'Reorder',expiry:'Expiry'}).map(([k,v])=>[k,v,null,true]),['pricePaise','Selling Price',r=>money(r.pricePaise),true],['retail','Retail Value',r=>money(r.retail),true],['actions','',()=> '•••']];
export function Inventory(p:Props){
 const {w,item,params,navigate}=p;
 const page=item.path.split('/')[1];
 const [f,set]=useState<Item>({group:'category'}),[advanced,expand]=useState(false);
 const [dialog,show]=useState<any>(()=>params.has('doc')?w.stock_docs.find(x=>x.id===params.get('doc')):['Receipt','Opening','Transfer','Wastage','Adjustment'].includes(params.get('action')||'')?{kind:params.get('action'),itemId:params.get('line')}:null);
 const [detail,inspect]=useState<any>(null);
 const [tab,switchTab]=useState('');
 const locs=w.warehouses.filter(h=>h.active!==false);
 const admin=w.user.role==='Owner',write=w.permissions.write.includes('inventory'),buy=w.permissions.write.includes('purchases');
 const categories=[...new Set<string>(w.products.map(r=>r.category).filter(Boolean))].sort((a,b)=>(Object.keys(art).indexOf(a)+1||100)-(Object.keys(art).indexOf(b)+1||100));
 const source=w.products.filter(r=>r.externalId),products=source.length?source:w.products;
 const change=(k,v)=>{set({...f,[k]:v});switchTab('')};
 const pick=(k,options,blank,title='')=><Selector {...{title,options,blank}} value={f[k]||''} onChange={e=>change(k,e.target.value)}/>;
 const input=(k,label,type='text')=><label>{label}<input type={type} value={f[k]||''} onChange={e=>change(k,e.target.value)}/></label>;
 const search=<label className="iv-search"><Search size={17}/><input placeholder="Search product, SKU or ID" value={f.q||''} onChange={e=>change('q',e.target.value)}/></label>;
 const overviewPage=page==='overview';
 const rows=overview(w,f);
 const known=rows.some(r=>r.onHand!=null);
 const metric=(key,label,icon)=>[label,known?(key==='cost'||key==='retail'?money(rows.some(r=>r.onHand>0&&r[key]==null)?null:total(rows,key)):units(rows,key)):'—',icon,known?'':'Awaiting verified opening stock'];
 const open=(kind,extra={})=>show({kind,...(f.location?{warehouseId:f.location}:{}),...(f.division?{division:f.division}:{}),...extra});
 const pendingSource=rows.filter(x=>x.staged!=null&&!x.opened);
 const review=<button className="iv-review" onClick={()=>open('Opening')}><Info/>Opening stock requires verification. <u>Review</u><ChevronRight/></button>;
 const location=pick('location',locs,'All warehouses','Branch / Warehouse');
 const division=pick('division',w.stockRules.divisions,'All allocations','Business allocation');
 const category=pick('category',categories,'All categories','Category');
 const dates=<>{input('from','From','date')}{input('asOf','Through','date')}</>;
 const reset=<Btn icon={Repeat2} onClick={()=>{set({group:'category'});switchTab('')}}>Clear filters</Btn>;
 const cards=<div className={'iv-categories'+(overviewPage||page==='movements'?'':' compact')}>{['',...categories].map(c=>{
 const list=products.filter(r=>!c||c===r.category);
 return <button key={c} aria-pressed={(f.category||'')===c} onClick={()=>change('category',c)}>
 {art[c]?<img src={'/farm/inv-'+art[c]+'.png'} alt=""/>:<Box/>}
 <div>{c==='Spices & Masala Powders'?'Spices & Masala':c||'All products'}{overviewPage?<><strong>{list.length}</strong><small>{source.length?'Source records':'Products'}</small></>:page==='movements'?<strong>{w.movements.filter(m=>!c||m.category===c).length||'—'}</strong>:null}</div></button>})}</div>;
 const action=(kind,label,main=true,Icon:any=Plus)=><Btn icon={Icon} primary={main} onClick={()=>open(kind)}>{label}</Btn>;
 const shared={...p,rows,page,open,inspect,f,change,pick,input,location,division,category,dates,reset,search,cards,tab,switchTab,write,buy,action,review};
 const tasks=w.stock_docs.filter(d=>['Opening','Receipt'].includes(d.kind));
 // Opening stock comes first; after that, stock arrives from suppliers.
 const addKind=admin&&(!buy||!w.movements.length)?'Opening':'Receipt';
 const extraFilters=['division','owner','kind','asOf','sub','batch','supplier'].filter(k=>f[k]).length+(f.group!=='category'?1:0);
 const panel=overviewPage?{buttons:<>{(buy||admin)&&action(addKind,'Add Stock',true,Plus)}{write&&<>{action('Adjustment','Adjust Stock',false,SlidersHorizontal)}{w.user.role!=='Franchise Admin'&&action('Transfer','Transfer Stock',false,ArrowLeftRight)}</>}</>,rows,cols:overviewCols,body:<>
 <Hero stats={[...(w.canCost?[metric('cost','Stock Cost Value',Coins)]:[]),metric('retail','Potential Retail Value',ShoppingBag),metric('received','Received Stock',ArrowDownToLine),metric('adjusted','Adjusted Stock',SlidersHorizontal)]}/>
 {tasks.some(d=>['Draft','Pending approval'].includes(d.status))&&<div className="iv-note">{tasks.filter(d=>['Draft','Pending approval'].includes(d.status)).map(d=><Btn icon={FileText} key={d.id} onClick={()=>show(d)}>{d.number} · {d.kind} · {d.status}</Btn>)}</div>}
 {cards}
 <div className="iv-box iv-filter"><b><SlidersHorizontal/>Filters</b>{search}{category}{pick('status',['Available','Needs setup','Low stock','Out of stock','Pending verification'],'All status','Status')}{pick('expiry',['In date','Near expiry','Expired'],'Any expiry','Expiry')}<Btn icon={SlidersHorizontal} aria-expanded={advanced} onClick={()=>expand(!advanced)}>{advanced?'Fewer filters':'More filters'}{extraFilters>0&&' ('+extraFilters+')'}</Btn>
 {advanced&&<div className="iv-more-filters">{division}{pick('owner',['Company','Independent'],'All ownership','Ownership')}{pick('kind',['Warehouse','Store','Franchise'],'All types','Location type')}{input('asOf','Stock as of','date')}{pick('group',[{id:'category',name:'Category'},{id:'location',name:'Warehouse'},{id:'status',name:'Status'},{id:'',name:'None'}],null,'Group by')}{pick('sub',[...new Set(w.products.map(r=>r.subcategory).filter(Boolean))],'All subcategories','Subcategory')}{input('batch','Batch number')}{pick('supplier',w.stockSuppliers,'All suppliers','Supplier')}{reset}</div>}</div>
 <Grid title={'Inventory by '+(f.group||'product')} group={f.group} rows={rows} open={inspect} tools={admin&&!!pendingSource.length&&review} cols={overviewCols.filter(c=>w.canCost||!['unitCost','cost'].includes(c[0] as string))}/>
 <div className="iv-note"><Layers/>{products.length} source records · {products.filter(x=>x.staged!=null).length} quantities supplied · {known?'Posted stock only':'Opening stock pending'}{w.canCost&&<b>Total verified stock cost　{known?money(total(rows,'cost')):'—'}</b>}</div>
 <div className="iv-box iv-health">{[['Products',w.products.length],['Physical',units(rows,'onHand')],['Reserved',units(rows,'reserved')],['Available',units(rows,'available')],['Low stock',rows.filter(x=>x.status==='Low stock').length],['Out of stock',rows.filter(x=>x.status==='Out of stock').length],['Near expiry · 30 days',units(rows.filter(r=>r.soon),'soon')],...(w.canCost?[['Wastage',money(-rows.flatMap(r=>r.entries).filter(m=>m.type==='Wastage').reduce((s,m)=>s+m.value,0))]]:[])].map(([k,v])=><div key={k as string}>{k}<strong>{v}</strong></div>)}</div>
 </>}:register(shared);
 return <div className="iv">
 <div className="iv-head"><h1>{item.title}</h1><span><Warehouse/>Sai Balaji Organic Farms</span>{pick('location',locs,'All Branches')}<div>{panel.buttons}{page!=='rules'&&<Btn icon={Download} onClick={()=>open('Export')}>Export</Btn>}</div></div>
 {panel.body}
 {overviewPage&&tasks.length>0&&<Grid title="Opening stock & receipts" cols={[['number','Reference'],['date','Date'],['kind','Document'],['invoice','Invoice'],['requestedBy','Staff'],statusCol]} rows={[...tasks].reverse()} open={show}/>}
 {detail&&<Modal title={detail.name||detail.number||'Movement details'} onClose={()=>inspect(null)} actions={<>{write&&detail.entries&&<Btn onClick={()=>{open('Adjustment',{productId:detail.productId,warehouseId:detail.warehouseId});inspect(null)}}>Adjust stock</Btn>}<Btn icon={X} onClick={()=>inspect(null)}>Close</Btn></>}>
 {detail.entries?<><div className="iv-note"><Thumb p={detail}/>{detail.sku} · {detail.location} · {detail.status} · {num(detail.available)} available {detail.unit} {w.canCost&&money(detail.cost)}</div><Grid title="Batches" rows={detail.lots} cols={lotCols(w)}/><Grid title="Product movements" rows={ledger(w).filter(m=>detail.entries.some(l=>l.id===m.id))} cols={movementCols(w)}/></>:<div className="iv-fields">{movementCols(w).map(([k,v,render]:any)=><div key={k}>{v}<strong>{render?render(detail):detail[k]??'—'}</strong></div>)}</div>}
 </Modal>}
 {dialog?.kind==='Choose'?<Modal title="Record Movement" light onClose={()=>show(null)}><div className="iv-buttons">{(buy||admin)&&action(addKind,'Add stock')}{write&&[...(w.user.role==='Franchise Admin'?[]:[['Transfer','Transfer stock']]),['Wastage','Record wastage'],['Adjustment','Adjust stock']].map(([k,label])=><React.Fragment key={k}>{action(k,label,false)}</React.Fragment>)}</div></Modal>:dialog?.kind==='Export'?<Modal title="Export report" onClose={()=>show(null)} actions={<>{['Excel','CSV','Print / PDF'].map(t=><Btn key={t} icon={t==='Print / PDF'?Printer:Download} onClick={()=>downloadReport(t,panel.name||item.title,panel.cols,panel.rows,w.canCost)}>{t}</Btn>)}</>}><p>{panel.rows.length} filtered records · {panel.name||item.title}</p></Modal>:dialog&&<StockDialog {...p} initial={dialog} close={()=>{show(null);if(params.has('action')||params.has('doc'))navigate(item.path)}}/>}
 </div>
}
const lotCols=w=>[['batch','Batch'],['supplierId','Supplier',l=>nameOf(w.stockSuppliers,l.supplierId)],['packedOn','Packed'],['bestBefore','Best before'],['qty','On hand'],['held','Transfer held'],...(w.canCost?[['costPaise','Unit cost',r=>money(r.costPaise)]]:[])];
function movementCols(w):any[]{return [['date','Date & time',r=>r.date+' · '+new Date(r.createdAt).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})],['number','Movement ID',r=>r.number||r.id.slice(0,8)],productCol,['batch','Batch'],['unit','Unit'],['type','Movement type'],['ref','Reference'],['location','Warehouse'],['previous','Previous',null,true],['in','Qty In'],['out','Qty Out'],['closing','Balance'],...(w.canCost?[['costPaise','Unit cost',r=>money(r.costPaise)],['value','Value',r=>money(r.value)]]:[]),statusCol,['actor','Performed by'],['source','Source',null,true],['reserveDelta','Reserved change',null,true],['quarantine','Quarantined',null,true]]}
function ledger(w){
 return w.movements.map(m=>{
  const p=w.products.find(p=>p.id===m.productId);
  return {...m,name:m.productName||p?.name,image:p?.image,sku:m.sku||p?.sku,category:m.category||p?.category,unit:m.unit||p?.baseUnit,
  quarantine:m.type==='Quarantined damaged return'?m.returnQty:null,in:Math.max(0,m.qty),out:Math.max(0,-m.qty),location:m.location||nameOf(w.warehouses,m.warehouseId),status:'Posted'};
 }).reverse().sort((a,b)=>b.date.localeCompare(a.date));
}
function range(f,m){
 return (!f.location||m.warehouseId===f.location)&&(!f.division||m.division===f.division)&&(!f.status||f.status===m.status)&&(!f.from||m.date>=f.from)&&(!f.asOf||m.date<=f.asOf);
}
function movements(a){
 const {w,open,inspect,write,buy,action,search,cards,pick,dates,f,division,location,reset,tab,switchTab}=a;
 const all=ledger(w),cols=movementCols(w);
 const rows=all.filter(m=>range(f,m)&&(!f.category||m.category===f.category)&&match(m,f.q||'')&&(!f.type||m.type===f.type)&&
  (!tab||tab==='All Movements'||(tab==='Stock In'?m.qty>0:tab==='Stock Out'?m.qty<0:tab==='Damage'?/damage|breakage/i.test(m.type+' '+(w.stock_docs.find(d=>d.id===m.docId)?.reason||'')):m.type.toLowerCase().includes(tab.toLowerCase().replace(/s$/,'')))));
 const pos=rows.filter(m=>m.qty>0),neg=rows.filter(m=>m.qty<0);
 const stats=[['Stock In',w.canCost?money(total(pos,'value')):units(pos,'in'),ArrowDownToLine,units(pos,'in')],['Stock Out',w.canCost?money(-total(neg,'value')):units(neg,'out'),ArrowUpFromLine,units(neg,'out')],['Net Movement',w.canCost?money(total(rows,'value')):units(rows),Boxes,units(rows)],['Posted Movements',rows.length,ClipboardCheck]];
 return {rows,cols,buttons:<>{search}{(buy||write)&&action('Choose','Record Movement')}</>,body:<>
 <Hero stats={stats}/>
 {!all.length&&<div className="iv-note"><Info/>Opening stock verification pending · No posted movements yet</div>}
 {cards}
 <div className="iv-box iv-filter">{dates}{location}{division}{pick('type',[...new Set(all.map(m=>m.type))],'All movements','Movement type')}{pick('status',['Posted'],'All status','Status')}{reset}</div>
 <Tabs choices={['All Movements','Stock In','Stock Out','Transfers','Adjustments','Wastage','Damage']} current={tab||'All Movements'} change={switchTab}/>
 <div className="iv-split"><Grid title="Movement ledger" {...{rows,cols}} open={inspect} empty={<div className="iv-empty"><Package/><h2>{all.length?'No matching movements':'No stock movements yet'}</h2>Posted receipts, sales, transfers and adjustments will appear here.{w.user.role==='Owner'&&action('Opening','Review opening stock',true,ArrowRight)}</div>}/>
 <div className="iv-box"><h2>Movement sources</h2>{['Opening','Receipt','Orders','POS','Transfer','Wastage','Adjustment','Purchase return'].map(k=><div className="iv-value" key={k}><Box/>{k}<b>{rows.filter(m=>m.source===k).length} posted</b></div>)}</div></div>
 <div className="iv-note iv-flow"><Box/>Opening stock <ArrowRight/> Receipt / Sale / Transfer <ArrowRight/> <BookOpen/>Stock ledger</div></>};
}

const docCols=(w,k)=>[
 ['number',k+' ID'],['date','Date'],['location','Location'],...(k==='Transfer'?[['to','Destination']]:[]),['names','Product / Batch'],['quantity','Quantity'],
 ...(['Wastage','Adjustment'].includes(k)?[['reason','Reason']]:[]),
 ...(k==='Adjustment'?[['system','System qty'],['variance','Variance']]:[]),
 ...(k==='Transfer'?[['transit','In transit'],['received','Received'],['rejections','Rejected']]:[]),
 ...(w.canCost?[['impact','Value',r=>money(r.impact)],...(k==='Wastage'?[['recovery','Recovery',r=>money(r.recovery)],['net','Net loss',r=>money(r.net)]]:[])]:[]),statusCol,['requestedBy','Requested by'],['approvedBy','Approved by']];
const sum=(rows,fn)=>rows.reduce((n,x)=>n+fn(x),0);
function docsFor(w){
 return w.stock_docs.slice().reverse().map(d=>({...d,location:d.origin||nameOf(w.warehouses,d.warehouseId),to:nameOf(w.warehouses,d.destination),
  names:d.lines.map(l=>(l.name||nameOf(w.products,l.productId))+' '+(l.batch||'')).join(', '),
  quantity:units(d.lines),system:units(d.lines,'system'),variance:units(d.lines,'delta'),transit:units(d.lines,'remaining'),received:units(d.lines,'arrived'),rejections:units(d.lines,'rejected'),
  net:-(d.impact||0)-(d.recovery||0)}));
}
function register(a):any{
 if(a.page==='movements')return movements(a);
 const {page,w,open,write,buy,action,cards,location,pick,division,tab,switchTab,dates,reset,search,category,f}=a;
 if(page==='rules')return {buttons:null,rows:[],cols:[],body:<Rules {...a}/>};
 if(a.item.page==='reports')return reports(a);
 const transfer=page==='transfers',loss=page==='damage',adjust=page==='adjustments';
 const k=transfer?'Transfer':loss?'Wastage':adjust?'Adjustment':'Purchase return';
 const label=transfer?'New Transfer':loss?'Record Wastage':adjust?'New Adjustment':'Purchase Return';
 const Icon=transfer?ArrowLeftRight:loss?Trash2:ClipboardCheck;
 const editor=transfer||adjust||loss?write:buy;
 const button=editor&&!(transfer&&w.user.role==='Franchise Admin')&&action(k,label);
 const cols=docCols(w,k);
 const all=docsFor(w).filter(d=>d.kind===k);
 const filtered=all.filter(d=>range(f,d)&&(!f.destination||f.destination===d.destination)&&(!f.reason||f.reason===d.reason)&&(!f.category||d.lines.some(l=>l.category===f.category||w.products.find(p=>p.id===l.productId)?.category===f.category))&&(!f.q||match(d,f.q)||d.lines.some(l=>match(l,f.q))));
 const rows=filtered.filter(d=>!tab||tab==='All'||d.status===tab||tab===d.direction||tab==='Written off'&&d.status==='Posted'&&d.resolution==='Write off');
 const posted=filtered.filter(d=>['Posted','Recovered','Completed'].includes(d.status));
 const by=status=>filtered.filter(x=>x.status===status).length;
 const pending=['Pending Approval',by('Pending approval'),Hourglass];
 const pos=sum(posted.flatMap(d=>d.lines),l=>Math.max(l.impact||0,0)),neg=sum(posted.flatMap(d=>d.lines),l=>Math.max(-(l.impact||0),0));
 const stats=transfer?[['Pending dispatch',by('Approved'),Package],['In Transit',by('In transit')+by('Exceptions'),Truck],['Completed',by('Completed'),CheckCircle2],...(w.canCost?[['Transfer Cost Value',money(-total(filtered.filter(d=>d.dispatchedOn),'impact')),Coins]]:[])]:
 loss?[...(w.canCost?[['Gross Loss',money(neg),Coins],['Recovered',money(total(posted,'recovery')),Repeat2],['Net Loss',money(total(posted,'net')),Coins]]:[['Posted',posted.length,CheckCircle2]]),pending]:
 [...(w.canCost?[['Positive Value',money(pos),ArrowUpFromLine],['Negative Value',money(neg),ArrowDownToLine],['Net Impact',money(pos-neg),Coins]]:[]),pending];
 const tabs=transfer?['All','Draft','Pending approval','Approved','In transit','Completed','Exceptions']:loss?['All','Draft','Pending approval','Posted','Recovered','Written off']:['All','Draft','Pending approval','Posted',...(adjust?['Increase','Decrease','Physical Count']:[])];
 const list=(title,entries)=><section className="iv-box"><h2 className="iv-sub"><Layers/>{title}</h2>{entries.map(([name,n])=><div className="iv-value" key={name}>{name}<b>{n}</b></div>)}</section>;
 return {rows,cols,buttons:button,body:<>
 <Hero title={a.item.title} Icon={Icon} desc={transfer?'Move stock between locations under the same ownership':loss?'Track losses and confirmed recoveries':adjust?'Reconcile physical and recorded stock':'Return received goods to suppliers'} stats={stats}/>
 {transfer?<><div className="iv-note"><Info/>{filtered.length} transfers · {by('Pending approval')} awaiting approval · Dispatch requires verified stock.</div>
 <div className="iv-steps iv-route">{[[FileText,'Transfer Request','Create a stock transfer'],[Box,'Approved & Packed','Reserve the items'],[Truck,'Dispatched / In Transit','Track the shipment'],[CheckCircle2,'Received & Verified','Confirm destination counts']].map(([Symbol,title,caption]:any,i)=><React.Fragment key={title}>{i>0&&<ArrowRight/>}<div className="iv-box"><Symbol/><div><b>{title}</b>{caption}</div></div></React.Fragment>)}</div>
 <div className="iv-note iv-route"><Boxes/><h2>Warehouse Distribution</h2>{location}<ArrowRight/>{pick('destination',w.warehouses.filter(l=>l.active!==false),'All destinations','Receive at')}</div></>:cards}
 {loss&&<><div className="iv-pair">{list('Loss by reason',w.stockRules.wastage.map(k=>[k,w.canCost?money(-total(posted.filter(d=>d.reason===k),'impact')):units(posted.filter(d=>d.reason===k).flatMap(d=>d.lines))]))}
 {list('Recovery & resolution',['Recovery Pending','Supplier Replacement','Credit Note','Write off'].map(k=>[k,posted.filter(d=>d.resolution===k&&d.status!=='Recovered').length+' records']).concat([['Total wastage',units(posted.flatMap(d=>d.lines))],['Expired',units(posted.filter(d=>d.reason==='Expired products').flatMap(d=>d.lines))],['Damaged',units(posted.filter(d=>d.reason?.match(/damage|Breakage/i)).flatMap(d=>d.lines))]]))}</div>
 <details className="iv-box"><summary>Wastage analysis by product, category, warehouse and franchise</summary><Grid title="Loss analysis" {...lossAnalysis(w,posted,f)}/></details></>}
 {adjust&&<div className="iv-pair">{list('Adjustment Types',['Increase','Decrease','Physical Count'].map(k=>[k,posted.filter(d=>d.direction===k).length+' records']))}
 <div className="iv-box"><h2 className="iv-sub"><Repeat2/>Reconciliation & Approval</h2><div className="iv-health">{['Draft','Pending approval','Posted'].map(k=><div key={k}>{k}<strong>{by(k)}</strong></div>)}<Btn icon={Search} onClick={()=>switchTab('Pending approval')}>Review pending</Btn></div></div></div>}
 <div className="iv-box iv-filter">{search}{dates}{!transfer&&location}{division}{category}{(loss||adjust)&&pick('reason',w.stockRules[loss?'wastage':'adjustment'],'All reasons','Reason')}{pick('status',[...new Set(all.map(d=>d.status))],'All status','Status')}{reset}</div>
 <Tabs choices={tabs} current={tab||'All'} change={switchTab}/>
 <div className={transfer?'iv-split':''}>
 <Grid title={k+' register'} rows={rows} cols={cols} open={d=>open(k,d)} empty={<div className="iv-empty"><Icon/><h2>{all.length?'No matching records':'No '+k.toLowerCase()+' records yet'}</h2>{button}</div>}/>
 {transfer&&list('Transfer controls',[['Approval','Reserve stock'],['Dispatch','In transit'],['Partial receipt','Record variance'],['Independent locations','Invoiced supply']])}</div>
 <div className="iv-note"><Info/>{transfer?'Rejected items return to source only after physical verification.':loss?'Only posted loss reduces inventory. Recovery is recognized when confirmed.':'Approval records the user, time, reason and cost effect.'}</div>
 {loss&&<Grid title="Quarantined customer returns" rows={w.returns.filter(r=>r.damaged).map(r=>({...r,name:nameOf(w.products,w.order_items.find(i=>i.id===r.itemId)?.productId)}))} cols={[['name','Product'],['qty','Returned units'],['reason','Reason'],['date','Date']]}/>}
 </>};
}
function lossAnalysis(w,docs,f){
 const rows:Item[]=[];
 for(const d of docs)for(const l of d.lines){
  if(f.category&&l.category!==f.category||f.q&&!match(d,f.q)&&!match(l,f.q))continue;
  const key=l.productId+'@'+d.warehouseId;
  let r=rows.find(x=>x.id===key);
  if(!r){
   const moves=w.movements.filter(m=>m.productId===l.productId&&m.warehouseId===d.warehouseId&&(!f.division||m.division===f.division)&&(!f.asOf||m.date<=f.asOf));
   const basis=total(moves.filter(m=>!f.from||m.date<f.from||m.qty>0),'qty');
   r={id:key,name:l.name,category:l.category,unit:l.unit,location:d.location,kind:w.warehouses.find(x=>x.id===d.warehouseId)?.kind,loss:0,basis,qty:0};
   rows.push(r);
  }
  r.qty=roundQty(r.qty+l.qty);r.loss-=l.impact||0;
  r.percent=r.basis?(100*r.qty/r.basis).toFixed(2)+'%':'—';
 }
 return {rows,cols:[['name','Product'],['category','Category'],['kind','Type'],['location','Location'],['unit','Unit'],['qty','Wastage'],['basis','Opening + incoming'],['percent','Loss %'],...(w.canCost?[['loss','Loss',r=>money(r.loss)]]:[])]};
}
function Rules({w,command}){
 const [rules,edit]=useState<Item>(()=>Object.fromEntries(Object.entries(w.stockRules).map(([k,v]:any)=>[k,v.join('\n')])));
 return <section className="iv-box"><h2>Inventory rules</h2><p>Enter one option per line. Product units, categories, tax and reorder levels come from Product Masters.</p><div className="iv-fields">{Object.entries({divisions:'Business divisions',wastage:'Wastage reasons',adjustment:'Adjustment reasons',fields:'Custom stock fields'}).map(([k,title])=><label key={k}>{title}<textarea rows={10} value={rules[k]} onChange={e=>edit({...rules,[k]:e.target.value})}/></label>)}</div><Btn primary icon={Check} onClick={()=>command('inventoryRules',Object.fromEntries(Object.entries(rules).map(([k,v])=>[k,v.split('\n').filter(Boolean)])))}>Save rules</Btn></section>
}

function reports(a){
 const {w,page,pick,f,rows:stock,dates,search,location,category,division,reset}=a;
 const options=['Current stock','Historical stock balance','Stock valuation','Products','Categories','Warehouses','Franchises','Supplier receipts','Batch and expiry','Fast and slow moving','Dead stock','Wastage and damage','Transfers','Adjustments','Inventory profitability','Reorder','Purchase returns'];
 const name=f.report||(page==='wastage'?options[11]:options[0]),idx=options.indexOf(name);
 const docs=docsFor(w).filter(d=>range(f,d)&&(!f.category||d.lines.some(l=>l.category===f.category))&&(!f.q||match(d,f.q)||d.lines.some(l=>match(l,f.q))));
 const moves=ledger(w).filter(m=>range(f,m)&&(!f.category||m.category===f.category)&&match(m,f.q||''));
 const byAmount=(k,label)=>[k,label,r=>money(r[k])];
 const loc=['location','Warehouse'];
 let rows=stock,cols:any[]=[productCol,loc,['unit','Unit'],['onHand','Physical'],['reserved','Reserved'],['available','Available'],statusCol];
 if(idx===1)rows=overview(w,f);
 if(idx===2)cols.push(byAmount('unitCost','Unit cost'),byAmount('cost','Stock value'),byAmount('retail','Potential retail'));
 if(idx===3)cols=overviewCols;
 if([4,5,6].includes(idx)){
  const key=idx===4?'category':'location',grouped=new Map<string,Item>();
  for(const r of stock){
   if(idx===6&&r.kind!=='Franchise')continue;
   const id=JSON.stringify([r[key],r.unit]),g=grouped.get(id)||{id,name:r[key],unit:r.unit,products:0,low:0};
   g.products++;g.low+=['Low stock','Out of stock'].includes(r.status)?1:0;
   if(r.onHand!=null)for(const k of ['onHand','available','reserved','cost'])g[k]=roundQty((g[k]||0)+r[k]);
   grouped.set(id,g);
  }
  rows=[...grouped.values()];cols=[['name',name],['products','Products'],...cols.slice(2,-1),['low','Low or empty'],byAmount('cost','Value')];
 }
 if(idx===7){
  rows=moves.filter(m=>m.type==='Purchase receipt'&&(!f.supplier||m.supplierId===f.supplier)).map(m=>({...m,supplier:nameOf(w.stockSuppliers,m.supplierId)}));
  cols=[['supplier','Supplier'],['date','Date'],['ref','Receipt'],productCol,loc,['batch','Batch'],['in','Accepted'],['unit','Unit'],byAmount('value','Value')];
 }
 if(idx===8){
  rows=stock.flatMap(r=>r.lots.filter(l=>l.qty>0).map(l=>({...l,id:l.lot,name:r.name,location:r.location,supplier:nameOf(w.stockSuppliers,l.supplierId)})));
  cols=[['name','Product'],loc,['supplier','Supplier'],['batch','Batch'],['qty','Balance'],['unit','Unit'],['packedOn','Packed on'],['bestBefore','Best before'],byAmount('costPaise','Unit cost')];
 }
 if(idx===9||idx===10){
  rows=stock.filter(r=>r.onHand!=null).map(r=>{
   const out=moves.filter(m=>m.productId===r.productId&&m.warehouseId===r.warehouseId&&['POS sale','Dispatch'].includes(m.type));
   return {...r,issued:total(out,'out'),last:out[0]?.date};
  }).filter(r=>idx===9||!r.issued&&r.onHand>0).sort((a,b)=>String(a.unit).localeCompare(b.unit)||b.issued-a.issued);
  cols=[productCol,loc,['unit','Unit'],['issued','Issued in period'],['last','Last issue'],['onHand','On hand']];
 }
 if(idx===11)({rows,cols}=lossAnalysis(w,docs.filter(d=>d.kind==='Wastage'&&['Posted','Recovered'].includes(d.status)),f));
 if([12,13,16].includes(idx)){
  const kind=idx===12?'Transfer':idx===13?'Adjustment':'Purchase return';
  rows=docs.filter(d=>d.kind===kind);cols=docCols(w,kind);
 }
 if(idx===14){
  rows=w.invoices.filter(i=>range({...f,location:'',division:''},i)).flatMap(i=>i.items.filter(l=>(!f.location||l.warehouseId===f.location)&&match({name:l.productName},f.q||'')&&(!f.category||w.products.find(x=>x.id===l.productId)?.category===f.category)).map(l=>{
   const issued=ledger(w).filter(m=>m.itemId===l.id&&(!f.asOf||m.date<=f.asOf));
   const revenue=Math.round((i.amount-(i.credit||0))*l.rate*l.qty/(i.subtotal||1)),cogs=-total(issued,'value');
   return {id:l.id,name:l.productName,number:i.number,revenue,cogs,profit:revenue-cogs};
  }));
  cols=[['number','Invoice'],['name','Product'],byAmount('revenue','Net invoice share'),byAmount('cogs','Issued cost'),byAmount('profit','Gross profit')];
 }
 if(idx===15){rows=stock.filter(r=>r.reorder!=null&&r.available!=null&&r.available<=r.reorder);cols.push(['reorder','Reorder level'])}
 if(!w.canCost)cols=cols.filter(c=>!['cost','costPaise','unitCost','impact','loss','net','recovery','revenue','profit','cogs'].includes(c[0]));
 return {name,rows,cols,buttons:null,body:<>
 <div className="iv-box iv-filter"><Selector title="Report" options={options.filter(x=>w.canCost||![options[2],options[14]].includes(x))} value={name} onChange={e=>a.change('report',e.target.value)}/>{search}{location}{category}{idx!==14&&division}{dates}{idx===7&&pick('supplier',w.stockSuppliers,'All suppliers','Supplier')}{reset}</div>
 <div className="iv-note"><Info/>{idx===14?'Invoices in the period, net of credits, less dispatched cost through the end date. Includes unfulfilled invoices.':idx===10?'Positive on-hand stock with no dispatches in this period.':idx===9?'Ranked by units issued within each comparable unit.':idx===11?'Loss percentage compares quantity lost with opening stock plus incoming units.':'Balances use posted movements through the end date. The start date applies to period activity.'}</div>
 <Grid key={name} title={name} {...{rows,cols}}/>
 </>};
}
