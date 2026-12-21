import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,today} from '../backend/db.ts';
import {Business} from '../backend/service.ts';
import {initialize,importRecords} from '../backend/import-client.ts';
import {randomUUID} from 'node:crypto';

function fixture(){
 const s=new Store(':memory:');
 initialize(s);
 const b=new Business(s),owner=s.get('users','owner');
 const cmd=(name:string,data:any)=>b.command(owner,name,data,randomUUID());
 const products=[['7ZANUY46','WHITE EGG',5.3],['RASFVIVS','WHITE EGG 6Pcs Box',75],['other','Other',8],['dummy','Demo Product',2]].map(([productId,name,price])=>({name,productId,price,category:'Eggs',status:'ACTIVE',stockQuantity:100}));
 const customers=[{row:6,phone:'9000000000',raw:['Test','9000000000',10,100,5,90]}];
 const load=()=>s.tx(()=>importRecords(s,products,customers));
 load();
 const branch=cmd('warehouse',{name:'Test',area:'Test'}).id;
 const order={customerId:'client-6',overrideReason:'Test approval',items:[{productId:'7ZANUY46',rate:530,qty:1},{productId:'RASFVIVS',rate:7500,qty:2},{productId:'white30',rate:30000,qty:1}].map(i=>({...i,warehouseId:branch}))};
 const open={productId:'7ZANUY46',warehouseId:branch,type:'Opening balance',costPaise:360,qty:50,cutoff:today(),verified:'on',packedOn:today(),bestBefore:today(),reason:'Counted',batch:'ABC'};
 return {s,b,owner,cmd,order,open,branch,load};
}
test('Client import is repeatable, preserves provenance and does not generate history or stock',()=>{
 const {s,load,cmd,order,open}=fixture();
 load();
 assert.equal(s.all('customers').length,1);
 assert.equal(s.all('customers')[0].legacy.ledger,90);
 assert.equal(s.all('customers')[0].consent,false);
 assert.equal(s.all('products').length,6);
 assert.equal(s.all('products').filter(x=>x.active).length,3);
 assert.equal(s.get('products','white30').barcode,'0679723020925');
 assert.throws(()=>cmd('stock',{...open,verified:false}));
 assert.throws(()=>cmd('order',order));
 for(const table of ['orders','movements','invoices','payments'])assert.equal(s.all(table).length,0);
 assert.equal(cmd('order',{...order,draft:true}).status,'Draft');
 assert.equal(s.all('reservations').length,0);
 assert.equal(s.all('invoices').length,0);
 s.close();
});
test('Piece and pack reservations, dispatch and undelivered returns share a branch stock pool',()=>{
 const {s,b,cmd,order,open,branch}=fixture();
 cmd('stock',open);
 assert.throws(()=>cmd('stock',open));
 assert.throws(()=>cmd('stock',{...open,productId:'white30'}));
 const sale=cmd('order',order);
 assert.equal(sale.amount,45530);
 assert.deepEqual(b.stock('7ZANUY46',branch),{onHand:50,reserved:43,available:7});
 assert.throws(()=>cmd('order',order));
 assert.equal(s.all('orders').length,1);
 const driver=cmd('driver',{name:'Driver',phone:'9000000001',vehicle:'Test van'});
 const trip=cmd('trip',{driverId:driver.id,allocations:s.all('order_items').map(x=>({itemId:x.id,qty:x.qty}))});
 cmd('dispatch',{id:trip.id});
 assert.deepEqual(b.stock('7ZANUY46',branch),{onHand:7,reserved:0,available:7});
 const stop=s.all('stops').find(x=>x.qty===2)!;
 cmd('completeStop',{id:stop.id,delivered:1,proof:'Receiver',reason:'One pack returned'});
 assert.deepEqual(b.stock('7ZANUY46',branch),{onHand:13,reserved:6,available:7});
 assert.equal(s.all('invoices')[0].items[1].productName,'WHITE EGG 6Pcs Box');
 s.close();
});
test('Catalogue guards hold incomplete products and protect identifiers and rates',()=>{
 const {s,b,cmd,order}=fixture();
 assert.throws(()=>cmd('order',{...order,draft:true,items:[{...order.items[0],rate:1}]}));
 assert.throws(()=>cmd('product',{name:'New',barcode:'0679723020925'}));
 assert.throws(()=>b.command({id:'sales',role:'Sales Staff'},'product',{name:'New'},randomUUID()));
 const prod=cmd('product',{name:'Spice',family:'Spice',sku:'S-1',category:'Spices',pricePaise:7500,baseUnit:'Pack',sellingUnit:'Pack',pack:1,conversion:1,status:'ACTIVE'});
 assert.ok(prod.active);
 assert.equal(cmd('product',{id:prod.id,name:'Spice',status:'ARCHIVED'}).active,false);
 s.close();
});

test('New same-family boxes use the confirmed base stock and cannot bypass branch restrictions',()=>{
 const {s,cmd,b,branch,open,order}=fixture();
 const pack={name:'White eggs 12',family:'White Eggs',pricePaise:12000,category:'Eggs',baseUnit:'Piece',sellingUnit:'Box',stockId:'7ZANUY46',pack:12,conversion:12,status:'ACTIVE'};
 assert.throws(()=>cmd('product',{...pack,conversion:1}));
 assert.throws(()=>cmd('product',{...pack,family:'Other'}));
 const variant=cmd('product',pack);
 cmd('stock',open);
 const sale={...order,items:[{productId:variant.id,warehouseId:branch,qty:2,rate:12000}]};
 cmd('order',sale);
 assert.equal(b.stock('7ZANUY46',branch).reserved,24);
 const other=cmd('warehouse',{name:'Another',area:'Test'});
 const loose=s.get('products','7ZANUY46');
 cmd('product',{...loose,branchId:other.id});
 assert.throws(()=>cmd('order',sale),/unavailable at this branch/);
 s.close();
});
