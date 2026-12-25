import React,{useState,useRef} from 'react';
import {Box,Warehouse,ArrowLeftRight,Trash2,ClipboardCheck,Paperclip,Plus,Check,ArrowRight,ArrowLeft,Info,Save,Undo2,ListPlus} from 'lucide-react';
import {Btn,Modal,Selector,Tabs,Thumb,Grid,money,num,nameOf} from './inventory';
import {baseItems,units,value,projectLots,roundQty,total,receiptTotals,type Item} from './stock-model';
import {AddStock,postFile} from './add-stock';
import {api} from './api';

const titles={Receipt:'Stock Receipt',Opening:'Opening Stock',Adjustment:'Adjust Stock',Transfer:'Transfer Stock',Wastage:'Record Wastage','Purchase return':'Return to Supplier'};
const captions={Adjustment:'Correct a balance after a count or a mistake',Transfer:'Send stock from one location to another',Wastage:'Broken, expired or spoiled stock','Purchase return':'Send accepted stock back to its supplier'};
const icons={Receipt:Warehouse,Opening:Box,Transfer:ArrowLeftRight,Adjustment:ClipboardCheck,Wastage:Trash2,'Purchase return':Undo2};
const resolutions=['Write off','Supplier Replacement','Credit Note','Recovery Pending'];
const qtyLabel={Adjustment:'Quantity',Transfer:'Send',Wastage:'Lost','Purchase return':'Return'};

// New opening stock and receipts use the bulk sheet; everything else, and every
// submitted document, opens here.
export function StockDialog(props:any){
 const {w,initial}=props;
 const mine=w.user.role==='Owner'||initial.authorId===w.user.id;
 if(['Opening','Receipt'].includes(initial.kind)&&(!initial.id||initial.status==='Draft'&&mine))return <AddStock {...props}/>;
 return <MoveDialog {...props}/>;
}

