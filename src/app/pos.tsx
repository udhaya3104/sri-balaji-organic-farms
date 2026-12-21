import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeftRight,ArrowRight,ChevronRight,Crown,Egg,History,LayoutGrid,Package,Plus,ReceiptText,
  ShoppingCart,Store,Trash2,Truck,Undo2,X} from 'lucide-react';
import type {Props} from './pages';
import {Drawer} from './ui';
import {rupees,count,type RecordData} from './types';
import {customerCode,orderItems,sellingUnits,type Line} from './pos-model';
import {PosSearch} from './pos-search';
import {Billing} from './billing';

const tabs=[['Orders',ShoppingCart],['Billing',ReceiptText],['Products',Package]] as const;

// Viewports into the supplied product photography, shared by cards and thumbnails.
const photos={white:'269 492 181 105',brown:'475 493 171 104',country:'675 493 171 104',
  jumbo:'1282 448 122 58',quail:'270 736 177 89'};
function Photo({name}:{name:string}){
  const key=Object.keys(photos).find(k=>name.toLowerCase().includes(k));
  return <span className="pos-photo" aria-hidden>{key?
    <svg viewBox={photos[key]} preserveAspectRatio="xMidYMid slice"><image width="1586" height="992" href="/pos-artwork.png"/></svg>
    :<Egg size={42}/>}</span>;
}

