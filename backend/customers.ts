// Customer profiles, notes and follow-ups.
// A customer is identified by their mobile number; two shops may share a name.
// Each customer has at most one open follow-up: replacing it records what happened.
import {requireThat,integer,text,today,addDays,type Row} from './db.ts';

export const CATEGORIES=['Shop','Supermarket','Hotel','Restaurant','Bakery','Household','Distributor','Franchise','Other'];
export const DONE=['Closed','Order Created'];
export const isOpen=(t:Row)=>!DONE.includes(t.status);

const optional=(v:any,label:string,max:number)=>{
 if(v==null||String(v).trim()==='')return '';
 requireThat(typeof v==='string'&&v.length<=max,`${label} can be at most ${max} characters`);
 return v.trim();
};
const optionalInt=(v:any,label:string,min=0,max=Number.MAX_SAFE_INTEGER)=>{
 if(v==null||v==='')return null;
 const n=integer(v,label,min);
 requireThat(n<=max,`${label} is too large`);
 return n;
};
const who=(a:Row)=>a.name||a.role||'Team';
const shown=(d:string)=>new Date(d+'T12:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});

/** Credit is checked only when a limit is set. Imported customers start with none. */
export function withinCredit(b:any,c:Row,amount:number){
 return c.creditLimit==null||b.exposure(c.id)+amount<=c.creditLimit;
}

export function nextCode(rows:Row[]){
 const used=rows.map(r=>Number(String(r.code||'').match(/^CUS-(\d+)$/)?.[1])).filter(Number.isFinite);
 return 'CUS-'+String(Math.max(0,...used)+1).padStart(3,'0');
}

export function logEntry(b:any,a:Row,c:Row,kind:string,body:string){
 const entry={id:crypto.randomUUID(),at:new Date().toISOString(),date:today(),by:a.id,byName:who(a),kind,text:body.slice(0,1000)};
 return b.update('customers',c.id,{log:[...(c.log||[]),entry].slice(-300)});
}

export function saveCustomer(b:any,a:Row,p:any,scope:Record<string,any>){
 const old=p.id?b.get('customers',p.id):null;
 const name=text(p.name,'Customer name',120);
 const phone=text(String(p.phone??''),'Mobile number',30).replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'');
 requireThat(phone.length>=10&&phone.length<=15,'Enter a 10–15 digit mobile number');
 const twin=b.all('customers').find((x:Row)=>x.id!==p.id&&x.phone===phone);
 requireThat(!twin,`This mobile number belongs to ${twin?.name} (${twin?.code||'customer'})`,409);
 const category=optional(p.category,'Category',40);
 const area=optional(p.area,'Area',100),address=optional(p.address,'Address',300);
 const d:Record<string,any>={...scope,name,phone,category,area,address,
  addresses:address||area?[address||area]:[],
  person:optional(p.person,'Contact person',120),gst:optional(p.gst,'GST number',30).toUpperCase(),
  creditLimit:optionalInt(p.creditLimit,'Credit limit'),terms:optionalInt(p.terms,'Payment terms',0,365),
  interval:optionalInt(p.interval,'Reorder interval',1,365),scheduleMode:p.scheduleMode==='History'?'History':'Manual',
  consent:p.consent===true,paused:p.paused===true,notes:String(p.notes||'').slice(0,2000)};
 if(p.defaultPrice!==undefined)d.defaultPrice=optionalInt(p.defaultPrice,'Default rate',1);
 if(old){
  requireThat(p.version==null||p.version===(old.version||0),'This customer was changed by someone else. Reopen it and try again.',409);
  return b.update('customers',old.id,{...d,version:(old.version||0)+1});
 }
 return b.add('customers',{...d,code:nextCode(b.all('customers')),active:true,version:0,createdBy:a.id,log:[]});
}

