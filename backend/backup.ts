// Logical backups that work on SQLite and PostgreSQL alike:
// dump every business table → gzip → separate R2 bucket → download it again →
// restore into an empty scratch schema → compare per-table checksums.
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash,randomUUID} from 'node:crypto';
import {Store,tables,isPostgres} from './db.ts';
import {putObject,getObject,type Bucket} from './object-store.ts';

/** Business tables in foreign-key order. Sessions are short-lived and left out; sign-in passwords are kept (as hashes). */
export const backupTables=[...tables,'imports','customer_stage','idempotency','migrations','stock_files','credentials'] as const;
const keyed:Record<string,string>={migrations:'version',idempotency:'id',stock_files:'id',credentials:'id'};
export type Dump={format:'sai-balaji-backup';version:1;createdAt:string;source:string;tables:Record<string,any[]>;checksums:Record<string,{rows:number;sha256:string}>;
 /** Each franchise's own database, by franchise id (backend/franchise.ts). */
 franchises?:Record<string,Dump>};
/** Franchise databases to include: [franchise id, its store]. */
export type FranchiseStores=()=>[string,Store][];

function rowsOf(store:Store,t:string){
  return (store.db.prepare(`SELECT * FROM ${t} ORDER BY ${keyed[t]||store.order}`).all() as any[]).map(r=>{
    const {seq,...row}=r;
    if(t==='stock_files')row.bytes=Buffer.from(row.bytes||[]).toString('base64');
    return Object.fromEntries(Object.entries(row).sort(([a],[b])=>a<b?-1:1));
  });
}
const checksum=(rows:any[])=>({rows:rows.length,sha256:createHash('sha256').update(rows.map(r=>JSON.stringify(r)).join('\n')).digest('hex')});

export function dump(store:Store):Dump{
  const data:Record<string,any[]>={},sums:Dump['checksums']={};
  for(const t of backupTables){data[t]=rowsOf(store,t);sums[t]=checksum(data[t])}
  return {format:'sai-balaji-backup',version:1,createdAt:new Date().toISOString(),source:store.dialect,tables:data,checksums:sums};
}
export const pack=(d:Dump)=>gzipSync(JSON.stringify(d));
export function unpack(bytes:Uint8Array):Dump{
  const d=JSON.parse(gunzipSync(bytes).toString('utf8'));
  if(d?.format!=='sai-balaji-backup'||d.version!==1)throw new Error('Not a Sai Balaji backup file');
  return d;
}

const count=(s:Store,t:string)=>Number((s.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as any).n);
/** True when the store holds only what the first start creates: the business settings, the owner (and their password) and the drafts location. */
export function onlyDefaults(s:Store){
  const ids=(t:string)=>(s.db.prepare(`SELECT id FROM ${t}`).all() as any[]).map(r=>r.id).join(',');
  return backupTables.every(t=>['settings','users','warehouses','migrations','credentials'].includes(t)||count(s,t)===0)
    &&['','business'].includes(ids('settings'))&&['','owner'].includes(ids('users'))&&['','owner'].includes(ids('credentials'))&&['','pending'].includes(ids('warehouses'));
}
/** Loads a dump into an empty store, keeping row order, then checks every table against the dump.
 * replaceDefaults also accepts a store that holds only first-start defaults, and removes them first. */
export function restore(target:Store,d:Dump,{replaceDefaults=false}={}){
  if(replaceDefaults){if(!onlyDefaults(target))throw new Error('This database already holds business data')}
  else{
    const filled=backupTables.filter(t=>t!=='migrations'&&count(target,t)>0);
    if(filled.length)throw new Error('Restore needs an empty database; found data in '+filled.join(', '));
  }
  target.tx(()=>{
    if(replaceDefaults)for(const t of ['sessions','credentials','settings','users','warehouses'])target.db.exec(`DELETE FROM ${t}`);
    target.db.exec('DELETE FROM migrations');
    for(const t of backupTables){
      const rows=d.tables[t]||[];
      if(!rows.length)continue;
      const cols=Object.keys(rows[0]);
      for(let i=0;i<rows.length;i+=100){
        const chunk=rows.slice(i,i+100);
        const values=chunk.flatMap(r=>cols.map(c=>t==='stock_files'&&c==='bytes'?Buffer.from(String(r[c]),'base64'):r[c]));
        target.db.prepare(`INSERT INTO ${t}(${cols.join(',')}) VALUES ${chunk.map(()=>'('+cols.map(()=>'?').join(',')+')').join(',')}`).run(...values);
      }
    }
  });
  return compare(d,dump(target));
}
export function compare(expected:Dump,actual:Dump){
  const mismatches=backupTables.filter(t=>{
    const a=expected.checksums[t]||checksum([]),b=actual.checksums[t];
    return a.rows!==b.rows||a.sha256!==b.sha256;
  });
  return {ok:mismatches.length===0,mismatches,rows:Object.values(actual.checksums).reduce((n,c)=>n+c.rows,0)};
}

