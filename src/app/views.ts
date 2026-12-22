import {useEffect,useRef} from 'react';
import {apiFetch} from './api';

// Views are saved per user on the server, so filters and an open cart survive a
// refresh and a return visit on another day or device.
let csrf='';
export const viewToken=()=>csrf;
export function setViewToken(token:string){csrf=token}

export function saveView(key:'billing'|'catalogue'|'cart',value:unknown){
  if(!csrf)return;
  apiFetch('/api/views/'+key,{method:'PUT',keepalive:true,
    headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({value})}).catch(()=>{});
}

// Save shortly after the value settles, skip the value restored on mount, and
// flush a pending save when the page closes or the component unmounts.
export function useSavedView(key:'billing'|'catalogue'|'cart',value:unknown,delay=400){
  const json=JSON.stringify(value);
  const pending=useRef<string|null>(null),restored=useRef(json),changed=useRef(false);
  useEffect(()=>{
    if(!changed.current&&json===restored.current)return;
    changed.current=true;pending.current=json;
    const timer=setTimeout(()=>{saveView(key,JSON.parse(json));pending.current=null},delay);
    return ()=>clearTimeout(timer);
  },[key,json]);
  useEffect(()=>{
    const flush=()=>{if(pending.current!==null){saveView(key,JSON.parse(pending.current));pending.current=null}};
    window.addEventListener('pagehide',flush);
    return ()=>{window.removeEventListener('pagehide',flush);flush()};
  },[key]);
}
