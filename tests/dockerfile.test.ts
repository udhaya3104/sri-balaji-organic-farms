import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {dirname,join,normalize} from 'node:path/posix';

// The API image copies backend/ whole but only the app files the server uses. A missing one stops the server
// starting in production (it happened once with dashboard-model.ts), so every app file the server imports,
// directly or through another, must be on the Dockerfile's copy line.
test('The API image copies every app file the server imports',()=>{
 const read=(f:string)=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
 const copied=new Set([...read('Dockerfile').matchAll(/\/app\/(src\/app\/[\w.-]+\.ts)\b/g)].map(m=>m[1]));
 const need=new Set<string>(),seen=new Set<string>();
 const walk=(f:string)=>{
  if(seen.has(f))return;seen.add(f);
  for(const m of read(f).matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+\.ts)'/g)){
   const g=normalize(join(dirname(f),m[1]));
   if(g.startsWith('src/'))need.add(g);
   walk(g);
  }
 };
 for(const f of readdirSync(new URL('../backend',import.meta.url)).filter(f=>f.endsWith('.ts')))walk('backend/'+f);
 assert.ok(need.size>0);
 assert.deepEqual([...need].filter(f=>!copied.has(f)),[],'add these to the COPY line in Dockerfile');
});
