import type {RecordData} from './types';

export function sellingUnits(stock:RecordData[], size:number){
  return stock.filter(p=>p.active!==false).map(p=>{
    const locations:RecordData[]=p.locations.filter((l:RecordData)=>l.available>0)
      .sort((a:RecordData,b:RecordData)=>b.available-a.available);
    const eggs=locations.reduce((sum,l)=>sum+l.available,0);
    return {id:p.id,name:String(p.name),variety:String(p.variety||''),size,locations,
      available:Math.floor(eggs/size),rate:p.pricePaise as number,price:p.pricePaise*size};
  });
}
export type Product=ReturnType<typeof sellingUnits>[number];
export type Line=Product & {trays:number};

// Allocate the largest location first. The order service validates each
// reservation again inside the confirmation transaction.
export function orderItems(lines:Line[]){
  return lines.flatMap(line=>{
    let remaining=line.trays*line.size;
    const items:RecordData[]=[];
    for(const l of line.locations){
      if(!remaining)break;
      const qty=Math.min(remaining,l.available);
      items.push({id:line.id+':'+l.id,productId:line.id,warehouseId:l.id,qty,rate:line.rate});
      remaining-=qty;
    }
    if(remaining)throw Error('Insufficient stock for '+line.name);
    return items;
  });
}

export function invoiceLines(items:RecordData[]){
  // Warehouse splits are one sale. Print loose eggs at their original unit rate.
  if(items.some(i=>i.sellingUnit))return items.map(i=>({id:i.productId,qty:i.qty,unit:i.sellingUnit||'units',rate:i.rate,amount:i.qty*i.rate}));
  const grouped=new Map<string,{productId:string;qty:number;rate:number;size:number}>();
  for(const i of items){
    const key=[i.productId,i.rate,i.traySize].join(':');
    const line=grouped.get(key)??{productId:i.productId,qty:0,rate:i.rate,size:i.traySize||1};
    line.qty+=i.qty;
    grouped.set(key,line);
  }
  return [...grouped.values()].map(i=>{
    const size=i.qty%i.size===0?i.size:1;
    return {id:i.productId,qty:i.qty/size,unit:size===1?'eggs':'trays',rate:i.rate*size,amount:i.qty*i.rate};
  });
}

// Cart rates are typed in rupees, either per egg or per pack. The order stores
// the pack rate in paise, so a per-egg entry is multiplied by the pack size.
export function rateFromInput(value:string,pack=1){
  const text=value.trim();
  if(!/^\d{0,7}(\.\d{0,2})?$/.test(text))return null;
  return Math.round((Number(text)||0)*100*pack);
}
export function inputFromRate(paise:number,pack=1){
  return paise>0?(Math.round(paise/pack)/100).toFixed(2).replace(/\.00$/,''):'';
}

export function customerCode(c:RecordData){
  const match=/^customer-(\d+)$/.exec(c.id);
  return c.code||(match?'CUS-'+String(Number(match[1])+1).padStart(3,'0'):c.area);
}

export const net=(i:RecordData)=>i.amount-(i.credit||0);
export const statusOf=(i:RecordData)=>net(i)===0&&i.credit?'Credited':i.balance===0?'Paid':i.paid?'Partial':'Unpaid';

