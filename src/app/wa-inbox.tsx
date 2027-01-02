// WhatsApp → Inbox. Every outlet's chats come to the one Head Office number; each outlet sees its own customers,
// Head Office's owner sees them all. Text, photos, videos, voice notes and documents; reply to a message by
// clicking Reply on it; after 24 hours without a customer message only an approved template can be sent.
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Search,Send,Paperclip,Mic,Square,X,Reply,Check,CheckCheck,Clock,AlertCircle,FileText,Download,MapPin,User,Plus,
 MessageCircle,RotateCcw,CheckCircle2,Store,LayoutTemplate,Image as ImageIcon,Video,Play,Lock,AlertTriangle,Inbox as InboxIcon,ArrowLeft} from 'lucide-react';
import {type Props} from './pages';
import {initials} from './types';
import {Btn,Modal,Selector,usePersist} from './kit';
import {wa,waUpload,mediaUrl,stamp,type Item} from './wa-api';
import {recordingFormat,webmToOgg} from './wa-voice';
import {TemplateForm,templateReady,type TemplateValue} from './wa-template-form';

const FILTERS=[['all','All'],['unread','Unread'],['open','Open'],['done','Done'],['new','New enquiries']];
const EVERY=4000;
const ist=(at:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(at));
const dayName=(at:string)=>{const d=ist(at),t=ist(new Date().toISOString()),y=ist(new Date(Date.now()-86400000).toISOString());
 return d===t?'Today':d===y?'Yesterday':new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'long',year:'numeric'}).format(new Date(at))};
const left=(end:string)=>{const ms=Date.parse(end)-Date.now();if(ms<=0)return '';const h=Math.floor(ms/3600000),m=Math.floor(ms%3600000/60000);return h?`${h}h ${m}m left`:`${m} min left`};

