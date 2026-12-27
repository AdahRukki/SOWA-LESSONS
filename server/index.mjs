import express from 'express';
import {installPhysicsBank} from './physicsBank.mjs';
import {installCurriculumSave} from './curriculumSave.mjs';
import {SAVE_REQUEST_MIB,MiB} from './importLimits.mjs';
import {installLessonPackageImport} from './lessonPackageImport.mjs';
import pg from 'pg';
import {sendDocument} from './documentResponse.mjs';
import {requestTiming, timedQuery, requestError} from './requestTiming.mjs';
import {initAuth,installAuth} from './auth.mjs';
import {replaceLessonContent} from './workspace.mjs';
import {installCatalogue,applyReferencedChanges,incompleteProject} from './catalogue.mjs';
import {ensureBundledCurriculum,approveLibrary} from './curriculum.mjs';
const {Pool}=pg;
const {DATABASE_URL,STUDIO_ORIGIN}=process.env;
if(!DATABASE_URL||!STUDIO_ORIGIN)throw Error('Set DATABASE_URL and STUDIO_ORIGIN');
const pool=new Pool({connectionString:DATABASE_URL,max:4,connectionTimeoutMillis:5000,statement_timeout:10000});
const app=express();
app.disable('x-powered-by');
// The backend binds only to loopback. Enable this only for a trusted local reverse proxy.
if(process.env.TRUST_LOCAL_PROXY==='1')app.set('trust proxy','loopback');
app.use(requestTiming);
app.get('/api/me',(_req,res,next)=>{res.set('X-Studio-Curriculum-Save','patch-v1');next()});
// Large payloads are parsed only on authenticated save routes.
app.use(['/api/login','/api/users','/api/password'],express.json({limit:'100kb'}));
await initAuth(pool);
installAuth(app,pool,STUDIO_ORIGIN);
app.use(['/api/documents','/api/workspace/changes','/api/lessons/:projectId/weeks'],express.json({limit:SAVE_REQUEST_MIB*MiB}));
await pool.query('CREATE TABLE IF NOT EXISTS studio_documents (key text PRIMARY KEY, value jsonb NOT NULL, revision integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now())');
const curriculumBootstrap=await ensureBundledCurriculum(pool);
console.log('Curriculum ready',curriculumBootstrap);
app.get('/api/health',async(req,res)=>{await pool.query('SELECT 1');res.json({ok:true})});
app.post('/api/curriculum/install',async(req,res)=>{
 if(req.studioUser.role!=='admin')return res.sendStatus(403);
 const result=await ensureBundledCurriculum(pool);
 res.status(result.installed?201:200).json(result);
});
installPhysicsBank(app,pool,express);
installCatalogue(app,pool);
installCurriculumSave(app,pool);
installLessonPackageImport(app,pool,express);
const allowed=new Set(['curriculum','workspace']);
app.get('/api/documents/:key',async(req,res)=>{
 if(!allowed.has(req.params.key))return res.sendStatus(404);
 // Let PostgreSQL encode the envelope once. Avoid parsing and stringifying
 // the entire (potentially image-heavy) document again on Node's event loop.
 const result=await timedQuery(pool, req, res, 'document',
  "SELECT json_build_object('value', value, 'revision', revision)::text AS body FROM studio_documents WHERE key=$1",
  [req.params.key]);
 await sendDocument(req,res,result.rows[0]?.body??'{"value":null,"revision":0}');
});
app.put('/api/documents/:key',async(req,res)=>{
 const key=req.params.key,{revision}=req.body??{};let {value}=req.body??{};
 if(req.studioUser.role!=='admin')return res.sendStatus(403);
 if(!allowed.has(key))return res.sendStatus(404);
 if(!value||typeof value!=='object'||!Number.isSafeInteger(revision)||revision<0)return res.sendStatus(400);
 if(key==='curriculum'&&(!Array.isArray(value.classes)||!Array.isArray(value.subjects)||!Array.isArray(value.schemes)))return res.sendStatus(400);
 if(key==='workspace'&&(!Array.isArray(value.projects)||value.projects.some(incompleteProject)))return res.sendStatus(400);
 if(key==='curriculum'){if(value.catalogue||value.schemes.some(s=>!s||s.weekCount!==undefined||!Array.isArray(s.weeks)))return res.sendStatus(400);value=approveLibrary(value)}
 const result=revision===0?await pool.query('INSERT INTO studio_documents(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING revision',[key,JSON.stringify(value)]):await pool.query('UPDATE studio_documents SET value=$2,revision=revision+1,updated_at=now() WHERE key=$1 AND revision=$3 RETURNING revision',[key,JSON.stringify(value),revision]);
 // Older tabs still retry the full PUT after a timeout. Confirm an exact
 // duplicate without writing another revision or accepting a stale edit.
 if(!result.rowCount&&key==='curriculum'){
  const match=await pool.query("SELECT revision FROM studio_documents WHERE key='curriculum' AND revision=$1 AND value=$2::jsonb",[revision+1,JSON.stringify(value)]);
  if(match.rowCount)return res.json(match.rows[0]);
 }
 if(!result.rowCount)return res.status(409).json({error:'Another session changed this document. Export your changes before reloading.'});
 res.json(result.rows[0]);
});
app.patch('/api/workspace/changes',async(req,res)=>{
 if(req.studioUser.role!=='admin')return res.sendStatus(403);
 const {changes}=req.body??{};
 if(!Array.isArray(changes)||changes.length>1000)return res.sendStatus(400);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const {rows}=await client.query("SELECT value,revision FROM studio_documents WHERE key='workspace' FOR UPDATE");
  const row=rows[0];
  if(!row){await client.query('ROLLBACK');return res.status(409).json({error:'Workspace not available. Reload after exporting your changes.'})}
  const result=applyReferencedChanges(row.value,changes);
  if(!result.ok){await client.query('ROLLBACK');return res.status(result.status).json({error:result.error})}
  if(result.changed)await client.query("UPDATE studio_documents SET value=$1,revision=revision+1,updated_at=now() WHERE key='workspace'",[JSON.stringify(result.value)]);
  await client.query('COMMIT');res.json({ok:true,revision:row.revision+(result.changed?1:0)});
 }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error}finally{client.release()}
});
app.patch('/api/lessons/:projectId/weeks/:weekId',async(req,res)=>{
 if(!['admin','editor'].includes(req.studioUser.role))return res.sendStatus(403);
 const {previousContent,content}=req.body??{};
 if(typeof previousContent!=='string'||typeof content!=='string'||content.length>8000000||previousContent.length>8000000)return res.sendStatus(400);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const {rows}=await client.query("SELECT value,revision FROM studio_documents WHERE key='workspace' FOR UPDATE");
  const row=rows[0];
  const result=replaceLessonContent(row?.value,req.params.projectId,req.params.weekId,previousContent,content);
  if(!result.ok){await client.query('ROLLBACK');return res.status(result.status).json({error:result.error})}
  if(result.changed)await client.query("UPDATE studio_documents SET value=$1,revision=revision+1,updated_at=now() WHERE key='workspace'",[JSON.stringify(result.value)]);
  await client.query('COMMIT');res.json({ok:true,revision:row.revision+(result.changed?1:0)});
 }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error}finally{client.release()}
});
app.use(requestError);
app.listen(Number(process.env.PORT||3103),'127.0.0.1');
