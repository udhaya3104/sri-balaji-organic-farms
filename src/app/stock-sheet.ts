// Bulk stock entry. The Add Stock sheet lists many products at once; a row with
// a quantity becomes one document line. Pure helpers, shared with the tests.
import {roundQty,type Item} from './stock-model.ts';

export const stockUnits=['Piece','Packet','Kg','Gram','Litre','Tray','Box','Bottle','Bundle'];
const suggested:Record<string,string>={Eggs:'Piece','Egg Trays':'Piece',Seafood:'Kg','Spices & Masala Powders':'Packet',Batter:'Packet'};
// A box or bundle in the name is counted as boxes or bundles, not loose pieces.
export function suggestUnit(p:Item){
 if(p.baseUnit)return p.baseUnit;
 const name=String(p.name||'');
 if(/\bbox(es)?\b/i.test(name))return 'Box';
 if(/\bbundles?\b/i.test(name))return 'Bundle';
 if(/\d\s*(kg|g|gm|gms|ml|ltr|l)\b/i.test(name))return 'Packet';
 return suggested[p.category]||'';
}
// Saving a unit makes an active, priced product sellable. Two sellable loose
// variants of one family in the same unit are refused by Product Masters.
export const sellableAfterSetup=(p:Item)=>p.status==='ACTIVE'&&Number(p.pricePaise)>0;
export function unitClash(p:Item,unit:string,products:Item[],planned:{product:Item;unit:string}[]=[]){
 if(!p.family||!sellableAfterSetup(p))return null;
 return products.find(x=>x.id!==p.id&&x.active&&x.family===p.family&&x.pack===1&&x.sellingUnit===unit)||
  planned.find(x=>x.product.id!==p.id&&x.product.family===p.family&&x.unit===unit&&sellableAfterSetup(x.product))?.product||null;
}
// Counted units take whole numbers. The server applies the same rule.
export const wholeUnit=(unit:string)=>/^(pieces?|pcs?|boxes?|packs?|packets?|eggs?|units?|trays?|bottles?|bundles?)$/i.test(unit||'');
export const tracked=(p:Item)=>p?.category==='Eggs'||!!p?.shelfTracking;
export const addDays=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
export const autoBatch=(kind:string,date:string,invoice='')=>kind==='Receipt'?(invoice.trim()||'GRN-'+date.replaceAll('-','')):'OP-'+date.replaceAll('-','');
export const toPaise=(rupees:string)=>{const t=String(rupees??'').trim();return /^\d{1,7}(\.\d{1,2})?$/.test(t)?Math.round(Number(t)*100):null};
export const toRupees=(paise:unknown)=>paise==null||paise===''?'':String(Number(paise)/100);

export type SheetRow={key:string;productId:string;qty:string;cost:string;unit:string;bestBefore:string;packedOn?:string;batch:string;rejected:string;tax:string;discount:string;itemId?:string;ordered?:number;left?:number};
export type SheetHeader={kind:string;date:string;batch:string;packedOn:string};
export type Entry={row:SheetRow;product:Item};

// Defaults come from Product Masters and the entry date; edits override them.
export function sheetRow(p:Item,date:string,edit:Partial<SheetRow>={},key=p.id):SheetRow{
 return {key,productId:p.id,qty:'',cost:toRupees(p.costPaise),unit:suggestUnit(p),bestBefore:p.shelfDays&&date?addDays(date,Number(p.shelfDays)):'',
  batch:'',rejected:'0',tax:p.gst==null?'0':String(p.gst),discount:'0',...edit};
}
export const filled=(entries:Entry[])=>entries.filter(e=>e.row.qty.trim()!=='');

export function sheetLines(kind:string,entries:Entry[],h:SheetHeader){
 return filled(entries).map(({row,product:p})=>{
  const qty=Number(row.qty),rejected=Number(row.rejected||0);
  const dated=tracked(p)||!!row.bestBefore;
  return {productId:p.id,unit:row.unit,qty,cost:toPaise(row.cost),batch:(row.batch||h.batch).trim(),
   ...(dated?{packedOn:row.packedOn||h.packedOn||h.date,bestBefore:row.bestBefore}:{}),
   ...(kind==='Receipt'?{received:roundQty(qty+rejected),rejected,tax:Number(row.tax||0),discount:Number(row.discount||0),...(row.itemId?{itemId:row.itemId}:{})}:{})};
 });
}

const decimal=/^\d{1,9}(\.\d{1,3})?$/;
const percent=(v:string)=>/^\d{1,3}(\.\d{1,2})?$/.test(String(v??'').trim())&&Number(v)<=100;
export function sheetIssues(kind:string,entries:Entry[],h:SheetHeader,canSetup:boolean){
 const issues:{key:string;name:string;message:string}[]=[];
 const seen=new Set<string>();
 for(const {row,product:p} of filled(entries)){
  const say=(message:string)=>issues.push({key:row.key,name:p.name,message});
  const text=row.qty.trim(),qty=Number(text),rejected=Number(row.rejected||0),unit=row.unit;
  if(!decimal.test(text))say('Enter the quantity as a number, up to 3 decimals');
  else if(kind==='Receipt'?qty+rejected<=0:qty<=0)say('Enter a quantity above zero');
  else if(wholeUnit(unit)&&!Number.isInteger(qty))say('Use whole numbers for '+unit);
  if(!unit)say('Choose a unit');
  else if(!p.baseUnit&&!canSetup)say('The owner must set the unit in Product Masters');
  if(toPaise(row.cost)==null)say('Enter the cost per '+(unit||'unit')+' in rupees');
  if(tracked(p)||row.bestBefore){
   if(!row.bestBefore)say('Enter the best-before date');
   else if(row.bestBefore<h.date)say('Best before is earlier than the entry date');
  }
  if(kind==='Receipt'){
   if(!decimal.test(String(row.rejected||'0'))||wholeUnit(unit)&&!Number.isInteger(rejected))say('Check the rejected quantity');
   if(!percent(row.tax)||!percent(row.discount))say('Tax and discount must be 0–100%');
   if(row.itemId&&row.left!=null&&roundQty(qty+rejected)>row.left)say('More than the '+row.left+' left on the purchase order');
  }
  const batch=(row.batch||h.batch).trim();
  if(!batch)say('Enter a batch number');
  const key=p.id+'|'+batch.toLowerCase();
  if(seen.has(key))say('Each batch of a product needs its own batch number');
  seen.add(key);
 }
 return issues;
}
