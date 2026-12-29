// Dashboard charts drawn in SVG/HTML, no chart library: a donut for today's bills, columns for orders per day,
// and lines for sales against collections. Every chart has hover and keyboard readouts and a "See the numbers" table.
import React,{useEffect,useRef,useState} from 'react';

type Item=Record<string,any>;
export type Part={key:string;label:string;value:number;color:string;track?:boolean};

/** Clean axis ticks: 0 and three more round steps covering the largest value. */
export function ticks(max:number,n=3){
 if(max<=0)return [0,1];
 const raw=max/n,mag=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(x=>x*mag).find(x=>x>=raw)||10*mag;
 return Array.from({length:Math.ceil(max/step)+1},(_,i)=>Math.round(i*step*1000)/1000);
}
function useWidth<T extends HTMLElement>(){
 const ref=useRef<T>(null),[width,setWidth]=useState(0);
 useEffect(()=>{const el=ref.current;if(!el)return;const ro=new ResizeObserver(([e])=>setWidth(Math.floor(e.contentRect.width)));ro.observe(el);return()=>ro.disconnect()},[]);
 return [ref,width] as const;
}

/** One whole split into parts. The paid parts take colours; what is not paid is the grey track. */
export function Donut({parts,total,format,title,empty}:{parts:Part[];total:number;format:(n:number)=>string;title:string;empty:string}){
 const [active,setActive]=useState<string|null>(null);
 const size=196,stroke=26,r=(size-stroke)/2,c=2*Math.PI*r,gap=2;
 const shown=parts.filter(p=>p.value>0);
 let at=0;
 const arcs=shown.map(p=>{const len=total?p.value/total*c:0,arc={...p,start:at,len};at+=len;return arc});
 const a=shown.find(p=>p.key===active);
 return <div className="dbc-donut">
  <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={title+': '+shown.map(p=>`${p.label} ${format(p.value)}`).join(', ')}>
   <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="#efe9df" strokeWidth={stroke}/>
   {arcs.map(p=><circle key={p.key} cx={size/2} cy={size/2} r={r} fill="none" stroke={p.color} strokeWidth={active===p.key?stroke+4:stroke}
    strokeDasharray={`${Math.max(0,p.len-(shown.length>1?gap:0))} ${c}`} strokeDashoffset={-p.start} transform={`rotate(-90 ${size/2} ${size/2})`}
    tabIndex={0} role="button" aria-label={`${p.label}: ${format(p.value)}, ${Math.round(p.value/total*100)}%`} className="dbc-arc"
    onPointerEnter={()=>setActive(p.key)} onPointerLeave={()=>setActive(null)} onFocus={()=>setActive(p.key)} onBlur={()=>setActive(null)}/>)}
  </svg>
  <div className="dbc-donut-center" aria-hidden="true">
   {total?<>{a?<><strong>{format(a.value)}</strong><span>{a.label} · {Math.round(a.value/total*100)}%</span></>:<><strong>{format(total)}</strong><span>{title}</span></>}</>
    :<span>{empty}</span>}
  </div>
 </div>;
}

/** Legend that is also the table: a swatch, the name, the amount and the share. */
export function PartList({parts,total,format}:{parts:Part[];total:number;format:(n:number)=>string}){
 return <ul className="dbc-parts">{parts.map(p=><li key={p.key} className={p.value?'':'zero'}>
  <i style={{background:p.color}} className={p.track?'track':''}/><span>{p.label}</span><strong>{format(p.value)}</strong><small>{total?Math.round(p.value/total*100)+'%':'—'}</small></li>)}</ul>;
}

/** Columns for one series over days; one column (today) carries the accent, the rest stay quiet. */
export function Columns({rows,value,label,format,tip,accent,title}:{rows:Item[];value:(r:Item)=>number;label:(r:Item)=>string;format:(n:number)=>string;tip:(n:number)=>string;accent:(r:Item)=>boolean;title:string}){
 const [hover,setHover]=useState<number|null>(null);
 const max=Math.max(...rows.map(value),0),t=ticks(max),top=t.at(-1)||1;
 const peak=rows.reduce((b,r,i)=>value(r)>value(rows[b])?i:b,0);
 return <figure className="dbc-cols" aria-label={title}>
  <div className="dbc-cols-plot">
   <div className="dbc-grid" aria-hidden="true">{[...t].reverse().map(v=><span key={v}><b>{format(v)}</b></span>)}</div>
   <div className="dbc-cols-bars">{rows.map((r,i)=>{const v=value(r),on=accent(r),showValue=v>0&&(on||i===peak);
    return <div key={i} className={'dbc-col'+(on?' on':'')+(hover===i?' hover':'')} tabIndex={0} role="img" aria-label={`${label(r)}: ${tip(v)}`}
     onPointerEnter={()=>setHover(i)} onPointerLeave={()=>setHover(null)} onFocus={()=>setHover(i)} onBlur={()=>setHover(null)}>
     <div className="dbc-col-area"><i style={{height:(v/top*100)+'%'}}>{showValue&&hover!==i&&<em>{format(v)}</em>}</i>
      {hover===i&&<div className="dbc-tip" role="status" style={{bottom:`calc(${v/top*100}% + 6px)`}}><strong>{tip(v)}</strong><span>{label(r)}</span></div>}</div>
    </div>})}</div>
  </div>
  <div className="dbc-cols-x" aria-hidden="true">{rows.map((r,i)=><span key={i}>{accent(r)?'Today':i%2===(rows.length-1)%2?label(r).replace(/^\w+ /,''):''}</span>)}</div>
 </figure>;
}

