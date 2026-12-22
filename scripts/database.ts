import {Store,isPostgres} from '../backend/db.ts';
import {seed} from '../backend/seed.ts';
import {dump,pack,unpack,restore,verifyRestore,runBackup} from '../backend/backup.ts';
import {bucketFromEnv} from '../backend/object-store.ts';
import {existsSync,mkdirSync,renameSync,readFileSync,writeFileSync} from 'node:fs';
// Commands:
//   migrate | seed | reset --confirm-reset   (SQLite demo databases)
//   backup                                   SQLite file copy, or PostgreSQL dump → R2 → restore check
//   export <file.json.gz>                    write a portable backup of the current database
//   verify <file.json.gz>                    restore a backup into memory and compare checksums
//   copy --to <postgres-url>                 copy this database into an empty PostgreSQL database
const cmd=process.argv[2]||'migrate',target=process.env.DATABASE_URL||process.env.DATABASE_PATH||'data/client.sqlite';
const arg=(name:string)=>{const i=process.argv.indexOf(name);return i>0?process.argv[i+1]:undefined};
const safe=(url:string)=>url.replace(/\/\/([^:/@]+):[^@]*@/,'//$1:***@');
if(['seed','reset'].includes(cmd)&&(isPostgres(target)||target.replaceAll('\\','/').endsWith('client.sqlite')))throw Error('Use a separate demo database.');
if(cmd==='reset'){
 if(!process.argv.includes('--confirm-reset'))throw Error('Stop the app, then run npm run db:reset -- --confirm-reset. This archives existing prototype data.');
 mkdirSync('data/backups',{recursive:true});
 if(existsSync(target)){const backup='data/backups/crm-before-reset-'+Date.now()+'.sqlite';const existing=new Store(target);existing.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');existing.close();renameSync(target,backup);console.log('Previous database archived: '+backup)}
 const store=new Store(target);seed(store);store.close();console.log('Fresh internally consistent demo data seeded. Legacy JSON was not imported on reset.');
}else if(cmd==='backup'){
 const store=new Store(target);
 if(store.dialect==='postgres'){
  const r=await runBackup(store,{bucket:bucketFromEnv('R2_BACKUP_BUCKET'),url:target});
  console.log(JSON.stringify(r,null,1));store.close();if(!r.ok)process.exitCode=1;
 }else{mkdirSync('data/backups',{recursive:true});const dest='data/backups/crm-'+Date.now()+'.sqlite';store.db.prepare('VACUUM INTO ?').run(dest);store.close();console.log('Backup: '+dest)}
}else if(cmd==='export'){
 const file=process.argv[3];if(!file)throw Error('Name the backup file: export <file.json.gz>');
 const store=new Store(target),d=dump(store);store.close();writeFileSync(file,pack(d));
 console.log(`Exported ${Object.values(d.checksums).reduce((n,c)=>n+c.rows,0)} rows to ${file}`);
}else if(cmd==='verify'){
 const file=process.argv[3];if(!file)throw Error('Name the backup file: verify <file.json.gz>');
 const r=verifyRestore(unpack(readFileSync(file)));console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;
}else if(cmd==='copy'){
 const to=arg('--to');if(!to||!isPostgres(to))throw Error('Give the PostgreSQL target: copy --to postgres://…');
 const source=new Store(target),d=dump(source);source.close();
 const dest=new Store(to);
 try{
  const r=restore(dest,d);
  console.log(JSON.stringify({from:safe(target),to:safe(to),...r,tables:Object.fromEntries(Object.entries(d.checksums).filter(([,c])=>c.rows).map(([t,c])=>[t,c.rows]))},null,1));
  if(!r.ok)process.exitCode=1;
 }finally{dest.close()}
}else{const store=new Store(target);if(cmd==='seed')seed(store,existsSync('data/state.json')?'data/state.json':undefined);console.log('Database ready. Migration versions: '+store.db.prepare('SELECT version FROM migrations ORDER BY version').all().map((r:any)=>r.version).join(','));store.close()}
