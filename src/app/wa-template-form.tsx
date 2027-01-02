// Choosing an approved template and filling in its blanks: used by the inbox (one customer) and Bulk messages
// (many customers, where a blank can also be "each customer's name", "their outlet's phone" and so on).
import {useEffect,useMemo,useState} from 'react';
import {FileText,Image as ImageIcon,Video,Upload,Check,AlertTriangle,Link2,Phone,CornerDownRight} from 'lucide-react';
import {apiFetch} from './api';
import {viewToken} from './views';
import {fileUrl,type Item} from './wa-api';

export const AUTO_FIELDS=[['@name','Customer\'s name'],['@person','Contact person'],['@outlet','Outlet name'],['@outletPhone','Outlet phone'],['@area','Customer\'s area']];
/** Blanks with these names fill in by themselves for each customer in a bulk send. */
const AUTO_BY_NAME:Record<string,string>={customer_name:'@name',name:'@name',contact_person:'@person',person:'@person',outlet_name:'@outlet',outlet:'@outlet',outlet_phone:'@outletPhone',area:'@area',
 order_no:'@orderNo',bill_no:'@billNo',amount:'@amount',items:'@items',delivery_date:'@deliveryDate',vehicle:'@vehicle',reference:'@reference',paid:'@paid',owes:'@owes'};
export function autoInput(t:Item|undefined,fields:string[][]=AUTO_FIELDS):Item{
 const ok=new Set(fields.map(f=>f[0]));
 if(!t)return {};const body=Object.fromEntries((t.needs?.body?.vars||[]).filter((k:string)=>ok.has(AUTO_BY_NAME[k])).map((k:string)=>[k,AUTO_BY_NAME[k]]));
 return Object.keys(body).length?{body}:{};
}
const label=(t:Item)=>`${t.name} · ${t.language}`;
export type TemplateValue={templateId:string;input:Item};

function HeaderPhoto({localId,name}:{localId:string;name:string}){
 const [url,setUrl]=useState('');
 useEffect(()=>{let live=true;setUrl('');fileUrl(localId).then(u=>{if(live)setUrl(u)},()=>{});return()=>{live=false}},[localId]);
 return url?<img className="wa-tpl-photo" src={url} alt={name||'Photo at the top'}/>:<div className="wa-tpl-media"><ImageIcon/>{name||'image'}</div>;
}
/** The chat bubble as the customer will see it, with the blanks filled in as far as they are known. */
export function TemplatePreview({t,input,auto}:{t:Item;input:Item;auto?:Record<string,string>}){
 const n=t.needs,fillIn=(text:string,vals:Item)=>String(text||'').replace(/{{\s*([a-z0-9_]+)\s*}}/gi,(_,k)=>{const v=vals?.[k];return v?(auto&&v.startsWith('@')?`[${auto[v]||v}]`:v):`{{${k}}}`});
 return <div className="wa-tpl-preview"><div className="wa-bubble-demo">
  {n.header?.format==='TEXT'&&<b>{fillIn(n.header.text,input.header?.text||{})}</b>}
  {n.header?.format==='IMAGE'&&(input.header?.localId||t.sampleLocalId)&&<HeaderPhoto localId={input.header?.localId||t.sampleLocalId} name={input.header?.name||t.sampleName||''}/>}
  {['IMAGE','VIDEO','DOCUMENT'].includes(n.header?.format)&&!(n.header?.format==='IMAGE'&&(input.header?.localId||t.sampleLocalId))&&<div className="wa-tpl-media">{n.header.format==='IMAGE'?<ImageIcon/>:n.header.format==='VIDEO'?<Video/>:<FileText/>}{input.header?.name||n.header.format.toLowerCase()}</div>}
  <p>{fillIn(n.body.text,input.body||{})}</p>
  {n.footer&&<small>{n.footer}</small>}
  {n.buttons.length>0&&<div className="wa-tpl-buttons">{n.buttons.map((b:Item)=><span key={b.index}>{b.type==='URL'?<Link2 size={14}/>:b.type==='PHONE_NUMBER'?<Phone size={14}/>:<CornerDownRight size={14}/>}{b.text}</span>)}</div>}
 </div></div>;
}

