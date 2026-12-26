import {randomUUID} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import {isDeepStrictEqual} from 'node:util';
import {PACKAGE_BYTES as MAX,checkServerImportSize,MiB} from './importLimits.mjs';
import {ss3Subject} from '../shared/ss3Subjects.mjs';
import {loadSs3Package} from './ss3Package.mjs';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0}
export function readLessonPackage(bytes){
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX)fail('Choose a lesson ZIP or JSON file smaller than 12 MB.');
 if(bytes[0]!==0x50||bytes[1]!==0x4b){try{return JSON.parse(bytes.toString('utf8'))}catch{fail('Invalid lesson JSON. Choose a SOWA lesson package.');}}
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){if(bytes.readUInt32LE(i)===0x06054b50&&i+22+bytes.readUInt16LE(i+20)===bytes.length){e=i;break}}
 if(e<0||bytes.readUInt16LE(e+4)||bytes.readUInt16LE(e+6)||bytes.readUInt16LE(e+8)!==bytes.readUInt16LE(e+10))fail('Invalid or multi-volume ZIP.');
 const count=bytes.readUInt16LE(e+10),size=bytes.readUInt32LE(e+12),start=bytes.readUInt32LE(e+16);
 if(count>500||start+size!==e)fail('Unsupported ZIP directory.');
 let p=start,entry;
 for(let i=0;i<count;i++){
  if(p+46>e||bytes.readUInt32LE(p)!==0x02014b50)fail('Invalid ZIP entry.');
  const flags=bytes.readUInt16LE(p+8),method=bytes.readUInt16LE(p+10),crc=bytes.readUInt32LE(p+16),compressed=bytes.readUInt32LE(p+20),length=bytes.readUInt32LE(p+24),nameLen=bytes.readUInt16LE(p+28),extra=bytes.readUInt16LE(p+30),comment=bytes.readUInt16LE(p+32),offset=bytes.readUInt32LE(p+42);
  if(p+46+nameLen+extra+comment>e)fail('Invalid ZIP directory length.');
  const name=bytes.toString('utf8',p+46,p+46+nameLen);
  if(/(?:^|\/)lessons\.json$/.test(name)){if(entry)fail('ZIP contains multiple lesson manifests.');entry={flags,method,crc,compressed,length,offset,name}}
  p+=46+nameLen+extra+comment;
 }
 if(p!==e||!entry)fail('ZIP must contain exactly one lessons.json manifest.');
 const {flags,method,crc,compressed,length,offset,name}=entry;
 if(flags&1||![0,8].includes(method)||length>MAX||compressed>MAX||offset+30>start||bytes.readUInt32LE(offset)!==0x04034b50)fail('Unsupported or oversized ZIP manifest.');
 const nl=bytes.readUInt16LE(offset+26),xl=bytes.readUInt16LE(offset+28),dataStart=offset+30+nl+xl;
 if(dataStart+compressed>start||bytes.toString('utf8',offset+30,offset+30+nl)!==name||bytes.readUInt16LE(offset+8)!==method)fail('Invalid ZIP manifest location.');
 let raw;try{const input=bytes.subarray(dataStart,dataStart+compressed);raw=method===0?input:inflateRawSync(input,{maxOutputLength:MAX})}catch{fail('Cannot decompress lesson manifest.')}
 if(raw.length!==length||crc32(raw)!==crc)fail('ZIP manifest integrity check failed.');
 try{return JSON.parse(raw.toString('utf8'))}catch{fail('Invalid lessons.json manifest.')}
}
const norm=s=>String(s??'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
export const lessonSubjectKey=(classId,name)=>norm(ss3Subject(classId,name)??name);
const terms=new Set(['First Term','Second Term','Third Term']);
const tags=new Set('p h1 h2 h3 h4 h5 h6 strong b em i u s strike sub sup ul ol li table thead tbody tfoot tr td th img br hr a blockquote code pre'.split(' '));
const bounded=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n;
function safeHtml(html){
 if(!bounded(html,2000000))fail('Lesson is empty or exceeds the 2 MB per-week limit.');
 // Import only passive, well-formed markup. No scripts, event attributes, styles, SVG, external images or embedded documents.
 const tag=/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>/g;let pos=0,m;
 while((m=tag.exec(html))){
  if(html.slice(pos,m.index).includes('<'))fail('Unsupported HTML markup in a lesson.');
  pos=tag.lastIndex;const name=m[2].toLowerCase();if(!tags.has(name))fail('Unsupported HTML element: '+name);
  let rest=m[3].trim();if(m[1]){if(rest)fail('Invalid closing tag.');continue}
  if(rest.endsWith('/'))rest=rest.slice(0,-1).trim();
  const attrs=new Set();
  while(rest){
   const a=/^([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')(?=\s|$)/.exec(rest);if(!a)fail('Invalid lesson HTML attribute.');
   const key=a[1].toLowerCase(),value=a[2]??a[3];if(attrs.has(key))fail('Duplicate lesson HTML attribute.');attrs.add(key);
   const allowed=(name==='img'&&((key==='src'&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)&&value.length<=1800000)||(key==='alt'&&value.length<=1000)||(key==='width'&&/^\d{1,4}%?$/.test(value))||(key==='data-width'&&/^\d{1,3}%?$/.test(value))||(key==='data-alignment'&&/^(left|center|right)$/.test(value))))||(name==='a'&&key==='href'&&/^https?:\/\/[^\s"'<>]+$/i.test(value)&&!value.includes('&'))||(['td','th'].includes(name)&&['colspan','rowspan'].includes(key)&&/^[1-9]\d?$/.test(value))||(name==='ol'&&key==='start'&&/^\d{1,4}$/.test(value));
   if(!allowed)fail('Unsupported lesson HTML attribute: '+key);
   rest=rest.slice(a[0].length).trim();
  }
  if(name==='img'&&!attrs.has('src'))fail('Image source missing.');
 }
 if(html.slice(pos).includes('<'))fail('Unsupported HTML markup in a lesson.');
 return html;
}
function blank(html){
 const s=String(html??'').trim().replace(/>\s+</g,'><');
 if(!s||/^(?:<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>)+$/.test(s))return true;
 if(/^<h2>[^<]*<\/h2><p>(?:Add lesson content\.|Start writing this lesson note\.|Type your lesson here\.|Write your lesson content here\.)<\/p>$/.test(s))return true;
 if(!s.includes('Develop the explanation using the approved scheme. Add examples appropriate to the class.')||!s.includes('Complete this section before teaching.')||!s.includes('Add questions based on the objectives.'))return false;
 return s.replace(/<h2>[^<]*<\/h2>/g,'').replace(/<h3>Subtopics<\/h3><ul>(?:<li>[^<]*<\/li>)*<\/ul>/g,'').replace(/<h3>Content to Cover<\/h3><ul>(?:<li>[^<]*<\/li>)*<\/ul>/g,'').replace(/<h3>Explanation<\/h3><p>Develop the explanation using the approved scheme\. Add examples appropriate to the class\.<\/p>/g,'').replace(/<h3>Worked Examples and Activities<\/h3><p>Complete this section before teaching\.<\/p>/g,'').replace(/<h3>Evaluation<\/h3><p>Add questions based on the objectives\.<\/p>/g,'')==='';
}
const topic=(title,outline,id)=>({id:id(),title,order:1,subtopics:outline,contentOutline:outline,learningObjectives:[],activities:[],resources:[]});
// A complete, byte-identical set of teaching weeks gives strong evidence for
// repairing mixed SS3 metadata. Never infer ownership from a topic like
// "Civic Responsibilities", which is a legitimate CRS lesson.
function repairSs3Links(c,w,batch){
 const repaired=new Set();
 const destinations=batch.projects.map(rec=>{
  const subjects=c.subjects.filter(s=>s.classId===rec.classId&&lessonSubjectKey(rec.classId,s.name)===lessonSubjectKey(rec.classId,rec.subject));
  if(subjects.length!==1)return;
  const subject=subjects[0];
  const schemes=c.schemes.filter(s=>s.sessionId===batch.sessionId&&s.classId===rec.classId&&s.subjectId===subject.id&&s.term===rec.term);
  if(schemes.length!==1)return;
  const scheme=schemes[0];
  return {rec,subject,scheme};
 }).filter(Boolean);
 const ids=new Set(destinations.map(d=>d.subject.id));
 const schemes=new Set(destinations.map(d=>d.scheme.id));
 w.projects=w.projects.map(p=>{
  if(p.classId!=='ss-3'||p.sessionId!==batch.sessionId||p.term!=='Second Term'||
     !ss3Subject(p.classId,p.subject)||!ids.has(p.subjectId)||!schemes.has(p.sourceSchemeId)||
     !Array.isArray(p.weeks)||p.weeks.length!==12)return p;
  const exact=destinations.filter(({rec,scheme})=>rec.weeks.every((src,i)=>
   p.weeks[i]?.content===src.content&&scheme.weeks.some(sw=>sw.number===src.number&&
    sw.topics.length===1&&sw.topics[0].title===src.title)));
  if(exact.length!==1)return p;
  const {subject,scheme,rec}=exact[0];
  const calendar=Array.from({length:12},(_,i)=>scheme.weeks.find(sw=>sw.number===i+1));
  if(calendar.some(sw=>!sw)||!blank(p.weeks[11].content))return p;
  if(p.subjectId===subject.id&&p.sourceSchemeId===scheme.id&&lessonSubjectKey(p.classId,p.subject)===lessonSubjectKey(p.classId,subject.name)&&
     p.weeks.every((week,i)=>week.sourceSchemeId===scheme.id&&week.sourceWeekId===calendar[i].id))return p;
  if(p.weeks.some(week=>week.sourceSchemeId&&!schemes.has(week.sourceSchemeId)))return p;
  repaired.add(p.id);
  return {...p,subjectId:subject.id,subject:subject.name,sourceSchemeId:scheme.id,
   name:p.className+' — '+subject.name+' — '+rec.term,
   weeks:p.weeks.map((week,i)=>({...week,sourceSchemeId:scheme.id,sourceWeekId:calendar[i].id}))};
 });
 return repaired;
}
export function planLessonImport(curriculum,workspace,batch,{id=randomUUID,now=new Date().toISOString(),fillMissing=false}={}){
 if(curriculum?.version!==1||!Array.isArray(curriculum.classes)||!Array.isArray(curriculum.sessions)||!Array.isArray(curriculum.subjects)||!Array.isArray(curriculum.schemes)||!Array.isArray(workspace?.projects))fail('Curriculum or workspace is not provisioned.',409);
 if(batch?.format!=='sowa-lesson-batch-v1'||!Array.isArray(batch.projects)||!batch.projects.length||batch.projects.length>50||!curriculum.sessions.some(s=>s.id===batch.sessionId))fail('Invalid lesson package or unknown academic session.');
 // Copy just the projects that are being updated. Other subjects can contain
 // many MiB of embedded pictures and history and must remain untouched.
 const c=structuredClone(curriculum),w={...workspace,projects:[...workspace.projects]};
 const results=[],keys=new Set();
 const repaired=fillMissing?repairSs3Links(c,w,batch):new Set();
 const knownBodies=new Map();
 if(fillMissing)for(const rec of batch.projects)for(const week of rec.weeks)knownBodies.set(week.content,rec.subject);
 let total=0;
 for(const rec of batch.projects){
  if(!rec||!bounded(rec.classId,100)||!bounded(rec.subject,150)||!terms.has(rec.term)||!Array.isArray(rec.weeks)||!rec.weeks.length||rec.weeks.length>24)fail('Invalid lesson project in package.');
  const cls=c.classes.find(x=>x.id===rec.classId);if(!cls||!cls.active)fail('Unknown or inactive class: '+rec.classId,409);
  const canonical=ss3Subject(cls.id,rec.subject);
  const subjectKey=lessonSubjectKey(cls.id,rec.subject);
  const key=JSON.stringify([rec.classId,subjectKey,rec.term]);if(keys.has(key))fail('Duplicate lesson project: '+key);keys.add(key);
  const label=cls.name+' / '+rec.subject+' / '+rec.term;
  const incoming=new Map();
  for(const src of rec.weeks){
   if(!src||!Number.isInteger(src.number)||src.number<1||src.number>24||incoming.has(src.number)||!bounded(src.title,500)||src.outline!==undefined&&(!Array.isArray(src.outline)||src.outline.length>100||src.outline.some(s=>!bounded(s,1000))))fail('Invalid or duplicate teaching week: '+label);
   total+=src.content?.length??0;if(total>MAX)fail('Package lesson content exceeds 12 MB.');
   incoming.set(src.number,{number:src.number,title:src.title.trim(),content:safeHtml(src.content),outline:src.outline??[]});
  }
  let cal=null;if(rec.calendar!==undefined){if(!rec.calendar||typeof rec.calendar!=='object'||Array.isArray(rec.calendar))fail('Invalid calendar.');cal=new Map(Object.entries(rec.calendar).map(([n,t])=>[Number(n),t]));if(!cal.size||cal.size>24||[...cal].some(([n,t])=>!Number.isInteger(n)||n<1||n>24||!bounded(t,500))||[...Array(Math.max(...cal.keys())).keys()].some(n=>!cal.has(n+1))||[...incoming].some(([n,s])=>cal.get(n)!==s.title))fail('Calendar does not match lesson weeks: '+label);}
  const matches=c.subjects.filter(s=>s.classId===cls.id&&lessonSubjectKey(cls.id,s.name)===subjectKey);if(matches.length>1)fail('Duplicate subject: '+label,409);
  let subject=matches[0];const created=!subject,restored=!!subject&&!subject.active;
  if(!subject){subject={id:id(),classId:cls.id,name:canonical??rec.subject.trim(),active:true,order:Math.max(0,...c.subjects.filter(s=>s.classId===cls.id).map(s=>Number(s.order)||0))+1};c.subjects.push(subject)}else subject.active=true;
  const schemes=c.schemes.filter(s=>s.sessionId===batch.sessionId&&s.classId===cls.id&&s.subjectId===subject.id&&s.term===rec.term);if(schemes.length>1)fail('Duplicate scheme: '+label,409);
  let scheme=schemes[0];if(!scheme){scheme={id:id(),sessionId:batch.sessionId,classId:cls.id,subjectId:subject.id,term:rec.term,status:'approved',approvedAt:now,updatedAt:now,version:1,weeks:[]};c.schemes.push(scheme)}
  const candidates=w.projects.filter(p=>{
   if(p.sourceSchemeId===scheme.id)return true;
   if(p.sessionId!==batch.sessionId||p.term!==rec.term)return false;
   const sameClass=p.classId?p.classId===cls.id:norm(p.className).replaceAll(' ','')===norm(cls.name).replaceAll(' ','');
   return sameClass&&(p.subjectId===subject.id||((!p.subjectId||canonical)&&lessonSubjectKey(cls.id,p.subject)===subjectKey));
  });
  if(candidates.length>1)fail('Duplicate or unlinked existing projects: '+label,409);
  let project=candidates[0];
  const linkedBefore=project?.sourceSchemeId===scheme.id&&project?.subjectId===subject.id;
  if(project){
   if((project.sourceSchemeId&&project.sourceSchemeId!==scheme.id)||(project.subjectId&&project.subjectId!==subject.id)||
      (project.classId&&project.classId!==cls.id)||(project.sessionId&&project.sessionId!==batch.sessionId)||
      project.term!==rec.term||(canonical&&project.subject&&lessonSubjectKey(cls.id,project.subject)!==subjectKey)||
      w.projects.some(p=>p!==project&&p.id===project.id))fail('Existing lesson has conflicting links: '+label,409);
   const index=w.projects.indexOf(project);
   project=structuredClone(project);
   w.projects[index]=project;
  }
  if(!project){project={id:id(),name:cls.name+' — '+subject.name+' — '+rec.term,weeks:[]};w.projects.push(project)}
  if(!Array.isArray(project.weeks)||!Array.isArray(scheme.weeks)||new Set(scheme.weeks.map(x=>x.number)).size!==scheme.weeks.length||new Set(scheme.weeks.map(x=>x.id)).size!==scheme.weeks.length)fail('Invalid existing week layout: '+label,409);
  Object.assign(project,{classId:cls.id,className:cls.name,subjectId:subject.id,subject:subject.name,term:rec.term,sessionId:batch.sessionId,sourceSchemeId:scheme.id});
  const length=Math.max(...incoming.keys(),...(cal?[...cal.keys()]:[]),...scheme.weeks.map(x=>x.number));
  if(cal&&length!==cal.size)fail('Existing scheme has extra calendar weeks: '+label,409);
  if(!project.id||!scheme.id||!subject.id||project.weeks.some(x=>!x.id||x.sourceSchemeId&&x.sourceSchemeId!==scheme.id)||
     new Set(project.weeks.map(x=>x.id)).size!==project.weeks.length||
     scheme.weeks.some(x=>!x.id||!Number.isInteger(x.number)||x.number<1||x.number>24)||
     c.schemes.some(x=>x!==scheme&&x.id===scheme.id))fail('Invalid or conflicting existing lesson links: '+label,409);
  const used=new Set(),ordered=[],kept=new Map();let imported=0,unchanged=0,preserved=0;
  for(let n=1;n<=length;n++){
   let sw=scheme.weeks.find(x=>x.number===n);if(!sw){sw={id:id(),number:n,topics:[],notes:''};scheme.weeks.push(sw)}
   const src=incoming.get(n),desired=cal?.get(n)??src?.title;
   let matches=project.weeks.filter(x=>x.sourceWeekId===sw.id);
   if(!matches.length)matches=project.weeks.filter(x=>!x.sourceWeekId&&(new RegExp('^Week\\s+'+n+'(?:\\b|:)','i').test(x.title)||sw.topics?.some(t=>norm(t.title)===norm(x.title))||desired&&norm(desired)===norm(x.title)));
   if(matches.length>1)fail('Ambiguous existing lesson: '+label+' Week '+n,409);
   let lesson=matches[0];if(!lesson&&project.weeks.length===1&&n===1&&!project.weeks[0].sourceWeekId&&blank(project.weeks[0].content))lesson=project.weeks[0];
   if(lesson&&used.has(lesson.id))fail('Existing week matches more than one topic: '+label,409);
   const title=desired??(sw.topics??[]).map(t=>t.title).join(' / ')??'';
   const titleSame=!desired||sw.topics?.length===1&&norm(sw.topics[0].title)===norm(desired);
   if(lesson&&!blank(lesson.content)&&(!src||lesson.content!==src.content)){
    // The built-in repair can fill other weeks around a verified teacher edit.
    // Never assume that an unrelated topic is the requested lesson.
    if(fillMissing&&knownBodies.has(lesson.content))fail('A lesson belongs to a different subject or week: '+label+' Week '+n,409);
    if(fillMissing&&linkedBefore&&lesson.sourceWeekId===sw.id&&sw.topics?.length){
     kept.set(n,lesson.content);preserved++;
     lesson.sourceSchemeId=scheme.id;used.add(lesson.id);ordered.push(lesson);
     continue;
    }
    if(src||desired&&!titleSame)fail('Existing edited note preserved; import cancelled: '+label+' Week '+n,409);
    preserved++;
   }
   if(fillMissing&&!titleSame&&sw.topics?.some(t=>t.title?.trim()))fail('Existing scheme topic differs: '+label+' Week '+n,409);
   if(desired&&(!titleSame||!sw.topics?.length)){sw.topics=[topic(desired,src?.outline??[],()=>sw.topics?.length===1?sw.topics[0].id:id())]}
   if(!lesson){lesson={id:id(),title:title||'Week '+n,content:'<p></p>'}}
   if(src){if(lesson.content===src.content)unchanged++;else{lesson.content=src.content;imported++}}
   if(desired||!lesson.title)lesson.title=title||'Week '+n;
   lesson.sourceWeekId=sw.id;lesson.sourceSchemeId=scheme.id;used.add(lesson.id);ordered.push(lesson);
  }
  if(project.weeks.some(x=>!used.has(x.id)))fail('Unmatched existing lessons preserved; import cancelled: '+label,409);
  scheme.weeks.sort((a,b)=>a.number-b.number);
  if(!schemes.length||JSON.stringify(scheme.weeks)!==JSON.stringify(curriculum.schemes.find(s=>s.id===scheme.id)?.weeks)){scheme.status='approved';scheme.approvedAt=now;scheme.updatedAt=now}
  project.weeks=ordered;
  const snapshot=scheme.weeks.flatMap(sw=>(sw.topics??[]).map(t=>({week:sw.number,topic:t.title,content:(t.contentOutline??[]).join('\n')})));
  if(!isDeepStrictEqual(project.schemeSnapshot,snapshot))project.schemeSnapshot=snapshot;
  for(const [n,src] of incoming){const sw=scheme.weeks.find(x=>x.number===n);if(!project.weeks.some(x=>x.sourceWeekId===sw.id&&x.sourceSchemeId===scheme.id&&x.content===(kept.get(n)??src.content)))fail('Verification failed: '+label,409)}
  results.push({classId:cls.id,className:cls.name,subjectId:subject.id,subject:subject.name,term:rec.term,sessionId:batch.sessionId,projectId:project.id,imported,unchanged,preserved,created,restored,relinked:repaired.has(project.id),weeks:incoming.size});
 }
 if(!w.selected&&results.length===1)w.selected=results[0].projectId;
 return {curriculum:c,workspace:w,results};
}

// The DB operation works on the latest pair of locked revisions. It does not
// upload the full workspace through Nginx. Single-week saves remain PATCH requests.
export async function importLessonBatch(pool,batch,{apply=false,fillMissing=false,backup,requireWorkspace=false}={}){
 const client=await pool.connect();
 try{
  await client.query(apply?'BEGIN':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await client.query("SET LOCAL lock_timeout = '5s'");
  await client.query("SET LOCAL statement_timeout = '30s'");
  const select="SELECT key,value,revision,updated_at FROM studio_documents WHERE key IN ('curriculum','workspace') ORDER BY key";
  const {rows}=await client.query(select+(apply?' FOR UPDATE':''));
  const cr=rows.find(x=>x.key==='curriculum'),wr=rows.find(x=>x.key==='workspace');
  if(!cr||(!wr&&requireWorkspace))fail('Existing curriculum and workspace required.',409);
  const result=planLessonImport(cr.value,wr?.value??{projects:[],selected:'',updatedAt:new Date().toISOString()},batch,{fillMissing});
  const changes=[],sizes={};
  for(const key of ['curriculum','workspace']){
   const previous=rows.find(r=>r.key===key);
   const next=JSON.stringify(result[key]);
   const size=Buffer.byteLength(next);
   checkServerImportSize(key,size);
   sizes[key]=Number((size/MiB).toFixed(3));
   if(!isDeepStrictEqual(previous?.value,result[key]))changes.push({key,previous,next});
  }
  const report={results:result.results,projectedMiB:sizes,changed:changes.map(c=>c.key),revisions:Object.fromEntries(rows.map(r=>[r.key,r.revision]))};
  if(!apply||!changes.length){
   await client.query('ROLLBACK');
   return report;
  }
  if(backup)report.backup=await backup(rows);
  else if(fillMissing){
   // A single recovery snapshot for the built-in admin install, never served by the documents API.
   await client.query("INSERT INTO studio_documents(key,value,revision) SELECT 'before-ss3-2026-2027-' || key,value,revision FROM studio_documents WHERE key IN ('curriculum','workspace') ON CONFLICT DO NOTHING");
  }
  for(const {key,previous,next} of changes){
   const update=previous
    ?await client.query('UPDATE studio_documents SET value=$2,revision=revision+1,updated_at=now() WHERE key=$1 AND revision=$3 RETURNING revision',[key,next,previous.revision])
    :await client.query('INSERT INTO studio_documents(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING revision',[key,next]);
   if(update.rowCount!==1)fail('Revision conflict: '+key,409);
   report.revisions[key]=update.rows[0].revision;
  }
  const {rows:after}=await client.query(select);
  if(after.length!==2||after.some(row=>row.revision!==report.revisions[row.key]||!isDeepStrictEqual(row.value,result[row.key])))fail('Import verification failed. Nothing was committed.',409);
  await client.query('COMMIT');
  return report;
 }catch(error){
  await client.query('ROLLBACK').catch(()=>{});
  throw error;
 }finally{client.release()}
}

export function installLessonPackageImport(app,pool,express){
 const admin=(req,res,next)=>req.studioUser?.role==='admin'?next():res.sendStatus(403);
 const handle=builtIn=>async(req,res)=>{
  try{
   const batch=builtIn?await loadSs3Package():readLessonPackage(req.body);
   const report=await importLessonBatch(pool,batch,{apply:true,fillMissing:builtIn});
   res.json({ok:true,...report});
  }catch(e){
   if(e.status)return res.status(e.status).json({error:e.message});
   console.error('Lesson package import failed',e.message);
   res.status(500).json({error:'Import failed. Reload to check the saved lessons.'});
  }
 };
 app.post('/api/lessons/import-package',admin,express.raw({type:'application/octet-stream',limit:MAX}),handle(false));
 app.post('/api/lessons/import-ss3',admin,handle(true));
}
