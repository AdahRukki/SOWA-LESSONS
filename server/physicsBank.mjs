import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
export function loadPhysicsBank(encoded) {
 const bank=JSON.parse(gunzipSync(Buffer.from(encoded,'base64')).toString('utf8'));
 if(!Array.isArray(bank.questions)||!Array.isArray(bank.topics))throw Error('Invalid Physics bank');
 const ids=new Set();
 for(const q of bank.questions){if(!q.id||ids.has(q.id))throw Error('Duplicate question ID');ids.add(q.id)}
 return bank;
}
export function filterPhysicsQuestions(bank,params={}) {
 const {topic='',type='',year='',origin='',search=''}=params;
 const needle=String(search).trim().toLowerCase();
 return bank.questions.filter(q=>(!topic||q.topic_id===topic)&&(!type||q.type===type)&&(!year||String(q.year??'practice')===year)&&(!origin||q.content_origin===origin)&&(!needle||JSON.stringify([q.question,q.parts,q.subtopic,q.topic,q.id]).toLowerCase().includes(needle)));
}
import {createHmac, randomBytes, createHash} from 'node:crypto';
import {ImportError, planPhysicsImport} from './physicsImport.mjs';

const prefix='/api/physics-bank';
const storageKey='physics-bank-additions-v1';
const imageKey=hash=>'physics-bank-image-'+hash;
const template=new URL('../data/physics-question-template.json',import.meta.url);
const bundled=loadPhysicsBank(readFileSync(new URL('../data/physics-bank.json.gz.b64',import.meta.url),'utf8'));
const empty={questions:[],topics:[]};
async function readBank(db,lock=false){
  const {rows}=await db.query('SELECT revision,value FROM studio_documents WHERE key=$1'+(lock?' FOR UPDATE':''),[storageKey]);
  const additions=rows[0]?.value??empty;
  return {revision:rows[0]?.revision??0, additions,
    questions:[...additions.questions,...bundled.questions],
    topics:[...bundled.topics,...additions.topics]};
}
function summary(bank){
  const frequencies=new Map();
  const years=new Set();
  let objective=0, practice=0;
  for(const q of bank.questions){
    frequencies.set(q.topic_id,(frequencies.get(q.topic_id)??0)+1);
    years.add(q.year??'practice');
    if(q.type==='objective')objective++;
    if(q.year==null)practice++;
  }
  return {
    topics:bank.topics.map(t=>({...t,question_count:frequencies.get(t.id)??0})),
    counts:{...bundled.counts,total:bank.questions.length,objective,theory:bank.questions.length-objective,practice},
    years:[...years],revision:bank.revision
  };
}
async function savePlan(db,bank,plan,username){
  const topics=[...bank.additions.topics,...plan.topics];
  const questions=[];
  for(const q of plan.questions){
    const diagrams=[];
    for(const {data_url,alt} of q.diagrams){
      const imageHash=createHash('sha256').update(data_url).digest('hex');
      await db.query('INSERT INTO studio_documents(key,value) VALUES($1,$2::jsonb) ON CONFLICT (key) DO NOTHING',
        [imageKey(imageHash),JSON.stringify(data_url)]);
      diagrams.push({imageHash,alt});
    }
    questions.push({...q,diagrams});
  }
  const value={topics,questions:[...questions,...bank.additions.questions],lastImportBy:username};
  const result=await db.query('UPDATE studio_documents SET value=$1::jsonb,revision=revision+1,updated_at=now() WHERE key=$2 RETURNING revision',
    [JSON.stringify(value),storageKey]);
  return {added:questions.length,topicsAdded:plan.topics.length,skipped:plan.duplicates.length,
    total:bank.questions.length+questions.length,revision:result.rows[0].revision};
}