function MoveDialog({w,command,initial,close,form}:any){
 const k=initial.kind,adjust=k==='Adjustment',transfer=k==='Transfer',loss=k==='Wastage',back=k==='Purchase return',incoming=k==='Opening'||k==='Receipt',receipt=k==='Receipt';
 const owner=w.user.role==='Owner',perms=w.permissions.write;
 const locations=w.warehouses.filter(h=>h.active!==false);
 const product=(id:string)=>w.products.find(p=>p.id===id);
 const [d,set]=useState<Item>(()=>({date:w.today,warehouseId:locations.length===1?locations[0].id:'',division:w.stockRules.divisions[0],lines:[],direction:'Physical Count',resolution:back?'Debit note':'Recovery Pending',...initial}));
 const [error,warn]=useState(''),[busy,lock]=useState(false),[review,check]=useState(false);
 const key=useRef(crypto.randomUUID()),last=useRef('');
 const allLots=projectLots(w.movements,w.stock_docs,w.today);
 const free=(l:Item)=>transfer?l.available:roundQty(l.qty-l.held);
 const pool=(id:string)=>allLots.filter(l=>l.productId===id&&l.warehouseId===d.warehouseId&&l.division===d.division&&(l.qty>0||adjust)&&(!back||l.supplierId===d.supplierId));
 const lines:Item[]=d.lines;
 const editable=!d.id||d.status==='Draft'&&(owner||d.authorId===w.user.id);
 const physical=adjust&&d.direction==='Physical Count';
 const setField=(name:string,v:any)=>{set({...d,[name]:v});warn('')};
 const patch=(i:number,fields:Item)=>setField('lines',lines.map((l,j)=>i===j?{...l,...fields}:l));
 // The batch that expires first is chosen; it can be changed per line.
 const lineFor=(p:Item)=>{
  const lot=pool(p.id).find(l=>free(l)>0)||pool(p.id)[0];
  return {productId:p.id,unit:p.baseUnit,qty:'',lot:lot?.lot,system:lot?.qty};
 };
 const stocked=baseItems(w.products).filter(p=>pool(p.id).length&&!lines.some(l=>l.productId===p.id));
 const add=(p:Item)=>setField('lines',[...lines,lineFor(p)]);
 const addAll=()=>setField('lines',[...lines,...stocked.map(lineFor)]);
 const selected:Item[]=lines.map((l,i)=>{
  const lot=pool(l.productId).find(x=>x.lot===l.lot);
  const system=lot?.qty??0,qty=Number(l.qty);
  const delta=physical?roundQty(qty-system):adjust&&d.direction==='Increase'?qty:-qty;
  return {...l,i,system,lotData:lot,cost:lot?.costPaise,delta,impact:lot?.costPaise==null||l.qty===''?null:value(delta,lot.costPaise)};
 });
 // A full count lists every product; only rows that differ become adjustments.
 const counted=physical?selected.filter(l=>l.qty!==''&&l.delta!==0):selected;
 const field=(name:string,label:string,type='text',extra={})=><label>{label}<input type={type} value={d[name]??''} onChange={e=>setField(name,e.target.value)} {...extra}/></label>;
 const pick=(name:string,title:string,options:any[],blank='Select…')=><Selector {...{title,options,blank}} value={d[name]||''} onChange={e=>{
  const v=e.target.value;
  if(['warehouseId','division'].includes(name)||name==='supplierId'&&back)set({...d,[name]:v,lines:[]});else setField(name,v);
 }}/>;
 const arrival=d.arrival||d.dispatchDate||d.date;

 async function send(op:string){
  if(busy)return;
  if(op==='submit'){
   const need=!d.date||d.date>w.today?'Choose a date that is not in the future.':!d.warehouseId?'Choose the location.':transfer&&!d.destination?'Choose where the stock goes.':
    back&&(!d.supplierId||!String(d.invoice||'').trim())?'Choose the supplier and enter the return reference.':(loss||adjust)&&!d.reason?'Choose a reason.':
    transfer&&(arrival<(d.dispatchDate||d.date)||d.dispatchDate&&d.dispatchDate<d.date)?'Check the dispatch and arrival dates in More details.':
    !lines.length?'Add at least one product.':
    lines.some(l=>!l.lot)?'Choose a batch for every product.':
    lines.some(l=>l.qty!==''&&!/^\d{1,9}(\.\d{1,3})?$/.test(String(l.qty).trim()))?'Quantities must be numbers, up to 3 decimals.':
    !physical&&lines.some(l=>l.qty===''||Number(l.qty)===0)?'Enter a quantity for every product, or remove it.':
    selected.some(l=>!adjust&&Number(l.qty)>free(l.lotData||{qty:0,held:0,available:0}))?'A quantity is more than the free stock in its batch.':
    physical&&!counted.length?'The counts match the system. Nothing to adjust.':'';
   if(need){warn(need);check(false);return}
   if(!review){check(true);warn('');return}
  }
  lock(true);
  const keep=new Set(counted.map(l=>l.i));
  const payload={...d,op,...(physical&&op==='submit'?{lines:lines.filter((_,i)=>keep.has(i))}:{}),...(transfer&&op==='submit'?{arrival}:{})};
  const request=JSON.stringify(payload);
  if(last.current!==request){key.current=crypto.randomUUID();last.current=request}
  const result=await command('inventoryDoc',payload,key.current);
  lock(false);
  if(result.failed){warn(result.error);check(false)}else close();
 }
 const sendBtn=(label:string,op:string,primary=false,Icon:any=Check)=><Btn icon={Icon} disabled={busy} primary={primary} onClick={()=>send(op)}>{busy?'Please wait…':label}</Btn>;

 const header=<div className="iv-fields iv-sheet-head">
  {back&&<>{pick('supplierId','Supplier *',w.stockSuppliers,'Choose supplier')}{field('invoice','Return reference *','text',{maxLength:100})}</>}
  {field('date','Date *','date',{max:w.today})}
  {pick('warehouseId',transfer?'From *':'Location *',locations,'Choose location')}
  {transfer&&pick('destination','To *',locations.filter(l=>l.id!==d.warehouseId),'Choose destination')}
  {(adjust||loss)&&pick('reason','Reason *',loss?w.stockRules.wastage:w.stockRules.adjustment)}
  {loss&&<Selector title="What happens next" options={resolutions} value={d.resolution} onChange={e=>setField('resolution',e.target.value)}/>}
  {back&&<Selector title="Supplier settles by" options={[{id:'Debit note',name:'Debit note (lower the bill)'},{id:'Replacement',name:'Replacement goods'}]} value={['Debit note','Replacement'].includes(d.resolution)?d.resolution:'Debit note'} onChange={e=>setField('resolution',e.target.value)}/>}
 </div>;
 const table=<div className="iv-table-wrap"><table className="iv-entry"><thead><tr><th>Product</th><th>Batch</th><th>In stock</th>
  <th>{physical?'Counted':adjust?(d.direction==='Increase'?'Add':'Remove'):qtyLabel[k]} *</th>{adjust&&<th>Difference</th>}{w.canCost&&<th>Value</th>}<th/></tr></thead>
  <tbody>{selected.map(l=>{const p=product(l.productId)||{name:l.name||'Unavailable'};
   return <tr key={l.i}><td><div className="iv-product"><Thumb p={p}/><div>{p.name}<small>{p.sku||'—'}</small></div></div></td>
    <td><select aria-label={'Batch of '+p.name} value={l.lot||''} onChange={e=>patch(l.i,{lot:e.target.value,system:allLots.find(x=>x.lot===e.target.value)?.qty})}>
     <option value="">Choose batch</option>{pool(l.productId).map(x=><option key={x.lot} value={x.lot}>{x.batch||'No batch'} · {num(x.qty)}{x.bestBefore?' · '+(x.expired?'expired':'BB '+x.bestBefore):''}</option>)}</select></td>
    <td>{num(l.lotData?.qty)} {l.unit}{l.lotData?.held?<small className="iv-held"> · {num(l.lotData.held)} held</small>:null}</td>
    <td><input inputMode="decimal" aria-label={'Quantity of '+p.name} placeholder={physical?String(l.lotData?.qty??''):'0'} value={l.qty} onChange={e=>patch(l.i,{qty:e.target.value})}/></td>
    {adjust&&<td className={l.delta<0?'iv-minus':''}>{l.qty===''?'—':(l.delta>0?'+':'')+num(l.delta)}</td>}
    {w.canCost&&<td>{money(l.impact==null?null:Math.abs(l.impact))}</td>}
    <td><button type="button" aria-label="Remove line" onClick={()=>setField('lines',lines.filter((_,i)=>i!==l.i))}><Trash2/></button></td></tr>})}
  {!lines.length&&<tr><td colSpan={7}><div className="iv-empty">{!d.warehouseId?'Choose the location, then add products.':stocked.length?'Choose a product above.':'No stock at this location yet.'}</div></td></tr>}
  </tbody></table></div>;
 const cats=[...new Set<string>(stocked.map(p=>p.category||'Other'))];
 const picker=<div className="iv-row iv-sheet-tools">
  <label className="iv-pick">Add product<select value="" disabled={!d.warehouseId||!stocked.length} onChange={e=>{const p=product(e.target.value);if(p)add(p)}}>
   <option value="">{!d.warehouseId?'Choose the location first':stocked.length?'Choose a product…':lines.length?'All products added':'No stock here'}</option>
   {cats.map(c=><optgroup key={c} label={c}>{stocked.filter(p=>(p.category||'Other')===c).map(p=><option key={p.id} value={p.id}>{p.name} · {units(pool(p.id))}</option>)}</optgroup>)}</select></label>
  {(physical||transfer)&&stocked.length>1&&<Btn icon={ListPlus} onClick={addAll}>Add all {stocked.length} products with stock</Btn>}
 </div>;
 const impact=total(counted.filter(l=>l.impact!=null),'impact');
 const summary=<div className="iv-note iv-sheet-sum"><b>{physical?lines.length+' listed · '+counted.length+' to adjust':lines.length+' '+(lines.length===1?'product':'products')}</b>
  {counted.some(l=>l.qty!=='')&&<span>{adjust?'Change '+units(counted.filter(l=>l.qty!=='').map(l=>({...l,qty:l.delta}))):units(counted.filter(l=>l.qty!=='').map(l=>({...l,qty:roundQty(+l.qty)})))}</span>}
  {w.canCost&&<b>{loss?'Loss':adjust?'Value change':'Stock value'}　{money(!counted.length||counted.some(l=>l.impact==null)?null:adjust?impact:Math.abs(impact))}</b>}</div>;
 const more=<details className="iv-box iv-more"><summary>More details <small>{d.division}{d.notes?' · Remarks':''}{d.fileId?' · Attachment':''}</small></summary><div className="iv-fields">
  {pick('division','Business allocation',w.stockRules.divisions,'')}
  {transfer&&<>{field('dispatchDate','Dispatch date','date')}{field('arrival','Expected arrival','date',{min:d.dispatchDate||d.date})}{field('vehicle','Vehicle no.','text',{maxLength:40})}{field('driver','Driver','text',{maxLength:120})}{field('phone','Driver phone','tel',{maxLength:20})}</>}
  {(adjust||loss)&&field('reference','Reference','text',{maxLength:120})}
  {loss&&<>{field('stage','Where it happened','text',{maxLength:120})}{w.canCost&&<>{field('expectedRecovery','Expected recovery ₹','number',{min:0})}{pick('supplierId','Recover from supplier',w.stockSuppliers,'None')}</>}</>}
  {field('notes','Remarks','text',{maxLength:500})}
  <label><span><Paperclip size={15}/> {d.fileId?'Attachment added':'Attach photo or document (PDF, JPG, PNG · 10 MB)'}</span><input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy} onChange={async e=>{
   const f=e.target.files?.[0];if(!f)return;lock(true);
   try{setField('fileId',(await postFile('files?name='+encodeURIComponent(f.name),f)).id)}catch(err){warn((err as Error).message)}finally{lock(false)}}}/></label>
  {w.stockRules.fields.map(name=><label key={name}>{name}<input maxLength={250} value={d.custom?.[name]||''} onChange={e=>setField('custom',{...d.custom,[name]:e.target.value})}/></label>)}
 </div></details>;

 const totals=receipt?receiptTotals(lines.map(l=>({...l,cost:l.purchaseCost??l.cost})),d.charges||0):null;
 const view=<>
  <div className="iv-note"><Info/>{d.date} · {d.origin||nameOf(w.warehouses,d.warehouseId)}{transfer&&' → '+nameOf(w.warehouses,d.destination)} · {d.division} · {d.requestedBy||w.user.name}{d.reason?' · '+d.reason:''}{d.invoice?' · '+d.invoice:''}
   {d.fileId&&(owner||d.authorId===w.user.id)&&<a href={api('/api/stock/files/'+d.fileId)}>Download attachment</a>}</div>
  <div className="iv-fields">{Object.entries({Supplier:nameOf(w.stockSuppliers,d.supplierId),Remarks:d.notes,Reference:d.reference,Arrival:d.arrival,Driver:d.driver,Vehicle:d.vehicle,Phone:d.phone,Resolution:loss?d.resolution:'','Supplier settles by':back?(d.resolution==='Replacement'?'Replacement goods':'Debit note'):'',...d.custom}).filter(([,v])=>v&&v!=='—').map(([name,v])=><div key={name}>{name}<strong>{String(v)}</strong></div>)}</div>
  <Grid title={review?'Check before submitting':'Products'} rows={(review?counted:lines).map((l,i)=>({...l,id:i,name:l.name||product(l.productId)?.name,batch:l.batch||l.lotData?.batch}))}
   cols={[['name','Product'],['batch','Batch'],['unit','Unit'],['qty',receipt?'Accepted':physical?'Counted':'Quantity'],...(receipt?[['received','Received'],['rejected','Rejected'],['tax','Tax %'],['purchaseCost','Purchase cost',l=>money(l.purchaseCost??l.cost)]]:[]),
    ...(incoming?[['bestBefore','Best before']]:[]),...(adjust?[['system','System'],['delta','Difference']]:[]),...(w.canCost?[['cost','Unit cost',l=>money(l.cost)],['impact','Value',l=>money(l.impact)]]:[]),...(transfer&&d.id?[['arrived','Received'],['rejected','Rejected']]:[])]}/>
  {review&&summary}
  {receipt&&totals&&<div className="iv-note">Supplier invoice {d.invoice} · Receipt total {money(d.totalPaise??totals.amount)} · {d.billId?'Supplier bill created':'Bill separately'}</div>}
  {review&&physical&&counted.length<lines.length&&<div className="iv-note"><Info/>{lines.length-counted.length} counted {lines.length-counted.length===1?'product matches':'products match'} the system and will not be adjusted.</div>}
  {review&&<div className="iv-note"><Check/>The owner approves this before stock changes.</div>}
  {transfer&&['In transit','Exceptions'].includes(d.status)&&lines.map((l,i)=><div className="iv-fields" key={i}><b>{l.name} · {num(roundQty(l.qty-(l.arrived||0)-(l.rejected||0)))} {l.unit} still on the way</b>{field('accept'+i,'Received now','number',{min:0})}{owner&&field('reject'+i,'Returned to source','number',{min:0})}</div>)}
  {transfer&&['In transit','Exceptions'].includes(d.status)&&field('discrepancy','Discrepancy notes','text',{maxLength:500})}
  {loss&&owner&&d.status==='Posted'&&d.resolution!=='Write off'&&field('confirmed','Confirmed recovery ₹','number',{min:0})}
  {d.discrepancy&&<div className="iv-note">{d.discrepancy}</div>}
  {d.history?.length>0&&<div className="iv-history">{d.history.map((event:Item,i:number)=><span key={i}><b>{event.status}</b> · {event.actor} · {new Date(event.at).toLocaleString('en-IN')}</span>)}</div>}
 </>;
 const actions=<>
  <Btn icon={review?ArrowLeft:null} disabled={busy} onClick={()=>review?check(false):close()}>{review?'Back to edit':'Close'}</Btn>
  {editable?<>{!review&&sendBtn('Save draft','draft',false,Save)}{sendBtn(review?'Submit for approval':'Review '+lines.length+' '+(lines.length===1?'product':'products'),'submit',true,review?Check:ArrowRight)}</>:<>
   {owner&&d.status==='Pending approval'&&sendBtn(transfer?'Approve & reserve':'Approve & post','approve',true)}
   {owner&&['Pending approval','Approved'].includes(d.status)&&sendBtn('Cancel request','cancel')}
   {transfer&&d.status==='Approved'&&perms.includes('inventory')&&sendBtn('Dispatch','dispatch',true)}
   {transfer&&['In transit','Exceptions'].includes(d.status)&&perms.includes('inventory')&&sendBtn('Confirm receipt','arrive',true)}
   {loss&&d.status==='Posted'&&owner&&d.resolution!=='Write off'&&sendBtn('Confirm recovery','recover',true)}
  </>}
 </>;
 return <Modal title={d.number||titles[k]} desc={d.id?titles[k]+' · '+d.status:captions[k]} Icon={icons[k]||Box} light onClose={()=>!busy&&close()} actions={actions}>
  {error&&<div className="iv-error" role="alert">{error}</div>}
  {editable&&!review?<>
   {!locations.length&&<div className="iv-note"><Info/>Add a stock location first.{owner&&<Btn onClick={()=>{close();form({type:'warehouse'})}}>Add location</Btn>}</div>}
   {header}
   {adjust&&<Tabs choices={['Physical Count','Increase','Decrease']} current={d.direction} change={v=>setField('direction',v)}/>}
   {picker}{table}{summary}{more}
  </>:view}
 </Modal>;
}
