import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {Store} from '../backend/db.ts';
import {seed} from '../backend/seed.ts';
import {placeholders} from '../backend/pg-sync.ts';
import {dump,pack,unpack,restore,verifyRestore,runBackup,backupHistory} from '../backend/backup.ts';
import {setPassword,ensureOwnerLogin} from '../backend/auth.ts';
process.env.NODE_ENV='test';
const {createApp}=await import('../backend/server.ts');

const listen=async(server:http.Server)=>{await new Promise<void>(r=>server.listen(0,'127.0.0.1',()=>r()));return `http://127.0.0.1:${(server.address() as any).port}`};

test('SQL placeholders become numbered parameters outside quoted text',()=>{
  assert.equal(placeholders("SELECT * FROM t WHERE a=? AND b='?' AND c=?"),"SELECT * FROM t WHERE a=$1 AND b='?' AND c=$2");
  assert.equal(placeholders('INSERT INTO x(id,data) VALUES(?,?),(?,?)'),'INSERT INTO x(id,data) VALUES($1,$2),($3,$4)');
});

test('Split web and API domains: CORS allow-list, CSRF origin check, API-only headers, health and proxy client IP',async()=>{
  const store=new Store(':memory:');seed(store);
  store.update('users','owner',{phone:'9876543210'});setPassword(store,'owner','correct horse battery');
  const web='https://saibalaji.example.test';
  const app=createApp(store,{origins:[web],apiOnly:true,ipHeader:'cf-connecting-ip',demo:false});
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',()=>r()));
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  try{
    const health=await fetch(base+'/health');assert.equal(health.status,200);assert.deepEqual(await health.json(),{ok:true});
    assert.equal(health.headers.get('x-frame-options'),'DENY');
    assert.match(health.headers.get('content-security-policy')!,/frame-ancestors 'none'/);
    assert.match(health.headers.get('strict-transport-security')!,/max-age/);
    const pre=await fetch(base+'/api/commands',{method:'OPTIONS',headers:{Origin:web,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,x-csrf-token,idempotency-key'}});
    assert.equal(pre.status,204);assert.equal(pre.headers.get('access-control-allow-origin'),web);
    assert.equal(pre.headers.get('access-control-allow-credentials'),'true');assert.match(pre.headers.get('access-control-allow-headers')!,/X-CSRF-Token/);
    const evil=await fetch(base+'/api/bootstrap',{headers:{Origin:'https://evil.example'}});
    assert.equal(evil.headers.get('access-control-allow-origin'),null);assert.equal(evil.status,401);
    // Sign in from the web origin, then the cookie and CSRF token work cross-subdomain.
    const login=await fetch(base+'/api/login',{method:'POST',headers:{Origin:web,'Content-Type':'application/json'},body:JSON.stringify({login:'9876543210',password:'correct horse battery'})});
    assert.equal(login.status,200);assert.equal(login.headers.get('access-control-allow-origin'),web);
    const cookie=login.headers.get('set-cookie')!.split(';')[0],{csrf}=await login.json() as any;
    const ok=await fetch(base+'/api/commands',{method:'POST',headers:{Origin:web,Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},body:JSON.stringify({action:'customer',payload:{name:'Split Domain Customer',person:'Test Contact',phone:'0000000777',area:'Anna Nagar',consent:true,creditLimit:10000000}})});
    assert.equal(ok.status,200);
    const blocked=await fetch(base+'/api/commands',{method:'POST',headers:{Origin:'https://evil.example',Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},body:JSON.stringify({action:'customer',payload:{name:'X',phone:'0000000778',area:'A'}})});
    assert.equal(blocked.status,403);
    assert.equal((await fetch(base+'/')).status,404);
    assert.match(await (await fetch(base+'/print.js')).text(),/print-invoice/);
    // Login attempts are counted per visitor address from the proxy header, not per proxy.
    let n=0;const attempt=(ip:string)=>fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify({login:'90000000'+String(10+n++),password:'wrong password'})});
    for(let i=0;i<10;i++)assert.equal((await attempt('203.0.113.9')).status,401);
    assert.equal((await attempt('203.0.113.9')).status,429);
    assert.equal((await attempt('198.51.100.4')).status,401);
    const backups=await fetch(base+'/api/system/backups',{headers:{Cookie:cookie}});
    assert.equal(backups.status,200);assert.deepEqual((await backups.json() as any).runs,[]);
  }finally{server.close();store.close()}
});

test('Backups restore exactly, detect tampering and refuse to overwrite data',()=>{
  const store=new Store(':memory:');seed(store);
  const d=unpack(pack(dump(store)));
  const r=verifyRestore(d);
  assert.equal(r.ok,true);assert.deepEqual(r.mismatches,[]);assert.ok(r.rows>500);
  const tampered=structuredClone(d);tampered.tables.customers[0].data=tampered.tables.customers[0].data.replace(/"name":"[^"]*"/,'"name":"Changed"');
  assert.deepEqual(verifyRestore(tampered).mismatches,['customers']);
  assert.throws(()=>restore(store,d),/empty database/);
  assert.throws(()=>unpack(pack({...d,format:'other'} as any)),/Not a Sai Balaji backup/);
  store.close();
});

test('Nightly backup uploads to the backup bucket, reads it back and records the verified result',async()=>{
  const objects=new Map<string,Buffer>();
  const s3=http.createServer((req,res)=>{const chunks:Buffer[]=[];req.on('data',c=>chunks.push(c));req.on('end',()=>{
    assert.match(String(req.headers.authorization),/^AWS4-HMAC-SHA256 Credential=key\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[0-9a-f]{64}$/);
    if(req.method==='PUT'){objects.set(req.url!,Buffer.concat(chunks));res.end()}
    else if(req.method==='GET'&&objects.has(req.url!))res.end(objects.get(req.url!));
    else{res.statusCode=404;res.end()}
  })});
  const endpoint=await listen(s3);
  const store=new Store(':memory:');seed(store);
  try{
    const r=await runBackup(store,{bucket:{endpoint,bucket:'backups',accessKeyId:'key',secretAccessKey:'secret',region:'auto'}});
    assert.equal(r.ok,true,r.error||"backup failed");assert.equal(r.uploaded,true);assert.equal(r.verified,true);
    assert.match(r.key!,/^database\/\d{4}\/\d{2}\/sai-balaji-\d{8}T\d{6}Z\.json\.gz$/);
    assert.ok(objects.has('/backups/'+r.key));
    const failed=await runBackup(store,{bucket:{endpoint:'http://127.0.0.1:9',bucket:'x',accessKeyId:'key',secretAccessKey:'secret',region:'auto'}});
    assert.equal(failed.ok,false);assert.ok(failed.error);
    assert.deepEqual(backupHistory(store).map(h=>h.ok),[false,true]);
  }finally{s3.close();store.close()}
});

test('Evidence files go to the R2 bucket when configured and download from it',async()=>{
  const objects=new Map<string,Buffer>();
  const s3=http.createServer((req,res)=>{const chunks:Buffer[]=[];req.on('data',c=>chunks.push(c));req.on('end',()=>{
    if(req.method==='PUT'){objects.set(req.url!,Buffer.concat(chunks));res.end()}else if(objects.has(req.url!))res.end(objects.get(req.url!));else{res.statusCode=404;res.end()}})});
  const endpoint=await listen(s3);
  const store=new Store(':memory:');seed(store);
  const server=createApp(store,{files:{endpoint,bucket:'files',accessKeyId:'k',secretAccessKey:'s',region:'auto'}}).listen(0,'127.0.0.1');
  await new Promise<void>(r=>server.once('listening',()=>r()));
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  try{
    const boot=await fetch(base+'/api/bootstrap'),cookie=boot.headers.get('set-cookie')!.split(';')[0],{csrf}=await boot.json() as any;
    const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.from('image-bytes')]);
    const up=await fetch(base+'/api/stock/files?name=proof.png',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/octet-stream'},body:png});
    assert.equal(up.status,200);const {id}=await up.json() as any;
    assert.ok(objects.has('/files/stock-files/'+id));
    const row=store.db.prepare('SELECT location,length(bytes) AS n FROM stock_files WHERE id=?').get(id) as any;
    assert.equal(row.location,'r2:stock-files/'+id);assert.equal(row.n,0);
    store.add('stock_docs',{kind:'Receipt',status:'Draft',fileId:id,authorId:'owner',warehouseId:'redhills',lines:[]});
    const down=await fetch(base+'/api/stock/files/'+id,{headers:{Cookie:cookie}});
    assert.equal(down.status,200);assert.deepEqual(Buffer.from(await down.arrayBuffer()),png);
  }finally{server.close();s3.close();store.close()}
});

