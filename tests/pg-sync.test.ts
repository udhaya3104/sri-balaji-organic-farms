import test from 'node:test';
import assert from 'node:assert/strict';
import {PgSync} from '../backend/pg-sync.ts';

const url=process.env.TEST_DATABASE_URL;

// Seen live: one franchise's queries each got the answer meant for the query before (every minute the jobs failed
// with "Cannot read properties of undefined (reading '0')"). A reply that arrives after its call gave up must never
// be taken as the answer to the next call.
test('A query that outlives its wait does not shift the answers of later queries',{skip:!url&&'set TEST_DATABASE_URL to run on PostgreSQL'},()=>{
 const db=new PgSync(url!);
 try{
  assert.throws(()=>(db as any).call({op:'query',sql:'SELECT pg_sleep(0.6) AS slept',params:[]},150),/did not respond in time/);
  assert.deepEqual(db.prepare('SELECT 7 AS n').get(),{n:7});
  db.exec('BEGIN');
  assert.deepEqual(db.prepare('SELECT 8 AS n').all(),[{n:8}]);
  db.exec('ROLLBACK');
  assert.equal(db.prepare('SELECT 1 AS n WHERE false').get(),undefined);
 }finally{db.close()}
});
