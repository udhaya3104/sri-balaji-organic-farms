import {useState,type FormEvent,type KeyboardEvent} from 'react';
import {ArrowRight,Eye,EyeOff,LoaderCircle,AlertCircle,Info,Smartphone,Mail,LockKeyhole,MonitorSmartphone,ShoppingCart,Package,Users,ShieldCheck} from 'lucide-react';
import {apiFetch} from './api';
import './login.css';

type Other={device:string;since:number|null};
const when=(t:number|null)=>t?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'';

/** Sign in with the login ID or email (or the owner's mobile number) and a password. No OTP, no links.
 *  Franchises sign in on the same page with their own login ID (merchant.<name>); the server finds their business. */
export function Login({onLogin,notice=''}:{onLogin:()=>Promise<void>;notice?:string}){
  const [login,setLogin]=useState(''),[password,setPassword]=useState(''),[show,setShow]=useState(false),[caps,setCaps]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[other,setOther]=useState<Other|null>(null);
  const byEmail=!/^[\d\s+()-]+$/.test(login.trim());
  async function signIn(force=false){
    setBusy(true);setError('');
    try{
      const r=await apiFetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({login:login.trim(),password,force})});
      const d=await r.json().catch(()=>({}));
      if(r.status===409&&d.confirm){setOther({device:d.device,since:d.since});return}
      if(!r.ok)throw Error(d.error||'Unable to sign in. Please try again.');
      setPassword('');setOther(null);await onLogin();
    }catch(e){setOther(null);setError(e instanceof TypeError?'Unable to reach the server. Check the internet connection and try again.':(e as Error).message)}
    finally{setBusy(false)}
  }
  const submit=(e:FormEvent)=>{e.preventDefault();signIn()};
  const capsKey=(e:KeyboardEvent)=>setCaps(e.getModifierState?.('CapsLock')||false);
  return <div className="signin">
    <section className="signin-brand" aria-label="Sai Balaji Organic Farms">
      <div className="signin-mark"><span><img src="/farm/logo.jpg" alt=""/></span><b>Sai Balaji<small>Organic Farms</small></b></div>
      <div className="signin-story">
        <small>Business workspace</small>
        <h2>Fresh from our farm,<br/><em>run with care.</em></h2>
        <p>Orders, billing, stock, deliveries and customers. One place for the whole team.</p>
        <ul>
          <li><ShoppingCart size={17}/>Orders &amp; billing</li>
          <li><Package size={17}/>Stock &amp; deliveries</li>
          <li><Users size={17}/>Customers &amp; payments</li>
        </ul>
      </div>
      <div className="signin-baskets" aria-hidden="true"><i/><img className="big" src="/farm/country.png" alt=""/><img className="small" src="/farm/brown.png" alt=""/></div>
      <footer>© {new Date().getFullYear()} Sai Balaji Organic Farms · Padianallur, Chennai</footer>
    </section>
    <main className="signin-panel">
      <div className="signin-card">
        {other?<div className="signin-moved" role="alertdialog" aria-labelledby="moved-title" aria-describedby="moved-text">
          <span className="signin-moved-icon"><MonitorSmartphone size={26}/></span>
          <h1 id="moved-title">Already signed in on another device</h1>
          <p id="moved-text">This login is open on <b>{other.device}</b>{other.since?<> since <b>{when(other.since)}</b></>:null}. One login works on one device at a time. Sign in here and that device will be signed out.</p>
          <button className="signin-submit" type="button" disabled={busy} onClick={()=>signIn(true)}>{busy?<><LoaderCircle className="spin" size={18}/>Signing in…</>:<>Sign in here<ArrowRight size={18}/></>}</button>
          <button className="signin-secondary" type="button" disabled={busy} onClick={()=>setOther(null)}>Cancel</button>
        </div>:<form onSubmit={submit} noValidate>
          <h1>Sign in</h1>
          <p className="signin-lead">Use the login ID (or mobile number) and password you were given.</p>
          {notice&&!error&&<div className="signin-notice" role="status"><Info size={17}/><span>{notice}</span></div>}
          <label className="signin-field"><span>Login ID or mobile</span>
            <span className="signin-input">{byEmail?<Mail size={18}/>:<Smartphone size={18}/>}
              <input name="login" value={login} onChange={e=>setLogin(e.target.value)} autoComplete="username" inputMode={byEmail?'email':'text'} placeholder="Your login ID or email" required autoFocus spellCheck={false} autoCapitalize="none"/>
            </span>
          </label>
          <label className="signin-field"><span>Password</span>
            <span className="signin-input"><LockKeyhole size={18}/>
              <input name="password" type={show?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)} onKeyUp={capsKey} onKeyDown={capsKey} autoComplete="current-password" placeholder="Your password" required/>
              <button type="button" className="signin-eye" aria-label={show?'Hide password':'Show password'} aria-pressed={show} onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button>
            </span>
            {caps&&<em className="signin-caps">Caps Lock is on</em>}
          </label>
          {error&&<div className="signin-error" role="alert"><AlertCircle size={17}/><span>{error}</span></div>}
          <button className="signin-submit" disabled={busy||!login.trim()||!password}>{busy?<><LoaderCircle className="spin" size={18}/>Signing in…</>:<>Sign in<ArrowRight size={18}/></>}</button>
          <p className="signin-help">Forgot your password? Ask the owner to set a new one in <b>Team members</b>.</p>
        </form>}
      </div>
      <p className="signin-secure"><ShieldCheck size={15}/>Secure sign-in · one device at a time</p>
    </main>
  </div>;
}
