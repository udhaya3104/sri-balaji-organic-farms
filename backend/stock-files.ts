import express from 'express';
import {randomUUID} from 'node:crypto';
import read from 'read-excel-file/node';
import {type Store,requireThat,DomainError} from './db.ts';
import {allowedDoc,numberInput,dateField,validateUnit} from './inventory.ts';
import {inventoryUnit} from './catalogue.ts';
import {putObject,getObject,type Bucket} from './object-store.ts';
// Evidence files go to the project's R2 bucket when one is configured; otherwise they stay in the database
// of the business the person works in (Head Office or their franchise), which the server puts on req.store.
export function inventoryFiles(app:express.Express,files:Bucket|null=null){
 const raw=express.raw({type:'application/octet-stream',limit:'10mb'});
 const guard=(req:any,res,next)=>{
  if(!['Owner','Purchase Manager','Warehouse Staff','Franchise Admin'].includes(req.actor.role))return res.sendStatus(403);
  next();
 };
 app.post('/api/stock/files',guard,raw,async(req:any,res,next)=>{
  try{
   const b=req.body;
   requireThat(Buffer.isBuffer(b),'Select a file');
   const mime=b.subarray(0,5).toString()==='%PDF-'?'application/pdf':b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'image/png':b.subarray(0,3).toString('hex')==='ffd8ff'?'image/jpeg':'';
   requireThat(mime,'Select PDF, PNG or JPEG evidence');
   const store:Store=req.store,id=randomUUID(),key='stock-files/'+id;
   if(files)await putObject(files,key,b,mime);
   store.db.prepare('INSERT INTO stock_files(id,name,mime,owner,bytes,location) VALUES(?,?,?,?,?,?)').run(id,String(req.query.name||'evidence').slice(0,120),mime,req.actor.id,files?new Uint8Array(0):b,files?'r2:'+key:null);
   res.json({id});
  }catch(e){next(e)}
 });
 app.get('/api/stock/files/:id',guard,async(req:any,res,next)=>{
  try{
   const store:Store=req.store;
   const d=store.all('stock_docs').find(d=>d.fileId===req.params.id&&allowedDoc(req.actor,d));
   requireThat(d&&(req.actor.role==='Owner'||req.actor.id===d.authorId||req.actor.role==='Purchase Manager'&&d.kind==='Receipt'),'Access denied',403);
   const f=store.db.prepare('SELECT * FROM stock_files WHERE id=?').get(req.params.id) as any;
   const remote=String(f.location||'').startsWith('r2:');
   requireThat(!remote||files,'File storage is not configured',503);
   res.attachment(f.name).type(f.mime).send(remote?await getObject(files!,f.location.slice(3)):Buffer.from(f.bytes));
  }catch(e){next(e)}
 });
 app.post('/api/stock/preview',guard,raw,async(req:any,res,next)=>{
  try{
   requireThat(req.actor.role==='Owner','Owner only',403);
   const [headers,...rows]=await read(req.body);
   requireThat(headers.join('|')==='SKU|Quantity|Unit|Cost|Batch|Packed on|Best before','Use the seven template columns in order');
   requireThat(rows.length&&rows.length<=300,'Select 1–300 rows');
   const store:Store=req.store,seen=new Set(),products=store.all('products'),h=String(req.query.location),day=dateField(String(req.query.date));
   const preview=rows.map(([sku,q,u,c,b,p,e],i)=>{
    const line:any={sku,row:i+2};
    try{
     const prod=products.find(v=>v.sku&&v.sku===String(sku)||v.barcode&&v.barcode===String(sku));
     requireThat(prod,'Unknown SKU or barcode');
     const id=inventoryUnit(store,prod.id,h).id;
     requireThat(prod.baseUnit&&prod.baseUnit===u,'Check inventory unit');
     const batch=String(b??'').trim();
     requireThat(batch&&c!=null&&Number(c)>=0&&Math.abs(Number(c)*100-Math.round(Number(c)*100))<1e-6,'Check batch and unit cost');
     const date=v=>v==null?'':dateField(v instanceof Date?v.toISOString().slice(0,10):v);
     Object.assign(line,{productId:id,batch,unit:u,qty:numberInput(q,'quantity'),cost:Math.round(Number(c)*100),packedOn:date(p),bestBefore:date(e)});
     validateUnit(prod,line.qty);
     if(prod.category==='Eggs'||prod.shelfTracking||p||e)requireThat(line.packedOn&&line.bestBefore&&line.packedOn<=day&&line.bestBefore>=day,'Check batch dates');
     const key=id+'|'+batch.toLowerCase();
     requireThat(!seen.has(key),'Duplicate product and batch');
     seen.add(key);
     requireThat(!store.all('movements').some(m=>m.warehouseId===h&&m.productId===id&&m.qty),'Already posted');
    }catch(err){line.error=(err as Error).message}
    return line;
   });
   res.json({preview});
  }catch(e){next(e instanceof DomainError?e:new DomainError('Cannot read this workbook'))}
 });
}
