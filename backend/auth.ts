// Sign-in with a mobile number or email and a password. No OTP and no invite links:
// the owner sets each team member's password. Passwords are scrypt hashes with a
// per-user salt, kept in their own table, so user records (which reach the browser
// and the activity log) never hold them.
import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import {Store,requireThat,type Row} from './db.ts';

const COST=16384,KEY=64;
export const SESSION_MS=12*3600000;

export function checkPassword(value:unknown){
  const s=String(value??'');
  requireThat(s.length>=8,'Password must be at least 8 characters');
  requireThat(s.length<=128,'Password is too long');
  return s;
}
export function hashPassword(password:string){
  const salt=randomBytes(16);
  return ['scrypt',COST,salt.toString('base64'),scryptSync(password,salt,KEY,{N:COST}).toString('base64')].join('$');
}
export function verifyPassword(password:string,stored:string){
  const [kind,cost,salt,key]=String(stored).split('$');
  if(kind!=='scrypt'||!salt||!key)return false;
  const expected=Buffer.from(key,'base64');
  return timingSafeEqual(scryptSync(password,Buffer.from(salt,'base64'),expected.length,{N:Number(cost)}),expected);
}
// Checked when no account matches, so a wrong number takes as long as a wrong password.
let decoy='';

/** 10-digit Indian mobile number; accepts +91, 0 and spaces. Empty input gives ''. */
export function mobile(value:unknown){
  let d=String(value??'').replace(/\D/g,'');
  if(!d)return '';
  if(d.length===12&&d.startsWith('91'))d=d.slice(2);
  else if(d.length===11&&d.startsWith('0'))d=d.slice(1);
  requireThat(/^[6-9]\d{9}$/.test(d),'Enter a 10-digit mobile number');
  return d;
}
export function email(value:unknown){
  const s=String(value??'').trim().toLowerCase();
  if(!s)return '';
  requireThat(s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s),'Enter a valid email address');
  return s;
}

/** A team member's login email, exactly as the owner typed it: nothing is sent to it and its format is not checked. */
export function loginId(value:unknown){
  const s=String(value??'').trim().toLowerCase();
  if(!s)return '';
  requireThat(s.length>=3&&s.length<=100,'The login email needs 3–100 characters');
  return s;
}

/** The user a mobile number or login email belongs to. */
export function findLogin(store:Store,identifier:unknown):Row|null{
  const id=String(identifier??'').trim();
  if(!id)return null;
  const byEmail=()=>{const e=id.toLowerCase();return store.all('users').find(u=>String(u.email||'').toLowerCase()===e)||null};
  if(id.includes('@'))return byEmail();
  let phone='';try{phone=mobile(id)}catch{return byEmail()}
  return (phone?store.all('users').find(u=>u.phone===phone):null)||byEmail();
}
const hashOf=(store:Store,userId:string)=>(store.db.prepare('SELECT hash FROM credentials WHERE id=?').get(userId) as any)?.hash as string|undefined;
export const canSignIn=(store:Store)=>new Set((store.db.prepare('SELECT id FROM credentials').all() as any[]).map(r=>r.id as string));

/** The matching user when the password is right, else null. */
export function verifyLogin(store:Store,identifier:unknown,password:unknown):Row|null{
  const user=findLogin(store,identifier),stored=user?hashOf(store,user.id):undefined;
  if(!stored){decoy||=hashPassword(randomBytes(12).toString('hex'));verifyPassword(String(password??''),decoy);return null}
  return verifyPassword(String(password??''),stored)?user:null;
}
export function setPassword(store:Store,userId:string,password:unknown){
  store.db.prepare('INSERT INTO credentials(id,hash,updated_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash, updated_at=excluded.updated_at')
    .run(userId,hashPassword(checkPassword(password)),new Date().toISOString());
}
/** Signs a user out everywhere except the session kept, recording why. */
export function endSessions(store:Store,userId:string,reason:'moved'|'password'|'inactive'|'paused',keep=''){
  const now=Date.now();
  store.db.prepare('UPDATE sessions SET expires=?, ended=? WHERE user_id=? AND id<>? AND expires>?').run(now,reason,userId,keep,now);
}
export const endedMessage:Record<string,string>={
  moved:'You were signed out because this login was opened on another device.',
  password:'Your password was changed. Sign in with the new password.',
  inactive:'This account has been switched off. Ask the owner.',
  paused:'This franchise has been paused by Head Office. Please contact Head Office.',
};

/** "Chrome · Windows" from a User-Agent header. */
export function deviceName(ua:unknown){
  const s=String(ua||'');
  const browser=/Edg\//.test(s)?'Edge':/OPR\/|Opera/.test(s)?'Opera':/SamsungBrowser/.test(s)?'Samsung Internet':/Firefox\//.test(s)?'Firefox':/Chrome\//.test(s)?'Chrome':/Safari\//.test(s)?'Safari':'Browser';
  const os=/Android/.test(s)?'Android':/iPhone/.test(s)?'iPhone':/iPad/.test(s)?'iPad':/Windows/.test(s)?'Windows':/Mac OS X|Macintosh/.test(s)?'Mac':/Linux/.test(s)?'Linux':'';
  return os?`${browser} · ${os}`:browser;
}

/** First start: gives the owner a mobile number and password from ADMIN_MOBILE / ADMIN_PASSWORD.
 * Once a password exists the variables are ignored, unless reset is set (lost-password recovery). */
export function ensureOwnerLogin(store:Store,{phone='',password='',reset=false}:{phone?:string;password?:string;reset?:boolean}){
  const owner=store.all('users').find(u=>u.id==='owner'&&u.active!==false)||store.all('users').find(u=>u.role==='Owner'&&u.active!==false);
  if(!owner)return 'missing';
  if(hashOf(store,owner.id)&&!reset)return 'kept';
  if(!password)return hashOf(store,owner.id)?'kept':'missing';
  store.tx(()=>{
    const m=mobile(phone);
    if(m&&m!==owner.phone){
      requireThat(!store.all('users').some(u=>u.id!==owner.id&&u.phone===m),'ADMIN_MOBILE is already used by another team member');
      store.update('users',owner.id,{phone:m});
    }
    requireThat(m||owner.phone,'Set ADMIN_MOBILE so the owner can sign in');
    setPassword(store,owner.id,password);
    endSessions(store,owner.id,'password');
  });
  return reset?'reset':'created';
}
