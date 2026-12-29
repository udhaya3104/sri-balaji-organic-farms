import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Store} from '../backend/db.ts';
import {seed} from '../backend/seed.ts';
import {mobile,email,hashPassword,verifyPassword,deviceName,ensureOwnerLogin,setPassword,verifyLogin} from '../backend/auth.ts';
import {dump,verifyRestore} from '../backend/backup.ts';
process.env.NODE_ENV='test';
const {createApp}=await import('../backend/server.ts');

const WINDOWS='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

test('Mobile numbers, emails, password hashes and device names',()=>{
  assert.equal(mobile('+91 98765 43210'),'9876543210');assert.equal(mobile('09876543210'),'9876543210');assert.equal(mobile(''),'');
  assert.throws(()=>mobile('12345'),/10-digit/);assert.throws(()=>mobile('5876543210'),/10-digit/);
  assert.equal(email(' Owner@Farm.IN '),'owner@farm.in');assert.throws(()=>email('owner@farm'),/valid email/);
  const h=hashPassword('Farm@Test99');
  assert.match(h,/^scrypt\$16384\$/);assert.ok(!h.includes('Farm@Test99'));assert.notEqual(h,hashPassword('Farm@Test99'));
  assert.equal(verifyPassword('Farm@Test99',h),true);assert.equal(verifyPassword('farm@test99',h),false);
  assert.equal(deviceName(WINDOWS),'Chrome · Windows');assert.equal(deviceName(IPHONE),'Safari · iPhone');
});

test('First start gives the owner a sign-in from ADMIN_MOBILE and ADMIN_PASSWORD once',()=>{
  const s=new Store(':memory:');seed(s);
  try{
    assert.equal(ensureOwnerLogin(s,{}),'missing');
    assert.throws(()=>ensureOwnerLogin(s,{phone:'9876543210',password:'short'}),/at least 8/);
    assert.throws(()=>ensureOwnerLogin(s,{password:'long enough pass'}),/ADMIN_MOBILE/);
    assert.equal(ensureOwnerLogin(s,{phone:'98765 43210',password:'Farm@Test99'}),'created');
    assert.equal(s.get('users','owner').phone,'9876543210');
    assert.equal(verifyLogin(s,'9876543210','Farm@Test99')?.id,'owner');
    // Later starts ignore the variables, so a password changed in the app stays.
    assert.equal(ensureOwnerLogin(s,{phone:'9876543210',password:'something else 1'}),'kept');
    assert.equal(verifyLogin(s,'9876543210','something else 1'),null);
    assert.equal(ensureOwnerLogin(s,{password:'recovered pass 1',reset:true}),'reset');
    assert.equal(verifyLogin(s,'9876543210','recovered pass 1')?.id,'owner');
    s.update('users','sales',{phone:'9000000001'});
    assert.throws(()=>ensureOwnerLogin(s,{phone:'9000000001',password:'recovered pass 2',reset:true}),/already used/);
  }finally{s.close()}
});

async function server(){
  const store=new Store(':memory:');seed(store);
  store.update('users','owner',{phone:'9876543210',email:'owner@farm.in'});setPassword(store,'owner','Farm@Test99');
  const http=createApp(store,{demo:false,ipHeader:'cf-connecting-ip'}).listen(0,'127.0.0.1');
  await new Promise<void>(r=>http.once('listening',()=>r()));
  const base=`http://127.0.0.1:${(http.address() as any).port}`;
  let ip=0;
  // Each call comes from its own address so the per-address limit stays out of the way.
  const call=async(path:string,{method='GET',body,cookie='',csrf='',ua=WINDOWS,from}:{method?:string;body?:any;cookie?:string;csrf?:string;ua?:string;from?:string}={})=>{
    const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','User-Agent':ua,'CF-Connecting-IP':from||`198.51.100.${++ip%250}`,...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const set=r.headers.get('set-cookie');
    return {status:r.status,json:await r.json().catch(()=>({})) as any,cookie:set?set.split(';')[0]:''};
  };
  const signIn=async(login:string,password:string,opts:{ua?:string;force?:boolean;cookie?:string}={})=>call('/api/login',{method:'POST',body:{login,password,force:opts.force},ua:opts.ua,cookie:opts.cookie});
  const command=(who:{cookie:string;csrf:string},action:string,payload:any)=>call('/api/commands',{method:'POST',body:{action,payload},cookie:who.cookie,csrf:who.csrf});
  return {store,base,call,signIn,command,close:()=>new Promise<void>(r=>{http.close(()=>r());store.close()})};
}