function Avatar({name}:{name:string}){const hue=[...String(name)].reduce((n,ch)=>n+ch.charCodeAt(0),0)%6;return <span className={'cu-avatar h'+hue}>{initials(name||'?')}</span>}
/** WhatsApp's own marks: *bold*, _italic_, ~struck~, and links. */
function Rich({text}:{text:string}){
 const parts=String(text||'').split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|https?:\/\/[^\s]+)/g);
 return <>{parts.map((p,i)=>/^\*[^*]+\*$/.test(p)?<b key={i}>{p.slice(1,-1)}</b>:/^_[^_]+_$/.test(p)?<i key={i}>{p.slice(1,-1)}</i>:/^~[^~]+~$/.test(p)?<s key={i}>{p.slice(1,-1)}</s>
  :/^https?:\/\//.test(p)?<a key={i} href={p} target="_blank" rel="noreferrer noopener">{p}</a>:<React.Fragment key={i}>{p}</React.Fragment>)}</>;
}
function Ticks({m}:{m:Item}){
 if(m.direction!=='out')return null;
 if(m.status==='failed')return <AlertCircle size={15} className="wa-tick bad" aria-label="Failed"/>;
 if(m.status==='read')return <CheckCheck size={16} className="wa-tick read" aria-label="Read"/>;
 if(m.status==='delivered')return <CheckCheck size={16} className="wa-tick" aria-label="Delivered"/>;
 if(m.status==='sent'||m.status==='accepted')return <Check size={16} className="wa-tick" aria-label="Sent"/>;
 return <Clock size={14} className="wa-tick" aria-label="Sending"/>;
}
function Media({m,open}:{m:Item;open:(url:string,m:Item)=>void}){
 const [url,setUrl]=useState(''),[err,setErr]=useState('');
 const ready=!!m.media?.localId;
 useEffect(()=>{if(!ready||m.type==='document')return;let live=true;mediaUrl(m.id).then(u=>{if(live)setUrl(u)},e=>{if(live)setErr((e as Error).message)});return()=>{live=false}},[m.id,ready,m.type]);
 if(m.media?.tooBig)return <div className="wa-file"><AlertTriangle/><span>Too big to keep here. Open it on the phone.</span></div>;
 if(!ready)return <div className="wa-file loading"><Clock/><span>{m.direction==='in'?'Downloading from WhatsApp…':'Preparing…'}</span></div>;
 if(m.type==='document')return <button type="button" className="wa-file" onClick={async()=>{try{const u=await mediaUrl(m.id),a=document.createElement('a');a.href=u;a.download=m.media.name||'document';a.click()}catch(e){alert((e as Error).message)}}}>
  <FileText/><span><b>{m.media.name||'Document'}</b><small>{m.media.mime?.split('/').pop()?.toUpperCase()}{m.media.size?` · ${Math.max(1,Math.round(m.media.size/1024))} KB`:''}</small></span><Download size={18}/></button>;
 if(err)return <div className="wa-file"><AlertTriangle/><span>{err}</span></div>;
 if(!url)return <div className="wa-media-wait"/>;
 if(m.type==='image'||m.type==='sticker')return <button type="button" className={'wa-img'+(m.type==='sticker'?' sticker':'')} onClick={()=>open(url,m)}><img src={url} alt={m.body||'Photo'}/></button>;
 if(m.type==='video')return <video className="wa-video" src={url} controls preload="metadata"/>;
 if(m.type==='audio')return <div className={'wa-audio'+(m.media?.voice?' voice':'')}>{m.media?.voice?<Mic size={18}/>:<Play size={18}/>}<audio src={url} controls preload="metadata"/></div>;
 return null;
}
function Quote({m,onClick}:{m:Item;onClick?:()=>void}){
 return <button type="button" className={'wa-quote '+m.direction} onClick={onClick}><b>{m.direction==='in'?'Customer':'You'}</b><span>{m.body||({image:'📷 Photo',video:'🎥 Video',audio:'🎤 Voice note',document:'📄 '+(m.media?.name||'Document')} as Item)[m.type]||m.type}</span></button>;
}
function Bubble({m,quoted,reply,open,retry,jump,write}:{m:Item;quoted?:Item;reply:()=>void;open:(u:string,m:Item)=>void;retry:()=>void;jump:(wamid:string)=>void;write:boolean}){
 const media=['image','video','audio','document','sticker'].includes(m.type);
 return <div className={'wa-msg '+m.direction} id={m.wamid?'m-'+m.wamid:undefined}>
  <div className={'wa-bubble'+(m.type==='template'?' template':'')+(m.status==='failed'?' failed':'')}>
   {m.contextId&&(quoted?<Quote m={quoted} onClick={()=>jump(m.contextId)}/>:<div className="wa-quote missing">Replying to an earlier message</div>)}
   {m.forwarded&&<small className="wa-fwd">Forwarded</small>}
   {m.type==='template'&&<small className="wa-kind"><LayoutTemplate size={13}/>Template{m.template?.name?' · '+m.template.name:''}</small>}
   {m.type==='template'&&m.template?.header&&<div className="wa-file"><ImageIcon/><span>{m.template.header.name||m.template.header.type}</span></div>}
   {media&&<Media m={m} open={open}/>}
   {m.type==='location'&&<a className="wa-file" href={`https://maps.google.com/?q=${m.location?.lat},${m.location?.lng}`} target="_blank" rel="noreferrer noopener"><MapPin/><span><b>{m.location?.name||'Location'}</b><small>{m.location?.address||`${m.location?.lat}, ${m.location?.lng}`}</small></span></a>}
   {m.type==='contacts'&&<div className="wa-file"><User/><span>{m.body}</span></div>}
   {m.body&&m.type!=='location'&&m.type!=='contacts'&&<p className={m.type==='unsupported'?'wa-muted':''}><Rich text={m.body}/></p>}
   {m.template?.buttons?.length>0&&<div className="wa-tpl-buttons">{m.template.buttons.map((b:string)=><span key={b}>{b}</span>)}</div>}
   <span className="wa-meta">{m.sentByName&&m.direction==='out'&&<em>{m.sentByName}</em>}{stamp(m.at)}<Ticks m={m}/></span>
   {m.reaction&&<span className="wa-reaction">{m.reaction}</span>}
   {m.status==='failed'&&<div className="wa-fail"><AlertCircle size={15}/><span>{m.error?.title||'Not sent'}</span>{write&&<button type="button" onClick={retry}><RotateCcw size={14}/>Send again</button>}</div>}
  </div>
  {write&&m.wamid&&<button type="button" className="wa-reply-btn" aria-label="Reply to this message" title="Reply" onClick={reply}><Reply size={16}/></button>}
 </div>;
}

function NewChat({scope,outlets,close,opened}:{scope:Item;outlets:Item[];close:()=>void;opened:(id:string)=>void}){
 const [f,setF]=useState({number:'',name:'',outlet:scope.home}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function go(){setBusy(true);setError('');try{const c=await wa('chats',{method:'POST',body:f});opened(c.id)}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 return <Modal title="New chat" Icon={MessageCircle} light onClose={close} desc="The first message to a customer must be an approved template."
  actions={<><Btn icon={X} onClick={close}>Cancel</Btn><Btn primary icon={Check} disabled={busy||!f.number.trim()} onClick={go}>{busy?'Opening…':'Open chat'}</Btn></>}>
  <div className="wa-form">
   <label className="wa-field">WhatsApp number<input autoFocus inputMode="tel" value={f.number} placeholder="98765 43210" onChange={e=>setF({...f,number:e.target.value})}/></label>
   <label className="wa-field">Name <em>(if not a customer yet)</em><input value={f.name} maxLength={80} onChange={e=>setF({...f,name:e.target.value})}/></label>
   {scope.all&&<Selector title="Outlet" options={outlets} value={f.outlet} onChange={(e:any)=>setF({...f,outlet:e.target.value})}/>}
  </div>{error&&<p className="wa-bad"><AlertTriangle size={16}/>{error}</p>}
 </Modal>;
}
function TemplateDialog({chat,close,sent}:{chat:Item;close:()=>void;sent:()=>void}){
 const [templates,setTemplates]=useState<Item[]|null>(null),[v,setV]=useState<TemplateValue>({templateId:'',input:{}}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{wa('templates').then(d=>setTemplates(d.templates),e=>setError((e as Error).message))},[]);
 async function go(){setBusy(true);setError('');try{await wa(`chats/${chat.id}/template`,{method:'POST',body:v});sent()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 return <Modal wide title={`Send a template to ${chat.name||chat.number}`} Icon={LayoutTemplate} light onClose={close} desc="Templates can be sent at any time. Meta charges utility and marketing templates."
  actions={<><Btn icon={X} onClick={close}>Cancel</Btn><Btn primary icon={Send} disabled={busy||!templates||!templateReady(templates,v)} onClick={go}>{busy?'Sending…':'Send template'}</Btn></>}>
  {!templates?<p role="status">Loading templates…</p>:<TemplateForm templates={templates} value={v} change={setV}/>}
  {error&&<p className="wa-bad"><AlertTriangle size={16}/>{error}</p>}
 </Modal>;
}

export function WaInbox({w}:Props){
 const [f,setF]=usePersist<Item>('wa-inbox',{filter:'all',outlet:'',open:''});
 const [q,setQ]=useState(''),[list,setList]=useState<Item|null>(null),[chat,setChat]=useState<Item|null>(null),[error,setError]=useState('');
 const [text,setText]=useState(''),[replyTo,setReplyTo]=useState<Item|null>(null),[file,setFile]=useState<File|null>(null),[caption,setCaption]=useState('');
 const [busy,setBusy]=useState(false),[sendError,setSendError]=useState(''),[dialog,setDialog]=useState(''),[photo,setPhoto]=useState<{url:string;m:Item}|null>(null);
 const [rec,setRec]=useState<{started:number;stop:(send:boolean)=>void}|null>(null),[tick,setTick]=useState(0),[connected,setConnected]=useState(true);
 const bottom=useRef<HTMLDivElement>(null),fileInput=useRef<HTMLInputElement>(null),box=useRef<HTMLTextAreaElement>(null),lastCount=useRef(0);
 const loadList=async()=>{try{const d=await wa('chats?'+new URLSearchParams({filter:f.filter,outlet:f.outlet,q}));setList(d);setError('')}catch(e){setError((e as Error).message)}};
 const loadChat=async(id=f.open)=>{if(!id){setChat(null);return}try{const d=await wa('chats/'+id);setChat(d);if(d.chat.unread)wa(`chats/${id}/read`,{method:'POST'}).then(()=>window.dispatchEvent(new Event('crm:wa-refresh'))).catch(()=>{})}catch(e){setChat(null);if(/not found/i.test((e as Error).message))setF({...f,open:''})}};
 useEffect(()=>{const t=setTimeout(loadList,q?250:0);return()=>clearTimeout(t)},[f.filter,f.outlet,q]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{setReplyTo(null);setFile(null);setSendError('');lastCount.current=0;loadChat()},[f.open]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{wa('summary').then(s=>setConnected(s.connected)).catch(()=>{})},[]);
 useEffect(()=>{const timer=setInterval(()=>{if(document.hidden)return;loadList();if(f.open)loadChat()},EVERY);return()=>clearInterval(timer)},[f.open,f.filter,f.outlet,q]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{const n=chat?.messages?.length||0;if(n!==lastCount.current){bottom.current?.scrollIntoView({block:'end'});lastCount.current=n}},[chat]);
 useEffect(()=>{if(!rec)return;const t=setInterval(()=>setTick(x=>x+1),500);return()=>clearInterval(t)},[rec]);
 const byWamid=useMemo(()=>new Map<string,Item>((chat?.messages||[]).filter((m:Item)=>m.wamid).map((m:Item)=>[m.wamid as string,m] as [string,Item])),[chat]);
 const c=chat?.chat,write=!!chat?.write,windowOpen=!!c?.window;
 const open=(id:string)=>setF({...f,open:id});
 async function sendText(){
  const body=text.trim();if(!body||busy||!c)return;setBusy(true);setSendError('');
  try{await wa(`chats/${c.id}/send`,{method:'POST',body:{body,replyTo:replyTo?.wamid||''}});setText('');setReplyTo(null);await loadChat();loadList();box.current?.focus()}
  catch(e){setSendError((e as Error).message)}finally{setBusy(false)}
 }
 async function sendFile(blob:Blob,name:string,extra:Record<string,string>={}){
  if(!c)return;setBusy(true);setSendError('');
  try{await waUpload(`chats/${c.id}/media`,blob,{name,caption,replyTo:replyTo?.wamid||'',...extra});setFile(null);setCaption('');setReplyTo(null);await loadChat();loadList()}
  catch(e){setSendError((e as Error).message)}finally{setBusy(false)}
 }
 async function record(){
  const fmt=recordingFormat();if(!fmt){setSendError('This browser cannot record. Attach an audio file instead.');return}
  let stream:MediaStream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch{setSendError('Allow the microphone for this site to record a voice note.');return}
  const r=new MediaRecorder(stream,{mimeType:fmt.mime}),chunks:Blob[]=[];let keep=true;
  r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  r.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());setRec(null);if(!keep)return;
   try{const raw=new Blob(chunks,{type:fmt.mime});
    if(fmt.remux){const ogg=webmToOgg(new Uint8Array(await raw.arrayBuffer()));await sendFile(new Blob([ogg.slice().buffer],{type:'audio/ogg'}),'voice-note.ogg',{voice:'1'})}
    else await sendFile(raw,fmt.mime.startsWith('audio/ogg')?'voice-note.ogg':'voice-note.m4a',{voice:'1'});
   }catch(e){setSendError((e as Error).message)}};
  r.start(250);setRec({started:Date.now(),stop:(send:boolean)=>{keep=send;r.stop()}});
 }
 const retry=async(id:string)=>{try{await wa('messages/'+id+'/retry',{method:'POST'});loadChat()}catch(e){setSendError((e as Error).message)}};
 const setStatus=async(status:string)=>{if(!c)return;try{await wa(`chats/${c.id}/status`,{method:'POST',body:{status}});loadChat();loadList()}catch(e){setSendError((e as Error).message)}};
 const move=async(outlet:string)=>{if(!c||!outlet||outlet===c.outlet)return;if(!confirm('Move this chat to another outlet? That outlet will see it and answer it.'))return;try{await wa(`chats/${c.id}/move`,{method:'POST',body:{outlet}});loadChat();loadList()}catch(e){setSendError((e as Error).message)}};
 const jump=(wamid:string)=>{const el=document.getElementById('m-'+wamid);if(el){el.scrollIntoView({block:'center',behavior:'smooth'});el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),1400)}};
 const chats:Item[]=list?.chats||[],scope=list?.scope||{all:false,write:false,home:''},outlets:Item[]=list?.outlets||[];
 const days:[string,Item[]][]=[];for(const m of chat?.messages||[]){const d=dayName(m.at);if(days.at(-1)?.[0]===d)days.at(-1)![1].push(m);else days.push([d,[m]])}
 const secs=rec?Math.floor((Date.now()-rec.started)/1000):0;void tick;
 return <div className={'wa-inbox'+(f.open?' has-chat':'')}>
  <aside className="wa-list">
   <div className="wa-list-head"><h2>Chats</h2>{scope.write&&<Btn primary icon={Plus} onClick={()=>setDialog('new')}>New chat</Btn>}</div>
   <label className="wa-search"><Search size={18}/><input placeholder="Search name, number or message" value={q} onChange={e=>setQ(e.target.value)}/></label>
   <div className="wa-chips">{FILTERS.map(([k,l])=><button type="button" key={k} aria-pressed={f.filter===k} onClick={()=>setF({...f,filter:k})}>{l}</button>)}</div>
   {scope.all&&<select className="wa-outlet-pick" aria-label="Outlet" value={f.outlet} onChange={e=>setF({...f,outlet:e.target.value})}><option value="">All outlets</option>{outlets.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select>}
   {error&&<p className="wa-bad"><AlertTriangle size={16}/>{error}</p>}
   <div className="wa-chats">{!list?<p role="status" className="wa-pad">Loading chats…</p>:!chats.length?<div className="wa-none"><InboxIcon/><b>{q||f.filter!=='all'?'No chats match':'No chats yet'}</b><span>{connected?'Customers\' messages to the WhatsApp number appear here.':'WhatsApp is not connected yet. Head Office\'s owner connects it in WhatsApp → Settings.'}</span></div>
    :chats.map(x=><button type="button" key={x.id} className={'wa-chat'+(x.id===f.open?' on':'')+(x.unread?' unread':'')} onClick={()=>open(x.id)}>
     <Avatar name={x.name||x.number}/><span className="wa-chat-main"><span className="wa-chat-top"><b>{x.name||x.number}</b><small>{stamp(x.lastAt)}</small></span>
      <span className="wa-chat-bottom"><span className="wa-preview">{x.lastDirection==='out'&&<Check size={14}/>}{x.preview||'No messages yet'}</span>{x.unread>0&&<em className="wa-unread">{x.unread}</em>}</span>
      <span className="wa-chat-tags">{scope.all&&<i className="wa-tag">{x.outletName}</i>}{x.newEnquiry&&<i className="wa-tag new">New</i>}{x.status==='done'&&<i className="wa-tag done">Done</i>}{x.optedOut&&<i className="wa-tag bad">STOP</i>}{x.offersOff&&!x.optedOut&&<i className="wa-tag">Offers off</i>}</span></span></button>)}</div>
  </aside>
  <section className="wa-room">{!c?<div className="wa-empty-room"><MessageCircle/><h3>Choose a chat</h3><p>Replies go from the one Head Office number, and name your outlet.</p></div>:<>
   <div className="wa-room-head">
    <button type="button" className="wa-back" aria-label="Back to chats" onClick={()=>setF({...f,open:''})}><ArrowLeft/></button>
    <Avatar name={c.name||c.number}/><div className="wa-who"><b>{c.name||c.number}</b><span>{c.number}{c.profileName&&c.profileName!==c.name?` · WhatsApp name: ${c.profileName}`:''}</span>
     <span className="wa-chat-tags"><i className="wa-tag"><Store size={12}/>{c.outletName}</i>{c.newEnquiry&&<i className="wa-tag new">New enquiry</i>}{c.optedOut&&<i className="wa-tag bad">Sent STOP</i>}{c.offersOff&&!c.optedOut&&<i className="wa-tag">Offers off</i>}
      <i className={'wa-tag '+(windowOpen?'ok':'closed')}>{windowOpen?`Reply window open · ${left(c.windowEnds)}`:'Reply window closed'}</i></span></div>
    <div className="wa-room-tools">{scope.all&&write&&<select aria-label="Move chat to outlet" value="" onChange={e=>move(e.target.value)}><option value="">Move to outlet…</option>{outlets.filter(o=>o.id!==c.outlet).map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select>}
     {write&&(c.status==='done'?<Btn icon={RotateCcw} onClick={()=>setStatus('open')}>Reopen</Btn>:<Btn icon={CheckCircle2} onClick={()=>setStatus('done')}>Mark done</Btn>)}</div>
   </div>
   <div className="wa-thread">{days.map(([d,ms])=><React.Fragment key={d}><div className="wa-day"><span>{d}</span></div>
    {ms.map(m=><Bubble key={m.id} m={m} quoted={m.contextId?byWamid.get(m.contextId):undefined} write={write} reply={()=>{setReplyTo(m);box.current?.focus()}} open={(url,mm)=>setPhoto({url,m:mm})} retry={()=>retry(m.id)} jump={jump}/>)}</React.Fragment>)}
    {!chat?.messages?.length&&<p className="wa-pad wa-muted">No messages yet. Start with a template.</p>}<div ref={bottom}/></div>
   {!write?<div className="wa-readonly"><Lock size={16}/>Read only</div>:c.optedOut?<div className="wa-closed"><AlertTriangle/><span>This customer sent STOP. Nothing can be sent until they send START.</span></div>
   :<div className="wa-composer">
    {sendError&&<p className="wa-bad wa-send-error"><AlertTriangle size={16}/>{sendError}<button type="button" aria-label="Dismiss" onClick={()=>setSendError('')}><X size={14}/></button></p>}
    {replyTo&&<div className="wa-replying"><Reply size={16}/><Quote m={replyTo}/><button type="button" aria-label="Cancel reply" onClick={()=>setReplyTo(null)}><X size={16}/></button></div>}
    {!windowOpen?<div className="wa-closed"><Clock/><span><b>More than 24 hours since {c.name||'the customer'} last wrote.</b> WhatsApp allows only an approved template now. When they answer, you can type freely again.</span><Btn primary icon={LayoutTemplate} onClick={()=>setDialog('template')}>Send a template</Btn></div>
    :file?<div className="wa-attach"><span className="wa-file">{file.type.startsWith('image')?<ImageIcon/>:file.type.startsWith('video')?<Video/>:file.type.startsWith('audio')?<Mic/>:<FileText/>}<span><b>{file.name}</b><small>{Math.max(1,Math.round(file.size/1024))} KB</small></span></span>
      {!file.type.startsWith('audio')&&<input value={caption} maxLength={1024} placeholder="Add a caption (optional)" onChange={e=>setCaption(e.target.value)}/>}
      <Btn icon={X} onClick={()=>{setFile(null);setCaption('')}}>Remove</Btn><Btn primary icon={Send} disabled={busy} onClick={()=>sendFile(file,file.name)}>{busy?'Sending…':'Send'}</Btn></div>
    :rec?<div className="wa-recording"><span className="wa-rec-dot"/><b>Recording {Math.floor(secs/60)}:{String(secs%60).padStart(2,'0')}</b><Btn icon={X} onClick={()=>rec.stop(false)}>Cancel</Btn><Btn primary icon={Square} onClick={()=>rec.stop(true)}>Stop and send</Btn></div>
    :<div className="wa-type">
      <button type="button" className="wa-icon-btn" aria-label="Attach a photo, video, audio or document" title="Attach" onClick={()=>fileInput.current?.click()}><Paperclip/></button>
      <input ref={fileInput} type="file" hidden accept="image/jpeg,image/png,video/mp4,video/3gpp,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv" onChange={e=>{const x=e.target.files?.[0];if(x)setFile(x);e.target.value=''}}/>
      <button type="button" className="wa-icon-btn" aria-label="Send a template" title="Template" onClick={()=>setDialog('template')}><LayoutTemplate/></button>
      <textarea ref={box} rows={1} value={text} maxLength={4096} placeholder="Type a message" onChange={e=>{setText(e.target.value);e.target.style.height='auto';e.target.style.height=Math.min(160,e.target.scrollHeight)+'px'}}
       onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();sendText()}}}/>
      {text.trim()?<button type="button" className="wa-send" aria-label="Send" disabled={busy} onClick={sendText}><Send/></button>
       :<button type="button" className="wa-send" aria-label="Record a voice note" title="Voice note" disabled={busy} onClick={record}><Mic/></button>}
     </div>}
   </div>}
  </>}</section>
  {dialog==='new'&&<NewChat scope={scope} outlets={outlets} close={()=>setDialog('')} opened={id=>{setDialog('template');setF({...f,open:id,filter:'all'});loadList()}}/>}
  {dialog==='template'&&c&&<TemplateDialog chat={c} close={()=>setDialog('')} sent={()=>{setDialog('');loadChat();loadList()}}/>}
  {photo&&<div className="wa-lightbox" role="dialog" aria-label="Photo" onClick={()=>setPhoto(null)}><img src={photo.url} alt={photo.m.body||'Photo'}/>{photo.m.body&&<p>{photo.m.body}</p>}<button type="button" aria-label="Close"><X/></button></div>}
 </div>;
}