export function TemplateForm({templates,value,change,auto,preview=true,fields=AUTO_FIELDS,category}:{templates:Item[];value:TemplateValue;change:(v:TemplateValue)=>void;auto?:boolean;preview?:boolean;fields?:string[][];category?:string}){
 const approved=templates.filter(t=>t.status==='APPROVED'&&(!category||category==='MARKETING'||t.category!=='MARKETING'));
 const t=approved.find(x=>x.id===value.templateId);
 const [uploading,setUploading]=useState(false),[error,setError]=useState('');
 const input=value.input||{},set=(patch:Item)=>change({...value,input:{...input,...patch}});
 const autoNames=useMemo(()=>Object.fromEntries(fields),[fields]);
 async function upload(file:File){
  setUploading(true);setError('');
  try{
   const r=await apiFetch('/api/whatsapp/files?'+new URLSearchParams({name:file.name}),{method:'POST',headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':viewToken()},body:file});
   const d=await r.json();if(!r.ok)throw new Error(d.error);set({header:{...input.header,localId:d.localId,name:file.name}});
  }catch(e){setError((e as Error).message)}finally{setUploading(false)}
 }
 // A plain function, not a component: a component made inside would be new on every key press and lose focus.
 const blank=(k:string,where:string,group:'header'|'body'|'buttons',sub?:string)=>{
  const vals=group==='header'?(input.header?.text||{}):group==='body'?(input.body||{}):(input.buttons||{}),key=sub??k,v=vals[key]||'';
  const put=(x:string)=>group==='header'?set({header:{...input.header,text:{...vals,[key]:x}}}):set({[group]:{...vals,[key]:x}});
  const isAuto=auto&&v.startsWith('@');
  return <label key={group+(sub??k)} className="wa-field">{where} <code>{`{{${k}}}`}</code>
   <span className="wa-blank">{auto&&<select aria-label={`How to fill {{${k}}}`} value={isAuto?v:''} onChange={e=>put(e.target.value)}><option value="">Type it</option>{fields.map(([id,l])=><option key={id} value={id}>{l}</option>)}</select>}
    {!isAuto&&<input value={v} maxLength={group==='buttons'?200:1024} placeholder={group==='body'?(t?.needs.body.examples?.[k]||'Text'):'Text'} onChange={e=>put(e.target.value)}/>}</span></label>;
 };
 return <div className="wa-tpl-form">
  <label className="wa-field">Template<select value={value.templateId} onChange={e=>change({templateId:e.target.value,input:auto?autoInput(approved.find(x=>x.id===e.target.value),fields):{}})}><option value="">Choose an approved template</option>
   {['UTILITY','MARKETING','AUTHENTICATION'].map(cat=>{const list=approved.filter(x=>x.category===cat);return list.length?<optgroup key={cat} label={cat==='UTILITY'?'Utility (bills, updates)':cat==='MARKETING'?'Marketing (offers)':'Authentication'}>{list.map(x=><option key={x.id} value={x.id}>{label(x)}</option>)}</optgroup>:null})}
  </select>{!approved.length&&<small className="wa-bad"><AlertTriangle size={15}/> No approved templates yet. Make one in WhatsApp → Message Templates.</small>}</label>
  {t&&<div className={'wa-tpl-grid'+(preview?'':' solo')}>
   <div className="wa-tpl-blanks">
    {t.category==='MARKETING'&&<p className="iv-note"><AlertTriangle/><span>Marketing template: about ₹0.86 a message, and only customers who agreed to offers get it.</span></p>}
    {['IMAGE','VIDEO','DOCUMENT'].includes(t.needs.header?.format)&&<div className="wa-field">{t.needs.header.format==='IMAGE'?'Photo':t.needs.header.format==='VIDEO'?'Video':'Document (PDF)'} at the top
     <label className="wa-upload"><Upload size={18}/>{uploading?'Uploading…':input.header?.localId?<><Check size={16}/>{input.header.name} · change</>:t.sampleLocalId?<><Check size={16}/>The template's own {t.needs.header.format==='IMAGE'?'photo':'file'} · change</>:'Choose file'}
      <input type="file" hidden accept={t.needs.header.format==='IMAGE'?'image/jpeg,image/png':t.needs.header.format==='VIDEO'?'video/mp4':'application/pdf'} onChange={e=>{const f=e.target.files?.[0];if(f)upload(f);e.target.value=''}}/></label>
     {error&&<small className="wa-bad">{error}</small>}</div>}
    {t.needs.header?.format==='TEXT'&&t.needs.header.vars.map((k:string)=>blank(k,'Heading','header'))}
    {t.needs.body.vars.map((k:string)=>blank(k,'Message','body'))}
    {t.needs.buttons.filter((b:Item)=>b.vars.length).map((b:Item)=>blank(b.vars[0],`Link in "${b.text}"`,'buttons',String(b.index)))}
    {!t.needs.body.vars.length&&!t.needs.header?.vars?.length&&!['IMAGE','VIDEO','DOCUMENT'].includes(t.needs.header?.format)&&<p className="fin-muted">Nothing to fill in: this template is sent as it is.</p>}
   </div>
   {preview&&<TemplatePreview t={t} input={input} auto={auto?autoNames:undefined}/>}
  </div>}
 </div>;
}
/** Every blank has a value (or, for bulk, an automatic field). */
export function templateReady(templates:Item[],v:TemplateValue){
 const t=templates.find(x=>x.id===v.templateId);if(!t)return false;const n=t.needs,i=v.input||{};
 if(['IMAGE','VIDEO','DOCUMENT'].includes(n.header?.format)&&!i.header?.localId&&!t.sampleLocalId)return false;
 if(n.header?.format==='TEXT'&&n.header.vars.some((k:string)=>!String(i.header?.text?.[k]||'').trim()))return false;
 if(n.body.vars.some((k:string)=>!String(i.body?.[k]||'').trim()))return false;
 return n.buttons.every((b:Item)=>!b.vars.length||String(i.buttons?.[String(b.index)]||'').trim());
}
