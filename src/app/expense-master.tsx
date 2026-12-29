// Masters → Expense Categories: the categories used when adding expenses, each with its own sub-categories
// (for example Diesel & fuel → the vehicle). Edits stay on screen until "Save changes", then save together.
import React,{useState} from 'react';
import {Tags,Plus,X,Check,AlertTriangle,Info,Truck,Trash2,Undo2} from 'lucide-react';
import {Btn,Head,Ask,money} from './kit';
import {expenseCategories,expenseRows,isVehicleCost,vehiclePlates,type ExpenseCategory} from './finance-model';

type Item=Record<string,any>;
const key=(s:string)=>s.trim().replace(/\s+/g,' ').toLowerCase();
const clean=(s:string)=>s.trim().replace(/\s+/g,' ');

export function ExpenseMaster(ctx:any){
 const {w,command,perms}=ctx;
 const edit=!!perms?.expenses;
 const saved=expenseCategories(w);
 type Row=ExpenseCategory&{from?:string};
 const start=():Row[]=>saved.map(c=>({...c,from:c.name}));
 const [list,setList]=useState<Row[]>(start);
 const [name,setName]=useState(''),[subText,setSubText]=useState<Record<number,string>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false),[ask,setAsk]=useState<number|null>(null);
 const plain=(l:Row[])=>l.map(c=>({name:clean(c.name),subs:c.subs}));
 const changed=JSON.stringify(plain(list))!==JSON.stringify(plain(start()));
 const rows=expenseRows(w).filter((e:Item)=>e.status!=='Void');
 const used=(cat?:string,sub?:string)=>cat?rows.filter((e:Item)=>e.category===cat&&(sub===undefined||e.subcategory===sub)):[];
 const plates=vehiclePlates(w);
 const nameProblem=!clean(name)?'':key(name)==='other'?'"Other" is always there':list.some(c=>key(c.name)===key(name))?'Already in the list':'';
 const change=(l:Row[])=>{setList(l);setDone(false)};
 function addCategory(){if(!clean(name)||nameProblem)return;change([...list,{name:clean(name),subs:[]}]);setName('')}
 function addSub(i:number){
  const v=clean(subText[i]||'');if(!v)return;
  change(list.map((c,j)=>j!==i||c.subs.some(x=>key(x)===key(v))?c:{...c,subs:[...c.subs,v]}));setSubText({...subText,[i]:''});
 }
 const removeSub=(i:number,sub:string)=>change(list.map((c,j)=>j===i?{...c,subs:c.subs.filter(x=>x!==sub)}:c));
 const rename=(i:number,v:string)=>change(list.map((c,j)=>j===i?{...c,name:v}:c));
 function removeCategory(i:number){change(list.filter((_,j)=>j!==i));setSubText({});setAsk(null)}
 const blank=list.some(c=>!clean(c.name)),twice=list.some((c,i)=>list.findIndex(x=>key(x.name)===key(c.name))!==i),other=list.some(c=>key(c.name)==='other');
 const problem=!list.length?'Keep at least one category':blank?'A category has no name':twice?'Two categories have the same name':other?'"Other" is always there; give that category its own name':'';
 async function save(){
  setBusy(true);setError('');
  const r=await command('expenseCategories',{categories:plain(list)});
  setBusy(false);
  if(r?.failed){setError(r.error);return}
  setList(((r.expenseCategories||plain(list)) as ExpenseCategory[]).map(c=>({...c,from:c.name})));setDone(true);
 }
 return <>
  <Head title="Expense Categories">
   {edit&&changed&&<Btn icon={Undo2} onClick={()=>{setList(start());setError('')}}>Undo changes</Btn>}
   {edit&&<Btn primary icon={Check} disabled={!changed||!!problem||busy} title={problem} onClick={save}>{busy?'Saving…':'Save changes'}</Btn>}
  </Head>
  <div className="iv-note"><Info/><span>These are the categories you choose from when adding expenses. Give a category sub-categories to say exactly what the money was for, for example <b>Diesel & fuel → TN 05 AB 1234</b>. Past expenses keep the names they were saved with.</span></div>
  {error&&<div className="iv-error" role="alert"><AlertTriangle/>{error}</div>}
  {done&&!changed&&<div className="iv-note fin-ok"><Check/><span>Saved. New expenses use these categories now.</span></div>}
  {edit&&<form className="iv-box xm-add" onSubmit={e=>{e.preventDefault();addCategory()}}>
   <label>New category<input value={name} maxLength={60} placeholder="e.g. Petrol, Bank charges, Egg trays" onChange={e=>setName(e.target.value)}/></label>
   <Btn icon={Plus} disabled={!clean(name)||!!nameProblem} title={nameProblem}>Add category</Btn>
   {nameProblem&&<small className="xm-hint">{nameProblem}</small>}
  </form>}
  {ask!==null&&list[ask]&&<Ask label={`Remove "${list[ask].name}" from the list? ${used(list[ask].from).length} past expenses keep this name; only new expenses stop offering it.`} busy={false} onCancel={()=>setAsk(null)} confirm={()=>removeCategory(ask)}/>}
  <section className="xm-list" aria-label="Expense categories">
   {list.map((c,i)=>{const n=used(c.from),cars=isVehicleCost(c.name)?plates.filter(p=>!c.subs.some(x=>key(x)===key(p))):[];
    return <article key={i} className="xm-card">
     <header>{edit?<input aria-label={'Category name '+(i+1)} value={c.name} maxLength={60} onChange={e=>rename(i,e.target.value)}/>:<h3>{c.name}</h3>}
      <small>{n.length?`${n.length} expense${n.length===1?'':'s'} · ${money(n.reduce((t:number,e:Item)=>t+e.amount,0))}`:'Not used yet'}</small>
      {edit&&<button type="button" className="xm-remove" aria-label={'Remove '+c.name} onClick={()=>n.length?setAsk(i):removeCategory(i)}><Trash2 size={17}/></button>}</header>
     <div className="xm-subs">
      {c.subs.map(sub=><span key={sub} className="xm-chip">{sub}<small>{used(c.from,sub).length||''}</small>{edit&&<button type="button" aria-label={'Remove '+sub} onClick={()=>removeSub(i,sub)}><X size={14}/></button>}</span>)}
      {cars.map(p=><span key={p} className="xm-chip car" title="From your vehicles (Deliveries → Vehicles)"><Truck size={14}/>{p}</span>)}
      {!c.subs.length&&!cars.length&&<em>No sub-categories</em>}
     </div>
     {edit&&<div className="xm-subadd"><input aria-label={'New sub-category for '+c.name} value={subText[i]||''} maxLength={60} placeholder={isVehicleCost(c.name)?'Add a sub-category, e.g. Generator':'Add a sub-category'}
      onChange={e=>setSubText({...subText,[i]:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addSub(i)}}}/>
      <button type="button" className="iv-btn" disabled={!clean(subText[i]||'')} onClick={()=>addSub(i)}><Plus size={16}/>Add</button></div>}
     {cars.length>0&&<p className="xm-cars"><Truck size={14}/>Your vehicles are listed here by themselves.</p>}
    </article>})}
   <article className="xm-card xm-other"><header><h3>Other</h3><small>Always there</small></header><p>For anything else; you type what it was for when adding the expense.</p></article>
  </section>
 </>;
}
