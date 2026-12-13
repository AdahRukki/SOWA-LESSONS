import {createHash} from 'node:crypto';
import {applyCurriculumChanges} from '../shared/curriculumChanges.mjs';
import {validateAcademicLibrary} from '../shared/validateAcademicLibrary.mjs';
import {approveLibrary} from './curriculum.mjs';
import {DOCUMENT_BYTES} from './importLimits.mjs';

export function installCurriculumSave(app,pool){
 app.patch('/api/documents/curriculum',async(req,res)=>{
  if(req.studioUser.role!=='admin')return res.sendStatus(403);
  const {revision,changes}=req.body??{};
  if(!Number.isSafeInteger(revision)||revision<1||!changes)return res.sendStatus(400);
  const digest=createHash('sha256').update(JSON.stringify([req.studioUser.username,revision,changes])).digest('hex');
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   const reject=async status=>{await db.query('ROLLBACK');res.sendStatus(status)};
   const {rows:[row]}=await db.query("SELECT revision,value FROM studio_documents WHERE key='curriculum' FOR UPDATE");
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
   let next;
   try{next=applyCurriculumChanges(row.value,changes)}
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
