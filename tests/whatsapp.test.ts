import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import {Store} from '../backend/db.ts';
import {initialize,importRecords} from '../backend/import-client.ts';
import {setPassword} from '../backend/auth.ts';
import {Tenants} from '../backend/franchise.ts';
import {useNetwork,seal,unseal,waNumber,pump,windowOpen} from '../backend/whatsapp.ts';
import {sniff} from '../backend/whatsapp-routes.ts';
process.env.NODE_ENV='test';
const {createApp}=await import('../backend/server.ts');

// Made-up credentials: the same shapes as Meta's, nothing real.
const SECRET='0123456789abcdef0123456789abcdef',TOKEN='EAA'+'x'.repeat(60)+'Q9zK',WABA='999888777',PHONE_ID='111222333444';
const APP_ID='424242424242';
// Meta, played by the test: every call the server makes is recorded here.
const calls:{url:string;method:string;body:any}[]=[];
useNetwork(async(input:any,init:any={})=>{
 const url=String(input),method=init.method||'GET',body=typeof init.body==='string'?JSON.parse(init.body):null;calls.push({url,method,body});
 const json=(d:any,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});
 if(url.endsWith(`${PHONE_ID}/messages`)){
  if(body.to==='919000000099')return json({error:{code:131026,message:'Message undeliverable'}},400);
  return json({messaging_product:'whatsapp',contacts:[{wa_id:body.to}],messages:[{id:'wamid.out'+calls.length}]});
 }
 if(url.includes(`${WABA}/phone_numbers`))return json({data:[{id:PHONE_ID,display_phone_number:'+91 93600 00000'}]});
 if(url.includes(`${WABA}/subscribed_apps`))return json({success:true});
 if(url.includes(`${WABA}/message_templates`)&&method==='POST')return json({id:'7770'+calls.length,status:'PENDING',category:body.category});
 if(url.includes(`${WABA}/message_templates`)&&method==='DELETE')return json({success:true});
 if(url.includes(`/${APP_ID}/uploads?`)&&method==='POST')return json({id:'upload:abc123'});
 if(url.endsWith('/upload:abc123'))return init.headers?.Authorization==='OAuth '+TOKEN&&init.headers?.file_offset==='0'&&init.body?.length>0?json({h:'4::sample-handle'}):json({error:{code:190,message:'bad upload'}},400);
 if(url.includes(`${WABA}/message_templates`))return json({data:[{id:'555',name:'bill_ready',language:'en',status:'APPROVED',category:'UTILITY',components:[{type:'BODY',text:'Hi {{1}}'}]}]});
 if(url.includes(`/${PHONE_ID}?fields=`))return json({display_phone_number:'+91 93600 00000',verified_name:'Sai Balaji Organic Farms',quality_rating:'GREEN'});
 if(url.includes(`/${WABA}?fields=`))return json({name:'Sai Balaji'});
 return json({error:{code:100,message:'unexpected '+url}},400);
});

async function server(){
 const store=new Store(':memory:');initialize(store);
 store.update('users','owner',{phone:'9876543210',email:'owner@farm.in'});setPassword(store,'owner','Farm@Test99');
 const tenants=new Tenants(store);
 const http=createApp(store,{demo:false,ipHeader:'cf-connecting-ip',tenants}).listen(0,'127.0.0.1');
 await new Promise<void>(r=>http.once('listening',()=>r()));
 const base=`http://127.0.0.1:${(http.address() as any).port}`;let ip=0;
 const call=async(path:string,{method='GET',body,cookie='',csrf='',headers={}}:{method?:string;body?:any;cookie?:string;csrf?:string;headers?:Record<string,string>}={})=>{
  const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','CF-Connecting-IP':`198.51.100.${++ip%250}`,...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()}:{}),...headers},...(body!==undefined?{body:Buffer.isBuffer(body)?new Uint8Array(body):typeof body==='string'?body:JSON.stringify(body)}:{})});
  const set=r.headers.get('set-cookie'),raw=await r.text();let json:any={};try{json=JSON.parse(raw)}catch{/* text */}
  return {status:r.status,json,text:raw,cookie:set?set.split(';')[0]:''};
 };
 const signIn=async(login:string,password='Farm@Test99')=>{const r=await call('/api/login',{method:'POST',body:{login,password,force:true}});return {cookie:r.cookie,csrf:r.json.csrf as string}};
 // Meta's webhook call, signed like Meta signs it.
 const hook=(payload:any,secret=SECRET)=>{const raw=JSON.stringify(payload);return call('/api/whatsapp/webhook',{method:'POST',body:raw,headers:{'X-Hub-Signature-256':'sha256='+createHmac('sha256',secret).update(raw).digest('hex')}})};
 const close=async()=>{await new Promise(r=>setTimeout(r,20));await pump(store).catch(()=>{});await new Promise<void>(r=>{http.close(()=>r());tenants.close();store.close()})};
 return {store,tenants,call,signIn,hook,close};
}
const change=(field:string,value:any)=>({object:'whatsapp_business_account',entry:[{id:WABA,changes:[{field,value}]}]});
const incoming=(from:string,id:string,text:string,name='')=>change('messages',{messaging_product:'whatsapp',metadata:{phone_number_id:PHONE_ID},contacts:[{wa_id:from,profile:{name}}],messages:[{from,id,timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:text}}]});
const status=(id:string,st:string,recipient:string,pricing?:any,errors?:any)=>change('messages',{messaging_product:'whatsapp',metadata:{phone_number_id:PHONE_ID},statuses:[{id,status:st,timestamp:String(Math.floor(Date.now()/1000)),recipient_id:recipient,...(pricing?{pricing}:{}),...(errors?{errors}:{})}]});

