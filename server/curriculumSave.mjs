import {createHash} from 'node:crypto';
import {applyCurriculumChanges} from '../shared/curriculumChanges.mjs';
import {validateAcademicLibrary} from '../shared/validateAcademicLibrary.mjs';
import {approveLibrary} from './curriculum.mjs';
import {DOCUMENT_BYTES} from './importLimits.mjs';

// Common editor saves replace existing schemes only. Keep the rest of the
// curriculum in PostgreSQL instead of transferring and parsing it in Node.
async function updateExistingSchemes(db,changes,revision){
 const change=changes?.schemes;
 if(Object.keys(changes??{}).length!==1||!change||!Array.isArray(change.put)||
    !change.put.length||!Array.isArray(change.remove)||change.remove.length||
    Object.keys(change).some(k=>!['put','remove'].includes(k)))return null;
 const ids=change.put.map(s=>s?.id);
 if(ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)throw Object.assign(Error('Invalid scheme IDs'),{status:400});
 const {rows:[data]}=await db.query(`SELECT jsonb_build_object('version',value->'version',
   'classes',value->'classes','sessions',value->'sessions','subjects',value->'subjects') AS directory,
   (SELECT jsonb_agg(jsonb_build_object('position',n-1,'identity',s-'weeks'))
    FROM jsonb_array_elements(value->'schemes') WITH ORDINALITY AS entry(s,n)
    WHERE s->>'id'=ANY($1::text[])) AS matches
   FROM studio_documents WHERE key='curriculum'`,[ids]);
 const matches=new Map((data?.matches??[]).map(m=>[m.identity.id,m]));
 if(matches.size!==ids.length)return null;
 for(const scheme of change.put){
  const old=matches.get(scheme.id)?.identity;
  if(!old||scheme.weekCount!==undefined||scheme.topicCount!==undefined||
     !['classId','subjectId','sessionId','term'].every(k=>scheme[k]===old[k]))
   throw Object.assign(Error('Invalid scheme identity'),{status:400});
 }
 if(validateAcademicLibrary({...data.directory,schemes:change.put}).length)
  throw Object.assign(Error('Invalid scheme'),{status:400});
 const approved=approveLibrary({schemes:change.put}).schemes;
 const params=[revision,DOCUMENT_BYTES];
 let expression='value';
 for(const scheme of approved){
  params.push(String(matches.get(scheme.id).position),JSON.stringify(scheme));
  expression=`jsonb_set(${expression},ARRAY['schemes',$${params.length-1}::text],$${params.length}::jsonb,false)`;
 }
 const result=await db.query(`WITH candidate AS MATERIALIZED (
   SELECT ${expression} AS value FROM studio_documents WHERE key='curriculum' AND revision=$1
  ) UPDATE studio_documents d SET value=c.value,revision=d.revision+1,updated_at=now()
    FROM candidate c WHERE d.key='curriculum' AND d.revision=$1 AND octet_length(c.value::text)<=$2
    RETURNING d.revision`,params);
 if(!result.rowCount)throw Object.assign(Error('Curriculum exceeds the save limit'),{status:413});
 return result.rows[0];
}

export function installCurriculumSave(app,pool){
 app.patch('/api/documents/curriculum',async(req,res)=>{
  if(req.studioUser.role!=='admin')return res.sendStatus(403);
  const {revision,changes}=req.body??{};
  if(!Number.isSafeInteger(revision)||revision<1||!changes)return res.sendStatus(400);
  const digest=createHash('sha256').update(JSON.stringify([req.studioUser.username,revision,changes])).digest('hex');
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   await db.query("SET LOCAL statement_timeout = '30s'");
   const reject=async status=>{await db.query('ROLLBACK');res.sendStatus(status)};
   const {rows:[row]}=await db.query("SELECT revision FROM studio_documents WHERE key='curriculum' FOR UPDATE");
   if(row?.revision!==revision){
    // One private receipt, committed atomically. An identical retry after a
    // lost response may acknowledge this revision, never a more recent edit.
    if(row?.revision===revision+1){
     const receipt=await db.query("SELECT 1 FROM studio_documents WHERE key='curriculum-last-save-v1' AND revision=$1 AND value->>'digest'=$2",[row.revision,digest]);
     if(receipt.rowCount){
      await db.query('COMMIT');
      return res.json({revision:row.revision});
     }
    }
    return await reject(409);
   }
   let fast;
   try{fast=await updateExistingSchemes(db,changes,revision)}
   catch(error){if(error.status===400||error.status===413)return await reject(error.status);throw error}
   if(fast){
    await db.query(`INSERT INTO studio_documents(key,value,revision) VALUES ('curriculum-last-save-v1',$1,$2)
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, revision=EXCLUDED.revision,updated_at=now()`,
     [JSON.stringify({digest}),revision+1]);
    await db.query('COMMIT');
    return res.json(fast);
   }
   const {rows:[full]}=await db.query("SELECT value FROM studio_documents WHERE key='curriculum'");
   let next;
   try{next=applyCurriculumChanges(full.value,changes)}
   catch{return await reject(400)}
   if(validateAcademicLibrary(next).length)return await reject(400);
   // Keep the existing approval convention for edited records only. An
   // unrelated draft must not be published as a side effect of this save.
   if(changes.schemes?.put.length){
    const edited=approveLibrary({schemes:changes.schemes.put}).schemes;
    const approved=new Map(edited.map(s=>[s.id,s]));
    next.schemes=next.schemes.map(s=>approved.get(s.id)??s);
   }
   const value=JSON.stringify(next);
   if(Buffer.byteLength(value)>DOCUMENT_BYTES)return await reject(413);
   const updated=await db.query("UPDATE studio_documents SET value=$1,revision=revision+1,updated_at=now() WHERE key='curriculum' AND revision=$2 RETURNING revision",[value,revision]);
   if(!updated.rowCount)return await reject(409);
   await db.query(`INSERT INTO studio_documents(key,value,revision) VALUES ('curriculum-last-save-v1',$1,$2)
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, revision=EXCLUDED.revision,updated_at=now()`,
    [JSON.stringify({digest}),revision+1]);
   await db.query('COMMIT');
   res.json(updated.rows[0]);
  }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error}
  finally{db.release()}
 });
}
