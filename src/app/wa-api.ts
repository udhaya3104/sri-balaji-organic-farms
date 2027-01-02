// Calls to the WhatsApp endpoints (backend/whatsapp-routes.ts), with the session's security token on changes.
import {apiFetch} from './api';
import {viewToken} from './views';

export type Item=Record<string,any>;
export async function wa(path:string,{method='GET',body}:{method?:string;body?:unknown}={}):Promise<Item>{
 const res=await apiFetch('/api/whatsapp/'+path,{method,headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(method!=='GET'?{'X-CSRF-Token':viewToken()}:{})},
  body:body!==undefined?JSON.stringify(body):undefined});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'Something went wrong. Try again.');
 return data;
}
/** Sends a file as it is (photo, voice note, video, document). */
export async function waUpload(path:string,file:Blob,query:Record<string,string>){
 const res=await apiFetch('/api/whatsapp/'+path+'?'+new URLSearchParams(query),{method:'POST',headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':viewToken()},body:file});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'The file could not be sent.');
 return data;
}
/** A message's photo, voice note or video, read with the session cookie and shown from memory. */
const cache=new Map<string,Promise<string>>();
export function mediaUrl(messageId:string){
 let p=cache.get(messageId);
 if(!p){p=apiFetch('/api/whatsapp/media/'+messageId).then(async r=>{if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||'Not ready');return URL.createObjectURL(await r.blob())});
  p.catch(()=>cache.delete(messageId));cache.set(messageId,p)}
 return p;
}
/** A stored file (a template's sample photo), read the same way. */
export function fileUrl(localId:string){return cached('f:'+localId,'/api/whatsapp/files/'+localId)}
function cached(key:string,url:string){
 let p=cache.get(key);
 if(!p){p=apiFetch(url).then(async r=>{if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||'Not ready');return URL.createObjectURL(await r.blob())});
  p.catch(()=>cache.delete(key));cache.set(key,p)}
 return p;
}
export async function copyText(text:string){
 try{await navigator.clipboard.writeText(text);return true}
 catch{const t=document.createElement('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';document.body.appendChild(t);t.select();const ok=document.execCommand('copy');t.remove();return ok}
}
const ist=(at:string,o:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',...o}).format(new Date(at));
/** "2 Jan, 3:10 pm", or "3:10 pm" for today. */
export function stamp(at?:string){
 if(!at)return '';
 const day=ist(at,{year:'numeric',month:'2-digit',day:'2-digit'}),now=ist(new Date().toISOString(),{year:'numeric',month:'2-digit',day:'2-digit'});
 const time=ist(at,{hour:'numeric',minute:'2-digit',hour12:true}).replace(' ','\u00a0');
 return day===now?time:ist(at,{day:'numeric',month:'short'})+', '+time;
}
export const rupees4=(units:number)=>'₹'+(units/10000).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:4});
