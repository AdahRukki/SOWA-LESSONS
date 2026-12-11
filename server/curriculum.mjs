import {readFile} from 'node:fs/promises';

export async function installInitialCurriculum(pool,load=()=>readFile(new URL('../dist/curriculum/initial-library.json',import.meta.url),'utf8')){
 const existing=await pool.query("SELECT 1 FROM studio_documents WHERE key='curriculum'");
 if(existing.rowCount)return false;
 const raw=await load();
 const value=JSON.parse(raw);
 if(value.version!==1||!Array.isArray(value.classes)||!Array.isArray(value.sessions)||!Array.isArray(value.subjects)||!Array.isArray(value.schemes)||value.schemes.length!==427)throw Error('Invalid bundled curriculum; rebuild the application');
 // The build validates both source tranches and the merged curriculum.
 // The unique key prevents concurrent installations or imports from overwriting data.
 const result=await pool.query("INSERT INTO studio_documents(key,value) VALUES('curriculum',$1) ON CONFLICT DO NOTHING RETURNING revision",[raw]);
 return Boolean(result.rowCount);
}
