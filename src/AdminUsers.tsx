import {useEffect,useState,type FormEvent} from 'react';
type User={username:string;active:boolean;role:string};
async function call(path:string,options:RequestInit={}){
 const r=await fetch('/api/'+path,{...options,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error(r.status===409?'Username already exists.':'Request failed (HTTP '+r.status+')');
 return r;
}
export function AdminUsers(){
 const [users,setUsers]=useState<User[]>([]),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[me,setMe]=useState('');
 async function load(){const [u,m]=await Promise.all([call('users'),call('me')]);setUsers(await u.json());setMe((await m.json()).username)}
 useEffect(()=>{load().catch(e=>setError(String(e)))},[]);
 async function run(action:()=>Promise<void>){setBusy(true);setError('');try{await action();await load()}catch(e){setError(String(e))}finally{setBusy(false)}}
 function create(e:FormEvent){e.preventDefault();if(!window.confirm('Create an account with full administrator access?'))return;void run(async()=>{await call('users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});setUsername('');setPassword('')})}
 return <section style={{padding:20,background:'#fff',borderBottom:'1px solid #ddd'}}><h2>Administrator accounts</h2><p>All accounts currently have full administrator access. Do not create teacher accounts here.</p>{error&&<p role="alert">{error}</p>}<form onSubmit={create} style={{display:'flex',gap:12,flexWrap:'wrap'}}><label>Username <input required pattern="[a-zA-Z0-9_-]{3,64}" value={username} onChange={e=>setUsername(e.target.value)}/></label><label>Password <input required type="password" minLength={16} maxLength={256} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button disabled={busy}>Create administrator</button></form><table style={{width:'100%',marginTop:16}}><thead><tr><th>Username</th><th>Status</th><th>Action</th></tr></thead><tbody>{users.map(u=><tr key={u.username}><td>{u.username}</td><td>{u.active?'Active':'Inactive'}</td><td><button disabled={busy||u.username===me} onClick={()=>{if(window.confirm((u.active?'Deactivate ':'Activate ')+u.username+'?'))void run(async()=>{await call('users/'+encodeURIComponent(u.username),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({active:!u.active})})})}}>{u.active?'Deactivate':'Activate'}</button></td></tr>)}</tbody></table></section>
}