export function archiveCustomer(b:any,a:Row,p:any){
 const c=b.get('customers',p.id);
 requireThat(c.active!==false,'This customer is already archived');
 const reason=optional(p.reason,'Reason',300);
 for(const t of b.all('tasks').filter((t:Row)=>t.customerId===c.id&&isOpen(t)))
  b.update('tasks',t.id,{status:'Closed',outcome:'Customer archived',closedAt:new Date().toISOString(),closedBy:a.id});
 b.update('customers',c.id,{active:false,consent:false,archivedAt:new Date().toISOString(),archivedBy:a.id,archiveReason:reason});
 return logEntry(b,a,b.get('customers',c.id),'archive','Archived'+(reason?': '+reason:''));
}

export function restoreCustomer(b:any,a:Row,p:any){
 const c=b.get('customers',p.id);
 requireThat(c.active===false,'This customer is already active');
 b.update('customers',c.id,{active:true,archivedAt:null,archivedBy:null,archiveReason:''});
 return logEntry(b,a,b.get('customers',c.id),'restore','Restored to active customers');
}

export function addNote(b:any,a:Row,p:any){
 const c=b.get('customers',p.customerId);
 return logEntry(b,a,c,'note',text(p.text,'Note',1000));
}

function closeTask(b:any,a:Row,t:Row,outcome:string,status='Closed'){
 b.update('tasks',t.id,{status,outcome,closedAt:new Date().toISOString(),closedBy:a.id});
 logEntry(b,a,b.get('customers',t.customerId),'followup',`Follow-up “${t.title}” (due ${shown(t.due)}): ${outcome}`);
}

/** New follow-up. If one is open, `outcome` says what happened with it and it is replaced. */
export function scheduleFollowup(b:any,a:Row,p:any){
 const c=b.get('customers',p.customerId);
 requireThat(c.active!==false,'Restore this customer before planning a follow-up');
 const title=text(p.title,'What to do',200);
 const due=String(p.due||today());
 requireThat(/^\d{4}-\d{2}-\d{2}$/.test(due)&&!Number.isNaN(Date.parse(due)),'Choose a valid date');
 requireThat(due>=addDays(today(),-1),'The follow-up date cannot be in the past');
 const current=b.all('tasks').find((t:Row)=>t.customerId===c.id&&isOpen(t));
 if(current){
  const outcome=String(p.outcome||'').trim();
  requireThat(outcome.length>0,`${c.name} already has a follow-up: “${current.title}” due ${shown(current.due)}. Say what happened with it first.`,409);
  closeTask(b,a,current,outcome.slice(0,500));
 }
 return b.add('tasks',{customerId:c.id,title,due,status:'Scheduled',assignedTo:p.assignedTo||a.id,notes:String(p.notes||'').slice(0,1000),createdBy:a.id,replaces:current?.id||null});
}

/** Finish or reschedule a follow-up. Old status updates (Contacted, Replied…) still work. */
export function updateFollowup(b:any,a:Row,p:any){
 const t=b.get('tasks',p.id);
 if(p.op==='done'){
  requireThat(isOpen(t),'This follow-up is already finished');
  closeTask(b,a,t,text(p.outcome,'What happened',500));
  if(p.next?.title)return scheduleFollowup(b,a,{customerId:t.customerId,title:p.next.title,due:p.next.due,notes:p.next.notes});
  return b.get('tasks',t.id);
 }
 if(p.op==='reschedule'){
  requireThat(isOpen(t),'This follow-up is already finished');
  const due=String(p.due||'');
  requireThat(/^\d{4}-\d{2}-\d{2}$/.test(due)&&due>=today(),'Choose today or a later date');
  const note=String(p.note||'').trim();
  if(note)logEntry(b,a,b.get('customers',t.customerId),'followup',`Follow-up “${t.title}” moved to ${shown(due)}: ${note.slice(0,500)}`);
  return b.update('tasks',t.id,{status:'Snoozed',due,notes:note||t.notes});
 }
 requireThat(['Contacted','Replied','Snoozed','Closed'].includes(p.status),'Invalid follow-up status');
 if(p.status==='Closed'&&isOpen(t)){closeTask(b,a,t,String(p.notes||'Closed').slice(0,500));return b.get('tasks',t.id)}
 return b.update('tasks',t.id,{status:p.status,due:p.status==='Snoozed'?p.due:t.due,notes:String(p.notes||t.notes||'')});
}
