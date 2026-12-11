import express from 'express';
import pg from 'pg';
import { timingSafeEqual } from 'node:crypto';
const {Pool}=pg;
const {DATABASE_URL,STUDIO_USER,STUDIO_PASSWORD}=process.env;
if(!DATABASE_URL||!STUDIO_USER||!STUDIO_PASSWORD||STUDIO_PASSWORD.length<16)throw new Error('Set DATABASE_URL, STUDIO_USER and STUDIO_PASSWORD (16+ characters)');
const pool=new Pool({connectionString:DATABASE_URL,max:4,connectionTimeoutMillis:5000,statement_timeout:10000});
const app=express();
app.disable('x-powered-by');
app.use('/api', (req,res,next)=>{
 res.set('Cache-Control','no-store');
 const expected=Buffer.from('Basic '+Buffer.from(STUDIO_USER+':'+STUDIO_PASSWORD).toString('base64'));
 const actual=Buffer.from(req.get('authorization')||'');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected)){res.set('WWW-Authenticate','Basic realm="SOWA Lessons", charset="UTF-8"');return res.sendStatus(401)}
 if(!['GET','HEAD'].includes(req.method)&&req.get('origin')!==process.env.STUDIO_ORIGIN)return res.sendStatus(403);
 next();
});
app.use(express.json({limit:'20mb'}));
await pool.query('CREATE TABLE IF NOT EXISTS studio_documents (key text PRIMARY KEY, value jsonb NOT NULL, revision integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now())');
app.get('/api/health',async(req,res)=>{await pool.query('SELECT 1');res.json({ok:true})});
const allowed=new Set(['curriculum','workspace']);
app.get('/api/documents/:key',async(req,res)=>{
 if(!allowed.has(req.params.key))return res.sendStatus(404);
 const result=await pool.query('SELECT value,revision FROM studio_documents WHERE key=$1',[req.params.key]);
 res.json(result.rows[0]??{value:null,revision:0});
});
app.put('/api/documents/:key',async(req,res)=>{
 const key=req.params.key,{value,revision}=req.body??{};
 if(!allowed.has(key))return res.sendStatus(404);
 if(!value||typeof value!=='object'||!Number.isSafeInteger(revision)||revision<0)return res.sendStatus(400);
 if(key==='curriculum'&&(!Array.isArray(value.classes)||!Array.isArray(value.subjects)||!Array.isArray(value.schemes)))return res.sendStatus(400);
 if(key==='workspace'&&!Array.isArray(value.projects))return res.sendStatus(400);
 const result=revision===0?await pool.query('INSERT INTO studio_documents(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING revision',[key,JSON.stringify(value)]):await pool.query('UPDATE studio_documents SET value=$2,revision=revision+1,updated_at=now() WHERE key=$1 AND revision=$3 RETURNING revision',[key,JSON.stringify(value),revision]);
 if(!result.rowCount)return res.status(409).json({error:'Another session changed this document. Export your changes before reloading.'});
 res.json(result.rows[0]);
});
app.use((err,req,res,next)=>{console.error(err.message);res.status(err.status===413?413:500).json({error:'Request failed'})});
app.listen(Number(process.env.PORT||3103),'127.0.0.1');
