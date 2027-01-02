// WhatsApp → Message Templates. Head Office's owner writes a template once and sends it to Meta for approval;
// then every outlet sends it (inbox, bulk messages, automatic messages). Approval news arrives on the webhook.
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Plus,RefreshCw,Search,Trash2,Copy,LayoutTemplate,Image as ImageIcon,Video,FileText,Type,Ban,Upload,Check,X,Link2,Phone,CornerDownRight,
 AlertTriangle,Clock,CheckCircle2,XCircle,PauseCircle,Info,Sparkles} from 'lucide-react';
import {type Props} from './pages';
import {Btn,Modal,usePersist} from './kit';
import {wa,waUpload,fileUrl,stamp,type Item} from './wa-api';
import {useLoad} from './whatsapp';

// ── Ready-made templates for Head Office and the franchises ──
type Button={type:'QUICK_REPLY'|'URL'|'PHONE_NUMBER';text:string;url?:string;phone?:string};
type Draft={name:string;category:string;language:string;header:{format:string;text:string;localId:string;fileName:string};body:string;examples:Record<string,string>;footer:string;buttons:Button[]};
const FOOTER='Sai Balaji Organic Farms';
const STOP_BUTTON:Button={type:'QUICK_REPLY',text:'Stop offers'};
const STARTERS:{key:string;title:string;group:string;draft:Partial<Draft>}[]=[
 {key:'bill_ready',title:'Bill after a sale',group:'Bills and orders',draft:{category:'UTILITY',header:{format:'TEXT',text:'Your bill is ready',localId:'',fileName:''},
  body:'Hello {{customer_name}}, thank you for shopping with {{outlet_name}}.\n\nBill no: {{bill_no}}\nItems: {{items}}\nTotal: ₹{{amount}}\n\nFor any help, call us on {{outlet_phone}}.'}},
 {key:'order_confirmed',title:'Order confirmed',group:'Bills and orders',draft:{category:'UTILITY',body:'Hi {{customer_name}}, your order {{order_no}} is confirmed at {{outlet_name}}. We will deliver it {{delivery_date}}. Questions? Call {{outlet_phone}}.'}},
 {key:'out_for_delivery',title:'Out for delivery',group:'Bills and orders',draft:{category:'UTILITY',body:'Hi {{customer_name}}, your order {{order_no}} from {{outlet_name}} is on the way and will reach you soon. For help, call {{outlet_phone}}.'}},
 {key:'order_delivered',title:'Delivered',group:'Bills and orders',draft:{category:'UTILITY',body:'Hi {{customer_name}}, your order {{order_no}} has been delivered. Thank you for choosing {{outlet_name}}. Call {{outlet_phone}} if anything is not right.'}},
 {key:'payment_reminder',title:'Payment pending',group:'Bills and orders',draft:{category:'UTILITY',body:'Hi {{customer_name}}, a gentle reminder that ₹{{amount}} is pending for bill {{bill_no}} at {{outlet_name}}. Please pay when convenient, or call {{outlet_phone}} for details.'}},
 {key:'payment_received',title:'Payment received',group:'Bills and orders',draft:{category:'UTILITY',body:'Hi {{customer_name}}, we have received your payment of ₹{{amount}} for bill {{bill_no}}. Thank you for choosing {{outlet_name}}.'}},
 {key:'reorder_reminder',title:'Time to order again',group:'Offers and news',draft:{category:'MARKETING',body:'Hi {{customer_name}}, time for fresh eggs again? Reply ORDER and {{outlet_name}} will deliver today. Or call us on {{outlet_phone}}.',buttons:[{type:'QUICK_REPLY',text:'Order now'},STOP_BUTTON]}},
 {key:'weekly_offer',title:'Offer with a photo',group:'Offers and news',draft:{category:'MARKETING',header:{format:'IMAGE',text:'',localId:'',fileName:''},body:'Hi {{customer_name}}, this week at {{outlet_name}}: {{offer}}. Fresh country eggs and farm products, delivered to your door. Call {{outlet_phone}} to order.',buttons:[{type:'QUICK_REPLY',text:'Order now'},STOP_BUTTON]}},
 {key:'new_outlet',title:'New outlet opening',group:'Offers and news',draft:{category:'MARKETING',header:{format:'IMAGE',text:'',localId:'',fileName:''},body:'Good news, {{customer_name}}! Sai Balaji Organic Farms has opened {{outlet_name}} in {{area}}. Visit us for fresh eggs and farm products, or call {{outlet_phone}} for home delivery.',buttons:[STOP_BUTTON]}},
 {key:'festival_wishes',title:'Festival wishes',group:'Offers and news',draft:{category:'MARKETING',header:{format:'IMAGE',text:'',localId:'',fileName:''},body:'Happy {{festival}}, {{customer_name}}! Celebrate with farm-fresh goodness from {{outlet_name}}: {{offer}}. Call {{outlet_phone}} to order.',buttons:[STOP_BUTTON]}},
];
const BLANKS:[string,string,string][]=[['customer_name','Customer name','Ravi Kumar'],['outlet_name','Outlet name','Sai Balaji Organic Farms, Porur'],['outlet_phone','Outlet phone','98400 12345'],
 ['bill_no','Bill no','B-1024'],['items','Items','30 country eggs, 1 kg ghee'],['amount','Amount','450'],['order_no','Order no','SO-2041'],['delivery_date','Delivery day','tomorrow morning'],
 ['offer','Offer','10% off on 30-egg trays'],['area','Area','Porur'],['festival','Festival','Pongal']];
