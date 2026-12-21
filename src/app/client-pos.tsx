import React,{useState,useEffect,useRef} from 'react';
import {ArrowRight,ArrowLeft,ShoppingCart,Package,Store,X,Trash2,Plus,Undo2,History,Truck,Layers,ReceiptText} from 'lucide-react';
import {Billing} from './billing';
import {Catalogue,Photo,PackPicker,groups,displayUnit,priceFor,stockFor} from './catalogue';
import {PosSearch} from './pos-search';
import {rupees,type RecordData} from './types';
import type {Props} from './pages';

export function ClientPOS(p:Props){
 const {w,params,navigate,item,form}=p;
 const [cart,setCart]=useState<Record<string,number>>({});
 const [selected,select]=useState<Record<string,string>>({});
 const [customerId,choose]=useState(params.get('customer')||'');
 const [search,setSearch]=useState(''),[pick,setPick]=useState(false);
 const [query,filter]=useState(params.get('product')||''),[category,categorySet]=useState('');
 const [warehouse,locate]=useState<string>(w.warehouses.find((x:RecordData)=>x.active!==false)?.id||'pending');
 const [tier,rate]=useState('pricePaise'),[discount,off]=useState('0');
 const [busy,lock]=useState(false),[error,warn]=useState('');
 const [emptyLine,setEmptyLine]=useState('');
 const [checkout,review]=useState(false),[mobile,show]=useState(false);
 const [reviewData,remember]=useState<Record<string,string>>({});
 const [fees,extra]=useState({tax:0,charges:0});
 const key=useRef(crypto.randomUUID()),customerInput=useRef<HTMLDivElement>(null);
 const writable=w.permissions.write.includes('orders');
 const billing=item.path==='pos/billing',catalogue=item.path==='pos/products';
 const customers:RecordData[]=w.customers.filter((c:RecordData)=>c.active!==false);
 const buyer=customers.find(c=>c.id===customerId);
 const choices=customers.filter(c=>[c.name,c.phone,c.area,c.code].join(' ').toLowerCase().includes(search.trim().toLowerCase())).slice(0,30);
 const products:RecordData[]=w.products.filter((r:RecordData)=>!['ARCHIVED','INACTIVE'].includes(r.status)&&!r.review);
 const families=groups(products);
 const matchesQuery=(v:RecordData)=>(!category||category===v.category)&&[v.name,v.family,v.sku,v.barcode].join(' ').toLowerCase().includes(query.trim().toLowerCase());
 const lines=Object.entries(cart).map(([id,qty])=>({product:products.find(v=>v.id===id)!,qty})).filter(l=>l.product);
 const missing=lines.length!==Object.keys(cart).length||lines.some(l=>!l.product.active);
 const subtotal=lines.reduce((s,l)=>s+priceFor(l.product,tier)*l.qty,0);
 const reduction=Math.round(subtotal*(Number(discount)||0)/100);
 const total=subtotal-reduction+(checkout?fees.tax+fees.charges:0);
 const locations:RecordData[]=w.warehouses.filter((l:RecordData)=>l.active!==false);
 const due=w.invoices.reduce((s:number,i:RecordData)=>s+(i.customerId===customerId?i.balance:0),0);
 const demand=new Map<string,number>();
 for(const {product:v,qty} of lines){
   const id=v.stockId||v.id;
   demand.set(id,(demand.get(id)||0)+qty*(v.conversion||1));
 }
 const enough=lines.every(({product:v})=>stockFor(w,v,warehouse)>=demand.get(v.stockId||v.id)!);
 const draftOnly=!enough||warehouse==='pending';
 useEffect(()=>{filter(params.get('product')||'');categorySet('');review(false);show(false);warn('')},[item.path,params.get('product')]);
 useEffect(()=>{if(pick)customerInput.current?.querySelector('input')?.focus()},[pick]);
 useEffect(()=>{
   const id=params.get('add'),v=products.find(v=>v.id===id);
   if(v?.active&&writable)setCart({[v.id]:Number(params.get('qty'))||1});
 },[params.get('add')]);
 function pickBuyer(id:string){choose(id);setSearch('');setPick(false);warn('');if(id!==customerId){remember({});rate('pricePaise');off('0')}}
 function setQty(id:string,qty:number){
   if(!Number.isSafeInteger(qty)||qty<0||qty>999999)return;
   setCart(old=>{const next={...old};if(!qty)delete next[id];else next[id]=qty;return next});warn('');
 }
 function add(v:RecordData){
   if(!v.active||!writable)return;
   setCart(old=>({...old,[v.id]:Math.min((old[v.id]||0)+1,999999)}));warn('');
 }
 function clear(){remember({});setCart({});off('0');extra({tax:0,charges:0});warn('')}
 function changeStage(next:boolean){review(next);show(false);setPick(false);warn('');window.scrollTo(0,0)}
 function proceed(){
   if(!buyer){show(false);setPick(true);window.scrollTo(0,0);return}
   changeStage(true);
 }
 async function save(e:React.FormEvent<HTMLFormElement>){
   e.preventDefault();
   if(!buyer||!lines.length||busy||missing)return;
   const f=Object.fromEntries(new FormData(e.currentTarget));
   const draft=draftOnly||f.draft==='on';
   const items=lines.map(({product:v,qty})=>({productId:v.id,qty,warehouseId:warehouse,rate:priceFor(v,tier)}));
   lock(true);warn('');
   try{
     const o=await p.command('order',{...f,customerId:buyer.id,items,draft,discount:reduction,...fees},key.current);
     if(o.failed){warn('Order was not saved. Check the highlighted message and try again.');return}
     key.current=crypto.randomUUID();clear();choose('');changeStage(false);
     navigate(draft?'orders':'pos/billing',draft?'view=history&record='+o.id:'order='+o.id);
   }finally{lock(false)}
 }
 function scan(e:React.KeyboardEvent){
   if(e.key!=='Enter'||!query.trim())return;
   const v=products.find(v=>v.barcode===query.trim()||v.sku===query.trim());
   if(!v){warn('No matching SKU or barcode');return}
   select(old=>({...old,[v.family]:v.id}));categorySet('');
   if(v.active){add(v);filter('')}else warn(v.name+' needs configuration or is unavailable.');
 }
 const cartPanel=<section className="pos-cart pos-panel">
   <div className="cart-title"><h2><ShoppingCart/>Shopping Cart ({lines.length})</h2><button type="button" onClick={clear} disabled={!lines.length}><Trash2 size={16}/>Clear</button></div>
   <div className="cart-list">
    {!lines.length&&<div className="pos-empty"><ShoppingCart/>Select a pack and tap its photo to add</div>}
    {lines.map(({product:v,qty})=><div className="cart-item" key={v.id}>
      <Photo product={v}/><div className="cart-info"><b>{v.family}</b><span>{displayUnit(v)}</span><em>{rupees(priceFor(v,tier))}</em></div>
      <div className="cart-qty"><input type="number" aria-label={v.name+' quantity'} min="1" max="999999" value={emptyLine===v.id?'':qty} onBlur={()=>setEmptyLine('')}
       onFocus={e=>e.target.select()} onChange={e=>{if(!e.target.value){setEmptyLine(v.id);return}setEmptyLine('');setQty(v.id,+e.target.value)}}/><span>Qty</span></div>
      <div className="line-amount"><button aria-label={'Remove '+v.name} onClick={()=>setQty(v.id,0)}><X size={18}/></button>{rupees(qty*priceFor(v,tier))}</div>
    </div>)}
   </div>
   <div className="cart-totals">
     <div>Subtotal<b>{rupees(subtotal)}</b></div>
     <div><label>Discount <input aria-label="Discount percent" type="number" min="0" max="100" value={discount} onFocus={e=>e.target.select()} onChange={e=>{if(+e.target.value>=0&&+e.target.value<=100)off(e.target.value)}}/> %</label><em>− {rupees(reduction)}</em></div>
     <div className="pos-total">Grand Total<span aria-live="polite">{rupees(total)}</span></div>
     {lines.length>0&&draftOnly&&<div className="pending-msg">Draft only until stock is confirmed at this location.</div>}
     <button className="pos-primary" onClick={proceed} disabled={!lines.length||!writable||missing}>{!buyer?'Choose customer':'Proceed to Checkout'}<ArrowRight size={18}/></button>
   </div>
 </section>;
 const args={...p,products,families,selected,select,add,cart,warehouse,tier,query,filter,category,categorySet,scan};
 return <div className="pos client-pos">
   <div className="pos-title">
    <h1>{billing?'Billing & Invoices':catalogue?'Product Catalogue':checkout?'Review order':'Create Order'}</h1>
    <div className="cat-actions">
     {billing&&writable&&<button className="pos-primary" onClick={()=>{if(lines.length&&!window.confirm('Clear this cart and start a new bill?'))return;clear();pickBuyer('');navigate('orders')}}><Plus/>New Bill</button>}
     {catalogue&&<><button className="pos-primary" onClick={()=>navigate('orders')}><ShoppingCart size={20}/>Open POS {lines.length?'('+lines.length+')':''}</button>
     {w.permissions.view.includes('settings')&&<button className="pos-outline" onClick={()=>navigate('masters/products')}><Layers size={19}/>Product Masters</button>}</>}
     {!billing&&!catalogue&&!checkout&&<><button onClick={()=>navigate('orders','view=history')}><History size={18}/>Order history</button>{w.permissions.view.includes('deliveries')&&<button onClick={()=>navigate('deliveries')}><Truck size={18}/>Deliveries</button>}</>}
    </div>
    <nav aria-label="Point of sale">{['Orders','Billing','Products'].map(label=><button disabled={busy} key={label} aria-current={item.title===label?'page':undefined} onClick={()=>{changeStage(false);navigate('pos/'+label.toLowerCase())}}>{label}</button>)}</nav>
   </div>
   {error&&<div className="pos-warning" role="alert">{error}</div>}
   {billing?<Billing {...p}/>:catalogue?<Catalogue {...args}/>:checkout&&buyer?
    <form className="review-order pos-panel" onSubmit={save} onChange={e=>{const t=e.target;if(t instanceof HTMLInputElement&&t.name)remember(old=>({...old,[t.name]:t.type==='checkbox'?(t.checked?'1':''):t.value}))}}>
     <div className="review-head"><button type="button" disabled={busy} onClick={()=>changeStage(false)}><ArrowLeft size={18}/>Edit cart</button><b>1. Cart　 /　 2. Review　 /　 3. Billing</b></div>
     <h2>{buyer.name}</h2><p>{buyer.phone}　 Outstanding {rupees(due)}　 {buyer.terms==null?'Credit terms pending':buyer.terms+' days credit'}</p>
     <div className="review-fields">
      <label>Order date<input type="date" name="date" required defaultValue={reviewData.date||w.today}/></label>
      <label>Delivery date<input type="date" name="deliveryDate" required defaultValue={reviewData.deliveryDate||w.today}/></label>
      <label>Delivery address<input name="address" defaultValue={reviewData.address??buyer.address} required={!draftOnly}/></label>
     </div>
     {lines.map(({product:v,qty})=><div className="review-line" key={v.id}><Photo product={v}/><b>{v.family}<small>{displayUnit(v)}</small></b><span>{qty} × {rupees(priceFor(v,tier))}</span><b>{rupees(qty*priceFor(v,tier))}</b></div>)}
     <div className="review-fields">
      <label>Discount<input readOnly value={rupees(reduction)}/></label>
      {(['charges','tax'] as const).map(k=><label key={k}>{k==='tax'?'Tax':'Additional charges'} (₹)<input type="number" min="0" step=".01" defaultValue={fees[k]/100} onChange={e=>extra({...fees,[k]:Math.round(+e.target.value*100)})}/></label>)}
     </div>
     <label>Notes<input name="notes" defaultValue={reviewData.notes}/></label>
     {!draftOnly&&w.user.role==='Owner'&&<label>Credit override reason, if required<input name="overrideReason" defaultValue={reviewData.overrideReason}/></label>}
     <div className="pos-total bill-between">Grand Total<span>{rupees(total)}</span></div>
     {draftOnly?<p>Opening stock is pending or insufficient. A draft creates no invoice or reservation.</p>:<label><input type="checkbox" name="draft" defaultChecked={!!reviewData.draft}/> Save as draft</label>}
     <button className="pos-primary" type="submit" disabled={busy||missing}><ReceiptText size={18}/>{busy?'Saving…':draftOnly?'Save draft':'Save order'}</button>
    </form>:<>
    <div className="sales-options">
      <div className="pos-picker" ref={customerInput} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setPick(false)}} onFocus={()=>setPick(true)} onClick={e=>{if(e.target instanceof HTMLInputElement)setPick(true)}}
       onKeyDown={e=>{if(e.key==='Escape')setPick(false);if(e.key==='Enter'&&choices.length&&e.target instanceof HTMLInputElement)pickBuyer(choices[0].id)}}>
       <PosSearch value={search} change={s=>{setSearch(s);setPick(true)}} placeholder="Search customer, store or phone"/>
       {pick&&<div className="pos-choices">{w.permissions.write.includes('customers')&&<button onClick={()=>{setPick(false);form({type:'customer',onSaved:c=>pickBuyer(c.id)})}}><Plus size={17}/>New customer</button>}
       {choices.map(c=><button key={c.id} onClick={()=>pickBuyer(c.id)}><Store size={18}/><span><b>{c.name}</b>{c.phone}</span></button>)}</div>}
      </div>
      <select aria-label="Stock location" value={warehouse} onChange={e=>locate(e.target.value)}>{!locations.length&&<option value="pending">Stock pending</option>}{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
      <select aria-label="Selling rate" value={tier} onChange={e=>rate(e.target.value)}>{['Selling','Retail','Wholesale','Distributor','Franchise'].map((s,n)=><option key={s} value={n?s.toLowerCase()+'Paise':'pricePaise'}>{s} rate</option>)}</select>
    </div>
    {buyer&&<button className="pos-customer" onClick={()=>setPick(true)}><span className="store-icon"><Store/></span><span className="customer-copy"><b>{buyer.name} · {buyer.code||buyer.phone}</b><span>{buyer.phone}　 {buyer.terms==null?'Credit terms pending':buyer.terms+' days credit'}</span></span><span className="pos-due">Outstanding<em>{rupees(due)}</em></span>Change</button>}
    {tier!=='pricePaise'&&<p>Products without a configured rate use their selling price.</p>}
    <div className={'pos-layout'+(mobile?' mobile-review':'')}>
      <section className="pos-panel pos-catalog">
        <div onKeyDown={scan}><PosSearch placeholder="Search product, SKU or scan barcode" value={query} change={filter}/></div>
        <div className="pos-filters">{['',...new Set(families.map(g=>g[0].category))].map(v=><button key={v} aria-pressed={category===v} onClick={()=>categorySet(v)}>{v||'All Products'}</button>)}</div>
        {!products.some(matchesQuery)&&<p role="status">No matching products. Try another name, SKU or category.</p>}
        <div className="pos-grid">{families.map(group=>{
          const matches=group.filter(matchesQuery);
          if(!matches.length)return null;
          const v=matches.find(x=>x.id===selected[x.family])||matches[0];
          const qty=cart[v.id]||0;
          return <div className={'pos-product'+(qty?' selected':'')} key={v.family}>
            <button className="product-tap" disabled={!v.active||!writable} onClick={()=>add(v)} aria-label={'Add '+v.name}>
              <Photo product={v}/><b>{v.family}</b>
              <span className="product-price"><em>{v.pricePaise?rupees(priceFor(v,tier)):'Pending'}</em>
                {v.active?warehouse==='pending'?'Draft only':Math.floor(stockFor(w,v,warehouse)/v.conversion)+' available':v.status==='SOLDOUT'?'Sold out':'Setup pending'}</span>
              {v.category==='Eggs'&&v.pack>1&&v.pricePaise>0&&<small>{rupees(Math.round(priceFor(v,tier)/v.pack))} per egg</small>}
            </button>
            <PackPicker {...args} group={group} v={v}/>
            {!!qty&&<button className="tray-undo" aria-label={'Remove one '+v.name} onClick={()=>setQty(v.id,qty-1)}><Undo2 size={15}/>{qty}</button>}
          </div>;
        })}</div>
      </section>
      <div className="cart-desktop">{mobile&&<button onClick={()=>show(false)}><ArrowLeft/>Continue shopping</button>}{cartPanel}</div>
    </div>
    {!mobile&&<div className="pos-mobile-bar"><span>{rupees(total)}<span>{lines.length} items</span></span><button onClick={()=>{show(true);window.scrollTo(0,0)}}>View Cart <ArrowRight size={16}/></button></div>}
   </>}
 </div>;
}
