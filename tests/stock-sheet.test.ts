import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import {Store,today,addDays} from '../backend/db.ts';
import {initialize} from '../backend/import-client.ts';
import {Business} from '../backend/service.ts';
import {units,leadUnits} from '../src/app/stock-model.ts';
import {sheetRow,sheetLines,sheetIssues,autoBatch,suggestUnit,wholeUnit,toPaise,unitClash,type Entry} from '../src/app/stock-sheet.ts';

const egg={id:'egg',name:'White egg',category:'Eggs',baseUnit:'Piece',costPaise:420,shelfDays:21,gst:0};
const masala={id:'mas',name:'Masala',category:'Spices & Masala Powders',baseUnit:null,costPaise:null,gst:5};

test('Sheet rows default from Product Masters and suggest a unit by category',()=>{
 const date='2026-12-01';
 const row=sheetRow(egg,date);
 assert.equal(row.cost,'4.2');
 assert.equal(row.unit,'Piece');
 assert.equal(row.bestBefore,'2026-12-22');
 assert.equal(sheetRow(masala,date).unit,'Packet');
 assert.equal(sheetRow(masala,date).tax,'5');
 assert.equal(suggestUnit({category:'Seafood'}),'Kg');
 assert.equal(autoBatch('Opening',date),'OP-20261201');
 assert.equal(autoBatch('Receipt',date,' INV-7 '),'INV-7');
 assert.equal(autoBatch('Receipt',date),'GRN-20261201');
 assert.equal(toPaise('12.5'),1250);
 assert.equal(toPaise('1.234'),null);
 assert.ok(wholeUnit('Packet')&&wholeUnit('bundles')&&!wholeUnit('Kg'));
});

test('Unit suggestions read pack words in the name and clashing loose variants are caught before posting',()=>{
 assert.equal(suggestUnit({name:'KADAI EGG 12PCS BOX',category:'Eggs'}),'Box');
 assert.equal(suggestUnit({name:'EGG TRAY 30 PCS BUNDLE',category:'Egg Trays'}),'Bundle');
 assert.equal(suggestUnit({name:'Idli dosa batter 1kg',category:'Batter'}),'Packet');
 assert.equal(suggestUnit({name:'KADAI EGG PCS',category:'Eggs'}),'Piece');
 const loose={id:'q1',name:'KADAI EGG PCS',family:'Quail Eggs',status:'ACTIVE',pricePaise:240};
 const box={id:'q2',name:'KADAI EGG 12PCS BOX',family:'Quail Eggs',status:'ACTIVE',pricePaise:5000};
 assert.equal(unitClash(loose,'Piece',[],[{product:box,unit:'Box'}]),null);
 assert.equal(unitClash(loose,'Piece',[],[{product:box,unit:'Piece'}])?.id,'q2');
 assert.equal(unitClash(loose,'Piece',[{id:'w',family:'Quail Eggs',active:true,pack:1,sellingUnit:'Piece'}])?.id,'w');
 assert.equal(unitClash({...loose,status:'PENDING'},'Piece',[{id:'w',family:'Quail Eggs',active:true,pack:1,sellingUnit:'Piece'}]),null);
});

test('Only rows with a quantity become lines, and dates go only to tracked stock',()=>{
 const h={kind:'Opening',date:'2026-12-01',batch:'OP-20261201',packedOn:''};
 const entries:Entry[]=[
  {product:egg,row:sheetRow(egg,h.date,{qty:'300'})},
  {product:masala,row:sheetRow(masala,h.date,{qty:'12',cost:'40'})},
  {product:{...masala,id:'m2'},row:sheetRow({...masala,id:'m2'},h.date)}];
 const lines=sheetLines('Opening',entries,h);
 assert.equal(lines.length,2);
 assert.deepEqual(lines[0],{productId:'egg',unit:'Piece',qty:300,cost:420,batch:'OP-20261201',packedOn:'2026-12-01',bestBefore:'2026-12-22'});
 assert.deepEqual(lines[1],{productId:'mas',unit:'Packet',qty:12,cost:4000,batch:'OP-20261201'});
 const receipt=sheetLines('Receipt',[{product:egg,row:sheetRow(egg,h.date,{qty:'98',rejected:'2'})}],{...h,kind:'Receipt'})[0];
 assert.equal(receipt.received,100);
 assert.equal(receipt.tax,0);
});