test('Secrets are sealed, numbers get the country code, files are known by their bytes',()=>{
 const sealed=seal(TOKEN);assert.notEqual(sealed,TOKEN);assert.ok(!sealed.includes(TOKEN));assert.equal(unseal(sealed),TOKEN);
 assert.equal(waNumber('98765 43210'),'919876543210');assert.equal(waNumber('+91 98765 43210'),'919876543210');assert.equal(waNumber('098765 43210'),'919876543210');
 assert.throws(()=>waNumber('123'),/country code/);
 assert.equal(sniff(Buffer.from('%PDF-1.7 ...'),'bill.pdf')?.type,'document');
 assert.equal(sniff(Buffer.from([0xff,0xd8,0xff,0xe0,0,0]),'x.jpg')?.mime,'image/jpeg');
 assert.equal(sniff(Buffer.from('OggS\0\x02'),'voice.ogg')?.type,'audio');
 assert.equal(sniff(Buffer.from('MZ\x90\0'),'virus.exe'),null,'anything else is refused');
});

test('WhatsApp: webhook check, secrets kept back, chats go to the right outlet, replies, ticks and usage',async()=>{
 const s=await server();
 try{
  const hq=await s.signIn('9876543210');
  let cfg=await s.call('/api/whatsapp/config',{cookie:hq.cookie});
  assert.equal(cfg.status,200,cfg.json.error);
  assert.match(cfg.json.webhookUrl,/^http:\/\/127\.0\.0\.1:\d+\/api\/whatsapp\/webhook$/);
  const verify=cfg.json.verifyToken;assert.match(verify,/^sbof-/);

  // Meta's "Verify and save": only the right verify token gets the challenge back.
  assert.equal((await s.call('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42')).status,403);
  const ok=await s.call(`/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${verify}&hub.challenge=1158201444`);
  assert.equal(ok.status,200);assert.equal(ok.text,'1158201444');
  // Until the App Secret is saved, updates are turned away so Meta sends them again later.
  assert.equal((await s.hook(incoming('919000000001','wamid.early','hi'))).status,503);

  const saved=await s.call('/api/whatsapp/config',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{wabaId:WABA,phoneNumberId:PHONE_ID,accessToken:TOKEN,appSecret:SECRET}});
  assert.equal(saved.status,200,saved.json.error);
  assert.ok(!saved.text.includes(TOKEN)&&!saved.text.includes(SECRET),'the browser never gets the token or the App Secret back');
  assert.equal(saved.json.token.hint,'Q9zK');assert.equal(saved.json.ready,true);
  assert.ok(!JSON.stringify(s.store.get('wa_config','main')).includes(TOKEN),'stored encrypted');
  assert.equal((await s.call('/api/whatsapp/config',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{appSecret:'short'}})).status,400);
  assert.ok(!s.store.recent('audits',5).some(a=>JSON.stringify(a).includes(TOKEN)),'nor does the activity log');

  const check=await s.call('/api/whatsapp/config/check',{method:'POST',cookie:hq.cookie,csrf:hq.csrf});
  assert.equal(check.status,200,check.json.error);assert.equal(check.json.result.ok,true,JSON.stringify(check.json.result));
  assert.ok(calls.some(c=>c.url.endsWith(`${WABA}/subscribed_apps`)&&c.method==='POST'),'the app is subscribed to the account');
  assert.equal(s.store.get('wa_templates','555').status,'APPROVED');

  // A franchise with a customer of its own.
  const made=await s.call('/api/commands',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{action:'franchise',payload:{name:'Porur',person:'Kumar',phone:'9123456780',area:'Porur',password:'Farm@Test99'}}});
  assert.equal(made.status,200,made.json.error);const porur=made.json.result.id;
  const fo=await s.signIn('merchant.porur');
  const cu=await s.call('/api/commands',{method:'POST',cookie:fo.cookie,csrf:fo.csrf,body:{action:'customer',payload:{name:'Lakshmi Stores',phone:'9000000001',area:'Porur',category:'Shop'}}});
  assert.equal(cu.status,200,cu.json.error);

  assert.equal((await s.hook(incoming('919000000001','wamid.in1','Need 2 trays','Lakshmi'),'f'.repeat(32))).status,401,'a wrong signature is refused');
  assert.equal((await s.hook(incoming('919000000001','wamid.in1','Need 2 trays','Lakshmi'))).status,200);
  assert.equal((await s.hook(incoming('919000000001','wamid.in1','Need 2 trays','Lakshmi'))).status,200,'Meta sending it again is fine');
  assert.equal((await s.hook(incoming('919000000002','wamid.in2','Price?','New person'))).status,200);

  const all=(await s.call('/api/whatsapp/chats',{cookie:hq.cookie})).json.chats;
  assert.equal(all.length,2,'Head Office\'s owner sees every outlet');
  const lak=all.find((c:any)=>c.id==='919000000001'),stranger=all.find((c:any)=>c.id==='919000000002');
  assert.equal(lak.outlet,porur,'the chat goes to the outlet that knows the customer');assert.equal(lak.name,'Lakshmi Stores');assert.equal(lak.unread,1,'one message, counted once');
  assert.equal(stranger.outlet,'main');assert.equal(stranger.newEnquiry,true);
  const mine=(await s.call('/api/whatsapp/chats',{cookie:fo.cookie})).json.chats;
  assert.deepEqual(mine.map((c:any)=>c.id),['919000000001'],'a franchise sees only its own chats');
  assert.equal((await s.call('/api/whatsapp/chats/919000000002',{cookie:fo.cookie})).status,404);
  assert.equal((await s.call('/api/whatsapp/summary',{cookie:fo.cookie})).json.unread,1);
  assert.equal((await s.call('/api/whatsapp/config',{cookie:fo.cookie})).status,403,'settings are Head Office\'s owner only');

  // The franchise answers, quoting the customer's message; it goes out from the one number.
  const reply=await s.call('/api/whatsapp/chats/919000000001/send',{method:'POST',cookie:fo.cookie,csrf:fo.csrf,body:{body:'Yes, sending today',replyTo:'wamid.in1'}});
  assert.equal(reply.status,200,reply.json.error);
  await pump(s.store);
  const out=calls.filter(c=>c.url.endsWith(`${PHONE_ID}/messages`)).at(-1)!;
  assert.equal(out.body.to,'919000000001');assert.equal(out.body.context.message_id,'wamid.in1');assert.equal(out.body.text.body,'Yes, sending today');
  const sentMsg=s.store.get('wa_messages',reply.json.message.id);assert.equal(sentMsg.status,'accepted');assert.ok(sentMsg.wamid);
  assert.equal(s.store.get('wa_contacts','919000000001').unread,0,'answering reads the chat');

  // Ticks from Meta, and what it charges.
  await s.hook(status(sentMsg.wamid,'sent','919000000001',{billable:false,pricing_model:'PMP',category:'service'}));
  await s.hook(status(sentMsg.wamid,'read','919000000001'));
  await s.hook(status(sentMsg.wamid,'delivered','919000000001'));
  const ticked=s.store.get('wa_messages',sentMsg.id);assert.equal(ticked.status,'read','a late "delivered" does not undo "read"');
  const test1=await s.call('/api/whatsapp/config/test',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{to:'9000000003'}});
  assert.equal(test1.status,200,test1.json.error);assert.equal(test1.json.message.status,'accepted');
  assert.equal(calls.filter(c=>c.url.endsWith(`${PHONE_ID}/messages`)).at(-1)!.body.template.name,'hello_world');
  await s.hook(status(test1.json.message.wamid,'delivered','919000000003',{billable:true,pricing_model:'PMP',category:'utility'}));
  const usage=(await s.call('/api/whatsapp/usage',{cookie:hq.cookie})).json.rows;
  const porurRows=usage.filter((u:any)=>u.outlet===porur),hqRows=usage.filter((u:any)=>u.outlet==='main');
  assert.equal(porurRows.find((u:any)=>u.category==='received').received,1);
  const service=porurRows.find((u:any)=>u.category==='service');assert.equal(service.sent,1);assert.equal(service.read,1);assert.equal(service.free,1);
  const utility=hqRows.find((u:any)=>u.category==='utility');assert.equal(utility.billable,1);assert.equal(utility.cost,1150,'₹0.115 a utility message');

  // After 24 hours only a template may go; STOP switches the number off.
  s.store.update('wa_contacts','919000000002',{lastInboundAt:new Date(Date.now()-2*86400000).toISOString()});
  assert.equal(windowOpen(s.store.get('wa_contacts','919000000002')),false);
  assert.equal((await s.call('/api/whatsapp/chats/919000000002/send',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{body:'Hello?'}})).status,409);
  await s.hook(incoming('919000000001','wamid.in3','STOP'));
  assert.equal(s.store.get('wa_contacts','919000000001').optedOut,true);
  assert.match((await s.call('/api/whatsapp/chats/919000000001/send',{method:'POST',cookie:fo.cookie,csrf:fo.csrf,body:{body:'Offer!'}})).json.error,/STOP/);

  // A failure is logged, and Head Office's owner gets a red count until it is opened.
  const early=(await s.call('/api/whatsapp/events?level=error',{cookie:hq.cookie})).json.events.map((e:any)=>e.title);
  assert.ok(early.some((t:string)=>/App Secret is not saved/.test(t))&&early.some((t:string)=>/signature did not match/.test(t)),'the missing secret and the bad signature were logged');
  await s.call('/api/whatsapp/events/seen',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{}});
  await s.hook(status(test1.json.message.wamid,'failed','919000000003',null,[{code:131026,title:'Message undeliverable'}]));
  let sum=(await s.call('/api/whatsapp/summary',{cookie:hq.cookie})).json;assert.equal(sum.alerts,1);assert.equal(sum.connected,true);
  const events=(await s.call('/api/whatsapp/events?level=error',{cookie:hq.cookie})).json.events;
  assert.match(events[0].detail,/could not deliver/i);
  await s.call('/api/whatsapp/events/seen',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{}});
  sum=(await s.call('/api/whatsapp/summary',{cookie:hq.cookie})).json;assert.equal(sum.alerts,0);

  // Looking inside Porur from Head Office shows its chats, read only.
  await s.call('/api/franchises/view',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{id:porur}});
  assert.deepEqual((await s.call('/api/whatsapp/chats',{cookie:hq.cookie})).json.chats.map((c:any)=>c.id),['919000000001']);
  assert.equal((await s.call('/api/whatsapp/chats/919000000001/send',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{body:'x'}})).status,403);
 }finally{await s.close()}
});

