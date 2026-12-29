import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,today} from '../backend/db.ts';
import {Business} from '../backend/service.ts';
import {initialize,importRecords} from '../backend/import-client.ts';
import {purgeTrash,TRASH_DAYS} from '../backend/catalogue.ts';
import {randomUUID} from 'node:crypto';

function fixture(){
 const s=new Store(':memory:');
 initialize(s);
 const b=new Business(s),owner=s.get('users','owner');
 const cmd=(name:string,data:any,actor:any=owner)=>b.command(actor,name,data,randomUUID());
 const products=[['7ZANUY46','WHITE EGG',5.3,'Eggs'],['TRAY','Egg Tray Plastic',12,'Egg Trays'],['PAPER','Egg Tray Paper',3,'Egg Trays']].map(([productId,name,price,category])=>({name,productId,price,category,status:'ACTIVE',stockQuantity:0}));
 s.tx(()=>importRecords(s,products,[{row:6,phone:'9000000000',raw:['Test Shop','9000000000',10,100,5,90]}]));
 const branch=cmd('warehouse',{name:'Farm',area:'Farm'}).id;
 return {s,b,cmd,owner,branch};
}

test('Delete moves products to Trash; stock on hand stops it; restore brings them back as they were',()=>{
 const {s,cmd,branch}=fixture();
 cmd('stock',{productId:'7ZANUY46',warehouseId:branch,type:'Opening balance',costPaise:360,qty:30,cutoff:today(),verified:'on',packedOn:today(),bestBefore:today(),reason:'Counted',batch:'A1'});
 assert.throws(()=>cmd('deleteProducts',{ids:['7ZANUY46','TRAY']}),/WHITE EGG has 30 .* in stock/);
 assert.equal(s.get('products','TRAY').deletedAt,undefined,'nothing moves when one is blocked');
 const r=cmd('deleteProducts',{ids:['TRAY','PAPER']});
 assert.equal(r.deleted,2);
 const t=s.get('products','TRAY');assert.ok(t.deletedAt);assert.equal(t.status,'ARCHIVED');assert.equal(t.statusBeforeDelete,'ACTIVE');
 assert.throws(()=>cmd('product',{id:'TRAY',name:'Egg Tray Plastic',status:'ACTIVE'}),/in Trash/);
 assert.throws(()=>cmd('bulkEditProducts',{ids:['TRAY'],patch:{gst:5}}),/in Trash/);
 const back=cmd('restoreProducts',{ids:['TRAY']});
 assert.equal(back.restored,1);
 const t2=s.get('products','TRAY');assert.equal(t2.deletedAt,null);assert.equal(t2.status,'ACTIVE');
 // Only people who manage Product Masters can delete.
 assert.throws(()=>cmd('deleteProducts',{ids:['PAPER']},{id:'x',role:'Sales Staff',name:'X',active:true}),/denied/i);
 s.close();
});

test('Bulk edit changes the chosen fields on every selected product, or none',()=>{
 const {s,cmd}=fixture();
 const r=cmd('bulkEditProducts',{ids:['TRAY','PAPER'],patch:{category:'Packaging',gst:12,pricePaise:''}});
 assert.equal(r.changed,2);
 assert.deepEqual(['TRAY','PAPER'].map(id=>[s.get('products',id).category,s.get('products',id).gst]),[['Packaging',12],['Packaging',12]]);
 assert.throws(()=>cmd('bulkEditProducts',{ids:['TRAY'],patch:{}}),/at least one/);
 assert.throws(()=>cmd('bulkEditProducts',{ids:['TRAY'],patch:{status:'GONE'}}),/Active, Inactive or Sold out/);
 assert.throws(()=>cmd('bulkEditProducts',{ids:[]}),/Select 1–500/);
 s.close();
});

test(`Trash empties itself after ${TRASH_DAYS} days, but products with history stay hidden`,()=>{
 const {s,cmd,branch}=fixture();
 cmd('stock',{productId:'7ZANUY46',warehouseId:branch,type:'Opening balance',costPaise:360,qty:2,cutoff:today(),verified:'on',packedOn:today(),bestBefore:today(),reason:'Counted',batch:'A1'});
 cmd('checkout',{customerId:'client-6',warehouseId:branch,items:[{productId:'7ZANUY46',qty:2,rate:530}],method:'Cash'});// sold out
 assert.throws(()=>cmd('deleteProducts',{ids:['7ZANUY46','PAPER']}),/stock source of White Eggs 30 Pack/);
 cmd('deleteProducts',{ids:['7ZANUY46',s.all('products').find((x:any)=>x.stockId==='7ZANUY46'&&x.id!=='7ZANUY46')!.id,'PAPER']});
 assert.equal(purgeTrash(s),0,'too new');
 const later=Date.now()+(TRASH_DAYS+1)*86400000;
 assert.equal(purgeTrash(s,later),2,'the paper tray and the unused 30 pack');
 assert.throws(()=>s.get('products','PAPER'));
 assert.ok(s.get('products','7ZANUY46').deletedAt,'used in stock history, so kept');
 s.close();
});
