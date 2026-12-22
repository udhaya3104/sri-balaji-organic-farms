import {zipSync,strToU8} from 'fflate';
import type {Item} from './stock-model.ts';
const esc=(v:any)=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function column(n:number):string{return (n>=26?column(Math.floor(n/26)-1):'')+String.fromCharCode(65+n%26)}
export function xlsx(table:any[][]){
 const ns='http://schemas.openxmlformats.org/';
 const book=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships';
 const links=(target,type)=>strToU8('<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>');
 const sheet=table.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
  const ref=column(j)+(i+1);
  return Number.isFinite(v)?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>';
 }).join('')+'</row>').join('');
 return zipSync({
  '[Content_Types].xml':strToU8('<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
  '_rels/.rels':links('xl/workbook.xml','officeDocument'),
  'xl/workbook.xml':strToU8('<workbook xmlns="'+book+'" xmlns:r="'+rel+'"><sheets><sheet name="Inventory" sheetId="1" r:id="rId1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels':links('worksheets/sheet1.xml','worksheet'),
  'xl/worksheets/sheet1.xml':strToU8('<worksheet xmlns="'+book+'"><cols><col min="1" max="48" width="21" customWidth="1"/></cols><sheetData>'+sheet+'</sheetData></worksheet>')
 });
}
const financial=new Set(['cost','costPaise','unitCost','value','impact','loss','net','recovery','gross','margin','revenue','cogs','totalPaise','profit','stockValue']);
const prices=new Set([...financial,'retail','pricePaise']);
export function downloadReport(mode:string,title:string,cols:any[],rows:Item[],canCost:boolean){
 const exportCols=cols.flatMap(col=>col[0]==='name'&&col[1]==='Product / SKU'?[['name','Product'],['sku','SKU']]:col[0]==='date'&&col[1]==='Date & time'?[['date','Posting date'],['createdAt','Recorded at (UTC)']]:[col]);
 const schema=exportCols.filter(([k])=>k!=='actions'&&(canCost||!financial.has(k)));
 const table=[schema.map(([k,label])=>label+(prices.has(k)?' (INR)':'')),...rows.map(r=>schema.map(([k])=>r[k]==null?'':prices.has(k)?r[k]/100:r[k]))];
 if(mode==='Print / PDF'){
  const page=document.createElement('article');page.id='iv-print';
  const h=document.createElement('h1');h.textContent='Sai Balaji Organic Farms · '+title;page.append(h);
  const t=document.createElement('table');page.append(t);
  for(const [i,row] of table.entries()){
   const tr=t.insertRow();for(const v of row){const c=document.createElement(i?'td':'th');c.textContent=String(v);tr.append(c)}
  }
  document.body.append(page);
  try{window.print()}finally{page.remove()}
  return;
 }
 const csv=(v:any)=>'"'+(typeof v==='string'&&/^\s*[=+@-]/.test(v)?"'":'')+String(v).replaceAll('"','""')+'"';
 const blob=mode==='Excel'?new Blob([new Uint8Array(xlsx(table))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}):new Blob(['\ufeff'+table.map(r=>r.map(csv).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const a=document.createElement('a');
 a.href=URL.createObjectURL(blob);a.download=title+(mode==='Excel'?'.xlsx':'.csv');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