test('A template is filled in: heading photo, message blanks and a link button; a missing blank is refused',async()=>{
 const {buildTemplate,templateNeeds}=await import('../backend/whatsapp.ts');
 const t={id:'9',name:'bill_ready',language:'en',status:'APPROVED',category:'UTILITY',components:[
  {type:'HEADER',format:'IMAGE'},{type:'BODY',text:'Vanakkam {{1}}, your bill {{2}} from {{3}} is ready.'},{type:'FOOTER',text:'Sai Balaji Organic Farms'},
  {type:'BUTTONS',buttons:[{type:'URL',text:'View bill',url:'https://saibalaji.socialmm.in/b/{{1}}'},{type:'QUICK_REPLY',text:'Thanks'}]}]};
 const need=templateNeeds(t);
 assert.deepEqual(need.body.vars,['1','2','3']);assert.equal(need.header?.format,'IMAGE');assert.deepEqual(need.buttons[0].vars,['1']);
 const built=buildTemplate(t,{header:{localId:'file-1',name:'bill.jpg'},body:{'1':'Ravi','2':'SB-P-0142','3':'Porur'},buttons:{'0':'abc123'}});
 assert.deepEqual(built.components,[{type:'body',parameters:[{type:'text',text:'Ravi'},{type:'text',text:'SB-P-0142'},{type:'text',text:'Porur'}]},{type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:'abc123'}]}]);
 assert.equal(built.header?.localId,'file-1');assert.match(built.preview,/Vanakkam Ravi, your bill SB-P-0142 from Porur is ready\./);
 assert.throws(()=>buildTemplate(t,{header:{localId:'f'},body:{'1':'Ravi','2':'','3':'x'},buttons:{'0':'a'}}),/Fill in the message \{\{2\}\}/);
 assert.throws(()=>buildTemplate({...t,status:'PENDING'},{}),/not approved/);
 const named=buildTemplate({id:'n',name:'hi',language:'ta',status:'APPROVED',category:'MARKETING',format:'NAMED',components:[{type:'BODY',text:'Hi {{customer}}'}]},{body:{customer:'Lakshmi'}});
 assert.deepEqual(named.components[0].parameters[0],{type:'text',text:'Lakshmi',parameter_name:'customer'});
});