test('Restore endpoint needs the token and loads a backup only into a fresh database',async()=>{
  const source=new Store(':memory:');seed(source);
  const file=pack(dump(source));source.close();
  const {initialize}=await import('../backend/import-client.ts');
  const fresh=new Store(':memory:');initialize(fresh);
  // The first start already gave the owner a password; restore still treats the database as fresh.
  assert.equal(ensureOwnerLogin(fresh,{phone:'9876543210',password:'first start password'}),'created');
  const token='r'.repeat(40);
  const server=createApp(fresh,{demo:false,restoreToken:token}).listen(0,'127.0.0.1');
  await new Promise<void>(r=>server.once('listening',()=>r()));
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  const send=(auth:string,body:Uint8Array=file)=>fetch(base+'/api/system/restore',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/gzip'},body:body as BodyInit});
  try{
    assert.equal((await send('wrong')).status,403);
    assert.equal((await send(token,new TextEncoder().encode('not a backup'))).status,400);
    const ok=await send(token);assert.equal(ok.status,200);
    const r=await ok.json() as any;assert.equal(r.ok,true);assert.deepEqual(r.mismatches,[]);
    assert.ok(fresh.all('customers').length>=30);assert.equal(fresh.get('settings','business').name,'Sri Balaji Organic Farms');
    assert.equal((await send(token)).status,409);
  }finally{server.close();fresh.close()}
  const locked=new Store(':memory:');initialize(locked);
  const off=createApp(locked).listen(0,'127.0.0.1');await new Promise<void>(r=>off.once('listening',()=>r()));
  const res=await fetch(`http://127.0.0.1:${(off.address() as any).port}/api/system/restore`,{method:'POST',headers:{Authorization:'Bearer ','Content-Type':'application/gzip'},body:file as BodyInit});
  assert.equal(res.status,403);off.close();locked.close();
});
