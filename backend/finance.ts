// Finance postings that are not sales: expenses and the petty cash book.
// Money is in paise. Nothing is deleted: a wrong entry is voided with a reason and stays in the history.
import {requireThat,integer,today,type Row} from './db.ts';
import type {Business} from './service.ts';

export const EXPENSE_METHODS=['Cash','UPI','Bank','Cheque','Other'];
export const CASH_KINDS=['Opening cash','Cash added','To bank','Owner took'];
const line=(v:any,label:string,max:number,required=false)=>{
 const s=String(v??'').trim().replace(/\s+/g,' ');
 requireThat(!required||s.length>0,label+' is required');requireThat(s.length<=max,label+' is too long (at most '+max+' characters)');return s;
};
const pastDate=(v:any,label='Date')=>{
 const d=String(v||today());requireThat(/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d+'T00:00:00Z')),'Choose a valid '+label.toLowerCase());
 requireThat(d<=today(),label+' cannot be in the future');return d;
};
function expenseFields(r:any){
 const method=r.method||'Cash';requireThat(EXPENSE_METHODS.includes(method),'Choose how it was paid');
 return {category:line(r.category,'Category',60,true),subcategory:line(r.subcategory,'Sub-category',60),amount:integer(r.amount,'Amount',1),method,
  payee:line(r.payee,'Paid to',100),notes:line(r.notes,'Note',300)};
}

/** The expense categories the business uses, each with its own sub-categories (for example Diesel → the vehicle number). */
export const DEFAULT_EXPENSE_CATEGORIES=['Diesel & fuel','Vehicle repair','Salaries & wages','Loading & unloading','Packaging & trays','Rent','Electricity','Phone & internet','Tea & food'];
export function saveExpenseCategories(b:Business,actor:Row,p:any){
 const list=Array.isArray(p.categories)?p.categories:[];
 requireThat(list.length>=1&&list.length<=60,'Keep between 1 and 60 categories');
 const seen=new Set<string>();
 const categories=list.map((c:any)=>{
  const name=line(c?.name,'Category name',60,true);
  requireThat(name.toLowerCase()!=='other','"Other" is always there; give this category its own name');
  requireThat(!seen.has(name.toLowerCase()),'"'+name+'" is in the list twice');seen.add(name.toLowerCase());
  const subs=new Map<string,string>();
  for(const x of Array.isArray(c.subs)?c.subs:[]){const v=line(x,'Sub-category',60);if(v&&!subs.has(v.toLowerCase()))subs.set(v.toLowerCase(),v)}
  requireThat(subs.size<=80,'At most 80 sub-categories under '+name);
  return {name,subs:[...subs.values()]};
 });
 return b.update('settings','business',{expenseCategories:categories,expenseCategoriesAt:new Date().toISOString(),expenseCategoriesBy:actor.id});
}

/** One or many expenses for one date, saved together. */
export function addExpenses(b:Business,actor:Row,p:any){
 const rows=Array.isArray(p.rows)?p.rows:[p];
 requireThat(rows.length>=1&&rows.length<=30,'Add between 1 and 30 expenses at a time');
 const date=pastDate(p.date);
 const checked=rows.map(expenseFields);// all rows are checked before any is saved
 const saved=checked.map((r:Row)=>b.add('expenses',{...r,date,status:'Approved',actorId:actor.id}));
 return {id:saved[0].id,saved};
}
export function editExpense(b:Business,actor:Row,p:any){
 const e=b.get('expenses',p.id);requireThat(e.status!=='Void','This expense is voided');
 return b.update('expenses',e.id,{...expenseFields(p),date:pastDate(p.date),editedBy:actor.id,editedAt:new Date().toISOString()});
}
export function voidExpense(b:Business,actor:Row,p:any){
 const e=b.get('expenses',p.id);requireThat(e.status!=='Void','This expense is already voided');
 return b.update('expenses',e.id,{status:'Void',voidReason:line(p.reason,'Reason',300,true),voidedBy:actor.id,voidedAt:new Date().toISOString()});
}

/** Petty cash: money put in or taken out of the cash drawer, other than sales, expenses and supplier payments. */
export function cashEntry(b:Business,actor:Row,p:any){
 requireThat(CASH_KINDS.includes(p.kind),'Choose what this cash entry is');
 return b.add('cash_book',{kind:p.kind,amount:integer(p.amount,'Amount',1),date:pastDate(p.date),note:line(p.note,'Note',300),actorId:actor.id,status:'Posted'});
}
/** The cash actually counted in the drawer. The difference is worked out against the records when shown. */
export function cashCount(b:Business,actor:Row,p:any){
 return b.add('cash_book',{kind:'Count',amount:integer(p.counted,'Counted cash',0),date:pastDate(p.date),note:line(p.note,'Note',300),actorId:actor.id,status:'Posted'});
}
export function voidCashEntry(b:Business,actor:Row,p:any){
 const e=b.get('cash_book',p.id);requireThat(e.status!=='Void','This entry is already voided');
 return b.update('cash_book',e.id,{status:'Void',voidReason:line(p.reason,'Reason',300,true),voidedBy:actor.id,voidedAt:new Date().toISOString()});
}
