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
export function installPhysicsBank(app) {
 const bank=loadPhysicsBank(readFileSync(new URL('../data/physics-bank.json.gz.b64',import.meta.url),'utf8'));
 app.get('/api/physics-bank/meta',(_req,res)=>res.json({topics:bank.topics,counts:bank.counts,years:[...new Set(bank.questions.map(q=>q.year??'practice'))]}));
 app.get('/api/physics-bank/questions',(req,res)=>{
  const list=filterPhysicsQuestions(bank,req.query);
  const offset=Math.max(0,Math.min(list.length,Number.parseInt(req.query.offset,10)||0));
  const limit=Math.max(1,Math.min(50,Number.parseInt(req.query.limit,10)||25));
  res.json({total:list.length,items:list.slice(offset,offset+limit).map(q=>({id:q.id,topic:q.topic,subtopic:q.subtopic,year:q.year,candidate_type:q.candidate_type,type:q.type,question_number:q.question_number,content_origin:q.content_origin,publication_status:q.publication_status}))});
 });
 app.get('/api/physics-bank/questions/:id',(req,res)=>{
  const q=bank.questions.find(x=>x.id===req.params.id);
  return q?res.json(q):res.sendStatus(404);
 });
}
