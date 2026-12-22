// In production the API has its own subdomain (VITE_API_URL, set when the web app
// is built). Locally the same server answers both, so the base is empty.
const env=(import.meta as unknown as {env?:Record<string,string|undefined>}).env;
export const API=(env?.VITE_API_URL||'').replace(/\/$/,'');
export const api=(path:string)=>API+path;
export const SIGNED_OUT='crm:signed-out';
// The session cookie belongs to the API host, so cross-subdomain calls must include it.
// A 401 anywhere means this device was signed out (expired, moved to another device,
// password changed): the app returns to the sign-in page with the server's reason.
export async function apiFetch(path:string,init:RequestInit={}){
  const res=await fetch(API+path,{credentials:'include',...init});
  if(res.status===401&&!['/api/login','/api/bootstrap'].includes(path)){
    const reason=await res.clone().json().then(d=>String(d.error||''),()=>'');
    window.dispatchEvent(new CustomEvent(SIGNED_OUT,{detail:reason}));
  }
  return res;
}
