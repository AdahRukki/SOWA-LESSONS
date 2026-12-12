// Read-only test on a disposable loopback server. Never use a production cookie.
import {performance} from 'node:perf_hooks';
const origin=new URL(process.env.STUDIO_TEST_ORIGIN??'http://127.0.0.1:3103');
if(origin.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(origin.hostname)||origin.pathname!=='/'||origin.search||origin.hash||origin.username||origin.password)throw Error('Use a disposable loopback test server.');
const cookie=process.env.STUDIO_TEST_COOKIE,project=process.env.STUDIO_TEST_PROJECT,week=process.env.STUDIO_TEST_WEEK;
if(!cookie||!project||!week)throw Error('Set disposable test cookie, project and week.');
const groups={dashboard:['/api/catalogue/curriculum','/api/catalogue/workspace'],lesson:['/api/lessons/'+encodeURIComponent(project)+'/weeks/'+encodeURIComponent(week)]};
async function measure(paths){
 const start=performance.now();
 await Promise.all(paths.map(async path=>{
  const response=await fetch(new URL(path,origin),{headers:{cookie},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('HTTP '+response.status);
  const result=await response.json();
  if(!Number.isInteger(result.revision)||result.value==null)throw Error('Invalid response');
 }));
 return performance.now()-start;
}
const summary={};let failed=false;
for(const [name,paths] of Object.entries(groups)){
 const times=[];let errors=0;
 for(let i=0;i<3;i++){
  const settled=await Promise.allSettled(Array.from({length:20},()=>measure(paths)));
  for(const r of settled)if(r.status==='fulfilled')times.push(r.value);else errors++;
 }
 times.sort((a,b)=>a-b);
 const p95=times.length?times[Math.ceil(times.length*.95)-1]:null,max=name==='dashboard'?3000:2000;
 const pass=errors===0&&p95!==null&&p95<=max;failed||=!pass;
 summary[name]={parallelClients:20,rounds:3,successful:times.length,errors,p95Ms:p95===null?null:Math.round(p95),targetMs:max,pass};
}
console.log(JSON.stringify(summary,null,2));if(failed)process.exitCode=1;
