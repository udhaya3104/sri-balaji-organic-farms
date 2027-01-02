// The bill on WhatsApp: used by the checkout's "Bill saved" and by Billing. Its ticks, or a button to send it now.
import React,{useEffect,useState} from 'react';
import {MessageCircle} from 'lucide-react';
import {wa} from './wa-api';
import {type Workspace} from './types';
import './checkout.css';

const WA_STATE:Record<string,string>={queued:'sending…',accepted:'sent',sent:'sent',delivered:'delivered',read:'read by the customer',failed:'not sent'};
/** The bill on WhatsApp, from the one Head Office number: its ticks, or a button to send it. Falls back to wa.me. */
export function WaBill({w,orderId,fallback,className='iv-btn'}:{w:Workspace;orderId:string;fallback:React.ReactNode;className?:string}){
 const allowed=w.permissions.view.includes('whatsapp');
 const [st,setSt]=useState<Record<string,any>|null>(null),[busy,setBusy]=useState(false),[err,setErr]=useState('');
 useEffect(()=>{if(!allowed)return;let live=true,n=0;const load=()=>wa('bill/'+orderId).then(r=>{if(live)setSt(r)},()=>{});
  const first=setTimeout(load,700),t=setInterval(()=>{if(++n>10)clearInterval(t);else load()},3000);return()=>{live=false;clearTimeout(first);clearInterval(t)}},[orderId,allowed]);
 if(!allowed||!st?.connected)return <>{fallback}</>;
 const m=st.message;
 if(m)return <span className={'co-wa '+m.status} title={m.error||''}><MessageCircle size={17}/>WhatsApp: {WA_STATE[m.status]||m.status}{m.status==='failed'&&m.error?` · ${m.error}`:''}</span>;
 if(!st.canSend)return <>{fallback}</>;
 return <>{err&&<span className="co-wa failed">{err}</span>}<button type="button" className={className} disabled={busy||!w.permissions.write.includes('whatsapp')} onClick={async()=>{setBusy(true);setErr('');try{setSt(await wa('bill/'+orderId,{method:'POST'}))}catch(e){setErr((e as Error).message)}finally{setBusy(false)}}}>
  <MessageCircle size={18}/>{busy?'Sending…':'Send on WhatsApp'}</button></>;
}