export function PointOfSale(p:Props){
  const {w,item,navigate,params,form}=p;
  const billing=item.path==='pos/billing';
  const [customerId,choose]=useState('');
  const [quantities,setQuantities]=useState<Record<string,number>>({});
  const [percent,setPercent]=useState('0');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('All Products');
  const [cartOpen,openCart]=useState(false);
  const [choosing,setChoosing]=useState(false);
  const [search,setSearch]=useState('');
  const [warning,warn]=useState('');
  const [quantityError,setQuantityError]=useState(false);
  const [editing,edit]=useState('');
  const picker=useRef<HTMLDivElement>(null);
  const writable=w.permissions.write.includes('orders');
  const products=sellingUnits(w.stock,w.settings.traySize);
  const customers:RecordData[]=w.customers.filter((c:RecordData)=>c.active!==false);
  const customer=customers.find(c=>c.id===customerId);
  const outstanding=w.invoices.reduce((sum:number,i:RecordData)=>sum+(i.customerId===customerId?i.balance:0),0);
  const matching=customers.filter(c=>[c.name,c.area,c.person,c.phone,customerCode(c)].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const lines:Line[]=products.filter(p=>quantities[p.id]).map(p=>({...p,trays:quantities[p.id]}));
  const subtotal=lines.reduce((sum,l)=>sum+l.trays*l.price,0);
  const discount=Math.round(subtotal*Math.round(Number(percent)*100)/10000);
  const total=subtotal-discount;
  const invalid=lines.some(l=>l.trays>l.available)||lines.length!==Object.keys(quantities).length;
  const productQuery=params.get('product');
  useEffect(()=>{
    setQuery(productQuery||'');setCategory('All Products');openCart(false);setChoosing(false);
  },[productQuery,item.path]);
  useEffect(()=>{
    if(!choosing)return;
    const outside=(e:PointerEvent)=>{if(!picker.current?.contains(e.target as Node))setChoosing(false)};
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[choosing]);

  function pick(id:string){
    choose(id);setSearch('');setChoosing(false);warn('');setQuantityError(false);
    if(customerId&&id!==customerId)setPercent('0');
  }
  function changeCustomer(){
    openCart(false);setChoosing(true);
    requestAnimationFrame(()=>{picker.current?.querySelector('input')?.focus();picker.current?.scrollIntoView({block:'nearest'})});
  }
  function clear(){setQuantities({});setPercent('0');edit('');warn('');setQuantityError(false)}
  function adjust(id:string,amount:number,relative=false){
    warn('');edit('');setQuantityError(false);
    setQuantities(old=>{
      const next={...old},qty=amount+(relative?(old[id]||0):0);
      if(qty>0)next[id]=qty;
      else delete next[id];
      return next;
    });
  }
  function checkout(){
    if(!customer){changeCustomer();return}
    if(!lines.length||invalid)return;
    openCart(false);
    form({type:'order',customerId,orderItems:orderItems(lines),discount,onSaved:o=>{
      clear();choose('');
      if(o.status==='Draft')navigate('orders','view=history&record='+o.id);
      else navigate('pos/billing','order='+o.id);
    }});
  }
  const categories=['All Products','Eggs'];
  const varieties=[...new Set(products.map(p=>p.variety).filter(Boolean))];
  const shown=products.filter(p=>(category==='All Products'||(category==='Eggs'?/egg/i.test(p.name):p.variety===category))
    &&(p.name+' '+p.variety).toLowerCase().includes(query.trim().toLowerCase()));
  function newBill(){
    if(lines.length&&!window.confirm('Clear the current cart and start a new bill?'))return;
    clear();choose('');setSearch('');navigate('pos/orders');
  }
  const cart=<section className="pos-cart pos-panel">
    <div className="cart-title"><h2><ShoppingCart/>Shopping Cart ({lines.length})</h2>
      <button onClick={clear} disabled={!lines.length}><Trash2 size={16}/>Clear</button></div>
    <div className="cart-list">
      {!lines.length&&<div className="pos-empty"><ShoppingCart size={36}/>Tap a product to add a tray</div>}
      {lines.map(l=><div className="cart-item" key={l.id}>
        <Photo name={l.name}/><div className="cart-info"><b>{l.name}</b><span>Tray ({l.size} Eggs)</span><em>{rupees(l.price)}</em></div>
        <div className="cart-qty"><input aria-label={l.name+' trays'} inputMode="numeric" value={editing===l.id?'':l.trays} onBlur={()=>edit('')}
          onFocus={e=>{e.target.select();setQuantityError(false);warn('')}} onClick={e=>e.currentTarget.select()}
          onChange={e=>{
            const value=e.target.value;
            if(value===''){edit(l.id);return}
            if(!/^\d+$/.test(value)||+value>l.available){edit('');setQuantityError(true);warn('Available for '+l.name+' • '+count(l.available)+' trays');return}
            adjust(l.id,+value);
          }}/><span>trays</span></div>
        <div className="line-amount"><button aria-label={'Remove '+l.name} onClick={()=>adjust(l.id,0)}><X size={18}/></button>{rupees(l.price*l.trays)}</div>
      </div>)}
    </div>
    <div className="cart-totals">
      {(warning||invalid)&&<div className="pos-warning" role="alert">{invalid?'Stock changed. Reduce the quantity or clear the cart.':warning}</div>}
      <div>Subtotal<b>{rupees(subtotal)}</b></div>
      <div><label>Discount <input type="number" aria-label="Discount percent" min="0" max="100" step="0.01" value={percent}
        onFocus={e=>e.target.select()} onChange={e=>{if(+e.target.value>=0&&+e.target.value<=100)setPercent(e.target.value)}}/> %</label><em>− {rupees(discount)}</em></div>
      <div className="pos-total">Grand Total<span aria-live="polite">{rupees(total)}</span></div>
      <button className="pos-primary" onClick={checkout} disabled={!writable||!lines.length||invalid||quantityError}>
        <ShoppingCart size={22}/>{!writable?'View only':!customer&&lines.length?'Choose customer':'Proceed to Checkout'}<ArrowRight size={21}/></button>
    </div>
  </section>;

  return <div className="pos">
    <div className="pos-title">
      <h1>{billing?'Billing & Invoices':item.path==='pos/products'?'Products':'Create Order'}</h1>
      {billing&&writable&&<button className="pos-primary" onClick={newBill}><Plus/>New Bill</button>}
      <nav aria-label="Point of sale">{tabs.map(([label,Icon])=>{
        const path='pos/'+label.toLowerCase();
        return <button key={path} aria-current={item.path===path?'page':undefined} onClick={()=>navigate(path)}><Icon size={22}/>{label}</button>;
      })}</nav>
    </div>
    {billing?<Billing {...p}/>:<>
      <div ref={picker} className={'pos-picker'+(choosing?' choosing':'')+(customer?' chosen':'')}
        onFocus={e=>{if(e.target.tagName==='INPUT')setChoosing(true)}}
        onKeyDown={e=>{if(e.key==='Escape')setChoosing(false);if(e.key==='Enter'&&e.target instanceof HTMLInputElement&&matching.length)pick(matching[0].id)}}>
        <div onClick={()=>setChoosing(true)}><PosSearch placeholder="Search name, store or mobile number" value={search} change={s=>{setSearch(s);setChoosing(true)}}/></div>
        {choosing&&<div className="pos-choices">
          {matching.map(c=><button key={c.id} onClick={()=>pick(c.id)}><Store size={19}/><span><b>{c.name}</b>{c.area} · {c.phone}</span><ChevronRight size={17}/></button>)}
          {!matching.length&&<div className="pos-blank">No matching customer</div>}
          {w.permissions.write.includes('customers')&&<button onClick={()=>{setChoosing(false);form({type:'customer',onSaved:c=>pick(c.id)})}}><Plus size={18}/>New customer</button>}
        </div>}
      </div>
      {customer&&<button className="pos-customer" onClick={changeCustomer}>
        <span className="store-icon"><Store size={30}/></span>
        <span className="customer-copy"><b>{customer.name} · {customerCode(customer)} <span>· {customer.category}</span></b>
        <span><Crown size={18}/> {customer.terms} days credit · {rupees(customer.creditLimit)} limit</span></span>
        <span className="pos-due">Outstanding<em>{rupees(outstanding)}</em></span>
        <span className="pos-outline"><ArrowLeftRight size={17}/>Change</span><ChevronRight size={19}/>
      </button>}
      <div className="pos-layout">
        <section className="pos-panel pos-catalog">
          <PosSearch placeholder="Search product (e.g., eggs, brown...)" value={query} change={setQuery}/>
          <div className="pos-filters">{categories.map((cat,i)=>
            <button key={cat} aria-pressed={category===cat} onClick={()=>setCategory(cat)}>
              {i===0?<LayoutGrid size={19}/>:i===1?<Egg size={19}/>:null}{cat}</button>)}
            {!!varieties.length&&<select aria-label="Filter by variety" className={varieties.includes(category)?'active':''}
              value={varieties.includes(category)?category:''} onChange={e=>setCategory(e.target.value||'All Products')}>
                <option value="">All varieties</option>{varieties.map(v=><option key={v}>{v}</option>)}
            </select>}</div>
          <div className="pos-grid">{shown.map(prod=>{
            const n=quantities[prod.id]||0;
            return <div key={prod.id} className={'pos-product'+(n?' selected':'')}>
              <button className="product-tap" disabled={!writable||!prod.available} aria-label={'Add one tray of '+prod.name}
                onClick={()=>n>=prod.available?warn('All available '+prod.name+' trays are in your cart.'):adjust(prod.id,1,true)}>
                <Photo name={prod.name}/><b>{prod.name}</b><span>Tray ({prod.size} Eggs)</span>
                <span className="product-price"><em>{rupees(prod.price)}</em><span data-stock={prod.available?'Stock: '+count(prod.available):'Out of stock'}>{prod.available?'Stock: '+count(prod.available)+' Trays':'Out of stock'}</span></span>
              </button>
              {!!n&&<button className="tray-undo" aria-label={'Remove one tray of '+prod.name} title="Remove one tray" onClick={()=>adjust(prod.id,-1,true)}><Undo2 size={16}/>{n}</button>}
            </div>;
          })}</div>
          {!shown.length&&<div className="pos-empty">No products match this search.</div>}
        </section>
        <div className="cart-desktop">{!cartOpen&&cart}</div>
      </div>
      <div className="pos-links"><button onClick={()=>navigate('orders','view=history')}><History size={18}/>Order history</button>
        {w.permissions.view.includes('deliveries')&&<button onClick={()=>navigate('deliveries')}><Truck size={18}/>Deliveries</button>}</div>
      <div className="pos-mobile-bar"><span aria-live="polite">{rupees(total)}<span>{lines.length} {lines.length===1?'item':'items'}</span></span>
        <button onClick={()=>openCart(true)}><ShoppingCart size={20}/>View Cart <ArrowRight size={18}/></button></div>
      {cartOpen&&<Drawer title={customer?.name||'Current order'} onClose={()=>openCart(false)}>{cart}</Drawer>}
    </>}
  </div>;
}

