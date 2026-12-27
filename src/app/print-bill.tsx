import {useState} from 'react';
import {LoaderCircle,Printer} from 'lucide-react';
import {api,apiFetch} from './api';
import './print-bill.css';

// Each counter keeps its own receipt paper width: the printer belongs to the device, not the account.
const KEY='sb-receipt-paper';
export type Paper='80'|'58';
export function paperWidth():Paper{try{return localStorage.getItem(KEY)==='58'?'58':'80'}catch{return '80'}}
function savePaper(p:Paper){try{localStorage.setItem(KEY,p)}catch{/* private mode: the choice lasts for this page only */}}
export const billPage=(invoiceId:string,paper:Paper=paperWidth())=>api(`/api/invoices/${encodeURIComponent(invoiceId)}/print?paper=${paper}`);

// The server lays out the slip; it is printed from a hidden frame so the print dialog opens over the POS
// with no new tab. With Chrome started with --kiosk-printing it goes straight to the default printer.
export async function printBill(invoiceId:string,paper:Paper=paperWidth()){
 const res=await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/print?paper=${paper}&embed=1`);
 if(!res.ok)throw new Error(await res.json().then((d:{error?:string})=>d.error||'',()=>'')||'Could not load the bill');
 const html=await res.text();
 document.getElementById('bill-print-frame')?.remove();
 const frame=document.createElement('iframe');
 frame.id='bill-print-frame';frame.title='Bill for printing';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');
 frame.style.cssText='position:fixed;left:-10000px;top:0;width:100mm;height:40px;border:0';
 const loaded=new Promise<void>(resolve=>frame.addEventListener('load',()=>resolve(),{once:true}));
 frame.srcdoc=html;document.body.append(frame);await loaded;
 const win=frame.contentWindow,doc=frame.contentDocument;
 if(!win||!doc)throw new Error('This browser cannot print from here. Open the bill instead.');
 await Promise.all([...doc.images].map(img=>img.decode().catch(()=>undefined)));
 win.addEventListener('afterprint',()=>setTimeout(()=>frame.remove(),500),{once:true});
 win.focus();win.print();
}

export function PrintBill({invoiceId,className='iv-btn',label='Print bill'}:{invoiceId:string;className?:string;label?:string}){
 const [paper,setPaper]=useState<Paper>(paperWidth);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function go(){
  setBusy(true);setError('');
  try{await printBill(invoiceId,paper)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <span className="print-bill">
  <button type="button" className={className} onClick={go} disabled={busy}>{busy?<LoaderCircle size={18} className="spin"/>:<Printer size={18}/>}{label}</button>
  <select className="pb-paper" aria-label="Receipt paper width" title="Receipt paper width" value={paper} onChange={e=>{const p=e.target.value as Paper;setPaper(p);savePaper(p)}}>
   <option value="80">80 mm</option><option value="58">58 mm</option>
  </select>
  {error&&<small role="alert">{error} <a href={billPage(invoiceId,paper)} target="_blank" rel="noreferrer">Open the bill</a></small>}
 </span>;
}
