import pg from 'pg';
import {initAuth,createAdmin} from './auth.mjs';
import {readFileSync} from 'node:fs';
if(!process.env.DATABASE_URL)throw Error('Set DATABASE_URL');
const username=process.argv[2]||'admin';
const password=readFileSync(0,'utf8').replace(/\r?\n$/,'');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
try{await initAuth(pool);await createAdmin(pool,username,password);console.log('Administrator created: '+username)}finally{await pool.end()}
