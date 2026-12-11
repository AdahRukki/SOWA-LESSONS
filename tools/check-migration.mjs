import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
const [curriculum,workspace]=process.argv.slice(2);
if(!process.env.DATABASE_URL||!curriculum||!workspace)throw Error('Usage: node tools/check-migration.mjs curriculum.json workspace.json');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
try{
 for(const [key,path] of [['curriculum',curriculum],['workspace',workspace]]){
  const expected=JSON.parse(await readFile(path,'utf8'));
  const {rows}=await pool.query('SELECT value,revision FROM studio_documents WHERE key=$1',[key]);
  if(!rows.length||!isDeepStrictEqual(rows[0].value,expected))throw Error(key+' differs from approved backup');
  console.log(key+' verified at revision '+rows[0].revision);
  for(const field of ['classes','subjects','schemes','projects'])if(Array.isArray(expected[field]))console.log(field+': '+expected[field].length);
 }
}finally{await pool.end()}
