import {ReadOnlyLibrary} from './ReadOnlyLibrary';
import {StudioSkeleton} from './StudioSkeleton';
import {PasswordForm} from './PasswordForm';
import {AdminUsers} from './AdminUsers';
import {readIdentity,setAccount,StudioError} from './studioApi';
import {useEffect,useRef,useState,type ReactNode,type FormEvent} from 'react';
async function api(path:string,options:RequestInit={}){
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),10000);
 try{return await fetch('/api/'+path,{...options,credentials:'same-origin',cache:'no-store',signal:controller.signal})}finally{clearTimeout(timer)}
}
export function AuthGate({children}:{children:ReactNode}){
 const [status,setStatus]=useState<'checking'|'login'|'ready'|'error'>('checking');
 const [username,setUsername]=useState('');const [password,setPassword]=useState('');
 const [role,setRole]=useState('');
 const [changePassword,setChangePassword]=useState(false);
 const [manage,setManage]=useState(false);
 const [visible,setVisible]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const activeCheck=useRef<AbortController|null>(null);
 const [checkError,setCheckError]=useState('');
 async function check(){
  activeCheck.current?.abort();
  const controller=activeCheck.current=new AbortController();
  setStatus('checking');
  try{
   const user=await readIdentity(controller.signal);
   if(controller.signal.aborted)return;
   setAccount(user);setRole(user.role);setStatus('ready');
  }catch(e){
   if(controller.signal.aborted)return;
   if(e instanceof StudioError&&e.kind==='expired'){setStatus('login');return}
   setCheckError(e instanceof StudioError?e.message+(e.requestId?' Request ID '+e.requestId:''):'Please retry.');
   setStatus('error');
  }
 }
 useEffect(()=>{void check();return()=>activeCheck.current?.abort()},[]);
 async function login(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{
 const r=await api('login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
 if(!r.ok){setError(r.status===401?'Incorrect username or password.':r.status===429?'Too many attempts. Try again shortly.':'Unable to sign in. Try again.');return}
 setPassword('');await check();
 }catch{setError('Cannot reach the server. Try again.')}finally{setBusy(false)}}
 async function logout(){setError('');setBusy(true);try{const r=await api('logout',{method:'POST'});if(!r.ok&&r.status!==401)throw Error('Logout failed');window.location.replace('/')}catch{setError('Could not sign out. Retry when connected.')}finally{setBusy(false)}}
 if(status==='checking')return <StudioSkeleton accountBar/>;
 if(status==='ready')return <><div className="studio-account"><details><summary>Account</summary><div><strong>{role}</strong><button onClick={()=>setChangePassword(v=>!v)}>Change password</button>{role==='admin'&&<button onClick={()=>setManage(v=>!v)}>{manage?'Close accounts':'Manage accounts'}</button>}<button disabled={busy} onClick={()=>{if(window.confirm('Sign out? Ensure all lesson changes are saved first.'))void logout()}}>Sign out</button></div></details>{error&&<span role="alert">{error}</span>}</div>{changePassword&&<PasswordForm onCancel={()=>setChangePassword(false)} onDone={()=>window.location.replace('/studio')}/>}{role==='admin'&&manage&&<AdminUsers/>}{role==='admin'?children:<ReadOnlyLibrary canEdit={role==='editor'}/>}</>;
 return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',background:'#f5f8fc',padding:24}}><section style={{width:'100%',maxWidth:420,background:'white',padding:32,borderRadius:16,border:'1px solid #dce5ee',boxSizing:'border-box'}}><img src="/assets/sowa-logo.png" alt="Seat of Wisdom Academy" style={{width:72,display:'block',margin:'0 auto'}}/><h1 style={{color:'#0066ad',textAlign:'center'}}>SOWA Lessons</h1>{status==='error'?<><p role="alert">Could not check your sign-in. {checkError}</p><button onClick={()=>void check()}>Retry connection</button></>:<form onSubmit={login} style={{display:'grid',gap:12}}><h2>Sign in</h2><label>Username<input style={{display:'block',width:'100%',padding:10,boxSizing:'border-box'}} autoComplete="username" required value={username} onChange={e=>setUsername(e.target.value)}/></label><label>Password<input style={{display:'block',width:'100%',padding:10,boxSizing:'border-box'}} type={visible?'text':'password'} autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><label><input type="checkbox" checked={visible} onChange={e=>setVisible(e.target.checked)}/> Show password</label>{error&&<p role="alert">{error}</p>}<button disabled={busy} style={{background:'#0066ad',color:'white',padding:12,border:0,borderRadius:8}}>{busy?'Signing in…':'Sign in'}</button></form>}<p><a href="/">Return to home</a></p></section></main>
}