test('Head Office\'s owner makes a template: checked like Meta checks, sample photo uploaded, approved by the webhook, deleted',async()=>{
 const s=await server();
 try{
  const hq=await s.signIn('9876543210');
  const saved=await s.call('/api/whatsapp/config',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{wabaId:WABA,phoneNumberId:PHONE_ID,accessToken:TOKEN,appSecret:SECRET}});
  assert.equal(saved.status,200,saved.json.error);
  const make=(body:any)=>s.call('/api/whatsapp/templates',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body});
  const base={name:'Weekly Offer',category:'MARKETING',language:'en',body:'Hi {{customer_name}}, this week at {{outlet_name}}: {{offer}}. Call us to order.',
   examples:{customer_name:'Ravi',outlet_name:'Porur',offer:'10% off'},footer:'Sai Balaji Organic Farms',buttons:[{type:'QUICK_REPLY',text:'Stop offers'}]};
  // Meta's rules, said plainly before anything is sent.
  assert.match((await make({...base,body:'{{customer_name}}, hello there friend'})).json.error,/starts or ends with a blank/);
  assert.match((await make({...base,body:'Hello {{customer_name}} {{offer}} today and more words here'})).json.error,/one word between two blanks/);
  assert.match((await make({...base,examples:{customer_name:'Ravi'}})).json.error,/example for \{\{outlet_name\}\}/);
  assert.match((await make({...base,body:'Hi {{Customer}}, welcome to the farm shop today.'})).json.error,/small letters/);
  assert.match((await make({...base,body:'Hi {{1}}, you owe {{3}} at the shop today.',examples:{'1':'a','3':'b'}})).json.error,/in order/);
  assert.match((await make({...base,category:'AUTHENTICATION'})).json.error,/Utility|Marketing/);
  // A photo template needs the App ID (Meta's upload) and a sample photo.
  const jpeg=Buffer.from([0xff,0xd8,0xff,0xe0,...Buffer.from('fake jpeg body')]);
  const up=await s.call('/api/whatsapp/files?name=offer.jpg',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:jpeg,headers:{'Content-Type':'application/octet-stream'}});
  assert.equal(up.status,200,up.json.error);
  const photo={...base,header:{format:'IMAGE',localId:up.json.localId}};
  assert.match((await make(photo)).json.error,/App ID/);
  assert.equal(calls.filter(c=>c.url.includes('/message_templates')&&c.method==='POST').length,0,'nothing reached Meta while the checks failed');
  assert.equal((await s.call('/api/whatsapp/config',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{appId:APP_ID}})).status,200);
  const made=await make(photo);
  assert.equal(made.status,200,made.json.error);
  const sent=calls.filter(c=>c.url.endsWith(`${WABA}/message_templates`)&&c.method==='POST').at(-1)!.body;
  assert.equal(sent.name,'weekly_offer');assert.equal(sent.parameter_format,'NAMED');
  assert.deepEqual(sent.components[0],{type:'HEADER',format:'IMAGE',example:{header_handle:['4::sample-handle']}});
  assert.deepEqual(sent.components[1].example,{body_text_named_params:[{param_name:'customer_name',example:'Ravi'},{param_name:'outlet_name',example:'Porur'},{param_name:'offer',example:'10% off'}]});
  assert.deepEqual(sent.components.at(-1),{type:'BUTTONS',buttons:[{type:'QUICK_REPLY',text:'Stop offers'}]});
  const id=made.json.template.id;assert.equal(made.json.template.status,'PENDING');
  assert.match((await make(photo)).json.error,/exists already/,'the same name and language twice is refused');
  // Meta approves it on the webhook; it is then sent with its own sample photo unless another is chosen.
  assert.equal((await s.hook(change('message_template_status_update',{event:'APPROVED',message_template_id:id,message_template_name:'weekly_offer',message_template_language:'en',reason:'NONE'}))).status,200);
  const t=s.store.get('wa_templates',id);assert.equal(t.status,'APPROVED');
  const {buildTemplate}=await import('../backend/whatsapp.ts');
  const built=buildTemplate(t,{body:{customer_name:'Lakshmi',outlet_name:'Porur',offer:'free delivery'}});
  assert.equal(built.header?.localId,up.json.localId);assert.match(built.preview,/Hi Lakshmi, this week at Porur: free delivery\./);
  // "Stop offers" turns off marketing only; the chat still gets answers, bills and updates.
  assert.equal((await s.hook(incoming('919840011111','wamid.so1','Stop offers','Ravi'))).status,200);
  const chat=s.store.get('wa_contacts','919840011111');assert.equal(chat.offersOff,true);assert.ok(!chat.optedOut);
  const offer=await s.call('/api/whatsapp/chats/919840011111/template',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{templateId:id,input:{body:{customer_name:'Ravi',outlet_name:'HQ',offer:'10% off'}}}});
  assert.equal(offer.status,409);assert.match(offer.json.error,/turned off offers/);
  assert.equal((await s.call('/api/whatsapp/chats/919840011111/send',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{body:'Done, no more offers.'}})).status,200);
  const list=await s.call('/api/whatsapp/templates',{cookie:hq.cookie});
  assert.equal(list.json.canMake,true);assert.deepEqual(list.json.templates[0].needs.body.examples,{customer_name:'Ravi',outlet_name:'Porur',offer:'10% off'});
  // Delete: at Meta, then here.
  const gone=await s.call('/api/whatsapp/templates/'+id,{method:'DELETE',cookie:hq.cookie,csrf:hq.csrf});
  assert.equal(gone.status,200,gone.json.error);
  assert.ok(calls.some(c=>c.method==='DELETE'&&c.url.includes(`message_templates?name=weekly_offer&hsm_id=${id}`)));
  assert.equal(s.store.get('wa_templates',id).status,'DELETED');
  assert.ok(!(await s.call('/api/whatsapp/templates',{cookie:hq.cookie})).json.templates.some((x:any)=>x.id===id));
 }finally{await s.close()}
});

