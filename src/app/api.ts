// In production the API has its own subdomain (VITE_API_URL, set when the web app
// is built). Locally the same server answers both, so the base is empty.
const env=(import.meta as unknown as {env?:Record<string,string|undefined>}).env;
export const API=(env?.VITE_API_URL||'').replace(/\/$/,'');
export const api=(path:string)=>API+path;
// The session cookie belongs to the API host, so cross-subdomain calls must include it.
export const apiFetch=(path:string,init:RequestInit={})=>fetch(API+path,{credentials:'include',...init});
