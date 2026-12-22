// Shared by the transaction service and the inventory views. Quantities are
// measured in the product's base unit to three places. Money is integer paise.
export type Item={ [key:string]:any };
export const defaults={
 divisions:['Unallocated','Retail','Wholesale','Distributor','Franchise'],
 wastage:['Breakage','Expired products','Spoilage','Transportation damage','Packaging damage','Quality rejection','Storage damage','Other'],
 adjustment:['Physical stock count','Counting error','Incorrect receipt','Incorrect dispatch','Other'],
 fields:[] as string[]
};
export const roundQty=(v:number)=>Math.round(v*1000)/1000;
export const total=(rows:Item[],key:string)=>roundQty(rows.reduce((sum,r)=>sum+(Number(r[key])||0),0));
export const value=(q:number,c:number)=>Math.sign(q)*Math.round((Math.abs(q)*1000*c)/1000);
export const baseItems=(rows:Item[])=>rows.filter(r=>!r.stockId||r.stockId===r.id);
export const match=(row:Item,q:string)=>[row.name,row.sku,row.barcode,row.productName,row.ref,row.batch,row.id,row.number].join(' ').toLowerCase().includes(q.trim().toLowerCase());
export function projectLots(moves:Item[],docs:Item[],asOf:string){
 const map=new Map<string,Item>();
 for(const m of moves){
  if(!m.qty||m.date>asOf)continue;
  const key=m.lot||JSON.stringify([m.productId,m.warehouseId,m.batch||'',m.costPaise,m.bestBefore]);
  let l=map.get(key);
  if(!l){
   l={...m,lot:key,qty:0,held:0,available:0,expired:!!m.bestBefore&&m.bestBefore<asOf,division:m.division||'Unallocated'};
   map.set(key,l);
  }
  l.qty=roundQty(l.qty+m.qty);
 }
 for(const d of docs){
  if(d.kind!=='Transfer'||!d.approvedOn||d.approvedOn>asOf||d.dispatchedOn&&d.dispatchedOn<=asOf||d.cancelledOn&&d.cancelledOn<=asOf)continue;
  for(const line of d.lines){
   const lot=map.get(line.lot);
   if(lot)lot.held=roundQty(lot.held+line.qty);
  }
 }
 const lots=[...map.values()];
 for(const l of lots)l.available=l.expired?0:roundQty(l.qty-l.held);
 return lots.sort((a,b)=>(a.bestBefore||'9999').localeCompare(b.bestBefore||'9999')||a.date.localeCompare(b.date));
}
export function units(rows:Item[],key='qty'){
 const counts=new Map<string,number>();
 for(const row of rows){
  if(row[key]==null)continue;
  const unit=row.unit||'unassigned';
  counts.set(unit,roundQty((counts.get(unit)||0)+Number(row[key])));
 }
 // Zero balances in other units are noise: "1,450 Piece", not "0 Kg · 1,450 Piece".
 const shown=[...counts].filter(([,n])=>n!==0);
 if(!shown.length)return counts.size?'0'+(counts.size===1?' '+[...counts.keys()][0]:''):'—';
 return shown.map(([unit,n])=>n.toLocaleString('en-IN')+' '+unit).join(' · ');
}
// The largest balance, with the other units as a caption, for narrow cards.
export function leadUnits(rows:Item[],key='qty'){
 const parts=units(rows,key).split(' · ');
 const order=parts.map(t=>[t,Number(t.split(' ')[0].replaceAll(',',''))] as const).sort((a,b)=>b[1]-a[1]).map(x=>x[0]);
 return {lead:order[0],rest:order.slice(1).join(' · ')};
}
export function receiptTotals(lines:Item[],charges=0){
 const rows=lines.map(l=>{
  const base=value(l.qty,l.cost);
  const discount=Math.round(base*(l.discount||0)/100);
  const tax=Math.round((base-discount)*(l.tax||0)/100);
  return {base,discount,tax,amount:base-discount+tax};
 });
 return {rows,base:total(rows,'base'),discount:total(rows,'discount'),tax:total(rows,'tax'),amount:total(rows,'amount')+charges};
}
export function overview(w:Item,f:Item){
 const date=f.asOf||w.today;
 const moves=w.movements.filter(m=>m.date<=date);
 const lots=projectLots(moves,w.stock_docs,date);
 const result:Item[]=[];
 const byLot=(l:Item)=>(!f.batch||l.batch?.toLowerCase().includes(f.batch.toLowerCase()))&&(!f.supplier||f.supplier===l.supplierId)&&(!f.division||f.division===(l.division||'Unallocated'));
 const locations=w.warehouses.filter(h=>h.active!==false);
 for(const p of baseItems(w.products)){
  if(!match(p,f.q||'')||f.category&&p.category!==f.category||f.sub&&f.sub!==p.subcategory)continue;
  const ledger=moves.filter(m=>m.productId===p.id);
  const sources=locations.filter(h=>ledger.some(m=>m.warehouseId===h.id)||h.id===f.location);
  if(!sources.length&&!f.location&&!f.owner&&!f.kind)sources.push({name:'—',id:''});
  if((f.owner||f.kind)&&!sources.length)sources.push(...locations);
  for(const h of sources){
   if(f.location&&h.id!==f.location||f.owner&&f.owner!==(h.ownership||'Company')||f.kind&&h.kind!==f.kind||p.branchId&&h.id&&p.branchId!==h.id)continue;
   const all=ledger.filter(m=>m.warehouseId===h.id);
   const entries=all.filter(byLot);
   if((f.division||f.batch||f.supplier)&&!entries.length)continue;
   const pool=lots.filter(l=>l.productId===p.id&&l.warehouseId===h.id);
   const relevant=pool.filter(byLot);
   const posted=relevant.length>0;
   const onHand=total(relevant,'qty');
   const expired=total(relevant.filter(l=>l.expired),'qty');
   const soon=total(relevant.filter(l=>!l.expired&&l.bestBefore&&Date.parse(l.bestBefore)-Date.parse(date)<=30*86400000),'qty');
   const stock=w.stock.find(x=>x.id===p.id)?.locations.find(x=>x.id===h.id);
   let held=Math.max(0,roundQty(date===w.today?(stock?.reserved||0)-total(pool,'held'):total(all,'reserveDelta')));
   let reserved=total(relevant,'held');
   for(const l of pool){
    const used=Math.min(held,l.available);
    held=roundQty(held-used);
    if(relevant.includes(l))reserved=roundQty(reserved+used);
   }
   const available=roundQty(onHand-reserved-expired);
   const cost=w.canCost&&posted&&relevant.every(l=>l.costPaise!=null)?relevant.reduce((s,l)=>s+value(l.qty,l.costPaise),0):null;
   const retail=p.pricePaise!=null&&posted?value(onHand,p.pricePaise/(p.conversion||1)):null;
   const status=!p.configured||p.review?'Needs setup':!posted?'Pending verification':available<=0?'Out of stock':p.reorder!=null&&available<=p.reorder?'Low stock':'Available';
   const expiry=expired?'Expired':soon?'Near expiry':relevant.some(l=>l.bestBefore&&l.qty)?'In date':'—';
   if(f.expiry&&expiry!==f.expiry||f.status&&status!==f.status)continue;
   const sum=(pattern:RegExp)=>posted?total(entries.filter(m=>pattern.test(m.type)),'qty'):null;
   result.push({...p,id:p.id+'@'+h.id,productId:p.id,location:h.name,warehouseId:h.id,kind:h.kind,unit:p.baseUnit,
     opening:sum(/Opening/),received:sum(/receipt/i),out:posted?-total(entries.filter(m=>m.qty<0),'qty'):null,
     sold:posted?-total(entries.filter(m=>/Dispatch|POS sale/i.test(m.type)),'qty'):null,
     adjusted:sum(/Adjustment/i),damage:posted?-total(entries.filter(m=>/^(Damage|Wastage)$/.test(m.type)),'qty'):null,
     onHand:posted?onHand:null,reserved:posted?reserved:null,available:posted?available:null,cost,
     unitCost:cost!=null&&onHand?Math.round(cost/onHand):null,retail,expiry,status,soon,expired,entries,lots:relevant});
  }
 }
 return result.sort((a,b)=>Number(b.staged!=null)-Number(a.staged!=null)||Number(b.configured)-Number(a.configured));
}
