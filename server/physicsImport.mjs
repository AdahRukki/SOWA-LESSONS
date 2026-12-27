import {createHash} from 'node:crypto';

export class ImportError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const check = (ok, message) => { if (!ok) throw new ImportError(message); };
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const clean = s => s.normalize('NFC').trim().replace(/\s+/gu, ' ');
const nameKey = s => clean(s).toLowerCase();
const slug = s => nameKey(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const digest = s => createHash('sha256').update(s).digest('hex');
function string(value, field, max = 8000, optional = false) {
  if (value == null && optional) return '';
  check(typeof value === 'string' && (optional || value.trim()) && value.length <= max &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\p{Cs}]/u.test(value),
    field + ' must be valid text of up to ' + max + ' characters.');
  return value.trim();
}
function idOf(value, field) {
  const id = string(value, field, 120);
  check(/^[a-z0-9][a-z0-9_-]*$/i.test(id), field + ' must use letters, numbers, hyphens or underscores.');
  return id;
}
function number(value, field, max = 1000) {
  check(Number.isSafeInteger(value) && value > 0 && value <= max, field + ' must be a positive whole number up to ' + max + '.');
  return value;
}
function marksOf(value) {
  if (value == null) return null;
  check(Number.isFinite(value) && value > 0 && value <= 1000, 'Marks must be between 0 (exclusive) and 1000.');
  return value;
}
function checkSum(marks, parts) {
  if (marks == null || !parts.length) return;
  const sum = parts.reduce((n,p)=>n+(p.marks??0),0);
  check(sum <= marks + 1e-8 && (!parts.every(p=>p.marks!=null) || Math.abs(sum-marks)<1e-8),
    'Part marks do not match the total.');
}
function parseParts(raw, level = 0) {
  check(Array.isArray(raw) && raw.length <= 50 && (level < 4 || !raw.length), 'Use up to 50 parts per group and four levels.');
  const labels = new Set();
  return raw.map((p,i)=>{
    check(object(p), 'Part ' + (i+1) + ' must be an object.');
    const label = string(p.label,'Part label',16);
    check(!labels.has(label), 'Duplicate part label ' + label + '.');
    labels.add(label);
    const parts = parseParts(p.parts ?? [],level+1);
    const marks = marksOf(p.marks);
    checkSum(marks,parts);
    return {label,question:string(p.question,'Part '+label,8000,!!parts.length), marks, parts};
  });
}
function parseOptions(raw) {
  check(Array.isArray(raw) && [4,5].includes(raw.length), 'Provide four or five options, A to D or E.');
  const options = raw.map((v,i)=>{
    const label='ABCDE'[i];
    check(typeof v==='string' || (object(v) && v.label===label), 'Expected option '+label+' in position '+(i+1)+'.');
    return {label,text:string(typeof v==='string'?v:v.text,'Option '+label,2000)};
  });
  check(new Set(options.map(o=>clean(o.text))).size===options.length, 'Options must be distinct.');
  return options;
}
function parseDiagram(value) {
  if(value==null)return [];
  const data = typeof value==='string'?value:value?.data_url;
  check(typeof data==='string' && data.length<=1400000, 'Use a PNG or JPEG data URL of up to 1 MB.');
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  check(match,'Use a base64 PNG or JPEG diagram.');
  const bytes=Buffer.from(match[2],'base64');
  const signature=match[1]==='png'?'89504e470d0a1a0a':'ffd8ff';
  check(bytes.length>16 && bytes.toString('base64')===match[2] && bytes.toString('hex',0,signature.length/2)===signature,
    'The diagram does not match its declared format.');
  return [{data_url:data,alt:string(value?.alt,'Diagram description',300,true)||'Question diagram'}];
}
// Keep case for SI units and mathematical variables. Ignore numbering and metadata
// so changing a file name, question number or topic cannot duplicate a prompt.
function fingerprint(q) {
  const parts = ps => (ps??[]).map(p=>[clean(p.question??''),parts(p.parts)]);
  return digest(JSON.stringify([q.type,clean(q.question??''),parts(q.parts),
    (q.options??[]).map(o=>clean(o.text??o)), (q.diagrams??[]).map(d=>d.imageHash??digest(d.data_url??''))]));
}
function parseQuestion(q,topic,index) {
  check(['objective','theory'].includes(q.type),'Type must be objective or theory.');
  check(q.subject==null || q.subject==='Physics','Use Physics questions only.');
  const origin=q.content_origin??'practice';
  check(['practice','source_transcription','editorial_adaptation'].includes(origin),'Unknown content_origin. Use practice, source_transcription or editorial_adaptation.');
  const practice=origin==='practice';
  const year=q.year==null?null:number(q.year,'Year',new Date().getFullYear()+1);
  check(practice ? year===null : year>=1900,practice?'Omit the exam year for practice questions.':'Enter a four-digit exam year.');
  const candidate=q.candidate_type??null;
  check(practice ? candidate===null : ['school','private'].includes(candidate),practice?'Omit candidate_type for practice.':'Set candidate_type to school or private.');
  const exam=practice?'SOWA Practice':string(q.exam??'WAEC WASSCE','Exam',64);
  check(!practice || q.exam==null || q.exam===exam,'Omit exam for practice or specify a source in content_origin.');
  const series=q.series==null?null:number(q.series,'Series',10);
  check(!practice || series===null,'Omit series for practice.');
  const question_number=number(q.question_number??(practice?index+1:undefined),'Question number',100000);
  const parts=parseParts(q.parts??[]);
  const objective=q.type==='objective';
  check(!objective || !parts.length,'Objective questions cannot have theory parts.');
  check(objective || q.options==null || (Array.isArray(q.options)&&!q.options.length),'Theory questions cannot have options.');
  const question=string(q.question,'Question',12000,!!parts.length);
  const marks_total=marksOf(q.marks_total??q.marks);
  checkSum(marks_total,parts);
  check(q.diagrams==null || (Array.isArray(q.diagrams)&&!q.diagrams.length),'Use the singular diagram field with an embedded image.');
  const result={subject:'Physics',exam,year,candidate_type:candidate,series,type:q.type,question_number,
    paper:objective?'1':'2',topic_id:topic.id,topic:topic.name,subtopic:string(q.subtopic,'Subtopic',180,true),
    question,parts,marks_total,diagrams:parseDiagram(q.diagram),
    content_origin:practice?'original_practice':origin,review_status:'imported',
    ...(objective?{options:parseOptions(q.options)}:{}),
    ...(practice?{publication_status:'practice_only'}:origin==='editorial_adaptation'?{publication_status:'teacher_approval_required'}:{})};
  result.id=q.id==null?'physics-upload-'+fingerprint(result):idOf(q.id,'Question ID');
  return result;
}
export function planPhysicsImport(bank,input) {
  check(object(input) && (input.subject==null || input.subject==='Physics'),'Select a Physics JSON template.');
  const {topics=[],questions=[]}=input;
  check(Array.isArray(topics) && topics.length<=100,'Provide an array of up to 100 topics.');
  check(Array.isArray(questions) && questions.length<=500,'Provide an array of up to 500 questions.');
  check(topics.length+questions.length>0,'Enter at least one question or topic.');
  const byId=new Map(bank.topics.map(t=>[t.id,t]));
  const byName=new Map(bank.topics.map(t=>[nameKey(t.name),t]));
  const added=[],fresh=[],duplicates=[],errors=[];
  function register(raw) {
    const name=clean(string(typeof raw==='string'?raw:raw?.name,'Topic name',110));
    const known=byName.get(nameKey(name));
    const id=idOf(raw?.id??known?.id??slug(name),'Topic ID');
    const current=byId.get(id);
    check(!current || nameKey(current.name)===nameKey(name),'Topic ID '+id+' already belongs to '+current?.name+'.');
    check(!known || known.id===id,'Topic '+name+' already uses ID '+known?.id+'.');
    if(current)return current;
    check(added.length<100,'Import up to 100 new topics at a time.');
    const topic={id,name};
    byId.set(id,topic);byName.set(nameKey(name),topic);added.push(topic);
    return topic;
  }
  const capture=(where,work)=>{
    try{work()}catch(e){if(!(e instanceof ImportError))throw e;errors.push(where+' — '+e.message);}
  };
  topics.forEach((t,i)=>capture('Topic '+(i+1),()=>register(t)));
  const ids=new Map(),seen=new Map();
  for(const q of bank.questions){const fp=fingerprint(q);ids.set(q.id,fp);seen.set(fp,q.id);}
  questions.forEach((q,i)=>capture('Question '+(i+1),()=>{
    check(object(q),'Provide a question object.');
    const topic=q.topic_id!=null?byId.get(idOf(q.topic_id,'Topic ID')):register(q.topic);
    check(topic,'Unknown topic_id. Add it to topics or use an existing ID.');
    if(q.topic!=null)check(nameKey(string(q.topic,'Topic',110))===nameKey(topic.name),'Topic name and ID disagree.');
    const item=parseQuestion(q,topic,i);
    const fp=fingerprint(item);
    check(!ids.has(item.id)||ids.get(item.id)===fp,'Question ID '+item.id+' is already used for different content.');
    ids.set(item.id,fp);
    if(seen.has(fp)){duplicates.push({row:i+1,id:seen.get(fp)});return;}
    seen.set(fp,item.id);fresh.push(item);
  }));
  return {topics:added,questions:fresh,duplicates,errors};
}
