import {Worker,MessageChannel,receiveMessageOnPort,type MessagePort} from 'node:worker_threads';

export type Statement={get(...p:any[]):any;all(...p:any[]):any[];run(...p:any[]):{changes:number}};
export type Driver={exec(sql:string):void;prepare(sql:string):Statement;close():void};

// SQLite-style "?" placeholders become $1, $2… (quoted text is left alone).
export function placeholders(sql:string){
  let n=0;
  return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\?/g,m=>m==='?'?'$'+(++n):m);
}

// Keeps the messages the rest of the code (and its tests) already expect from SQLite.
function failure(e:{message:string;code?:string;constraint?:string}){
  const message=e.code==='23505'?`UNIQUE constraint failed: ${e.constraint||'unique index'}`
    :e.code==='23503'?'FOREIGN KEY constraint failed'
    :e.code==='23514'?'CHECK constraint failed'
    :e.code==='23502'?'NOT NULL constraint failed':e.message;
  return Object.assign(new Error(message),{code:e.code?'PG_'+e.code:'PG_ERROR'});
}

/** Synchronous PostgreSQL access: one connection, used one statement at a time. */
export class PgSync implements Driver{
  private port:MessagePort;
  private worker:Worker;
  private signal=new Int32Array(new SharedArrayBuffer(4));
  private closed=false;
  private seq=0;
  constructor(url:string,schema?:string){
    const {port1,port2}=new MessageChannel();
    this.port=port1;
    this.worker=new Worker(new URL('./pg-worker.ts',import.meta.url),{workerData:{url,schema,flag:this.signal.buffer,port:port2},transferList:[port2]});
    this.worker.unref();
    this.call({op:'ready'},30000);
  }
  // Each request carries a number and the worker echoes it. A reply that is not this call's own (left over from
  // a call that gave up waiting) is skipped, so one slow query can never shift every later answer by one.
  private call(msg:any,timeout=60000){
    if(this.closed)throw new Error('Database connection is closed');
    const id=++this.seq,deadline=Date.now()+timeout;
    Atomics.store(this.signal,0,0);
    this.port.postMessage({...msg,id});
    for(;;){
      const reply=receiveMessageOnPort(this.port)?.message;
      if(reply){
        if(reply.id!==id){console.error(JSON.stringify({event:'db_stale_reply',expected:id,got:reply.id??null}));continue}
        if(reply.error)throw failure(reply.error);
        return reply.result;
      }
      const left=deadline-Date.now();
      if(left<=0||Atomics.wait(this.signal,0,0,left)==='timed-out')throw new Error('Database did not respond in time');
      // The worker posts its reply before raising the flag, so after clearing the flag the reply is already readable.
      Atomics.store(this.signal,0,0);
    }
  }
  exec(sql:string){this.call({op:'exec',sql})}
  prepare(sql:string):Statement{
    const text=placeholders(sql);
    const q=(params:any[])=>this.call({op:'query',sql:text,params});
    return {get:(...p)=>q(p).rows[0],all:(...p)=>q(p).rows,run:(...p)=>({changes:q(p).rowCount})};
  }
  close(){if(this.closed)return;try{this.call({op:'close'},10000)}finally{this.closed=true;this.worker.terminate()}}
}