/** Lines over time on one money axis. A crosshair follows the pointer (or the arrow keys) and reads out every series. */
export function Lines({points,series,format,axis,dateLabel,title}:{points:Item[];series:{key:string;label:string;color:string}[];format:(n:number)=>string;axis:(n:number)=>string;dateLabel:(p:Item)=>string;title:string}){
 const [ref,width]=useWidth<HTMLDivElement>();
 const [at,setAt]=useState<number|null>(null);
 const H=250,padL=62,padR=84,padT=14,padB=30,w=Math.max(width,280),plotW=w-padL-padR,plotH=H-padT-padB;
 const max=Math.max(0,...points.flatMap(p=>series.map(s=>p[s.key]||0))),t=ticks(max),top=t.at(-1)||1;
 const x=(i:number)=>padL+(points.length<2?plotW/2:i/(points.length-1)*plotW),y=(v:number)=>padT+plotH-(v/top)*plotH;
 const path=(k:string)=>points.map((p,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(p[k]||0).toFixed(1)).join(' ');
 const every=Math.max(1,Math.ceil(points.length/7));
 const last=points.length-1;
 const ends=series.map(s=>({...s,v:points[last]?.[s.key]||0,y:y(points[last]?.[s.key]||0)}));
 const apart=ends.length<2||Math.abs(ends[0].y-ends[1].y)>=18;
 function move(e:React.PointerEvent<SVGSVGElement>){
  const box=(e.currentTarget as SVGSVGElement).getBoundingClientRect(),px=e.clientX-box.left;
  setAt(Math.max(0,Math.min(last,Math.round((px-padL)/(plotW||1)*(last||1)))));
 }
 function key(e:React.KeyboardEvent){
  if(e.key==='ArrowLeft'){e.preventDefault();setAt(Math.max(0,(at??last)-1))}
  if(e.key==='ArrowRight'){e.preventDefault();setAt(Math.min(last,(at??-1)+1))}
 }
 const tipLeft=at==null?0:Math.min(Math.max(x(at)-80,4),w-168);
 return <div className="dbc-lines" ref={ref}>
  {width>0&&<svg width={w} height={H} role="img" aria-label={title} tabIndex={0} onPointerMove={move} onPointerLeave={()=>setAt(null)} onKeyDown={key} onBlur={()=>setAt(null)}>
   {t.map(v=><g key={v}><line x1={padL} x2={w-padR} y1={y(v)} y2={y(v)} className={v===0?'dbc-base':'dbc-gridline'}/><text x={padL-8} y={y(v)+4} textAnchor="end" className="dbc-tick">{axis(v)}</text></g>)}
   {points.map((p,i)=>i%every===0||i===last?<text key={i} x={x(i)} y={H-8} textAnchor={i===0?'start':i===last?'end':'middle'} className="dbc-tick">{dateLabel(p)}</text>:null)}
   {at!=null&&<line x1={x(at)} x2={x(at)} y1={padT} y2={padT+plotH} className="dbc-cross"/>}
   {series.map(s=><path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"/>)}
   {series.map(s=><circle key={s.key} cx={x(at??last)} cy={y(points[at??last]?.[s.key]||0)} r={4.5} fill={s.color} stroke="#fffdf9" strokeWidth={2}/>)}
   {at==null&&apart&&ends.map(s=><text key={s.key} x={x(last)+9} y={s.y+4} textAnchor="start" className="dbc-end">{format(s.v)}</text>)}
  </svg>}
  {at!=null&&points[at]&&<div className="dbc-tip line" style={{left:tipLeft}} role="status"><span className="dbc-tip-date">{dateLabel(points[at])}</span>
   {series.map(s=><div key={s.key}><i style={{background:s.color}}/><strong>{format(points[at][s.key]||0)}</strong><span>{s.label}</span></div>)}</div>}
 </div>;
}

/** The table twin of a chart, folded away until asked for. */
export function Numbers({head,rows}:{head:string[];rows:React.ReactNode[][]}){
 return <details className="dbc-numbers"><summary>See the numbers</summary>
  <div className="dbc-numbers-scroll"><table><thead><tr>{head.map(h=><th key={h}>{h}</th>)}</tr></thead>
   <tbody>{rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{c}</td>)}</tr>)}</tbody></table></div></details>;
}
