// WhatsApp → Bulk Messages: one approved template to many customers. Head Office's owner can reach every outlet's
// customers; anyone else reaches their own outlet's. Each customer gets it from their own outlet's name and phone.
import React,{useEffect,useState} from 'react';
import {Plus,Send,Pause,Play,XCircle,Users,Megaphone,AlertTriangle,Clock,CheckCircle2,Store,MapPin,Tag,Info,UserCheck} from 'lucide-react';
import {type Props} from './pages';
import {Btn,Modal,usePersist} from './kit';
import {wa,stamp,rupees4,type Item} from './wa-api';
import {useLoad} from './whatsapp';
import {TemplateForm,TemplatePreview,templateReady,AUTO_FIELDS,type TemplateValue} from './wa-template-form';

const STATE:Record<string,[string,string,React.ComponentType<any>]>={scheduled:['Scheduled','wait',Clock],sending:['Sending','wait',Send],paused:['Paused','wait',Pause],done:['Finished','ok',CheckCircle2],cancelled:['Cancelled','bad',XCircle]};
const n=(v:number)=>Number(v||0).toLocaleString('en-IN');

/** Sent, delivered, read and failed as one thin bar; the numbers beside it say the same in words. */
function Progress({b}:{b:Item}){
 const c=b.counts||{},total=Math.max(1,b.total||0),read=c.read||0,delivered=Math.max(0,(c.delivered||0)),sent=Math.max(0,(c.sent||0)),failed=c.failed||0;
 const parts:[string,number,string][]=[['Read',read,'read'],['Delivered',delivered,'delivered'],['Sent',sent,'sent'],['Failed',failed,'failed'],['Waiting',c.queued||0,'queued']];
 return <div className="wa-progress">
  <div className="wa-bar-track" role="img" aria-label={parts.map(([l,v])=>`${l} ${v}`).join(', ')}>{parts.filter(p=>p[1]>0).map(([l,v,k])=><span key={k} className={'seg '+k} style={{width:`${v*100/total}%`}} title={`${l}: ${n(v)}`}/>)}</div>
  <div className="wa-bar-legend">{parts.filter(p=>p[1]>0||p[2]==='read').map(([l,v,k])=><span key={k}><i className={'dot '+k}/>{l} <b>{n(v)}</b></span>)}</div>
 </div>;
}

