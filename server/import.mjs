import pg from 'pg';
import {readFile} from 'node:fs/promises';
const [key,path]=process.argv.slice(2);
if(!process.env.DATABASE_URL||!['curriculum','workspace'].includes(key)||!path)throw Error('Usage: DATABASE_URL=... node server/import.mjs curriculum|workspace backup.json');
const value=JSON.parse(await readFile(path,'utf8'));
if(key==='curriculum'){
 if(value.version!==1||!Array.isArray(value.classes)||!Array.isArray(value.subjects)||!Array.isArray(value.schemes)||!value.schemes.length)throw Error('Invalid curriculum backup');
}else if(!Array.isArray(value.projects)||typeof value.selected!=='string')throw Error('Invalid workspace backup');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
try{
 const result=await pool.query('INSERT INTO studio_documents(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING revision',[key,JSON.stringify(value)]);
 if(!result.rowCount)throw Error('Import refused: central record already exists. No data overwritten.');
 console.log('Imported '+key+' at revision '+result.rows[0].revision);
}finally{await pool.end()}
