import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {PgSync,type Driver} from './pg-sync.ts';
export type Row = {id:string; [key:string]:any};
export const tables=['settings','users','customers','suppliers','products','warehouses','drivers','orders','order_items','reservations','movements','invoices','payments','allocations','purchases','purchase_items','receipts','bills','supplier_payments','supplier_allocations','trips','stops','proofs','cash','returns','expenses','tasks','campaigns','messages','executions','audits','stock_docs','cash_book','franchises','stock_requests','wa_config','wa_contacts','wa_messages','wa_templates','wa_bulk','wa_usage','wa_events'] as const;
const refs:Record<string,Record<string,string>>={orders:{customer_id:'customerId'},order_items:{order_id:'orderId',product_id:'productId',warehouse_id:'warehouseId'},reservations:{item_id:'itemId'},movements:{product_id:'productId',warehouse_id:'warehouseId'},invoices:{customer_id:'customerId',order_id:'orderId'},payments:{customer_id:'customerId'},allocations:{payment_id:'paymentId',invoice_id:'invoiceId'},purchases:{supplier_id:'supplierId'},purchase_items:{purchase_id:'purchaseId',product_id:'productId',warehouse_id:'warehouseId'},receipts:{purchase_id:'purchaseId'},bills:{supplier_id:'supplierId'},supplier_payments:{supplier_id:'supplierId'},supplier_allocations:{payment_id:'paymentId',bill_id:'billId'},trips:{driver_id:'driverId'},stops:{trip_id:'tripId',item_id:'itemId'},proofs:{stop_id:'stopId'},cash:{stop_id:'stopId'},returns:{item_id:'itemId'},tasks:{customer_id:'customerId'},messages:{customer_id:'customerId'},wa_messages:{wa_id:'waId',wamid:'wamid',queue:'queue'}};
export const isPostgres=(target:string)=>/^postgres(ql)?:\/\//i.test(target);
/** Opens SQLite (a file path or ':memory:') or PostgreSQL (a postgres:// URL) behind one synchronous API. */
export class Store {
 db:Driver;
 dialect:'sqlite'|'postgres';
 /** Where the data lives (file, ':memory:' or URL) and the PostgreSQL schema, so a franchise store can be placed beside it. */
 target:string;
 schema:string;
 private depth=0;
 constructor(target:string,{schema}:{schema?:string}={}){
  this.target=target;this.schema=schema||'';
  // Tests can run the whole suite on PostgreSQL: each in-memory store gets its own schema.
  const testUrl=target===':memory:'?process.env.TEST_DATABASE_URL:'';
  if(isPostgres(target)||testUrl){
   this.dialect='postgres';
   this.db=new PgSync(testUrl||target,schema||(testUrl?'t_'+randomUUID().replaceAll('-',''):undefined));
   this.db.exec(readFileSync(new URL('./schema.pg.sql',import.meta.url),'utf8'));
  }else{
   this.dialect='sqlite';
   if(target!==':memory:')mkdirSync(dirname(target),{recursive:true});
   const db=new DatabaseSync(target);this.db=db as unknown as Driver;
   db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
   db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
   if(!db.prepare('PRAGMA table_info(stock_files)').all().some((c:any)=>c.name==='location'))db.exec('ALTER TABLE stock_files ADD COLUMN location TEXT');
   // Sessions record the device and address, and why a session ended early (moved to another device, password changed).
   const sessionCols=(db.prepare('PRAGMA table_info(sessions)').all() as any[]).map(c=>c.name);
   for(const [col,type] of [['device','TEXT'],['ip','TEXT'],['created','INTEGER'],['ended','TEXT'],['viewing','TEXT']])if(!sessionCols.includes(col))db.exec(`ALTER TABLE sessions ADD COLUMN ${col} ${type}`);
  }
  this.migrateIdentifiers();
 }
 /** Insertion order: SQLite rowid, PostgreSQL seq. */
 get order(){return this.dialect==='postgres'?'seq':'rowid'}
 migrateIdentifiers(){if(this.db.prepare('SELECT version FROM migrations WHERE version=2').get())return;this.tx(()=>{const seen=new Set<string>();let next=Math.max(1000,...this.all('orders').map(o=>Number(String(o.number).replace('SO-',''))||1000));for(const order of this.all('orders')){if(seen.has(order.number))this.update('orders',order.id,{previousNumber:order.number,number:'SO-'+(++next)});else seen.add(order.number)}const driver=this.all('drivers')[0];if(driver)for(const item of this.all('order_items').filter(i=>i.delivered>0&&!this.all('stops').some(s=>s.itemId===i.id))){const order=this.get('orders',item.orderId);const trip=this.add('trips',{driverId:driver.id,vehicle:driver.vehicle,number:'HIST-'+(this.all('trips').length+1),date:order.date,departure:'',status:'Closed',historical:true,notes:'Historical fulfillment; original trip/POD not available'});this.add('stops',{tripId:trip.id,itemId:item.id,orderId:order.id,customerId:order.customerId,qty:item.delivered,delivered:item.delivered,returned:0,status:'Delivered',address:order.address,sequence:1,plannedTime:'',historical:true})}if(this.dialect==='sqlite')this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS order_number_unique ON orders(json_extract(data,'$.number'));CREATE UNIQUE INDEX IF NOT EXISTS invoice_number_unique ON invoices(json_extract(data,'$.number'));");this.db.prepare('INSERT INTO migrations VALUES(2,?)').run(new Date().toISOString().slice(0,19).replace('T',' '))});}
 all(table:string):Row[]{this.check(table);return (this.db.prepare(`SELECT data FROM ${table} ORDER BY ${this.order}`).all() as any[]).map(x=>JSON.parse(x.data));}
 get(table:string,id:string):Row{this.check(table);const r=this.db.prepare(`SELECT data FROM ${table} WHERE id=?`).get(String(id)) as any;if(!r)throw new DomainError(`${table.replaceAll('_',' ')} record not found`,404);return JSON.parse(r.data);}
 add(table:string,data:Record<string,any>):Row{this.check(table);const row={...data,id:data.id||randomUUID(),createdAt:data.createdAt||new Date().toISOString()};const rel=refs[table]||{};const cols=['id',...Object.keys(rel),'data'];this.db.prepare(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`).run(row.id,...Object.values(rel).map(key=>row[key]??null),JSON.stringify(row));return row;}
 update(table:string,id:string,patch:Record<string,any>):Row{const before=this.get(table,id);const row={...before,...patch,id,updatedAt:new Date().toISOString()};const rel=refs[table]||{};this.db.prepare(`UPDATE ${table} SET ${[...Object.keys(rel),'data'].map(k=>k+'=?').join(',')} WHERE id=?`).run(...Object.values(rel).map(key=>row[key]??null),JSON.stringify(row),id);return row;}
 tx<T>(fn:()=>T):T{if(this.depth)throw new Error('cannot start a transaction within a transaction');this.db.exec(this.dialect==='postgres'?'BEGIN':'BEGIN IMMEDIATE');this.depth++;try{const result=fn();this.db.exec('COMMIT');return result}catch(e){try{this.db.exec('ROLLBACK')}catch{}throw e}finally{this.depth--}}
 /** The newest rows first, without reading the whole table (the live activity feed reads audits this way). */
 recent(table:string,limit:number):Row[]{this.check(table);return (this.db.prepare(`SELECT data FROM ${table} ORDER BY ${this.order} DESC LIMIT ${Math.max(1,Math.min(500,limit|0))}`).all() as any[]).map(x=>JSON.parse(x.data));}
 check(table:string){if(!(tables as readonly string[]).includes(table))throw new Error('Unknown table');}
 close(){this.db.close()}
}
export class DomainError extends Error {status:number;constructor(message:string,status=400){super(message);this.status=status;}}
export function requireThat(ok:unknown,message:string,status=400):asserts ok{if(!ok)throw new DomainError(message,status);}
export const integer=(n:any,label:string,min=0)=>{const v=Number(n);requireThat(Number.isSafeInteger(v)&&v>=min,`${label} must be a whole number of at least ${min}`);return v;};
export const text=(s:any,label:string,max=500)=>{requireThat(typeof s==='string'&&s.trim().length>0&&s.length<=max,`${label} is required (maximum ${max} characters)`);return s.trim();};
export const today=(at=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
export const addDays=(d:string,n:number)=>new Date(new Date(d+'T12:00:00Z').getTime()+n*86400000).toISOString().slice(0,10);
