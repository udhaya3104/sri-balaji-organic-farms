// The printed bill: a slip for 80 mm or 58 mm thermal receipt printers.
// Black only (thermal printers cannot print grey or colour), a stamp-style logo, and every line
// sized to stay readable on narrow paper. The POS prints it from a hidden frame (embed=1);
// opened on its own it shows a preview with a Print button.
import {readFileSync} from 'node:fs';
import type {Row,Store} from './db.ts';
import type {Business} from './service.ts';

const logo='data:image/png;base64,'+readFileSync(new URL('../public/receipt-logo.png',import.meta.url)).toString('base64');
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const num=(p:number)=>(p/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const rs=(p:number)=>(p<0?'−':'')+'₹'+num(Math.abs(p));
const ist=(at:string|undefined,time=true)=>{
 if(!at)return '';
 const d=at.length===10?new Date(at+'T12:00:00+05:30'):new Date(at);
 return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',...(time&&at.length>10?{hour:'numeric',minute:'2-digit',hour12:true}:{})}).format(d).replace(' at ',', ');
};
const unitOf=(it:Row)=>{const u=String(it.sellingUnit||'').toLowerCase();return u==='piece'||u==='pieces'||!u?'pc':u};

export type Paper=80|58;
export function receiptPage(b:Business,store:Store,i:Row,{paper=80,embed=false}:{paper?:Paper;embed?:boolean}={}){
 const s=store.get('settings','business');
 const order=b.all('orders').find(o=>o.id===i.orderId);
 const customer=b.all('customers').find(c=>c.id===i.customerId);
 // The seller's FSSAI licence. Head Office's products carry its packing licence, which a franchise's copies keep for
 // their labels, so a franchise's bill shows only the licence the franchise entered in its business details.
 const fssai=s.fssai||(s.franchiseId?'':b.all('products').find(p=>p.fssai)?.fssai)||'';
 const by=order?.actorId?b.all('users').find(u=>u.id===order.actorId)?.name:'';
 const items:Row[]=i.items||[];
 const eggs=items.reduce((n,it)=>n+(/egg/i.test(String(it.productName))?it.qty*(it.pack||1):0),0);

 // Payments on this bill, newest last; reversed payments do not count.
 const paidLines=b.all('allocations').filter(a=>a.invoiceId===i.id).map(a=>({a,p:b.get('payments',a.paymentId)})).filter(x=>!x.p.reversed)
  .sort((x,y)=>String(x.p.createdAt).localeCompare(String(y.p.createdAt)));
 const paid=paidLines.reduce((n,x)=>n+x.a.amount,0),credit=i.credit||0,balance=i.amount-credit-paid;
 const oldDues=Math.max(0,(order?.paidNow||0)-Math.min(order?.paidNow||0,i.amount));
 const owesAll=customer?b.exposure(customer.id):0;
 const d=order?.delivery;
 const cancelled=order?.status==='Cancelled';

 const row=(label:string,value:string,cls='')=>`<div class="row${cls?' '+cls:''}"><span>${label}</span><span>${value}</span></div>`;
 const deliveryLine=!d?(i.customerAddress?`<p>${esc(i.customerAddress)}</p>`:'')
  :d.status==='Handed over'?'<p class="tag">Taken at the counter</p>'
  :`<p><b>Deliver to</b> ${esc(d.address||i.customerAddress)}</p>`+
   (d.status==='Delivered'?`<p class="tag">Delivered ${esc(ist(d.deliveredAt))}</p>`
   :d.status==='Dispatched'?`<p>Dispatched ${esc(ist(d.dispatchedAt))}${d.vehicle?` · ${esc(d.vehicle)}`:''}${d.driver?` · ${esc(d.driver)}`:''}</p>`
   :d.date?`<p>Delivery on ${esc(ist(d.date,false))}</p>`:'');

 const stamp=cancelled?'<div class="stamp">CANCELLED</div>'
  :balance<=0?'<div class="stamp solid">PAID</div>'
  :`<div class="stamp"><span>${paid?'BALANCE DUE':'ON CREDIT'}</span><b>${rs(balance)}</b></div>${i.due&&i.due>i.date?`<p class="center">Please pay by ${esc(ist(i.due,false))}</p>`:''}`;

 const payLines=[credit?row('Return credit','−'+num(credit)):'',
  paidLines.map(({a,p})=>row(`Paid · ${esc(p.method||'Cash')}${p.reference?` <small>${esc(p.reference)}</small>`:''}${p.date&&p.date!==i.date?` <small>${esc(ist(p.date,false))}</small>`:''}`,num(a.amount))).join(''),
  oldDues?row('Old dues paid now',num(oldDues)):''].join('');
 const slip=`<main class="slip">
 <header class="brand">
  <img class="logo" src="${logo}" alt="">
  <h1>${esc(s.name||i.businessName)}</h1>
  ${s.address?`<p>${esc(s.address)}</p>`:''}
  ${s.phone?`<p>Ph ${esc(s.phone)}</p>`:''}
  ${fssai?`<p>FSSAI Lic. No. ${esc(fssai)}</p>`:''}
 </header>
 <div class="band">${cancelled?'CANCELLED BILL':'BILL'}</div>
 <div class="meta">
  ${row('Bill no',`<b>${esc(i.number)}</b>`)}
  ${row('Date',esc(ist(i.createdAt||i.date)))}
  ${order?row('Order',esc(order.number)):''}
 </div>
 <section class="cust">
  <p class="who">${esc(i.customerName)}</p>
  ${customer&&(customer.code||customer.phone)?`<p>${esc([customer.code,customer.phone].filter(Boolean).join(' · '))}</p>`:''}
  ${deliveryLine}
 </section>
 <div class="head"><span>Item</span><span>Amount</span></div>
 <section class="items">${items.map(it=>`
  <div class="it"><p class="nm">${esc(it.productName)}</p><div class="row"><span>${it.qty} ${esc(unitOf(it))} × ${num(it.rate)}</span><b>${num(it.qty*it.rate)}</b></div></div>`).join('')}
 </section>
 <p class="count">${items.length} item${items.length===1?'':'s'}${eggs?` · ${eggs} egg${eggs===1?'':'s'}`:''}</p>
 <section class="sums">
  ${row('Subtotal',num(i.subtotal??i.amount))}
  ${i.discount?row('Discount','−'+num(i.discount)):''}
  ${i.charges?row('Delivery &amp; charges',num(i.charges)):''}
  ${i.tax?row('Tax',num(i.tax)):''}
 </section>
 <div class="total"><span>TOTAL</span><span>${rs(i.amount)}</span></div>
 ${payLines?`<section class="pay">${payLines}</section>`:''}
 ${stamp}
 ${owesAll>0&&owesAll!==balance?row(`<b>Total dues, all bills</b>`,`<b>${rs(owesAll)}</b>`,'owes'):''}
 <footer>
  <p class="thanks">Thank you! Visit again</p>
  ${s.phone?`<p>Orders &amp; home delivery: ${esc(s.phone)}</p>`:''}
  ${by?`<p class="small">Billed by ${esc(by)}</p>`:''}
 </footer>
</main>`;

 const width=paper===58?{paper:'58mm',print:'48mm',side:'5mm',font:'10.5px'}:{paper:'80mm',print:'72mm',side:'4mm',font:'12px'};
 const css=`*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{background:#e8e4dc;color:#000;font:500 ${width.font}/1.38 "Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;padding:72px 12px 40px}
.bar{position:fixed;inset:0 0 auto;display:flex;align-items:center;gap:10px;padding:12px 18px;background:#17321f;color:#fff;font:500 14px system-ui,sans-serif;z-index:1}
.bar b{margin-right:auto;font-weight:700}.bar small{opacity:.75}
.bar a,.bar button{color:#fff;border:1px solid rgba(255,255,255,.35);border-radius:8px;padding:8px 13px;text-decoration:none;background:none;font:inherit;cursor:pointer}
.bar a[aria-current]{background:#fff;color:#17321f;border-color:#fff;font-weight:700}
.bar #print-invoice{background:#f0b44c;border-color:#f0b44c;color:#1d1406;font-weight:800}
.slip{width:${width.paper};margin:0 auto;background:#fff;padding:6mm ${width.side} 8mm;box-shadow:0 10px 30px rgba(40,30,15,.18)}
.slip p{overflow-wrap:anywhere}
.brand{text-align:center}
.logo{display:block;width:15mm;height:auto;margin:0 auto 2mm}
h1{font-size:1.42em;font-weight:900;letter-spacing:.04em;line-height:1.15;margin-bottom:1.2mm;text-transform:uppercase}
.brand p{font-size:.9em}
.band{margin:3mm 0 2.5mm;padding:1.2mm 0;background:#000;color:#fff;text-align:center;font-weight:900;letter-spacing:.35em;font-size:1.05em}
.row{display:flex;justify-content:space-between;gap:3mm;align-items:baseline}
.row>span:last-child,.row>b{white-space:nowrap;text-align:right}
.row small{font-size:.82em;font-weight:500}
.meta,.cust,.sums,.pay{padding:1.6mm 0;border-bottom:1px dashed #000}
.cust .who{font-weight:800;font-size:1.12em}
.cust b{font-weight:800}
.tag{font-weight:700}
.head{display:flex;justify-content:space-between;padding:1.4mm 0;border-bottom:1.5px solid #000;font-weight:800;text-transform:uppercase;letter-spacing:.06em;font-size:.88em}
.it{padding:1.4mm 0}.it+.it{border-top:1px dotted #000}
.nm{font-weight:700}
.it .row span{font-size:.95em}
.count{padding:1.2mm 0;border-top:1.5px solid #000;border-bottom:1px dashed #000;font-size:.9em;font-weight:700;text-align:center}
.total{display:flex;justify-content:space-between;align-items:baseline;padding:2mm 0;border-bottom:3px double #000;font-weight:900;font-size:1.55em}
.stamp{display:flex;justify-content:space-between;align-items:center;gap:3mm;margin:3mm 0 2mm;padding:1.8mm 2.5mm;border:2px solid #000;border-radius:2mm;font-weight:900;letter-spacing:.06em}
.stamp b{font-size:1.25em;letter-spacing:0}
.stamp.solid{justify-content:center;background:#000;color:#fff;font-size:1.3em;letter-spacing:.4em}
.stamp:not(.solid):not(:has(b)){justify-content:center}
.center{text-align:center;font-size:.9em}
.owes{padding:1.6mm 0;border-top:1px dashed #000}
footer{margin-top:3mm;padding-top:2.5mm;border-top:1px dashed #000;text-align:center;font-size:.9em}
.thanks{font-weight:900;font-size:1.18em;letter-spacing:.03em;margin-bottom:.8mm}
.small{margin-top:1.5mm;font-size:.85em}
@page{margin:0}
@media print{body{background:#fff;padding:0}.bar{display:none}.slip{width:${width.print};max-width:100%;padding:2mm 0 8mm;box-shadow:none}}
@media screen and (max-width:420px){body{padding-top:120px}.bar{flex-wrap:wrap}}`;

 const title=`${i.number} · ${i.customerName}`;
 const bar=embed?'':`<nav class="bar"><b>${esc(i.number)} <small>${esc(i.customerName)}</small></b>
 <a href="?paper=80"${paper===80?' aria-current="true"':''}>80 mm</a><a href="?paper=58"${paper===58?' aria-current="true"':''}>58 mm</a>
 <button id="print-invoice" type="button">Print</button></nav>`;
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${css}</style>${embed?'':'<script src="/print.js" defer></script>'}</head><body>${bar}${slip}</body></html>`;
}
