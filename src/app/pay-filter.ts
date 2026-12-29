// Payment filters shared by every list that shows bills or money taken:
// whether a bill is paid, and how it was paid.
import {METHODS,methodOf} from './finance-model.ts';
import type {RecordData,Workspace} from './types';

export const PAY_STATES=['Paid','Part paid','Not paid'];
export const PAY_METHODS=[...METHODS,'Other'];

/** Paid, part paid or not paid, from what was paid and what is still due. */
export const payState=(paid:number,balance:number)=>balance>0?(paid>0?'Part paid':'Not paid'):'Paid';

/** The methods (Cash, UPI, Bank, Other) of the payments applied to each customer bill. Reversed payments do not count. */
export function invoiceMethods(w:Workspace):Map<string,string[]>{
  const payments=new Map<string,RecordData>((w.payments||[]).map((p:RecordData)=>[p.id,p]));
  const by=new Map<string,Set<string>>();
  for(const a of w.allocations||[]){
    const pay=payments.get(a.paymentId);
    if(!pay||pay.reversed)continue;
    if(!by.has(a.invoiceId))by.set(a.invoiceId,new Set());
    by.get(a.invoiceId)!.add(pay.method||'Cash');
  }
  return new Map([...by].map(([id,set])=>[id,[...set]]));
}

/** True when a row passes the payment filters. An empty filter lets everything through. */
export function payMatch(state:string,methods:string[],f:{pay?:string;method?:string}){
  return (!f.pay||state===f.pay)&&(!f.method||methods.some(m=>methodOf(m)===f.method));
}
