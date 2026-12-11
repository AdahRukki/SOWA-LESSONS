// Changes are scoped to one project or one week. A stale workspace cannot overwrite unrelated lessons.
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const equal=(a,b)=>{
 if(a===b)return true;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>equal(x,b[i]));
 if(!record(a)||!record(b))return false;
 const ak=Object.keys(a).filter(k=>a[k]!==undefined),bk=Object.keys(b).filter(k=>b[k]!==undefined);
 return ak.length===bk.length&&ak.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&equal(a[k],b[k]));
};
const meta=({weeks,...rest})=>rest;
const ids=items=>items.map(x=>x.id);
const unique=items=>Array.isArray(items)&&items.every(x=>record(x)&&typeof x.id==='string'&&x.id.length>0)&&new Set(ids(items)).size===items.length;
const validWeek=w=>record(w)&&typeof w.id==='string'&&w.id.length>0&&typeof w.title==='string'&&typeof w.content==='string';
const validProject=p=>record(p)&&typeof p.id==='string'&&p.id.length>0&&typeof p.name==='string'&&unique(p.weeks)&&p.weeks.every(validWeek);
export function workspaceChanges(before,after){
 const changes=[];
 const prior=new Map(before.map(p=>[p.id,p]));
 const next=new Map(after.map(p=>[p.id,p]));
 for(const p of before)if(!next.has(p.id))changes.push({kind:'project',projectId:p.id,before:p,after:null});
 for(const p of after){
  const old=prior.get(p.id);
  if(!old){changes.push({kind:'project',projectId:p.id,before:null,after:p});continue}
  if(old===p)continue;
  if(!equal(ids(old.weeks),ids(p.weeks))){changes.push({kind:'project',projectId:p.id,before:old,after:p});continue}
  const a=meta(old),b=meta(p);
  if(!equal(a,b))changes.push({kind:'meta',projectId:p.id,before:a,after:b});
  for(let i=0;i<p.weeks.length;i++)if(!equal(old.weeks[i],p.weeks[i]))changes.push({kind:'week',projectId:p.id,weekId:p.weeks[i].id,before:old.weeks[i],after:p.weeks[i]});
 }
 return changes;
}
export function applyWorkspaceChanges(value,changes){
 const bad=()=>({ok:false,status:400,error:'Invalid workspace change'});
 const conflict=()=>({ok:false,status:409,error:'This lesson or project changed on the server. Your draft is retained; export it before reloading.'});
 if(!record(value)||!unique(value.projects)||!Array.isArray(changes)||changes.length>1000)return bad();
 let projects=value.projects.slice(),changed=false;
 const seen=new Set();
 for(const c of changes){
  if(!record(c)||typeof c.projectId!=='string'||!c.projectId||!['project','meta','week'].includes(c.kind)||!Object.hasOwn(c,'before')||!Object.hasOwn(c,'after'))return bad();
  const key=JSON.stringify([c.kind,c.projectId,c.weekId??null]);if(seen.has(key))return bad();seen.add(key);
  const i=projects.findIndex(p=>p.id===c.projectId),p=projects[i];
  if(c.kind==='project'){
   if((c.before!==null&&(!validProject(c.before)||c.before.id!==c.projectId))||(c.after!==null&&(!validProject(c.after)||c.after.id!==c.projectId)))return bad();
   if(equal(p??null,c.after))continue;
   if(!equal(p??null,c.before))return conflict();
   if(c.before===null&&c.after&&c.after.sessionId&&c.after.classId&&c.after.subjectId&&projects.some(x=>x.sessionId===c.after.sessionId&&x.classId===c.after.classId&&x.subjectId===c.after.subjectId&&x.term===c.after.term))return conflict();
   if(c.after===null)projects.splice(i,1);else if(i===-1)projects.push(c.after);else projects[i]=c.after;
   changed=true;continue;
  }
  if(!p||!unique(p.weeks))return conflict();
  if(c.kind==='meta'){
   if(!record(c.before)||!record(c.after)||c.before.id!==p.id||c.after.id!==p.id||'weeks'in c.before||'weeks'in c.after||typeof c.after.name!=='string')return bad();
   if(equal(meta(p),c.after))continue;
   if(!equal(meta(p),c.before))return conflict();
   projects[i]={...c.after,weeks:p.weeks};changed=true;continue;
  }
  if(typeof c.weekId!=='string'||!validWeek(c.before)||!validWeek(c.after)||c.before.id!==c.weekId||c.after.id!==c.weekId)return bad();
  const w=p.weeks.findIndex(x=>x.id===c.weekId);if(w===-1)return conflict();
  if(equal(p.weeks[w],c.after))continue;
  if(!equal(p.weeks[w],c.before))return conflict();
  const weeks=p.weeks.slice();weeks[w]=c.after;projects[i]={...p,weeks};changed=true;
 }
 return {ok:true,changed,value:changed?{...value,projects,updatedAt:new Date().toISOString()}:value};
}
