// Head Office's owner hears and sees a new stock request from a franchise the moment it arrives: the app asks the
// server every 15 seconds (GET /api/franchises/waiting), plays a chime and opens a popup for requests not shown
// before. With the tab in the background it also shows a desktop notification, if the browser allows them.
// Loaded lazily from src/app.tsx; the requests themselves are in Franchises → Stock Requests.
import {useEffect,useRef,useState} from 'react';
import {BellRing,Send,Clock} from 'lucide-react';
import {apiFetch} from './api';
import {dateLabel,count} from './types';
import {Btn,Modal} from './kit';
import {ago} from './franchise-model';
import './finance.css';
import './franchises.css';

type Item=Record<string,any>;
const EVERY=15000;

// Browsers play sound only after the person has clicked or typed on the page once, so the first click "unlocks" it.
let sound:AudioContext|null=null;
function audio(){
 try{
  const Ctx=window.AudioContext||(window as any).webkitAudioContext;
  sound=sound||new Ctx();
  if(sound.state==='suspended')sound.resume().catch(()=>{});
  return sound;
 }catch{return null}
}
/** A clear two-note bell, played twice. */
export function chime(){
 const a=audio();if(!a)return;
 const t=a.currentTime+0.05;
 for(const [at,f] of [[0,784],[0.22,1175],[1,784],[1.22,1175]]){
  for(const [mult,level] of [[1,0.45],[2,0.12]]){
   const o=a.createOscillator(),g=a.createGain();
   o.type='sine';o.frequency.value=f*mult;
   g.gain.setValueAtTime(0.0001,t+at);g.gain.exponentialRampToValueAtTime(level,t+at+0.02);g.gain.exponentialRampToValueAtTime(0.0001,t+at+1.1);
   o.connect(g).connect(a.destination);o.start(t+at);o.stop(t+at+1.15);
  }
 }
}

const seenKey=(user:string)=>'sr-alerted-'+user;
const loadSeen=(user:string):string[]=>{try{const v=JSON.parse(localStorage.getItem(seenKey(user))||'[]');return Array.isArray(v)?v:[]}catch{return []}};
const saveSeen=(user:string,ids:string[])=>{try{localStorage.setItem(seenKey(user),JSON.stringify(ids.slice(-300)))}catch{/* private mode */}};

/** Polls for waiting requests, tells the app how many there are, and shows the popup for new ones. */
export default function StockAlerts({user,onCount,open}:{user:string;onCount:(n:number)=>void;open:(id:string|null)=>void}){
 const [fresh,setFresh]=useState<Item[]>([]);
 const seen=useRef<string[]>(loadSeen(user));
 const live=useRef({onCount,open});live.current={onCount,open};
 useEffect(()=>{
  const unlock=()=>{audio();if('Notification' in window&&Notification.permission==='default')Notification.requestPermission().catch(()=>{})};
  window.addEventListener('pointerdown',unlock,{once:true});window.addEventListener('keydown',unlock,{once:true});
  return()=>{window.removeEventListener('pointerdown',unlock);window.removeEventListener('keydown',unlock)};
 },[]);
 useEffect(()=>{
  let stop=false;
  async function check(){
   try{
    const r=await apiFetch('/api/franchises/waiting');if(!r.ok||stop)return;
    const items:Item[]=(await r.json()).items||[];
    live.current.onCount(items.length);
    const added=items.filter(x=>!seen.current.includes(x.id));
    if(!added.length)return;
    seen.current=[...seen.current,...added.map(x=>x.id)];saveSeen(user,seen.current);
    setFresh(old=>[...old.filter(x=>items.some(y=>y.id===x.id)),...added]);
    chime();
    if(document.hidden&&'Notification' in window&&Notification.permission==='granted')for(const x of added){
     const n=new Notification('Stock request from '+x.franchise,{body:`${x.number} · ${x.products} products · ${count(x.units)} in all`,tag:'stock-request-'+x.id});
     n.onclick=()=>{window.focus();setFresh([]);live.current.open(x.id);n.close()};
    }
   }catch{/* offline: try again next time */}
  }
  check();
  const timer=setInterval(check,EVERY);
  const focus=()=>check();window.addEventListener('focus',focus);
  return()=>{stop=true;clearInterval(timer);window.removeEventListener('focus',focus)};
 },[user]);// eslint-disable-line react-hooks/exhaustive-deps
 if(!fresh.length)return null;
 const close=()=>setFresh([]);
 const go=(id:string|null)=>{close();open(id)};
 const one=fresh.length===1?fresh[0]:null;
 return <div className="iv fin fr"><Modal Icon={BellRing} title={one?'New stock request':fresh.length+' new stock requests'} desc={one?one.franchise+' needs stock':'Your franchises need stock'} onClose={close}
  actions={<><Btn icon={Clock} onClick={close}>Later</Btn><Btn primary icon={Send} onClick={()=>go(one?one.id:null)}>{one?'Open '+one.number:'Open stock requests'}</Btn></>}>
  <div className="fr-alerts">{fresh.map(x=><button type="button" key={x.id} onClick={()=>go(x.id)}>
   <span><b>{x.number} · {x.franchise}</b><small>{x.products} products · {count(x.units)} in all{x.neededBy?' · needed by '+dateLabel(x.neededBy):''}</small>
    <small>Asked by {x.by||'the franchise'} · {ago(x.at)}</small>{x.note&&<em>“{x.note}”</em>}</span><Send/></button>)}</div>
 </Modal></div>;
}
