// WhatsApp counts and alerts for everyone with the inbox: every 10 seconds the app asks how many customer
// messages are unread (the green count beside WhatsApp Inbox) and, for Head Office's owner, how many failures are
// new (the red count beside Failed & Logs). A new customer message plays a soft two-note sound; a new failure opens
// a small popup. With the tab in the background a desktop notification shows, if the browser allows them.
// Loaded lazily from src/app.tsx.
import {useEffect,useRef,useState} from 'react';
import {MessageCircle,AlertTriangle,X} from 'lucide-react';
import {apiFetch} from './api';
import './wa-alerts.css';

const EVERY=10000;
let sound:AudioContext|null=null;
function audio(){try{const Ctx=window.AudioContext||(window as any).webkitAudioContext;sound=sound||new Ctx();if(sound.state==='suspended')sound.resume().catch(()=>{});return sound}catch{return null}}
/** A short, soft "ding-dong", quieter than the stock request bell. */
function ding(){
 const a=audio();if(!a)return;const t=a.currentTime+0.03;
 for(const [at,f] of [[0,988],[0.16,1319]]){const o=a.createOscillator(),g=a.createGain();o.type='sine';o.frequency.value=f;
  g.gain.setValueAtTime(0.0001,t+at);g.gain.exponentialRampToValueAtTime(0.28,t+at+0.015);g.gain.exponentialRampToValueAtTime(0.0001,t+at+0.5);o.connect(g).connect(a.destination);o.start(t+at);o.stop(t+at+0.55)}
}
export default function WaAlerts({onCounts,open}:{onCounts:(c:Record<string,number>)=>void;open:(path:string)=>void}){
 const [failed,setFailed]=useState(0);
 const last=useRef<{latest:string;alerts:number}|null>(null);
 const live=useRef({onCounts,open});live.current={onCounts,open};
 useEffect(()=>{
  const unlock=()=>audio();window.addEventListener('pointerdown',unlock,{once:true});window.addEventListener('keydown',unlock,{once:true});
  return()=>{window.removeEventListener('pointerdown',unlock);window.removeEventListener('keydown',unlock)};
 },[]);
 useEffect(()=>{
  let stop=false;
  async function check(){
   try{
    const r=await apiFetch('/api/whatsapp/summary');if(!r.ok||stop)return;const s=await r.json();
    live.current.onCounts({'whatsapp/inbox':s.unread||0,'whatsapp/logs':s.alerts||0});
    const before=last.current;last.current={latest:s.latest||'',alerts:s.alerts||0};
    if(!before)return;// the first look only sets the counts
    if(s.latest&&s.latest>before.latest){
     const onInbox=location.pathname.replace(/^\/+/,'').startsWith('whatsapp/inbox');
     if(!onInbox||document.hidden)ding();
     if(document.hidden&&'Notification' in window&&Notification.permission==='granted'){const n=new Notification('New WhatsApp message',{body:`${s.waiting} chat${s.waiting===1?'':'s'} waiting for an answer`,tag:'wa-inbox'});n.onclick=()=>{window.focus();live.current.open('whatsapp/inbox');n.close()}}
    }
    if(s.alerts>before.alerts)setFailed(s.alerts);
   }catch{/* offline: next time */}
  }
  check();const timer=setInterval(check,EVERY);
  const again=()=>check();window.addEventListener('focus',again);window.addEventListener('crm:wa-refresh',again);
  return()=>{stop=true;clearInterval(timer);window.removeEventListener('focus',again);window.removeEventListener('crm:wa-refresh',again)};
 },[]);
 if(!failed)return null;
 return <div className="wa-toast" role="alert"><AlertTriangle/><div><b>WhatsApp: {failed} new problem{failed===1?'':'s'}</b><span>A message failed or Meta sent a warning.</span></div>
  <button type="button" className="iv-btn solid" onClick={()=>{setFailed(0);open('whatsapp/logs')}}><MessageCircle size={16}/> Open</button>
  <button type="button" className="wa-toast-x" aria-label="Later" onClick={()=>setFailed(0)}><X size={18}/></button></div>;
}