const EXAMPLE=Object.fromEntries(BLANKS.map(([k,,e])=>[k,e]));
const EMPTY:Draft={name:'',category:'UTILITY',language:'en',header:{format:'NONE',text:'',localId:'',fileName:''},body:'',examples:{},footer:FOOTER,buttons:[]};
const slug=(v:string)=>v.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
const blanksIn=(text:string)=>[...new Set([...String(text||'').matchAll(/{{\s*([^{}]+?)\s*}}/g)].map(m=>m[1]))];

const REASONS:Record<string,string>={INVALID_FORMAT:'Meta found a formatting problem: check the blanks, the examples and the buttons.',TAG_CONTENT_MISMATCH:'The words do not match the chosen kind (utility or marketing).',
 PROMOTIONAL:'Meta thinks it is an offer. Make it a Marketing template, or remove the offer words.',INCORRECT_CATEGORY:'Meta thinks it is in the wrong kind. Try the other one.',SCAM:'Meta thinks it could mislead customers.',ABUSIVE_CONTENT:'Meta found words it does not allow.'};
const STATUS:Record<string,[string,string,React.ComponentType<any>]>={APPROVED:['Approved','ok',CheckCircle2],PENDING:['Waiting for Meta','wait',Clock],IN_APPEAL:['Appeal with Meta','wait',Clock],
 REJECTED:['Rejected','bad',XCircle],PAUSED:['Paused by Meta','bad',PauseCircle],DISABLED:['Turned off by Meta','bad',Ban],FLAGGED:['Flagged by Meta','bad',AlertTriangle],LIMIT_EXCEEDED:['Over the limit','bad',AlertTriangle]};
const FILTERS=[['all','All'],['APPROVED','Approved'],['waiting','Waiting'],['problem','Rejected or paused']];
const catName=(c:string)=>c==='MARKETING'?'Marketing':c==='UTILITY'?'Utility':c==='AUTHENTICATION'?'Login code':c;

