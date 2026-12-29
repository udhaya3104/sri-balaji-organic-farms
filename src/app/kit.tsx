// Small building blocks shared by the newer workspaces (inventory, purchases,
// customers, dashboard). Kept free of heavy imports so any page can use them.
import React,{useState,useEffect,useRef,useContext} from 'react';
import {Package,Coins,Plus,X,Download,Warehouse,ClipboardList,Check,Clock} from 'lucide-react';
import {rupees,dateLabel} from './types';
import {downloadReport} from './stock-export';
import {BusinessName} from './business-name';
import './kit.css';

type Item=Record<string,any>;

export const money=(n:any)=>n==null?'—':n<0?'−'+rupees(-n):rupees(n||0);

export function Btn({children,primary=false,icon:Icon=Plus,className='',...rest}:any){
 return <button type="button" className={'iv-btn'+(primary?' solid':'')+(className?' '+className:'')} {...rest}>{Icon&&<Icon size={18}/>} {children}</button>;
}
export function Selector({title,options,blank,...rest}:any){
 const id=React.useId();
 const [query,setQuery]=useState<string|null>(null);
 if(blank&&options.length>25){
  const labels=options.map((o:any)=>String(o.name??o));
  const entries=options.map((o:any,i:number)=>({id:o.id??o,text:labels.indexOf(labels[i])===labels.lastIndexOf(labels[i])?labels[i]:labels[i]+' · '+(o.id??i)}));
  const chosen=entries.find((o:any)=>o.id===rest.value);
  return <label>{title}<input type="search" autoComplete="off" list={id} aria-label={title||blank}
   placeholder={blank} value={query??chosen?.text??''} onFocus={e=>e.target.select()}
   onBlur={()=>setQuery(null)} onChange={e=>{
    const v=e.target.value,option=entries.find((o:any)=>o.text===v);
    setQuery(option?null:v);
    if(option||!v)rest.onChange({target:{value:option?.id||''}});
   }}/><datalist id={id}>{entries.map((o:any)=><option key={o.id} value={o.text}/>)}</datalist></label>;
 }
 return <label>{title}<select aria-label={title||blank} {...rest}>{blank&&<option value="">{blank}</option>}{options.map((o:any)=><option key={o.id??o} value={o.id??o}>{o.name??o}</option>)}</select></label>;
}
export function Tabs({choices,current,change}:any){
 return <div className="iv-tabs">{choices.map((t:string)=><button type="button" key={t} aria-pressed={current===t} onClick={()=>change(t)}>{t}</button>)}</div>;
}
export function Hero({stats,title='',desc='',Icon=Package,children=null}:any){
 return <section className={'iv-hero'+(title?' titled':'')}><div className="iv-eggs"/>
 {title&&<div className="iv-title"><Icon/><div><h2>{title}</h2>{desc}</div></div>}
 {stats.map(([label,n,Symbol=Coins,sub]:any)=><div className="iv-stat" key={label}><Symbol/><div>{label}<strong>{n}</strong>{sub&&<small>{sub}</small>}</div></div>)}
 {children}</section>;
}
export function Modal({title,desc='',Icon=Package,children,onClose,actions,light=false,wide=false}:any){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close()},[]);
 return <dialog className={'iv-modal'+(wide?' wide':'')} ref={ref} onCancel={e=>{e.preventDefault();onClose()}} aria-label={title}>
  <div className={'iv-modal-head'+(light?' light':'')}>{!light&&<div className="iv-eggs"/>}<Icon/><div><h2>{title}</h2>{desc}</div><button type="button" aria-label="Close" onClick={onClose}><X/></button></div>
  <div className="iv-scroll">{children}</div>{actions&&<div className="iv-foot">{actions}</div>}
 </dialog>;
}