test('Sign in with mobile number or email; wrong details get one message; repeated failures lock that login',async()=>{
  const s=await server();
  try{
    const first=await s.signIn('+91 98765 43210','Farm@Test99');assert.equal(first.status,200);
    let cookie=first.cookie;const again=async(login:string)=>{const r=await s.signIn(login,'Farm@Test99',{cookie});if(r.cookie)cookie=r.cookie;return r.status};
    assert.equal(await again('OWNER@farm.in'),200);
    const wrong=await s.signIn('9876543210','farm@test99'),nobody=await s.signIn('9000099999','Farm@Test99');
    assert.equal(wrong.status,401);assert.equal(nobody.status,401);assert.equal(wrong.json.error,nobody.json.error);
    assert.equal((await s.signIn('','x')).status,400);
    s.store.update('users','sales',{phone:'9000000001'});setPassword(s.store,'sales','sales-pass-1');s.store.update('users','sales',{active:false});
    assert.equal((await s.signIn('9000000001','sales-pass-1')).status,403);
    // 8 wrong passwords for one login, from different addresses, then even the right one waits.
    // (One wrong attempt above already counts: 7 in all, then a success resets the count.)
    for(let i=0;i<6;i++)assert.equal((await s.signIn('98765 43210','nope-nope')).status,401);
    assert.equal(await again('9876543210'),200);
    for(let i=0;i<8;i++)assert.equal((await s.signIn('9876543210','nope-nope')).status,401);
    assert.equal(await again('+919876543210'),429);
    assert.equal(await again('owner@farm.in'),200,'the email login is counted separately');
  }finally{await s.close()}
});

test('One login, one device: asks first, then signs the other device out; sign-out ends the session',async()=>{
  const s=await server();
  try{
    const a=await s.signIn('9876543210','Farm@Test99',{ua:WINDOWS});assert.equal(a.status,200);
    const aw=()=>s.call('/api/workspace?page=dashboard',{cookie:a.cookie});
    assert.equal((await aw()).status,200);
    const b=await s.signIn('9876543210','Farm@Test99',{ua:IPHONE});
    assert.equal(b.status,409);assert.equal(b.json.confirm,true);assert.equal(b.json.device,'Chrome · Windows');assert.ok(b.json.since>0);assert.equal(b.cookie,'');
    assert.equal((await aw()).status,200,'asking does not sign the first device out');
    const moved=await s.signIn('9876543210','Farm@Test99',{ua:IPHONE,force:true});assert.equal(moved.status,200);
    const kicked=await aw();assert.equal(kicked.status,401);assert.match(kicked.json.error,/another device/);
    assert.match((await s.call('/api/bootstrap',{cookie:a.cookie})).json.error,/another device/);
    // Signing in again in the same browser is not a second device.
    const again=await s.signIn('9876543210','Farm@Test99',{ua:IPHONE,cookie:moved.cookie});assert.equal(again.status,200);
    assert.equal((await s.call('/api/workspace?page=dashboard',{cookie:moved.cookie})).status,401);
    const boot=await s.call('/api/bootstrap',{cookie:again.cookie});assert.equal(boot.status,200);
    const sessions=s.store.db.prepare('SELECT device,ip,expires FROM sessions WHERE user_id=? AND expires>?').all('owner',Date.now()) as any[];
    assert.equal(sessions.length,1);assert.equal(sessions[0].device,'Safari · iPhone');assert.match(sessions[0].ip,/^198\.51\.100\./);
    assert.ok(s.store.all('audits').some(x=>x.action==='Signed in (other device signed out)'&&x.after.device==='Safari · iPhone'));
    assert.equal((await s.call('/api/logout',{method:'POST',cookie:again.cookie,csrf:boot.json.csrf})).status,200);
    assert.equal((await s.call('/api/workspace?page=dashboard',{cookie:again.cookie})).status,401);
    assert.equal((await s.signIn('9876543210','Farm@Test99',{ua:WINDOWS})).status,200,'nothing left open after signing out');
  }finally{await s.close()}
});

