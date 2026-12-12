import {timedQuery} from './requestTiming.mjs';
import {randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
const digest=v=>createHash('sha256').update(v).digest('hex');
const hash=(password,salt)=>scryptSync(password,salt,64).toString('hex');
export async function initAuth(pool){
 await pool.query("CREATE TABLE IF NOT EXISTS studio_users (username text PRIMARY KEY, password_hash text NOT NULL, salt text NOT NULL, active boolean NOT NULL DEFAULT true)");
 await pool.query("ALTER TABLE studio_users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'teacher' CHECK (role IN ('admin','editor','teacher'))");
 await pool.query("ALTER TABLE studio_users ALTER COLUMN role SET DEFAULT 'teacher'");
 await pool.query("CREATE TABLE IF NOT EXISTS studio_sessions (token_hash text PRIMARY KEY, username text NOT NULL REFERENCES studio_users(username), expires_at timestamptz NOT NULL)");
}
export async function createAdmin(pool,username,password,role='admin'){
 if(!['admin','editor','teacher'].includes(role))throw Error('Invalid role');
 if(!/^[a-zA-Z0-9_-]{3,64}$/.test(username)||password.length<8||password.length>256)throw Error('Invalid username or password length');
 const salt=randomBytes(32).toString('hex');
 await pool.query('INSERT INTO studio_users(username,password_hash,salt,role) VALUES($1,$2,$3,$4)',[username,hash(password,salt),salt,role]);
}
export function installAuth(app,pool,origin){
 const token=req=>req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-sowa_session='))?.slice('__Host-sowa_session='.length);
 const attempts=new Map();
 app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');next()});
 app.post('/api/login',async(req,res)=>{
  if(req.get('origin')!==origin)return res.sendStatus(403);
  const now=Date.now(),key=req.ip;
  for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);
  // Staff on one school Wi-Fi share an address. Count failed sign-ins only.
  if(attempts.get(key)?.count>=10)return res.sendStatus(429);
  const rejectAttempt=status=>{
   const a=attempts.get(key)||{count:0,until:Date.now()+60000};
   a.count++;attempts.set(key,a);
   return res.sendStatus(status);
  };
  const {username,password}=req.body??{};
  if(typeof username!=='string'||typeof password!=='string'||username.length>64||password.length>256)return rejectAttempt(400);
  const {rows}=await pool.query('SELECT * FROM studio_users WHERE username=$1 AND active',[username]);
  // Include failures that finished while this request waited for PostgreSQL.
  if(attempts.get(key)?.count>=10)return res.sendStatus(429);
  const user=rows[0],candidate=hash(password,user?.salt||'dummy-salt');
  if(!user||!timingSafeEqual(Buffer.from(candidate),Buffer.from(user.password_hash)))return rejectAttempt(401);
  const secret=randomBytes(32).toString('hex');
  await pool.query("INSERT INTO studio_sessions VALUES($1,$2,now()+interval '7 days')",[digest(secret),username]);
  res.cookie('__Host-sowa_session',secret,{secure:true,httpOnly:true,sameSite:'strict',path:'/',maxAge:604800000});
  res.json({username});
 });
 app.use('/api',async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  const secret=token(req);
  if(!secret)return res.sendStatus(401);
  const {rows}=await timedQuery(pool,req,res,'session','SELECT u.username,u.role FROM studio_sessions s JOIN studio_users u USING(username) WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active',[digest(secret)]);
  if(!rows.length)return res.sendStatus(401);
  if(!['GET','HEAD'].includes(req.method)&&req.get('origin')!==origin)return res.sendStatus(403);
  // Another tab may have signed into a different account while a draft was open.
  const expected=req.get('X-Studio-Account');
  if(expected && expected!==rows[0].role+'/'+rows[0].username)return res.sendStatus(403);
  req.studioUser=rows[0];next();
 });
 app.get('/api/me',(req,res)=>res.json(req.studioUser));
 app.use('/api/users',(req,res,next)=>req.studioUser.role==='admin'?next():res.sendStatus(403));
 app.get('/api/users',async(req,res)=>{
  const {rows}=await pool.query('SELECT username,active,role FROM studio_users ORDER BY username');
  res.json(rows);
 });
 app.post('/api/users',async(req,res)=>{
  const {username,password,role='teacher'}=req.body??{};
  if(!['admin','editor','teacher'].includes(role)||typeof username!=='string'||typeof password!=='string'||! /^[a-zA-Z0-9_-]{3,64}$/.test(username)||password.length<8||password.length>256)return res.sendStatus(400);
  try{await createAdmin(pool,username,password,role);res.status(201).json({username,role})}catch(e){if(e.code==='23505')return res.sendStatus(409);throw e}
 });
 app.patch('/api/users/:username',async(req,res)=>{
  const {active}=req.body??{};
  if(typeof active!=='boolean'||req.params.username===req.studioUser.username)return res.sendStatus(400);
  const result=await pool.query('UPDATE studio_users SET active=$2 WHERE username=$1 RETURNING username',[req.params.username,active]);
  if(!result.rowCount)return res.sendStatus(404);
  if(!active)await pool.query('DELETE FROM studio_sessions WHERE username=$1',[req.params.username]);
  res.sendStatus(204);
 });
 const validPassword=p=>typeof p==='string'&&p.length>=8&&p.length<=256;
 async function replacePassword(username,password,expected=null){
  const salt=randomBytes(32).toString('hex');
  const result=await pool.query('WITH changed AS (UPDATE studio_users SET password_hash=$2,salt=$3 WHERE username=$1 AND ($4::text IS NULL OR password_hash=$4) RETURNING username), revoked AS (DELETE FROM studio_sessions WHERE username IN (SELECT username FROM changed)) SELECT username FROM changed',[username,hash(password,salt),salt,expected]);
  return result.rowCount;
 }
 app.post('/api/password',async(req,res)=>{
  const {currentPassword,newPassword}=req.body??{};
  if(typeof currentPassword!=='string'||currentPassword.length>256||!validPassword(newPassword))return res.sendStatus(400);
  const {rows}=await pool.query('SELECT password_hash,salt FROM studio_users WHERE username=$1 AND active',[req.studioUser.username]);
  const u=rows[0];
  if(!u||!timingSafeEqual(Buffer.from(hash(currentPassword,u.salt)),Buffer.from(u.password_hash)))return res.sendStatus(403);
  if(!await replacePassword(req.studioUser.username,newPassword,u.password_hash))return res.sendStatus(409);
  res.clearCookie('__Host-sowa_session',{secure:true,httpOnly:true,sameSite:'strict',path:'/'});
  res.sendStatus(204);
 });
 app.post('/api/users/:username/password',async(req,res)=>{
  if(req.params.username===req.studioUser.username||!validPassword(req.body?.newPassword))return res.sendStatus(400);
  if(!await replacePassword(req.params.username,req.body.newPassword))return res.sendStatus(404);
  res.sendStatus(204);
 });
 app.post('/api/logout',async(req,res)=>{
  await pool.query('DELETE FROM studio_sessions WHERE token_hash=$1',[digest(token(req))]);
  res.clearCookie('__Host-sowa_session',{secure:true,httpOnly:true,sameSite:'strict',path:'/'});
  res.sendStatus(204);
 });
}