/** Status pill. Green for finished, red for problems, grey for not started. */
export function tag(s:string){
 const ok=/^(Received|Paid|Posted|Closed|Active|Applied|Done|Delivered|Sent|Order placed|Buying now)$/.test(s),bad=/Overdue|Cancelled|Declined|Void|Reversed|Late|Archived|Lost/.test(s),soft=/Draft|Not billed|—|No orders yet|Going quiet|Upcoming/.test(s);
 return <span className={'iv-tag'+(ok?' ok':bad?' bad':soft?' soft':'')}>{s}</span>;
}
/** Filters and open records survive a refresh and a return the next day. */
export function usePersist<T>(key:string,initial:T):[T,(v:T)=>void]{
 const [v,setV]=useState<T>(()=>{try{return {...initial,...JSON.parse(localStorage.getItem(key)||'null')}}catch{return initial}});
 return [v,(next:T)=>{setV(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{/* storage full or blocked */}}];
}
/** Rewrites the address bar without a new history entry. */
export function remember(query:string){
 const u=new URL(window.location.href);u.search=query;window.history.replaceState(window.history.state,'',u);
}
export function exportRows(mode:string,title:string,cols:any[][],rows:Item[]){
 const cash=new Set(cols.filter(c=>c[3]==='money').map(c=>c[0]));
 const shaped=rows.map(r=>Object.fromEntries(cols.map(([k])=>[k,cash.has(k)?(r[k]==null?'':r[k]/100):r[k]])));
 downloadReport(mode,title,cols.map(([k,label])=>[k,label+(cash.has(k)?' (₹)':'')]),shaped,true);
}
export function ExportMenu({title,cols,rows}:{title:string;cols:any[][];rows:Item[]}){
 return <details className="pu-export"><summary className="iv-btn"><Download size={18}/>Export</summary><div>
  {['Excel','CSV','Print / PDF'].map(m=><button key={m} onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;exportRows(m,title,cols,rows)}}>{m}</button>)}</div></details>;
}
/** Grid column shorthand: [key,label,render?,'money'|'date'?,hiddenByDefault?]. */
export const gridCols=(cols:any[][])=>cols.map(([k,label,render,kind,hidden])=>[k,label,render||(kind==='money'?(r:Item)=>money(r[k]):kind==='date'?(r:Item)=>dateLabel(r[k]):null),hidden]);

export function Head({title,children}:any){
 return <div className="iv-head"><h1>{title}</h1><span><Warehouse/>{useContext(BusinessName)}</span><div>{children}</div></div>;
}
export function Empty({icon:Icon=ClipboardList,title,text,action}:any){
 return <div className="iv-empty"><Icon/><b>{title}</b>{text&&<span>{text}</span>}{action}</div>;
}
export function counted(rows:Item[],tabs:string[],key='status'){
 return tabs.map(t=>t+' ('+(t==='All'?rows.length:rows.filter(r=>r[key]===t).length)+')');
}
/** A required one-line reason before a hard-to-undo step. */
export function Ask({label,confirm,onCancel,busy,placeholder='Reason (required)',optional=false}:any){
 const [why,setWhy]=useState('');
 return <div className="iv-box pu-ask"><label>{label}<input autoFocus value={why} maxLength={300} onChange={e=>setWhy(e.target.value)} placeholder={placeholder}/></label>
  <Btn icon={X} onClick={onCancel}>Back</Btn><Btn primary icon={Check} disabled={busy||(!optional&&!why.trim())} onClick={()=>confirm(why.trim())}>Confirm</Btn></div>;
}
/** Dated list of what happened, newest last unless the caller sorts otherwise. */
export function Timeline({events,icons={},title='Timeline'}:{events:Item[];icons?:Record<string,any>;title?:string}){
 if(!events.length)return null;
 return <section className="iv-box"><h2>{title}</h2><ol className="pu-timeline">{events.map((e,i)=>{const Icon=icons[e.kind]||Clock;return <li key={e.id||i} className={'pu-'+e.kind}>
  <Icon/><div><b>{e.step}</b>{e.detail&&<span>{e.detail}</span>}<small>{dateLabel(e.at)}{e.who?' · '+e.who:''}</small></div>{e.amount!=null&&<strong>{money(e.amount)}</strong>}</li>})}</ol></section>;
}