test('Sessions renew while in use',async()=>{
  const s=await server();
  try{
    const a=await s.signIn('9876543210','Farm@Test99');
    s.store.db.prepare('UPDATE sessions SET expires=? WHERE user_id=?').run(Date.now()+3600000,'owner');
    const r=await s.call('/api/workspace?page=dashboard',{cookie:a.cookie});assert.equal(r.status,200);assert.match(r.cookie,/^crm_session=/);
    const {expires}=s.store.db.prepare('SELECT expires FROM sessions WHERE user_id=? AND expires>?').get('owner',Date.now()) as any;
    assert.ok(expires>Date.now()+11*3600000);
  }finally{await s.close()}
});

test('Owner adds team members with mobile, password and role; passwords never leave the server',async()=>{
  const s=await server();
  try{
    const o=await s.signIn('9876543210','Farm@Test99');const owner={cookie:o.cookie,csrf:o.json.csrf};
    const add=await s.command(owner,'staff',{name:'Kavya',phone:'98400 12345',role:'Sales Staff',password:'kavya-pass-1',active:true});
    assert.equal(add.status,200);const kavya=add.json.result;
    assert.equal(kavya.phone,'9840012345');assert.equal(kavya.password,undefined);
    assert.equal((await s.command(owner,'staff',{name:'Copy',phone:'9840012345',role:'Sales Staff',active:true})).json.error,'This mobile number is already used by another team member');
    assert.match((await s.command(owner,'staff',{name:'Short',phone:'9840012346',role:'Sales Staff',password:'short',active:true})).json.error,/at least 8/);
    assert.match((await s.command(owner,'staff',{name:'Nobody',role:'Sales Staff',password:'long enough 1',active:true})).json.error,/login email/);
    // The plain password is nowhere in the database or in the workspace the browser gets.
    for(const t of ['users','audits','idempotency','credentials'])assert.ok(!JSON.stringify(s.store.db.prepare(`SELECT * FROM ${t}`).all()).includes('kavya-pass-1'),t);
    const team=await s.call('/api/workspace?page=staff',{cookie:owner.cookie});
    assert.equal(team.json.users.find((u:any)=>u.id===kavya.id).signIn,true);assert.equal(team.json.users.find((u:any)=>u.id==='sales').signIn,false);
    assert.ok(!/scrypt\$|kavya-pass-1/.test(JSON.stringify(team.json)));
    // Kavya signs in and sees only what her role allows.
    const k=await s.signIn('9840012345','kavya-pass-1',{ua:IPHONE});assert.equal(k.status,200);
    assert.equal((await s.call('/api/workspace?page=orders',{cookie:k.cookie})).status,200);
    assert.equal((await s.call('/api/workspace?page=staff',{cookie:k.cookie})).status,403);
    assert.equal((await s.command({cookie:k.cookie,csrf:k.json.csrf},'staff',{name:'Me',phone:'9840012399',role:'Owner',password:'escalate-1',active:true})).status,403);
    // A new password from the owner signs her out; only the new one works.
    assert.equal((await s.command(owner,'staff',{id:kavya.id,name:'Kavya',phone:'9840012345',role:'Sales Staff',password:'kavya-pass-2',active:true})).status,200);
    const out=await s.call('/api/workspace?page=orders',{cookie:k.cookie});assert.equal(out.status,401);assert.match(out.json.error,/password was changed/);
    assert.equal((await s.signIn('9840012345','kavya-pass-1')).status,401);
    const k2=await s.signIn('9840012345','kavya-pass-2');assert.equal(k2.status,200);
    // Editing without a password keeps it; switching the account off signs her out.
    assert.equal((await s.command(owner,'staff',{id:kavya.id,name:'Kavya R',phone:'9840012345',role:'Sales Staff',password:'',active:true})).status,200);
    assert.equal((await s.call('/api/workspace?page=orders',{cookie:k2.cookie})).status,200);
    assert.equal((await s.command(owner,'staff',{id:kavya.id,name:'Kavya R',phone:'9840012345',role:'Sales Staff',active:false})).status,200);
    assert.match((await s.call('/api/workspace?page=orders',{cookie:k2.cookie})).json.error,/switched off/);
    assert.equal((await s.signIn('9840012345','kavya-pass-2')).status,403);
    // The owner changing their own password stays signed in.
    assert.equal((await s.command(owner,'staff',{id:'owner',name:'Anandaraj',phone:'9876543210',role:'Owner',password:'Owner@2028',active:true})).status,200);
    assert.equal((await s.call('/api/workspace?page=staff',{cookie:owner.cookie})).status,200);
    // Backups carry the hashes, so a restore keeps everyone's sign-in.
    const d=dump(s.store);assert.equal(d.tables.credentials.length,2);assert.equal(verifyRestore(d).ok,true);
  }finally{await s.close()}
});