export function WaBulk({w}:Props){
 void w;
 const [ui,setUi]=usePersist('wa-bulk',{open:false});
 const [d,error,reload]=useLoad<Item>(()=>wa('bulk'),[]);
 const [cancel,setCancel]=useState<Item|null>(null),[note,setNote]=useState('');
 const list:Item[]=d?.bulk||[],busy=list.some(b=>['sending','scheduled'].includes(b.status));
 useEffect(()=>{if(!busy)return;const t=setInterval(()=>{if(!document.hidden)reload()},5000);return()=>clearInterval(t)},[busy]);// eslint-disable-line react-hooks/exhaustive-deps
 const act=async(b:Item,action:string)=>{try{await wa(`bulk/${b.id}/${action}`,{method:'POST'});reload()}catch(e){setNote((e as Error).message)}};
 const write=!!d?.scope?.write;
 return <div className="wa-bulk">
  <div className="wa-tpl-bar"><p className="wa-muted wa-grow">Only customers who agreed to WhatsApp messages get bulk messages. Offers skip anyone who tapped "Stop offers".</p>
   {write&&<Btn primary icon={Plus} onClick={()=>setUi({open:true})}>New bulk message</Btn>}</div>
  {note&&<p className="wa-bad" role="alert"><AlertTriangle size={16}/>{note}</p>}
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {!d?<p role="status">Loading…</p>:!list.length?<div className="wa-none wide"><Megaphone/><b>No bulk messages yet</b><span>Send an offer, a holiday notice or a price change to many customers at once. Each sees their own outlet's name and phone.</span>
   {write&&<Btn primary icon={Plus} onClick={()=>setUi({open:true})}>New bulk message</Btn>}</div>
  :<div className="wa-bulk-list">{list.map(b=>{const [label,tone,Icon]=STATE[b.status]||[b.status,'wait',Info];
   return <article key={b.id} className="wa-bulk-card">
    <header><div><b>{b.name}</b><span><code>{b.templateName}</code> · {b.category==='marketing'?'Marketing':'Utility'} · {n(b.total)} customer{b.total===1?'':'s'} · about {rupees4(b.estimate||0)} + GST</span></div>
     <i className={'wa-state '+tone}><Icon size={15}/>{label}{b.status==='scheduled'?` · ${stamp(b.due)}`:''}</i></header>
    <Progress b={b}/>
    <footer><span className="wa-muted">{stamp(b.createdAt)}{b.createdByName?` · ${b.createdByName}`:''}{b.skipped?.notAgreed?` · ${n(b.skipped.notAgreed)} left out (not agreed)`:''}</span>
     {write&&['sending','scheduled'].includes(b.status)&&<Btn icon={Pause} onClick={()=>act(b,'pause')}>Pause</Btn>}
     {write&&b.status==='paused'&&<Btn icon={Play} onClick={()=>act(b,'resume')}>Resume</Btn>}
     {write&&['sending','scheduled','paused'].includes(b.status)&&b.counts?.queued>0&&<Btn icon={XCircle} onClick={()=>setCancel(b)}>Cancel the rest</Btn>}</footer>
   </article>})}</div>}
  {ui.open&&<NewBulk close={()=>setUi({open:false})} done={b=>{setUi({open:false});setNote('');reload();void b}}/>}
  {cancel&&<Modal title="Cancel the rest?" Icon={XCircle} light onClose={()=>setCancel(null)} desc={`${n(cancel.counts?.queued||0)} messages of "${cancel.name}" are still waiting. They will not be sent. Messages already sent stay sent.`}
   actions={<><Btn onClick={()=>setCancel(null)} icon={null}>Keep sending</Btn><Btn primary icon={XCircle} onClick={()=>{act(cancel,'cancel');setCancel(null)}}>Cancel the rest</Btn></>}><span/></Modal>}
 </div>;
}

type Aud={outlets:string[];areas:string[];categories:string[]};
function Chips({items,chosen,set,icon:Icon}:{items:{id:string;name:string;count?:number}[];chosen:string[];set:(v:string[])=>void;icon:React.ComponentType<any>}){
 return <div className="wa-pick">{items.map(x=><button type="button" key={x.id} aria-pressed={chosen.includes(x.id)} onClick={()=>set(chosen.includes(x.id)?chosen.filter(v=>v!==x.id):[...chosen,x.id])}>
  <Icon size={14}/>{x.name}{x.count!=null&&<span>{n(x.count)}</span>}</button>)}</div>;
}