export function installPhysicsBank(app,pool,express){
  // installAuth runs first, including the session, account and origin checks.
  const admin=(req,res,next)=>req.studioUser?.role==='admin'?next():res.sendStatus(403);
  const parse=express.json({limit:'4mb',inflate:false});
  const secret=randomBytes(32);
  function sign(user,revision,body,expires){
    return createHmac('sha256',secret).update(JSON.stringify([user,revision,body,expires])).digest('hex');
  }
  app.get(prefix+'/meta',async(req,res)=>res.json({...summary(await readBank(pool)),canImport:req.studioUser.role==='admin'}));
  app.get(prefix+'/template',admin,(_req,res)=>res.attachment('physics-question-template.json').type('json').send(readFileSync(template)));
  app.get(prefix+'/questions',async(req,res)=>{
    const list=filterPhysicsQuestions(await readBank(pool),req.query);
    const offset=Math.max(0,Math.min(list.length,Number.parseInt(req.query.offset,10)||0));
    const limit=Math.max(1,Math.min(50,Number.parseInt(req.query.limit,10)||25));
    const items=list.slice(offset,offset+limit).map(q=>({
      id:q.id,topic:q.topic,subtopic:q.subtopic,year:q.year,exam:q.exam,candidate_type:q.candidate_type,
      type:q.type,question_number:q.question_number,content_origin:q.content_origin,publication_status:q.publication_status,
      excerpt:(q.question||q.parts?.find(p=>p.question)?.question||q.subtopic||q.topic).slice(0,160)
    }));
    res.json({total:list.length,items});
  });
  app.get(prefix+'/questions/:id',async(req,res)=>{
    const q=(await readBank(pool)).questions.find(x=>x.id===req.params.id);
    if(!q)return res.sendStatus(404);
    const diagrams=await Promise.all(q.diagrams.map(async d=>{
      if(!d.imageHash)return d;
      const result=await pool.query('SELECT value FROM studio_documents WHERE key=$1',[imageKey(d.imageHash)]);
      return {alt:d.alt,data_url:result.rows[0]?.value};
    }));
    res.json({...q,diagrams});
  });
  app.post(prefix+'/import/preview',admin,parse,async(req,res,next)=>{
    try{
      const bank=await readBank(pool);
      const plan=planPhysicsImport(bank,req.body);
      const expires=Date.now()+15*60*1000;
      const valid=!plan.errors.length && (plan.questions.length || plan.topics.length);
      const token=valid?expires+'.'+sign(req.studioUser.username,bank.revision,req.body,expires):null;
      res.json({...plan,token});
    }catch(e){if(e instanceof ImportError)return res.status(e.status).json({error:e.message});next(e)}
  });
  app.post(prefix+'/import/confirm',admin,parse,async(req,res,next)=>{
    const token=req.get('X-Physics-Preview')??'';
    const expires=Number(token.split('.')[0]);
    if(!Number.isSafeInteger(expires)||expires<=Date.now())return res.status(409).json({error:'Preview the file again before saving.'});
    const db=await pool.connect();
    try{
      await db.query('BEGIN');
      // Serialise the first import as well as updates. No writes occur during preview.
      await db.query('INSERT INTO studio_documents(key,value,revision) VALUES($1,$2::jsonb,0) ON CONFLICT (key) DO NOTHING',
        [storageKey,JSON.stringify(empty)]);
      const bank=await readBank(db,true);
      if(token!==expires+'.'+sign(req.studioUser.username,bank.revision,req.body,expires)){
        throw new ImportError('The bank or file changed. Preview again before saving.',409);
      }
      const plan=planPhysicsImport(bank,req.body);
      if(plan.errors.length || !(plan.questions.length+plan.topics.length))throw new ImportError('Preview the updated file again.',409);
      const result=await savePlan(db,bank,plan,req.studioUser.username);
      await db.query('COMMIT');
      res.status(201).json(result);
    }catch(e){
      await db.query('ROLLBACK').catch(()=>{});
      if(e instanceof ImportError)return res.status(e.status).json({error:e.message});
      next(e);
    }finally{db.release()}
  });
}