test('Team members sign in with the login email the owner sets; the email is not checked; the owner switches features per person',async()=>{
  const s=await server();
  try{
    const o=await s.signIn('9876543210','Farm@Test99');const owner={cookie:o.cookie,csrf:o.json.csrf};
    // Any login email works: no format check, stored in lower case, nothing sent.
    const add=await s.command(owner,'staff',{name:'Ravi',email:' Ravi.Counter ',role:'Sales Staff',password:'ravi-pass-1',active:true});
    assert.equal(add.status,200);const ravi=add.json.result;assert.equal(ravi.email,'ravi.counter');assert.equal(ravi.phone,'');assert.equal(ravi.access,null);
    assert.equal((await s.command(owner,'staff',{name:'Copy',email:'RAVI.counter',role:'Sales Staff',active:true})).json.error,'This email is already used by another team member');
    assert.match((await s.command(owner,'staff',{name:'Tiny',email:'ab',role:'Sales Staff',password:'long enough 1',active:true})).json.error,/3–100/);
    const r=await s.signIn('Ravi.Counter','ravi-pass-1');assert.equal(r.status,200);
    const ravi1={cookie:r.cookie,csrf:r.json.csrf};
    const ws=await s.call('/api/workspace?page=orders',{cookie:r.cookie});assert.equal(ws.status,200);
    assert.ok(ws.json.permissions.write.includes('orders'));assert.ok(!ws.json.permissions.view.includes('expenses'));
    assert.equal((await s.call('/api/workspace?page=expenses',{cookie:r.cookie})).status,403);
    // The owner turns POS billing to view only and opens Expenses (change) for Ravi; Team and Settings can never be given.
    const set=await s.command(owner,'staff',{id:ravi.id,name:'Ravi',email:'ravi.counter',role:'Sales Staff',active:true,
      access:{view:['customers','orders','inventory','expenses','staff','settings'],write:['customers','expenses','settings','purchases']}});
    assert.equal(set.status,200);
    assert.deepEqual(set.json.result.access,{view:['dashboard','customers','orders','inventory','expenses'],write:['customers','expenses']});
    const ws2=await s.call('/api/workspace?page=expenses',{cookie:r.cookie});assert.equal(ws2.status,200);
    assert.ok(ws2.json.permissions.write.includes('expenses'));assert.ok(!ws2.json.permissions.write.includes('orders'));
    assert.equal((await s.call('/api/workspace?page=staff',{cookie:r.cookie})).status,403);
    assert.equal((await s.call('/api/workspace?page=settings',{cookie:r.cookie})).status,403);
    assert.equal((await s.call('/api/workspace?page=follow-ups',{cookie:r.cookie})).status,403,'switched off for Ravi');
    // The server enforces it: billing is now view only.
    assert.equal((await s.command(ravi1,'checkout',{customerId:'x',items:[]})).status,403);
    // Editing without sending features keeps them; changing the role goes back to the new role's features.
    const again=await s.command(owner,'staff',{id:ravi.id,name:'Ravi K',email:'ravi.counter',role:'Sales Staff',active:true});
    assert.deepEqual(again.json.result.access.write,['customers','expenses']);
    const moved=await s.command(owner,'staff',{id:ravi.id,name:'Ravi K',email:'ravi.counter',role:'Accountant',active:true});
    assert.equal(moved.json.result.access,null);
    // Choosing exactly the role's features is stored as "follow the role".
    const role={view:['dashboard','customers','orders','inventory','follow-ups','whatsapp'],write:['customers','orders','follow-ups','whatsapp']};
    assert.equal((await s.command(owner,'staff',{id:ravi.id,name:'Ravi K',email:'ravi.counter',role:'Sales Staff',active:true,access:role})).json.result.access,null);
    // Saving the owner without a mobile number in the payload keeps the owner's mobile sign-in.
    assert.equal((await s.command(owner,'staff',{id:'owner',name:'Anandaraj',email:'owner@farm.in',role:'Owner',active:true,access:{view:[],write:[]}})).status,200);
    const own=s.store.get('users','owner') as any;assert.equal(own.phone,'9876543210');assert.equal(own.access,null);
    assert.equal((await s.call('/api/workspace?page=staff',{cookie:owner.cookie})).status,200);
  }finally{await s.close()}
});