test('Bulk messages: only customers who agreed, each from their own outlet; pause, resume, cancel; quiet hours',async()=>{
 const s=await server();
 try{
  const hq=await s.signIn('9876543210');
  assert.equal((await s.call('/api/whatsapp/config',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{wabaId:WABA,phoneNumberId:PHONE_ID,accessToken:TOKEN,appSecret:SECRET,quietStart:21,quietEnd:8}})).status,200);
  s.store.add('wa_templates',{id:'t-offer',name:'weekly_offer',language:'en',status:'APPROVED',category:'MARKETING',format:'NAMED',components:[{type:'BODY',text:'Hi {{customer_name}}, {{offer}} at {{outlet_name}}. Call {{outlet_phone}} to order.'}]});
  const customer=async(who:{cookie:string;csrf:string},payload:any)=>{const r=await s.call('/api/commands',{method:'POST',cookie:who.cookie,csrf:who.csrf,body:{action:'customer',payload:{category:'Test',...payload}}});assert.equal(r.status,200,r.json.error);return r.json.result};
  await customer(hq,{name:'Ravi',phone:'9000000011',area:'Anna Nagar, Chennai',consent:true});
  const meena=await customer(hq,{name:'Meena',phone:'9000000012',area:'Anna Nagar',consent:false});
  await customer(hq,{name:'Stopper',phone:'9000000013',consent:true});
  await customer(hq,{name:'No Offers',phone:'9000000014',consent:true});
  const made=await s.call('/api/commands',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{action:'franchise',payload:{name:'Porur',person:'Kumar',phone:'9123456780',area:'Porur',password:'Farm@Test99'}}});
  const porur=made.json.result.id,fo=await s.signIn('merchant.porur');
  await customer(fo,{name:'Lakshmi',phone:'9000000021',area:'Porur',consent:true});
  assert.equal((await s.hook(incoming('919000000013','wamid.b1','STOP'))).status,200);
  assert.equal((await s.hook(incoming('919000000014','wamid.b2','Stop offers'))).status,200);

  const aud={categories:['Test']};
  const pre=(await s.call('/api/whatsapp/bulk/preview',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{templateId:'t-offer',audience:aud}})).json;
  assert.equal(pre.count,2,JSON.stringify(pre));assert.deepEqual(pre.skipped,{notAgreed:1,stopped:1,offersOff:1,noNumber:0,twice:0});
  assert.equal(pre.estimate.total,2*8631,'two marketing messages at the set rate');
  const frPre=(await s.call('/api/whatsapp/bulk/preview',{method:'POST',cookie:fo.cookie,csrf:fo.csrf,body:{templateId:'t-offer',audience:{}}})).json;
  assert.deepEqual(frPre.byOutlet.map((o:any)=>o.id),[porur],'a franchise reaches only its own customers');

  const input={body:{customer_name:'@name',offer:'10% off trays',outlet_name:'@outlet',outlet_phone:'@outletPhone'}};
  const sent=await s.call('/api/whatsapp/bulk',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{templateId:'t-offer',input,audience:aud,name:'Pongal offer'}});
  assert.equal(sent.status,200,sent.json.error);
  const id=sent.json.bulk.id,msgs=s.store.all('wa_messages').filter(m=>m.bulkId===id);
  assert.equal(msgs.length,2);
  const lak=msgs.find(m=>m.waId==='919000000021')!;
  assert.equal(lak.outlet,porur,'the franchise customer gets it from Porur');assert.match(lak.body,/Hi Lakshmi, 10% off trays at Porur\. Call 9123456780 to order\./);
  await pump(s.store);
  const out=calls.filter(c=>c.url.endsWith(`${PHONE_ID}/messages`)&&c.body?.to==='919000000021').at(-1)!;
  assert.deepEqual(out.body.template.components[0].parameters.find((x:any)=>x.parameter_name==='outlet_name'),{type:'text',text:'Porur',parameter_name:'outlet_name'});
  let list=(await s.call('/api/whatsapp/bulk',{cookie:hq.cookie})).json.bulk;
  assert.equal(list[0].status,'done');assert.equal(list[0].counts.sent,2);
  assert.equal((await s.call('/api/whatsapp/bulk',{cookie:fo.cookie})).json.bulk.length,1,'the franchise sees the send that reached its customers');

  // Later: pause holds the queue, resume puts it back, cancel drops what is left.
  const later=new Date(Date.now()+3*3600000).toISOString();
  const second=(await s.call('/api/whatsapp/bulk',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{templateId:'t-offer',input,audience:aud,due:later}})).json.bulk;
  assert.equal(second.status,'scheduled');
  const q=()=>s.store.all('wa_messages').filter(m=>m.bulkId===second.id);
  assert.ok(q().every(m=>m.queue>=later.slice(0,13)||m.queue>new Date().toISOString()),'queued for later');
  assert.equal((await s.call(`/api/whatsapp/bulk/${second.id}/pause`,{method:'POST',cookie:hq.cookie,csrf:hq.csrf})).status,200);
  assert.ok(q().every(m=>m.queue===null&&m.status==='queued'));
  assert.equal((await s.call(`/api/whatsapp/bulk/${second.id}/resume`,{method:'POST',cookie:hq.cookie,csrf:hq.csrf})).status,200);
  assert.ok(q().every(m=>m.queue));
  assert.equal((await s.call(`/api/whatsapp/bulk/${second.id}/cancel`,{method:'POST',cookie:hq.cookie,csrf:hq.csrf})).status,200);
  assert.ok(q().every(m=>m.status==='cancelled'&&m.queue===null));
  list=(await s.call('/api/whatsapp/bulk',{cookie:hq.cookie})).json.bulk;
  assert.equal(list.find((b:any)=>b.id===second.id).counts.cancelled,2);
  assert.equal((await s.call(`/api/whatsapp/bulk/${second.id}/resume`,{method:'POST',cookie:hq.cookie,csrf:hq.csrf})).status,400,'a cancelled send stays cancelled');

  // Marking as agreed: only the owner, and the customer's version moves on so an open form cannot undo it.
  const before=s.store.get('customers',meena.id).version||0;
  const agreed=await s.call('/api/whatsapp/bulk/agree',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{audience:{categories:['Test'],outlets:['main']}}});
  assert.equal(agreed.status,200,agreed.json.error);assert.equal(agreed.json.changed,1);
  assert.equal(s.store.get('customers',meena.id).consent,true);assert.equal(s.store.get('customers',meena.id).version,before+1);

  // Quiet hours (India time): 10:30 pm waits for 8 am; 10:30 am goes.
  const {afterQuiet}=await import('../backend/whatsapp-bulk.ts');
  assert.equal(afterQuiet(s.store,'2027-01-02T17:00:00.000Z'),'2027-01-03T02:30:00.000Z');
  assert.equal(afterQuiet(s.store,'2027-01-02T05:00:00.000Z'),'2027-01-02T05:00:00.000Z');
  assert.equal(afterQuiet(s.store,'2027-01-02T20:00:00.000Z'),'2027-01-03T02:30:00.000Z','1:30 am waits for the same morning');
 }finally{await s.close()}
});