/** *bold*, _italic_ and ~struck~, as WhatsApp shows them; blanks get a soft highlight. */
function waText(text:string,values:Record<string,string>={}){
 return String(text||'').split(/({{\s*[^{}]+?\s*}})/g).map((bit,i)=>{const k=bit.match(/^{{\s*([^{}]+?)\s*}}$/)?.[1];
  if(k)return <mark key={i} className="wa-fill">{values[k]||`{{${k}}}`}</mark>;
  return <React.Fragment key={i}>{bit.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g).map((x,j)=>x.length>2&&x[0]==='*'&&x.at(-1)==='*'?<b key={j}>{x.slice(1,-1)}</b>:x.length>2&&x[0]==='_'&&x.at(-1)==='_'?<i key={j}>{x.slice(1,-1)}</i>:x.length>2&&x[0]==='~'&&x.at(-1)==='~'?<s key={j}>{x.slice(1,-1)}</s>:x)}</React.Fragment>});
}
function Photo({localId,alt}:{localId:string;alt:string}){
 const [url,setUrl]=useState('');
 useEffect(()=>{let live=true;fileUrl(localId).then(u=>{if(live)setUrl(u)},()=>{});return()=>{live=false}},[localId]);
 return url?<img src={url} alt={alt}/>:<div className="wa-demo-media"><ImageIcon/></div>;
}
/** The message as a customer sees it on the phone. */
function Demo({header,body,footer,buttons,values}:{header:{format:string;text?:string;localId?:string;fileName?:string}|null;body:string;footer:string;buttons:{type:string;text:string}[];values:Record<string,string>}){
 const f=header?.format||'NONE';
 return <div className="wa-phone"><div className="wa-demo">
  {f==='IMAGE'&&(header?.localId?<Photo localId={header.localId} alt="Photo at the top"/>:<div className="wa-demo-media"><ImageIcon/><span>Photo</span></div>)}
  {f==='VIDEO'&&<div className="wa-demo-media"><Video/><span>{header?.fileName||'Video'}</span></div>}
  {f==='DOCUMENT'&&<div className="wa-demo-doc"><FileText/><span>{header?.fileName||'Document.pdf'}</span></div>}
  {f==='TEXT'&&header?.text&&<b className="wa-demo-head">{waText(header.text,values)}</b>}
  <p>{body?waText(body,values):<span className="wa-muted">Your message shows here.</span>}</p>
  {footer&&<small>{footer}</small>}
  <em>{new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',hour12:true}).format(new Date())}</em>
 </div>{buttons.filter(b=>b.text.trim()).map((b,i)=><div key={i} className="wa-demo-btn">{b.type==='URL'?<Link2 size={15}/>:b.type==='PHONE_NUMBER'?<Phone size={15}/>:<CornerDownRight size={15}/>}{b.text}</div>)}</div>;
}

export function WaTemplates({w}:Props){
 void w;
 const [ui,setUi]=usePersist('wa-templates',{filter:'all',q:'',open:false,draft:EMPTY as Draft});
 const [d,error,reload]=useLoad<Item>(()=>wa('templates'),[]);
 const [syncing,setSyncing]=useState(false),[note,setNote]=useState(''),[gone,setGone]=useState<Item|null>(null);
 const list:Item[]=d?.templates||[],q=ui.q.trim().toLowerCase();
 const shown=list.filter(t=>(ui.filter==='all'||(ui.filter==='waiting'?['PENDING','IN_APPEAL'].includes(t.status):ui.filter==='problem'?['REJECTED','PAUSED','DISABLED','FLAGGED'].includes(t.status):t.status===ui.filter))
  &&(!q||t.name.includes(q)||String(t.needs?.body?.text||'').toLowerCase().includes(q)));
 const count=(f:string)=>f==='all'?list.length:list.filter(t=>f==='waiting'?['PENDING','IN_APPEAL'].includes(t.status):f==='problem'?['REJECTED','PAUSED','DISABLED','FLAGGED'].includes(t.status):t.status===f).length;
 const sync=async()=>{setSyncing(true);setNote('');try{const r=await wa('templates/sync',{method:'POST'});setNote(`Read ${r.count} template${r.count===1?'':'s'} from Meta.`);reload()}catch(e){setNote((e as Error).message)}finally{setSyncing(false)}};
 const copyOf=(t:Item)=>{const n=t.needs;setUi({...ui,open:true,draft:{...EMPTY,name:t.name+'_2',category:t.category==='MARKETING'?'MARKETING':'UTILITY',language:t.language,
  header:{format:n.header?.format||'NONE',text:n.header?.format==='TEXT'?n.header.text:'',localId:t.sampleLocalId||'',fileName:t.sampleName||''},body:n.body.text,examples:{...EXAMPLE,...n.body.examples},footer:n.footer,
  buttons:n.buttons.filter((b:Item)=>!b.vars.length).map((b:Item)=>({type:b.type,text:b.text,url:b.url,phone:b.phone?.replace(/^\+/,'')}))}})};
 const canMake=!!d?.canMake;
 return <div className="wa-templates">
  <div className="wa-tpl-bar">
   <div className="wa-chips">{FILTERS.map(([k,l])=><button type="button" key={k} aria-pressed={ui.filter===k} onClick={()=>setUi({...ui,filter:k})}>{l} <span>{count(k)}</span></button>)}</div>
   <label className="wa-search"><Search size={18}/><input placeholder="Search templates" value={ui.q} onChange={e=>setUi({...ui,q:e.target.value})}/></label>
   {canMake&&<Btn icon={RefreshCw} disabled={syncing||!d?.connected} onClick={sync}>{syncing?'Reading…':'Read from Meta'}</Btn>}
   {canMake&&<Btn primary icon={Plus} disabled={!d?.connected} onClick={()=>setUi({...ui,open:true})}>New template</Btn>}
  </div>
  {d&&!d.connected&&<p className="iv-note"><Info/><span>Connect WhatsApp in <b>WhatsApp → Settings</b> first. Templates are made with Meta.</span></p>}
  {(note||d?.syncedAt)&&<p className="wa-muted wa-sync-note">{note||`Last read from Meta ${stamp(d!.syncedAt)}. New approvals arrive by themselves.`}</p>}
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {!d?<p role="status">Loading templates…</p>:!shown.length?<div className="wa-none wide"><LayoutTemplate/><b>{list.length?'No templates match':'No templates yet'}</b>
   <span>{list.length?'Try another filter.':canMake?'Start from a ready-made one: bill, order updates, payment reminders and offers are prepared for you.':'Head Office\'s owner makes the templates; they show here once Meta approves them.'}</span>
   {!list.length&&canMake&&d.connected&&<Btn primary icon={Sparkles} onClick={()=>setUi({...ui,open:true})}>Make the first template</Btn>}</div>
  :<div className="wa-tpl-cards">{shown.map(t=>{const n=t.needs,[label,tone,Icon]=STATUS[t.status]||[t.status||'Unknown','wait',Info];
   return <article key={t.id} className="wa-tpl-card">
    <header><div><b>{t.name}</b><span>{(d.languages||[]).find((l:string[])=>l[0]===t.language)?.[1]||t.language} · {catName(t.category)}{t.quality&&t.quality!=='UNKNOWN'?` · quality ${String(t.quality).toLowerCase()}`:''}</span></div><i className={'wa-state '+tone}><Icon size={15}/>{label}</i></header>
    {t.reason&&<p className="wa-bad wa-reason"><AlertTriangle size={15}/>{REASONS[t.reason]||`Meta's reason: ${String(t.reason).replace(/_/g,' ').toLowerCase()}`}</p>}
    <Demo header={n.header?{format:n.header.format,text:n.header.text,localId:t.sampleLocalId,fileName:t.sampleName}:null} body={n.body.text} footer={n.footer} buttons={n.buttons} values={{...EXAMPLE,...n.body.examples}}/>
    <footer><span className="wa-muted">{t.createdAt?`Made ${stamp(t.createdAt)}${t.createdByName?' by '+t.createdByName:''}`:'Made in Meta'}</span>
     {canMake&&<><Btn icon={Copy} onClick={()=>copyOf(t)}>Copy</Btn><Btn icon={Trash2} onClick={()=>setGone(t)}>Delete</Btn></>}</footer>
   </article>})}</div>}
  {ui.open&&<Editor draft={ui.draft} languages={d?.languages||[['en','English']]} hasAppId={!!d?.appId} change={draft=>setUi({...ui,open:true,draft})}
   close={()=>setUi({...ui,open:false})} made={t=>{setUi({...ui,open:false,draft:EMPTY,filter:'all'});setNote(`"${t.name}" is with Meta for approval. It usually takes a few minutes; this page changes by itself.`);reload()}}/>}
  {gone&&<DeleteTemplate t={gone} close={()=>setGone(null)} done={()=>{setGone(null);reload()}}/>}
 </div>;
}

function DeleteTemplate({t,close,done}:{t:Item;close:()=>void;done:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const go=async()=>{setBusy(true);setError('');try{await wa('templates/'+t.id,{method:'DELETE'});done()}catch(e){setError((e as Error).message);setBusy(false)}};
 return <Modal title={`Delete ${t.name}?`} Icon={Trash2} light onClose={close} desc="Meta deletes it too. Automatic messages and bulk sends that use it stop working."
  actions={<><Btn icon={X} onClick={close}>Keep it</Btn><Btn primary icon={Trash2} disabled={busy} onClick={go}>{busy?'Deleting…':'Delete'}</Btn></>}>
  <p className="wa-pad">The same name cannot be used again for 30 days. {error&&<span className="wa-bad"><AlertTriangle size={15}/>{error}</span>}</p>
 </Modal>;
}

function Editor({draft,languages,hasAppId,change,close,made}:{draft:Draft;languages:string[][];hasAppId:boolean;change:(d:Draft)=>void;close:()=>void;made:(t:Item)=>void}){
 const [busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState('');
 const box=useRef<HTMLTextAreaElement>(null);
 const set=(patch:Partial<Draft>)=>change({...draft,...patch}),head=(patch:Partial<Draft['header']>)=>set({header:{...draft.header,...patch}});
 const vars=useMemo(()=>blanksIn(draft.body),[draft.body]),headVars=draft.header.format==='TEXT'?blanksIn(draft.header.text):[];
 const values={...EXAMPLE,...draft.examples};
 const start=(key:string)=>{const s=STARTERS.find(x=>x.key===key);if(!s)return;const next={...EMPTY,...s.draft,name:s.key,language:draft.language} as Draft;
  next.examples=Object.fromEntries(blanksIn(next.body).map(k=>[k,EXAMPLE[k]||'']));change(next);setError('')};
 const insert=(k:string)=>{const t=box.current,tag=`{{${k}}}`;if(!t){set({body:draft.body+tag});return}
  const a=t.selectionStart??draft.body.length,b=t.selectionEnd??a,next=draft.body.slice(0,a)+tag+draft.body.slice(b);
  set({body:next,examples:{...draft.examples,[k]:draft.examples[k]||EXAMPLE[k]||''}});requestAnimationFrame(()=>{t.focus();t.setSelectionRange(a+tag.length,a+tag.length)})};
 const upload=async(file:File)=>{setUploading(true);setError('');try{const r=await waUpload('files',file,{name:file.name});head({localId:r.localId,fileName:file.name})}catch(e){setError((e as Error).message)}finally{setUploading(false)}};
 const button=(i:number,patch:Partial<Button>)=>set({buttons:draft.buttons.map((b,j)=>j===i?{...b,...patch}:b)});
 const media=['IMAGE','VIDEO','DOCUMENT'].includes(draft.header.format);
 const problem=!slug(draft.name)?'Give the template a name':!draft.body.trim()?'Write the message':media&&!draft.header.localId?'Add the sample file for the top':media&&!hasAppId?'Paste the App ID in WhatsApp → Settings (Meta needs it for a photo template)':
  [...vars,...headVars].find(k=>!String(values[k]||'').trim())?`Give an example for {{${[...vars,...headVars].find(k=>!String(values[k]||'').trim())}}}`:'';
 const submit=async()=>{setBusy(true);setError('');
  try{const r=await wa('templates',{method:'POST',body:{name:draft.name,category:draft.category,language:draft.language,body:draft.body,footer:draft.footer,buttons:draft.buttons,
   header:{format:draft.header.format,text:draft.header.text,localId:draft.header.localId,example:headVars[0]?values[headVars[0]]:''},examples:Object.fromEntries([...vars,...headVars].map(k=>[k,values[k]||'']))}});made(r.template)}
  catch(e){setError((e as Error).message);setBusy(false)}};
 const TOPS:[string,string,React.ComponentType<any>][]=[['NONE','Nothing',Ban],['TEXT','Heading',Type],['IMAGE','Photo',ImageIcon],['VIDEO','Video',Video],['DOCUMENT','PDF',FileText]];
 return <Modal wide title="New message template" Icon={LayoutTemplate} light onClose={close} desc="Meta checks each template once. After approval any outlet can send it, and the blanks fill in for each customer."
  actions={<>{problem&&<span className="wa-muted wa-why">{problem}</span>}<Btn icon={X} onClick={close}>Close</Btn><Btn primary icon={Check} disabled={busy||!!problem} onClick={submit}>{busy?'Sending to Meta…':'Send to Meta for approval'}</Btn></>}>
  <div className="wa-editor">
   <div className="wa-editor-form">
    <label className="wa-field">Start from a ready-made one<select value="" onChange={e=>start(e.target.value)}><option value="">Choose… (or write your own below)</option>
     {['Bills and orders','Offers and news'].map(g=><optgroup key={g} label={g}>{STARTERS.filter(s=>s.group===g).map(s=><option key={s.key} value={s.key}>{s.title}</option>)}</optgroup>)}</select></label>
    <div className="wa-editor-row">
     <label className="wa-field">Name<input value={draft.name} maxLength={80} placeholder="bill_ready" onChange={e=>set({name:e.target.value})}/><small>Saved as <code>{slug(draft.name)||'…'}</code>. Small letters and _ only.</small></label>
     <label className="wa-field">Language<select value={draft.language} onChange={e=>set({language:e.target.value})}>{languages.map(([c,l])=><option key={c} value={c}>{l}</option>)}</select></label>
    </div>
    <div className="wa-field">Kind
     <div className="wa-kinds">{[['UTILITY','Utility','Bills, order and delivery updates, payment reminders. About ₹0.12 each; free while the customer\'s 24-hour chat is open.'],
      ['MARKETING','Marketing','Offers, new products, festival wishes. About ₹0.86 each; only to customers who agreed to offers.']].map(([k,l,t])=>
      <button type="button" key={k} className="wa-kind" aria-pressed={draft.category===k} onClick={()=>set({category:k})}><b>{l}</b><span>{t}</span></button>)}</div></div>
    <div className="wa-field">At the top
     <div className="wa-seg">{TOPS.map(([k,l,I])=><button type="button" key={k} aria-pressed={draft.header.format===k} onClick={()=>head({format:k})}><I size={16}/>{l}</button>)}</div>
     {draft.header.format==='TEXT'&&<input value={draft.header.text} maxLength={60} placeholder="Your bill is ready" onChange={e=>head({text:e.target.value})}/>}
     {media&&<label className="wa-upload"><Upload size={18}/>{uploading?'Uploading…':draft.header.localId?<><Check size={16}/>{draft.header.fileName||'File'} · change</>:`Choose a sample ${draft.header.format==='IMAGE'?'photo (JPG or PNG)':draft.header.format==='VIDEO'?'video (MP4)':'PDF'}`}
      <input type="file" hidden accept={draft.header.format==='IMAGE'?'image/jpeg,image/png':draft.header.format==='VIDEO'?'video/mp4':'application/pdf'} onChange={e=>{const f=e.target.files?.[0];if(f)upload(f);e.target.value=''}}/></label>}
     {media&&<small>Meta looks at this sample to approve. It is also sent by default; each send can use another {draft.header.format==='IMAGE'?'photo':'file'}.</small>}
    </div>
    <label className="wa-field">Message<textarea ref={box} rows={7} value={draft.body} maxLength={1024} placeholder="Hi {{customer_name}}, …" onChange={e=>set({body:e.target.value})}/>
     <small>{draft.body.length}/1024 · *bold* · _italic_ · a blank cannot be the first or last word.</small></label>
    <div className="wa-field">Add a blank <div className="wa-blanks">{BLANKS.map(([k,l])=><button type="button" key={k} onClick={()=>insert(k)}><Plus size={13}/>{l}</button>)}</div></div>
    {[...new Set([...headVars,...vars])].length>0&&<div className="wa-field">Examples for Meta <small>Meta reads these to approve. Customers get their own details.</small>
     <div className="wa-examples">{[...new Set([...headVars,...vars])].map(k=><label key={k}><code>{`{{${k}}}`}</code><input value={values[k]||''} maxLength={200} onChange={e=>set({examples:{...draft.examples,[k]:e.target.value}})}/></label>)}</div></div>}
    <label className="wa-field">Small line at the bottom (optional)<input value={draft.footer} maxLength={60} onChange={e=>set({footer:e.target.value})}/></label>
    <div className="wa-field">Buttons (optional)
     {draft.buttons.map((b,i)=><div key={i} className="wa-btn-row"><span className="wa-tag">{b.type==='URL'?<Link2 size={13}/>:b.type==='PHONE_NUMBER'?<Phone size={13}/>:<CornerDownRight size={13}/>}{b.type==='URL'?'Website':b.type==='PHONE_NUMBER'?'Call':'Quick reply'}</span>
      <input value={b.text} maxLength={25} placeholder="Button words" onChange={e=>button(i,{text:e.target.value})}/>
      {b.type==='URL'&&<input value={b.url||''} placeholder="https://…" onChange={e=>button(i,{url:e.target.value.trim()})}/>}
      {b.type==='PHONE_NUMBER'&&<input value={b.phone||''} inputMode="tel" placeholder="98400 12345" onChange={e=>button(i,{phone:e.target.value})}/>}
      <button type="button" className="wa-x" aria-label="Remove button" onClick={()=>set({buttons:draft.buttons.filter((_,j)=>j!==i)})}><X size={16}/></button></div>)}
     {draft.buttons.length<10&&<div className="wa-blanks">
      <button type="button" onClick={()=>set({buttons:[...draft.buttons,{type:'QUICK_REPLY',text:''}]})}><Plus size={13}/>Quick reply</button>
      {draft.buttons.filter(b=>b.type==='URL').length<2&&<button type="button" onClick={()=>set({buttons:[...draft.buttons,{type:'URL',text:'Visit website',url:'https://'}]})}><Plus size={13}/>Website</button>}
      {!draft.buttons.some(b=>b.type==='PHONE_NUMBER')&&<button type="button" onClick={()=>set({buttons:[...draft.buttons,{type:'PHONE_NUMBER',text:'Call us',phone:''}]})}><Plus size={13}/>Call</button>}
      {draft.category==='MARKETING'&&!draft.buttons.some(b=>/^stop/i.test(b.text))&&<button type="button" onClick={()=>set({buttons:[...draft.buttons,STOP_BUTTON]})}><Plus size={13}/>"Stop offers"</button>}
     </div>}
     {draft.category==='MARKETING'&&<small>A "Stop offers" button lets a customer opt out in one tap; the app then stops sending to them.</small>}
    </div>
    {error&&<p className="wa-bad" role="alert"><AlertTriangle size={16}/>{error}</p>}
   </div>
   <aside className="wa-editor-preview"><b>What the customer sees</b>
    <Demo header={draft.header.format==='NONE'?null:draft.header} body={draft.body} footer={draft.footer} buttons={draft.buttons} values={values}/>
    <p className="wa-muted">Highlighted words are the blanks, shown with the examples.</p></aside>
  </div>
 </Modal>;
}