/** Restores into a throwaway schema (PostgreSQL) or memory (SQLite), then removes it. */
export function verifyRestore(d:Dump,url?:string){
  const one=(x:Dump)=>{
    const schema='restore_check_'+randomUUID().replaceAll('-','').slice(0,12);
    const check=url&&isPostgres(url)?new Store(url,{schema}):new Store(':memory:');
    try{return restore(check,x)}
    finally{if(check.dialect==='postgres')try{check.db.exec(`DROP SCHEMA "${schema}" CASCADE`)}catch{}check.close()}
  };
  const result:{ok:boolean;mismatches:string[];rows:number}=one(d);
  // Every franchise's copy is restored and checked the same way.
  for(const [id,f] of Object.entries(d.franchises||{})){const r=one(f);result.rows+=r.rows;result.mismatches.push(...r.mismatches.map(t=>id+':'+t))}
  result.ok=!result.mismatches.length;
  return result;
}

export type BackupResult={id:string;at:string;ok:boolean;rows:number;bytes:number;uploaded:boolean;key?:string;verified:boolean;mismatches?:string[];note?:string;error?:string};

export async function runBackup(store:Store,{bucket,url,franchises}:{bucket:Bucket|null;url?:string;franchises?:FranchiseStores}):Promise<BackupResult>{
  const at=new Date().toISOString(),result:BackupResult={id:randomUUID(),at,ok:false,rows:0,bytes:0,uploaded:false,verified:false};
  try{
    const d=dump(store);
    const extra=franchises?franchises():[];
    if(extra.length)d.franchises=Object.fromEntries(extra.map(([id,s])=>[id,dump(s)]));
    const bytes=pack(d);
    result.bytes=bytes.length;
    let copy:Uint8Array=bytes;
    if(bucket){
      result.key=`database/${at.slice(0,4)}/${at.slice(5,7)}/sai-balaji-${at.replace(/[-:]/g,'').slice(0,15)}Z.json.gz`;
      await putObject(bucket,result.key,bytes,'application/gzip');
      copy=await getObject(bucket,result.key); // verify the copy that is actually stored
      result.uploaded=createHash('sha256').update(copy).digest('hex')===createHash('sha256').update(bytes).digest('hex');
      if(!result.uploaded)throw new Error('The stored backup does not match what was sent');
    }else result.note='R2 backup bucket not configured: verified locally only';
    const check=verifyRestore(unpack(copy),url);
    Object.assign(result,{verified:check.ok,rows:check.rows,mismatches:check.mismatches,ok:check.ok&&(result.uploaded||!bucket)});
  }catch(e){result.error=(e as Error).message}
  record(store,result);
  return result;
}

function record(store:Store,r:BackupResult){
  try{
    store.db.prepare('INSERT INTO backup_runs(id,data) VALUES(?,?)').run(r.id,JSON.stringify(r));
    const old=store.db.prepare(`SELECT id FROM backup_runs ORDER BY ${store.order} DESC LIMIT 1000 OFFSET 90`).all() as any[];
    for(const o of old)store.db.prepare('DELETE FROM backup_runs WHERE id=?').run(o.id);
  }catch(e){console.error(JSON.stringify({event:'backup_record_failed',message:(e as Error).message}))}
}
export const backupHistory=(store:Store,limit=10)=>(store.db.prepare(`SELECT data FROM backup_runs ORDER BY ${store.order} DESC LIMIT ${Math.min(90,Math.max(1,limit|0))}`).all() as any[]).map(r=>JSON.parse(r.data));