test('Automatic messages: the bill after a counter sale, not twice; nothing without consent; reminders once a day',async()=>{
 const s=await server();
 try{
  const hq=await s.signIn('9876543210');
  assert.equal((await s.call('/api/whatsapp/config',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{wabaId:WABA,phoneNumberId:PHONE_ID,accessToken:TOKEN,appSecret:SECRET}})).status,200);
  const tpl=(id:string,name:string,category:string,text:string)=>s.store.add('wa_templates',{id,name,language:'en',status:'APPROVED',category,format:'NAMED',components:[{type:'BODY',text}]});
  tpl('t-bill','bill_ready','UTILITY','Hello {{customer_name}}, thank you for shopping with {{outlet_name}}. Bill no: {{bill_no}} Items: {{items}} Total: ₹{{amount}}. Call {{outlet_phone}}.');
  tpl('t-pay','payment_reminder','UTILITY','Hi {{customer_name}}, ₹{{amount}} is pending for bill {{bill_no}} at {{outlet_name}}. Call {{outlet_phone}} please.');
  tpl('t-mk','weekly_offer','MARKETING','Hi {{customer_name}}, a fresh offer this week for you.');
  const post=(body:any)=>s.call('/api/whatsapp/automations',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body});
  const view=(await s.call('/api/whatsapp/automations',{cookie:hq.cookie})).json;
  const bill=view.automations.find((a:any)=>a.key==='bill');
  assert.equal(bill.suggested.templateId,'t-bill','the ready-made bill template is suggested');
  assert.deepEqual(bill.suggested.input.body,{customer_name:'@name',outlet_name:'@outlet',bill_no:'@billNo',items:'@items',amount:'@amount',outlet_phone:'@outletPhone'});
  assert.match((await post({key:'bill',on:true,templateId:'t-mk',input:{body:{customer_name:'@name'}}})).json.error,/Utility/,'a bill never goes as a marketing template');
  assert.match((await post({key:'bill',on:true,templateId:'t-bill',input:{body:{customer_name:'@name'}}})).json.error,/Fill in/,'every blank needs a detail or words');
  assert.equal((await post({key:'bill',on:true,templateId:'t-bill',input:bill.suggested.input})).status,200);

  // A counter sale to a customer who agreed.
  s.store.tx(()=>importRecords(s.store,[{name:'WHITE EGG',productId:'7ZANUY46',price:5.3,category:'Eggs',status:'ACTIVE',stockQuantity:100}],[{row:6,phone:'9000000000',raw:['Test Shop','9000000000',10,100,5,90]}]));
  s.store.update('customers','client-6',{consent:true});
  const wh=(await s.call('/api/commands',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{action:'warehouse',payload:{name:'Farm',area:'Farm'}}})).json.result.id;
  const sell=(method='Cash')=>s.call('/api/commands',{method:'POST',cookie:hq.cookie,csrf:hq.csrf,body:{action:'checkout',payload:{customerId:'client-6',warehouseId:wh,items:[{productId:'7ZANUY46',qty:10,rate:530}],method}}});
  const settle=()=>new Promise(r=>setTimeout(r,30));
  const sale=await sell();assert.equal(sale.status,200,sale.json.error);await settle();
  const autos=()=>s.store.all('wa_messages').filter(m=>m.source==='auto');
  assert.equal(autos().length,1,'one bill; the counter payment does not send a second message');
  assert.match(autos()[0].body,/Hello Test Shop, thank you for shopping with .+\. Bill no: \S+ Items: 10 × WHITE EGG Total: ₹53\./);
  assert.equal(autos()[0].outlet,'main');
  const orderId=sale.json.result.id;
  let st=(await s.call('/api/whatsapp/bill/'+orderId,{cookie:hq.cookie})).json;
  assert.equal(st.auto,true);assert.ok(st.message);
  assert.equal((await s.call('/api/whatsapp/bill/'+orderId,{method:'POST',cookie:hq.cookie,csrf:hq.csrf})).status,200);
  assert.equal(autos().length,1,'the cashier\'s button does not send the same bill twice');

  // No consent, no automatic message.
  s.store.update('customers','client-6',{consent:false});
  assert.equal((await sell()).status,200);await settle();
  assert.equal(autos().length,1);

  // Payment pending: ten days after a credit bill, reminded once at the chosen hour (imported customers start with reminders paused).
  s.store.update('customers','client-6',{consent:true,paused:true});
  const credit=await sell('Credit');assert.equal(credit.status,200,credit.json.error);await settle();
  const inv=s.store.all('invoices').find(i=>i.orderId===credit.json.result.id)!;
  const pay=view.automations.find((a:any)=>a.key==='paymentReminder');
  assert.equal((await post({key:'paymentReminder',on:true,templateId:'t-pay',input:pay.suggested.input})).status,200);
  assert.equal((await post({reminderHour:10,overdueDays:7})).status,200);
  const {dailyReminders}=await import('../backend/whatsapp-auto.ts');
  const d=new Date(Date.now()+10*86400000),at=(h:number)=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),h,40));// India time = UTC + 5:30
  assert.equal(dailyReminders(s.store,s.tenants,at(4)),0,'paused reminders: nothing');
  s.store.update('wa_config','main',{remindedOn:''});s.store.update('customers','client-6',{paused:false});
  assert.equal(dailyReminders(s.store,s.tenants,at(3)),0,'9:10 am: not yet');
  assert.equal(dailyReminders(s.store,s.tenants,at(4)),1,'10:10 am: sent');
  assert.equal(dailyReminders(s.store,s.tenants,at(4)),0,'once a day');
  const rem=autos().find(m=>m.ref?.automation==='paymentReminder')!;
  assert.match(rem.body,new RegExp(`Hi Test Shop, ₹53 is pending for bill ${inv.number}`));
 }finally{await s.close()}
});