function NewBulk({close,done}:{close:()=>void;done:(b:Item)=>void}){
 const [draft,setDraft]=usePersist('wa-bulk-draft',{value:{templateId:'',input:{}} as TemplateValue,aud:{outlets:[],areas:[],categories:[]} as Aud,when:'now',due:'',name:''});
 const [tpls]=useLoad<Item>(()=>wa('templates'),[]);
 const [p,setP]=useState<Item|null>(null),[tick,setTick]=useState(0),[agreed,setAgreed]=useState(''),[loading,setLoading]=useState(false),[error,setError]=useState(''),[ask,setAsk]=useState<''|'send'|'agree'>(''),[busy,setBusy]=useState(false);
 const [scope]=useLoad<Item>(()=>wa('bulk'),[]);
 const templates:Item[]=tpls?.templates||[],t=templates.find(x=>x.id===draft.value.templateId);
 const key=JSON.stringify([draft.value.templateId,draft.aud,tick]);
 useEffect(()=>{let live=true;setLoading(true);const h=setTimeout(()=>wa('bulk/preview',{method:'POST',body:{templateId:draft.value.templateId,category:t?.category||'UTILITY',audience:draft.aud}})
  .then(r=>{if(live){setP(r);setError('')}},e=>{if(live)setError((e as Error).message)}).finally(()=>{if(live)setLoading(false)}),250);return()=>{live=false;clearTimeout(h)}},[key]);// eslint-disable-line react-hooks/exhaustive-deps
 const setAud=(patch:Partial<Aud>)=>setDraft({...draft,aud:{...draft.aud,...patch}});
 const ready=templateReady(templates,draft.value)&&(p?.count||0)>0&&(draft.when==='now'||!!draft.due);
 const cost=p?.estimate?.total||0,gst=p?.estimate?.gst??18;
 const send=async()=>{setBusy(true);setError('');
  try{const r=await wa('bulk',{method:'POST',body:{templateId:draft.value.templateId,input:draft.value.input,audience:draft.aud,name:draft.name,due:draft.when==='later'&&draft.due?new Date(draft.due).toISOString():''}});
   setDraft({value:{templateId:'',input:{}},aud:{outlets:[],areas:[],categories:[]},when:'now',due:'',name:''});done(r.bulk)}
  catch(e){setError((e as Error).message);setAsk('')}finally{setBusy(false)}};
 const agree=async()=>{setBusy(true);try{const r=await wa('bulk/agree',{method:'POST',body:{audience:draft.aud}});setAsk('');setAgreed(`${n(r.changed)} customers marked as agreed.`);setTick(x=>x+1)}catch(e){setError((e as Error).message);setAsk('')}finally{setBusy(false)}};
 const s=p?.skipped||{},owner=!!scope?.scope?.owner;
 const outletItems=(p?.byOutlet||[]).map((o:Item)=>({id:o.id,name:o.name,count:o.count}));
 const minDue=new Date(Date.now()+5*60000-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
 return <Modal wide title="New bulk message" Icon={Megaphone} light onClose={close} desc="Choose an approved template, who gets it and when. Blanks can fill in by themselves for each customer."
  actions={<><Btn onClick={close} icon={null}>Close</Btn><Btn primary icon={Send} disabled={!ready||busy} onClick={()=>setAsk('send')}>{p?.count?`Send to ${n(p.count)} customer${p.count===1?'':'s'}`:'Send'}</Btn></>}>
  <div className="wa-editor">
   <div className="wa-editor-form">
    <section className="wa-step-box"><h3><span>1</span>Message</h3>
     {!tpls?<p role="status">Loading templates…</p>:<TemplateForm templates={templates} value={draft.value} change={value=>setDraft({...draft,value})} auto preview={false}/>}
     <p className="wa-muted wa-small">Automatic blanks: {AUTO_FIELDS.map(([,l])=>l).join(', ')}. Each customer gets their own.</p></section>
    <section className="wa-step-box"><h3><span>2</span>Who gets it</h3>
     {(scope?.scope?.all||outletItems.length>1)&&<div className="wa-field">Outlets <small>None chosen = all</small><Chips icon={Store} items={outletItems} chosen={draft.aud.outlets} set={v=>setAud({outlets:v})}/></div>}
     {(p?.areas||[]).length>0&&<div className="wa-field">Areas <small>None chosen = all</small><Chips icon={MapPin} items={(p!.areas as Item[]).slice(0,40).map(a=>({id:a.name,name:a.name,count:a.count}))} chosen={draft.aud.areas} set={v=>setAud({areas:v})}/></div>}
     {(p?.categories||[]).length>0&&<div className="wa-field">Customer type <Chips icon={Tag} items={(p!.categories as Item[]).map(a=>({id:a.name,name:a.name,count:a.count}))} chosen={draft.aud.categories} set={v=>setAud({categories:v})}/></div>}
    </section>
    <section className="wa-step-box"><h3><span>3</span>When</h3>
     <div className="wa-seg"><button type="button" aria-pressed={draft.when==='now'} onClick={()=>setDraft({...draft,when:'now'})}><Send size={16}/>Now</button><button type="button" aria-pressed={draft.when==='later'} onClick={()=>setDraft({...draft,when:'later'})}><Clock size={16}/>Later</button></div>
     {draft.when==='later'&&<input type="datetime-local" min={minDue} value={draft.due} onChange={e=>setDraft({...draft,due:e.target.value})}/>}
     {t?.category==='MARKETING'&&<small>Offers are not sent during the quiet hours (set in WhatsApp → Settings); they wait for the morning.</small>}
     <label className="wa-field">Name (optional)<input value={draft.name} maxLength={80} placeholder={t?`${t.name} · today`:'Pongal offer'} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    </section>
    {error&&<p className="wa-bad" role="alert"><AlertTriangle size={16}/>{error}</p>}
   </div>
   <aside className="wa-editor-preview">
    <div className="wa-reach"><Users/><div><b>{loading&&!p?'…':n(p?.count||0)}</b><span>customer{p?.count===1?'':'s'} will get it</span></div></div>
    {p&&<ul className="wa-skips">
     {s.notAgreed>0&&<li><AlertTriangle size={15}/><span>{n(s.notAgreed)} not agreed to WhatsApp messages{owner&&<> · <button type="button" className="fin-link" onClick={()=>setAsk('agree')}>Mark as agreed…</button></>}</span></li>}
     {s.stopped>0&&<li><XCircle size={15}/><span>{n(s.stopped)} sent STOP</span></li>}
     {s.offersOff>0&&<li><XCircle size={15}/><span>{n(s.offersOff)} turned off offers</span></li>}
     {s.noNumber>0&&<li><Info size={15}/><span>{n(s.noNumber)} have no proper mobile number</span></li>}
     {s.twice>0&&<li><Info size={15}/><span>{n(s.twice)} are customers of two outlets (sent once)</span></li>}
     {agreed&&<li className="ok"><UserCheck size={15}/><span>{agreed}</span></li>}
    </ul>}
    {t&&p?.count>0&&<p className="wa-cost">About <b>{rupees4(cost)}</b> + {gst}% GST{t.category==='MARKETING'?'':' (free for customers whose 24-hour chat is open)'}</p>}
    {t?<TemplatePreview t={t} input={draft.value.input} auto={Object.fromEntries(AUTO_FIELDS)}/>:<p className="wa-muted">Choose a template to see the message.</p>}
    {p?.names?.length>0&&<p className="wa-muted wa-small">For example: {p!.names.join(', ')}{p!.count>p!.names.length?'…':''}</p>}
   </aside>
  </div>
  {ask==='send'&&<Modal title={`Send to ${n(p?.count||0)} customers?`} Icon={Send} light onClose={()=>setAsk('')}
   desc={`${t?.name} · ${draft.when==='later'&&draft.due?'on '+new Date(draft.due).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'now'} · about ${rupees4(cost)} + GST. You can pause or cancel what is not sent yet.`}
   actions={<><Btn onClick={()=>setAsk('')} icon={null}>Back</Btn><Btn primary icon={Send} disabled={busy} onClick={send}>{busy?'Sending…':'Send'}</Btn></>}><span/></Modal>}
  {ask==='agree'&&<Modal title={`Mark ${n(s.notAgreed||0)} customers as agreed?`} Icon={UserCheck} light onClose={()=>setAsk('')}
   desc="Only if these customers agreed to get WhatsApp messages from you (in the shop, on paper or by phone). Messages to people who did not agree get reported as spam, and Meta can limit or block the number."
   actions={<><Btn onClick={()=>setAsk('')} icon={null}>Back</Btn><Btn primary icon={UserCheck} disabled={busy} onClick={agree}>{busy?'Saving…':'Yes, they agreed'}</Btn></>}><span/></Modal>}
 </Modal>;
}