test('Sheet checks catch fractions of counted units, missing dates, duplicate batches and locked units',()=>{
 const h={kind:'Opening',date:'2026-12-01',batch:'B1',packedOn:''};
 const issues=(entries:Entry[],owner=true)=>sheetIssues('Opening',entries,h,owner).map(i=>i.message);
 assert.deepEqual(issues([{product:masala,row:sheetRow(masala,h.date,{qty:'2.5',cost:'40'})}]),['Use whole numbers for Packet']);
 assert.deepEqual(issues([{product:egg,row:sheetRow({...egg,shelfDays:null},h.date,{qty:'30'})}]),['Enter the best-before date']);
 assert.deepEqual(issues([{product:masala,row:sheetRow(masala,h.date,{qty:'5'})}]),['Enter the cost per Packet in rupees']);
 assert.deepEqual(issues([{product:masala,row:sheetRow(masala,h.date,{qty:'5',cost:'40'})}],false),['The owner must set the unit in Product Masters']);
 assert.deepEqual(issues([{product:egg,row:sheetRow(egg,h.date,{qty:'1'})},{product:egg,row:sheetRow(egg,h.date,{qty:'2'},'egg#2')}]),['Each batch of a product needs its own batch number']);
 assert.deepEqual(issues([{product:egg,row:sheetRow(egg,h.date,{qty:'0'})}]),['Enter a quantity above zero']);
 assert.deepEqual(issues([{product:egg,row:sheetRow(egg,h.date)}]),[]);
});

test('Unit summaries hide zero balances and lead with the largest',()=>{
 const rows=[{unit:'Packet',qty:0},{unit:'Kg',qty:0},{unit:'Piece',qty:1450}];
 assert.equal(units(rows),'1,450 Piece');
 assert.equal(units([{unit:'Kg',qty:0}]),'0 Kg');
 assert.equal(units([{unit:'Kg',qty:0},{unit:'Piece',qty:0}]),'0');
 assert.deepEqual(leadUnits([{unit:'Packet',qty:230},{unit:'Kg',qty:12.5},{unit:'Piece',qty:3954}]),{lead:'3,954 Piece',rest:'230 Packet · 12.5 Kg'});
});

test('Bulk opening sets missing units, posts many products in one approval and rejects malformed drafts',()=>{
 const s=new Store(':memory:');initialize(s);
 const b=new Business(s),a=s.get('users','owner');
 const cmd=(action:string,p:any,user=a)=>b.command(user,action,p,randomUUID());
 const head=cmd('warehouse',{name:'Head',area:'A'}).id;
 const egg=cmd('product',{name:'White',category:'Eggs',baseUnit:'Piece',sellingUnit:'Piece',pack:1,conversion:1,pricePaise:540,status:'ACTIVE'});
 const spices=[1,2,3].map(n=>cmd('product',{name:'Masala '+n,category:'Spices & Masala Powders',pricePaise:5000,status:'ACTIVE'}));
 assert.equal(spices[0].configured,false);
 // The sheet saves the chosen unit, keeping the imported status.
 for(const p of spices)cmd('product',{id:p.id,name:p.name,status:p.status,baseUnit:'Packet',sellingUnit:'Packet',pack:1,conversion:1});
 assert.equal(s.get('products',spices[0].id).configured,true);
 assert.equal(s.get('products',spices[0].id).active,true);
 const h={kind:'Opening',date:today(),batch:autoBatch('Opening',today()),packedOn:''};
 const entries:Entry[]=[
  {product:s.get('products',egg.id),row:sheetRow(s.get('products',egg.id),today(),{qty:'360',cost:'4.2',bestBefore:addDays(today(),20)})},
  ...spices.map((p,i)=>({product:s.get('products',p.id),row:sheetRow(s.get('products',p.id),today(),{qty:String(10*(i+1)),cost:'35'})}))];
 assert.deepEqual(sheetIssues('Opening',entries,h,true),[]);
 const doc=cmd('inventoryDoc',{op:'submit',kind:'Opening',warehouseId:head,date:today(),division:'Unallocated',verifiedBy:'Owner',lines:sheetLines('Opening',entries,h)});
 cmd('inventoryDoc',{id:doc.id,version:doc.version,op:'approve'});
 assert.equal(b.stock(egg.id,head).onHand,360);
 assert.equal(b.stock(spices[2].id,head).onHand,30);
 // Counted units stay whole on the server too.
 assert.throws(()=>cmd('inventoryDoc',{op:'submit',kind:'Opening',warehouseId:head,date:today(),division:'Unallocated',verifiedBy:'Owner',
  lines:[{productId:cmd('product',{name:'Batter',category:'Batter',baseUnit:'Packet',sellingUnit:'Packet',pack:1,conversion:1,pricePaise:6000,status:'ACTIVE'}).id,unit:'Packet',qty:1.5,cost:100,batch:'X'}]}),/whole Packet/);
 // Drafts accept text, not objects, and stay within the line limit.
 const draft=cmd('inventoryDoc',{op:'draft',kind:'Adjustment',warehouseId:head,date:today(),division:'Unallocated',notes:'x'.repeat(900),lines:[{productId:egg.id,qty:{bad:1}}]});
 assert.equal(s.get('stock_docs',draft.id).notes.length,500);
 assert.equal(s.get('stock_docs',draft.id).lines[0].qty,null);
 assert.throws(()=>cmd('inventoryDoc',{op:'draft',kind:'Adjustment',warehouseId:head,date:today(),division:'Unallocated',reference:{a:1},lines:[]}),/Check reference/);
 assert.throws(()=>cmd('inventoryDoc',{op:'draft',kind:'Adjustment',warehouseId:head,date:today(),division:'Unallocated',lines:Array.from({length:301},()=>({productId:egg.id}))}),/1–300/);
});
