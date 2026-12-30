// Runs the PostgreSQL client off the main thread. The main thread blocks on a
// shared flag for each query, so business code keeps its synchronous store API
// (the same model node:sqlite uses) while the data lives in PostgreSQL.
import {workerData,type MessagePort} from 'node:worker_threads';
import pg from 'pg';

pg.types.setTypeParser(20,v=>Number(v)); // int8 (sessions.expires, counts)
pg.types.setTypeParser(114,v=>v); // json stays text: the store parses it, as with SQLite
pg.types.setTypeParser(3802,v=>v); // jsonb likewise

const {url,schema,flag,port}=workerData as {url:string;schema?:string;flag:SharedArrayBuffer;port:MessagePort};
const signal=new Int32Array(flag);
let client:pg.Client|null=null,inTx=false;

function connection(){
  const u=new URL(url),mode=u.searchParams.get('sslmode');
  u.searchParams.delete('sslmode');
  // Coolify databases use a self-signed certificate when SSL is on: encrypt, do not verify.
  const ssl=mode&&mode!=='disable'?{rejectUnauthorized:mode==='verify-full'}:undefined;
  return new pg.Client({connectionString:u.toString(),ssl,application_name:'sai-balaji-crm'});
}
async function connect(){
  const c=connection();
  c.on('error',()=>{if(client===c)drop()});
  await c.connect();
  if(schema)await c.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"; SET search_path TO "${schema}"`);
  await c.query("SET TIME ZONE 'UTC'");
  client=c;
}
const value=(v:unknown)=>v===undefined?null:v instanceof Uint8Array&&!Buffer.isBuffer(v)?Buffer.from(v):v;
const lost=(e:any)=>/^(08|57P)/.test(String(e?.code))||['ECONNREFUSED','ECONNRESET','EPIPE','ETIMEDOUT','ENOTFOUND','EAI_AGAIN'].includes(e?.code)||
  /Connection terminated|not queryable|connection error/i.test(String(e?.message));
function drop(){const c=client;client=null;inTx=false;c?.end().catch(()=>{})}

async function run(msg:any){
  if(msg.op==='close'){await client?.end().catch(()=>{});client=null;return true}
  for(let attempt=0;;attempt++){
    try{
      if(!client)await connect();
      if(msg.op==='ready')return true;
      if(msg.op==='exec'){
        await client!.query(msg.sql);
        if(/^\s*BEGIN/i.test(msg.sql))inTx=true;
        if(/^\s*(COMMIT|ROLLBACK)/i.test(msg.sql))inTx=false;
        return true;
      }
      const r=await client!.query({text:msg.sql,values:(msg.params||[]).map(value)});
      return {rows:r.rows,rowCount:r.rowCount??0};
    }catch(e:any){
      // Reconnect once after a dropped connection, never in the middle of a transaction.
      if(lost(e)){const retry=attempt===0&&!inTx;drop();if(retry)continue}
      throw e;
    }
  }
}

// One request at a time, in order, even if the main thread gave up on one and sent the next. Each reply carries
// its request's number so the main thread can tell a late reply from the one it is waiting for.
let queue=Promise.resolve();
port.on('message',msg=>{queue=queue.then(async()=>{
  let reply:any;
  try{reply={id:msg.id,result:await run(msg)}}
  catch(e:any){reply={id:msg.id,error:{message:String(e?.message||e),code:e?.code,constraint:e?.constraint}}}
  port.postMessage(reply);
  Atomics.store(signal,0,1);
  Atomics.notify(signal,0);
})});
