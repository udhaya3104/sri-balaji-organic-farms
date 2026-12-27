document.getElementById('print-invoice')?.addEventListener('click',()=>window.print());
// ?auto=1 opens the print dialog as soon as the bill is ready.
if(new URLSearchParams(location.search).get('auto')==='1')window.addEventListener('load',()=>setTimeout(()=>window.print(),200));
