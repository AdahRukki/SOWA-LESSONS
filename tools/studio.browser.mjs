import {projectIndex,lessonDetail,exportProject} from '../server/catalogue.mjs';
// Run after the production build, with Playwright and Chromium installed.
// All resources, even the HTML and images, come from local fixtures.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const origin='http://127.0.0.1:42719';
const library=JSON.parse(await readFile('dist/curriculum/initial-library.json','utf8'));
const biology=library.subjects.find(s=>s.classId==='ss-1'&&s.name.toLowerCase()==='biology');
const term='Second Term';
const sessionId=library.sessions.find(s=>s.active).id;
const project={id:'p',name:'SS 1 Biology',className:'SS 1',subject:'Biology',term,sessionId,
  subjectId:biology.id,classId:biology.classId,weeks:[{id:'w',title:'Cells',content:'<p>Cell walls</p>'}]};
const workspace={projects:[project],selected:'p',updatedAt:'2026-12-12'};
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const editor=p=>p.locator('.live-sheet .ProseMirror');
async function replaceText(page,text){
  await editor(page).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(text);
}
async function staffOpen(page,projectId='p',weekId='w'){
  await page.locator('.staff-pickers select').first().selectOption(projectId);
  await page.locator('.staff-pickers select').last().selectOption(weekId);
}
const waitForText=async(p,text)=>p.getByText(text,{exact:false}).first().waitFor({state:'visible'});
const envelope=(value,revision=1)=>({value,revision});
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--disable-gpu']});});
after(async()=>{await browser?.close()});

async function setup(t,role,failures={},init){
  const context=await browser.newContext({acceptDownloads:true});
  const page=await context.newPage();
  const requests=[],writes=[],errors=[],metrics=[],urls=[];
  const responder={username:role+'1',role,failures,documents:{curriculum:library,workspace},hold:{},saveStatus:200};
  page.setDefaultTimeout(6500);
  if(init)await page.addInitScript(init);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',async msg=>{if(msg.text().startsWith('studio.request ')){
    try{metrics.push(await msg.args()[1].jsonValue())}catch{/* page closed */}
  }});
  t.after(async()=>{
    if(t.passed===false)console.log((await page.locator('body').innerText().catch(()=>'' )).slice(0,700));
    await context.close();
    assert.deepEqual(errors,[]);
  });
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    if(url.origin!==origin)return route.abort();
    urls.push(path);
    if(!path.startsWith('/api/')){
      if(path==='/studio')return route.fulfill({path:'dist/index.html',contentType:'text/html'});
      if(!path.startsWith('/assets/'))return route.abort();
      return route.fulfill({path:'dist'+path});
    }
    const id=request.headers()['x-request-id'];
    const key=path.split('/').pop();
    const result=(status,json)=>route.fulfill({status,json,headers:{'X-Request-Id':id}});
    if(request.method()!=='GET'){
      writes.push({path,body:request.postDataJSON(),headers:request.headers()});
      if(responder.hold.save)await responder.hold.save;
      const body=writes.at(-1).body;
      return result(responder.saveStatus,{ok:true,revision:path==='/api/documents/curriculum'?body.revision+1:writes.length+1});
    }
    if(path.startsWith('/api/catalogue/')||key==='me')requests.push(key);
    if(responder.hold[key])await responder.hold[key];
    const failure=responder.failures[key];
    if(failure)return result(failure,{error:'private HTTP message'});
    if(key==='me')return result(200,{username:responder.username,role:responder.role});
    const {curriculum,workspace}=responder.documents;
    if(path==='/api/catalogue/curriculum'&&curriculum)return result(200,envelope({...curriculum,
      schemes:curriculum.schemes.map(({id,sessionId,classId,subjectId,term,status,weeks})=>({
        id,sessionId,classId,subjectId,term,status,weekCount:weeks.length,topicCount:weeks.reduce((n,w)=>n+w.topics.length,0)
      }))}));
    if(path==='/api/catalogue/workspace'&&workspace)return result(200,envelope({...workspace,
      projects:workspace.projects.map(({weeks,schemeSnapshot,...p})=>({...p,weekCount:weeks?.length}))}));
    if(path.startsWith('/api/schemes/'))return result(200,envelope(curriculum.schemes.find(s=>s.id===decodeURIComponent(key))));
    if(path.startsWith('/api/lessons/')){
      const [,,,pid,action,wid,history]=path.split('/').map(decodeURIComponent);
      const p=workspace.projects.find(p=>p.id===pid);
      if(!p)return result(404,{});
      if(!action)return result(200,envelope(projectIndex(p)));
      if(action==='full')return result(200,envelope(p));
      if(action==='export')return result(200,envelope(exportProject(p)));
      const w=p.weeks.find(w=>w.id===wid);
      if(!w)return result(404,{});
      return result(200,envelope(history?{id:w.id,revisions:w.revisions??[]}:lessonDetail(w)));
    }
    return result(200,envelope(responder.documents[key],responder.documents[key]===null?0:1));
  });
  const start=()=>page.goto(origin+'/studio');
  return {page,start,responder,requests,writes,metrics,urls};
}

for(const role of ['admin','editor','teacher']){
  test(role+' can use schemes during a slow and failed lesson load and retry it once', async t=>{
    const {page,start,responder,requests,writes}=await setup(t,role,{workspace:503});
    let release;
    responder.hold.workspace=new Promise(resolve=>{release=resolve});
    await start();
    try{
      if(role==='admin'){
        await page.locator('.academic-class-card').filter({hasText:/^SS 1/}).first().click();
        const card=page.locator('.subject-managed-card').filter({hasText:'Biology'});
        assert.ok(await button(card,'Open lesson editor').isDisabled());
        await button(card,'View schemes').click();
        await waitForText(page,'Lesson notes: Unavailable');
      }else{
        await page.getByText('Schemes of work',{exact:true}).click();
        await page.locator('details select').selectOption({index:1});
      }
      await waitForText(page,'Loading lesson notes');
      assert.doesNotMatch(await page.locator('body').innerText(),/No lesson weeks|No lesson projects|0 saved weeks/);
    }finally{release()}
    await button(page,'Retry lesson notes').waitFor();
    delete responder.failures.workspace;
    await button(page,'Retry lesson notes').click();
    if(role==='admin')await waitForText(page,'Lesson notes: 1 saved');
    else {
      await staffOpen(page);
      await editor(page).waitFor();
      assert.equal(await page.locator('details select').inputValue(),library.schemes[0].id);
      assert.equal(await editor(page).getAttribute('contenteditable'),String(role==='editor'));
    }
    assert.equal(requests.filter(k=>k==='curriculum').length,1);
    assert.equal(requests.filter(k=>k==='workspace').length,2);
    assert.equal(writes.length,0);
  });
}

test('both failed reads recover with one action, no reload or initial writes',async t=>{
  const {page,start,responder,requests,writes,metrics}=await setup(t,'admin',{workspace:500,curriculum:502});
  await start();
  await button(page,'Retry both').waitFor();
  assert.equal(await page.getByRole('button',{name:/Retry/}).count(),1);
  assert.equal(await button(page,'Create first project').count(),0);
  responder.failures={};
  await button(page,'Retry both').click();
  await waitForText(page,'Continue where you left off');
  await waitForText(page,'Available subjects');
  assert.deepEqual(requests.sort(),['curriculum','curriculum','me','workspace','workspace']);
  assert.equal(writes.length,0);
  assert.ok(metrics.some(m=>m.resource==='curriculum'&&m.status===502&&m.requestId.length===36));
  assert.doesNotMatch(JSON.stringify(metrics),/Cell walls|admin1|private HTTP/);
});

test('editor keeps the dirty lesson through curriculum retry, expiry and same-account recovery',async t=>{
  const {page,start,responder,requests,writes}=await setup(t,'editor',{curriculum:503});
  await start();
  await staffOpen(page);
  await replaceText(page,'Keep this text');
  await waitForText(page,'Saved on this device');
  delete responder.failures.curriculum;
  await button(page,'Retry curriculum').click();
  await waitForText(page,'Schemes of work');
  assert.equal(await editor(page).innerText(),'Keep this text');
  assert.equal(requests.filter(k=>k==='workspace').length,1);
  assert.equal(writes.length,0);
  responder.saveStatus=401;
  await button(page,'Save lesson').click();
  await waitForText(page,'Your session expired');
  responder.username='different-editor';
  await button(page,'Save lesson').click();
  await waitForText(page,'same account and role');
  assert.equal(writes.length,1);
  responder.username='editor1';responder.saveStatus=200;
  await button(page,'Save lesson').click();
  await waitForText(page,'Lesson saved.');
  assert.equal(writes.length,2);
  assert.equal(writes[1].body.content,'<p>Keep this text</p>');
  assert.equal(writes[1].headers['x-studio-account'],'editor/editor1');
});

test('admin can edit while curriculum is down and retry without replacing the edit',async t=>{
  const {page,start,responder,requests,writes}=await setup(t,'admin',{curriculum:500});
  await start();
  await button(page,'Open lesson editor').click();
  await replaceText(page,'A lesson only edit');
  responder.failures={};responder.saveStatus=503;
  await button(page,'Retry curriculum').click();
  await waitForText(page,'Lesson save paused');
  assert.equal(await editor(page).innerText(),'A lesson only edit');
  const download=page.waitForEvent('download');
  await button(page,'Download recovery draft').click();
  const drafts=JSON.parse(await readFile(await (await download).path(),'utf8'));
  assert.equal(drafts[0].changes[0].after.content,'<p>A lesson only edit</p>');
  responder.saveStatus=200;
  await button(page,'Retry save').click();
  await page.locator('.doc-save').getByText('Saved',{exact:true}).waitFor();
  assert.equal(requests.filter(k=>k==='workspace').length,1);
  assert.equal(writes.length,2);
  assert.equal(writes[1].body.changes.length,1);
  assert.deepEqual(writes[1].body,writes[0].body);
});

test('teacher reads lessons while a malformed curriculum stays isolated',async t=>{
  const {page,start,responder,writes}=await setup(t,'teacher');
  responder.documents.curriculum={...library,schemes:[library.schemes[0],library.schemes[0]]};
  await start();
  await staffOpen(page);
  await editor(page).waitFor();
  await button(page,'Retry curriculum').waitFor();
  assert.equal(await page.getByText('Records to check',{exact:false}).count(),0);
  assert.equal(await button(page,'Save lesson').count(),0);
  assert.equal(await editor(page).getAttribute('contenteditable'),'false');
  assert.equal(writes.length,0);
});

test('invalid records offer repair details without enabling empty-workspace writes',async t=>{
  const {page,start,responder,writes}=await setup(t,'admin');
  responder.documents.workspace={...workspace,projects:[{...project,weeks:undefined}]};
  responder.documents.curriculum={...library,schemes:[library.schemes[0],library.schemes[0]]};
  await start();
  await button(page,'Retry both').waitFor();
  assert.equal(await page.getByText('Records to check',{exact:false}).count(),2);
  assert.equal(await button(page,'Open lesson editor').count(),0);
  await wait(1000);
  assert.equal(writes.length,0);
});

test('storage failure offers a download and leaves server saves usable',async t=>{
  const {page,start,writes}=await setup(t,'editor',{},()=>{
    Object.defineProperty(window,'indexedDB',{get(){throw Error('blocked for test')}});
  });
  await start();
  await staffOpen(page);
  await replaceText(page,'Download this edit');
  await button(page,'Download current draft').waitFor();
  await button(page,'Save lesson').click();
  await waitForText(page,'Lesson saved.');
  assert.equal(writes.length,1);
});

test('a draft survives refresh and is unavailable to a different signed-in account',async t=>{
  const {page,start,responder,writes}=await setup(t,'editor');
  await start();
  await staffOpen(page);
  await replaceText(page,'Remember this edit');
  await waitForText(page,'Saved on this device');
  responder.username='other-user';
  await page.reload();
  await staffOpen(page);
  await editor(page).waitFor();
  assert.equal(await page.getByText('Recovery drafts on this device',{exact:false}).count(),0);
  responder.username='editor1';
  await page.reload();
  await staffOpen(page);
  await page.getByText('Recovery drafts on this device',{exact:false}).click();
  await button(page,'Open draft').click();
  assert.equal(await editor(page).innerText(),'Remember this edit');
  assert.equal(writes.length,0);
});

test('a slow curriculum does not block starting an admin edit, and a late save cannot clear newer work',async t=>{
  const {page,start,responder,writes}=await setup(t,'admin');
  let releaseLibrary,releaseSave;
  responder.hold.curriculum=new Promise(resolve=>{releaseLibrary=resolve});
  responder.hold.save=new Promise(resolve=>{releaseSave=resolve});
  try{
    await start();
    await button(page,'Open lesson editor').click();
    const firstRequest=page.waitForRequest(r=>r.method()==='PATCH'&&r.url().endsWith('/changes'));
    await replaceText(page,'Initial version');
    await waitForText(page,'Loading curriculum');
    releaseLibrary();
    await page.getByText('Loading curriculum',{exact:false}).waitFor({state:'hidden'});
    await firstRequest;
    await replaceText(page,'Latest version');
    const firstSaved=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.status()===200);
    releaseSave();
    await firstSaved;
    responder.saveStatus=503;
    await waitForText(page,'Lesson save paused');
    assert.equal(writes.length,2);
    assert.equal(writes[1].body.changes[0].before.content,'<p>Initial version</p>');
    assert.equal(writes[1].body.changes[0].after.content,'<p>Latest version</p>');
    const download=page.waitForEvent('download');
    await button(page,'Download recovery draft').click();
    const drafts=JSON.parse(await readFile(await (await download).path(),'utf8'));
    assert.equal(drafts[0].changes[0].after.content,'<p>Latest version</p>');
    responder.documents.workspace={...workspace,projects:[{...project,weeks:[writes[0].body.changes[0].after]}]};
    responder.saveStatus=200;
    await page.reload();
    await page.getByText('Recovery drafts on this device',{exact:false}).click();
    await button(page,'Restore and save').waitFor();
    assert.equal(writes.length,2);
    page.once('dialog',dialog=>dialog.accept());
    const restored=page.waitForResponse(r=>r.request().method()==='PATCH');
    await button(page,'Restore and save').click();
    await restored;
    assert.deepEqual(writes[2].body,writes[1].body);
  }finally{releaseLibrary();releaseSave()}
});

test('retrying lessons leaves failed curriculum changes, navigation and manual save intact',async t=>{
  const {page,start,responder,writes,requests}=await setup(t,'admin',{workspace:502});
  responder.saveStatus=503;
  await start();
  await page.locator('.academic-class-card').filter({hasText:/^SS 1/}).first().click();
  await button(page,'Manage subjects').click();
  await page.getByLabel('Add a subject',{exact:true}).fill('Science club');
  await button(page,'Add subject').click();
  await button(page,'Retry curriculum save').waitFor();
  const newSubject=page.getByText('Science club',{exact:true});
  assert.ok(await newSubject.isVisible());
  responder.failures={};
  await button(page,'Retry lesson notes').click();
  await waitForText(page,'Save error');
  await button(page,'Download class lesson notes').waitFor();
  assert.equal(writes.length,1);
  assert.ok(await newSubject.isVisible());
  responder.saveStatus=200;
  await button(page,'Retry curriculum save').click();
  await waitForText(page,'Saved to server');
  assert.equal(writes.length,2);
  assert.equal(writes[0].path,'/api/documents/curriculum');
  assert.deepEqual(writes[0].body,writes[1].body);
  assert.deepEqual(Object.keys(writes[1].body.changes),['subjects']);
  assert.equal(writes[1].body.changes.subjects.put[0].name,'Science club');
  assert.equal(requests.filter(k=>k==='curriculum').length,1);
});

test('mobile retry and recovery controls remain reachable when both requests fail',async t=>{
  const {page,start}=await setup(t,'admin',{curriculum:503,workspace:502});
  await page.setViewportSize({width:390,height:844});
  await start();
  await button(page,'Retry both').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  for(const name of ['Retry both','Download recovery draft']){
    const box=await button(page,name).boundingBox();
    assert.ok(box.x>=0&&box.x+box.width<=390&&box.y+box.height<=844);
  }
});

test('a failed session check never starts a document read until authentication succeeds',async t=>{
  const {page,start,requests,responder}=await setup(t,'teacher',{me:503});
  await start();
  await button(page,'Retry connection').waitFor();
  assert.deepEqual(requests,['me']);
  responder.failures={};
  await button(page,'Retry connection').click();
  await page.locator('.staff-pickers').waitFor();
  await waitForText(page,'Schemes of work');
  assert.deepEqual(requests.sort(),['curriculum','me','me','workspace']);
});

const cellProject={...project,weeks:[
  {...project.weeks[0],revisions:[{at:'2026-12-01T08:00:00Z',content:'<p>Historical version</p>'}]},
  {id:'w2',title:'Diffusion',content:'<p>Second week only</p>'},
  {id:'w3',title:'Osmosis',content:'<p>Third week only</p>'}
]};
const otherProject={...project,id:'other',name:'SS 1 Biology First Term',term:'First Term',
  weeks:[{id:'o',title:'Anatomy',content:'<p>Other term</p>'}]};
const multiple={...workspace,projects:[cellProject,otherProject]};
const lessonUrls=urls=>urls.filter(u=>u.startsWith('/api/lessons/'));
async function biologyCard(page){
 await page.locator('.academic-class-card').filter({hasText:/^SS 1/}).first().click();
 await page.locator('.editor-term-select select').selectOption(term);
 return page.locator('.subject-managed-card').filter({hasText:'Biology'});
}

for(const role of ['admin','teacher','editor']){
 test(role+' dashboard loads only directories and defers editor and export code',async t=>{
  const {page,start,urls,responder,writes}=await setup(t,role);
  responder.documents.workspace=multiple;
  await start();
  await page.locator(role==='admin'?'.resume-lesson':'.staff-pickers').waitFor();
  await waitForText(page,role==='admin'?'Classes & Subjects':'Schemes of work');
  assert.deepEqual(urls.filter(x=>x.startsWith('/api/')).sort(),['/api/catalogue/curriculum','/api/catalogue/workspace','/api/me']);
  assert.doesNotMatch(urls.join(' '),/LessonRuntime-|LessonBody-|PagedEditor-|EditorFormatting-|EditorToolbar-|pdfExport-|docxExport-|SubjectOverview-/);
  assert.equal(writes.length,0);
  if(role==='admin')return;
  const selectors=page.locator('.staff-pickers select');
  await selectors.first().selectOption('p');
  await selectors.last().locator('option[value="w2"]').waitFor({state:'attached'});
  assert.deepEqual(lessonUrls(urls),['/api/lessons/p']);
  await selectors.last().selectOption('w2');
  await editor(page).waitFor();
  assert.equal(await editor(page).innerText(),'Second week only');
  assert.deepEqual(lessonUrls(urls),['/api/lessons/p','/api/lessons/p/weeks/w2']);
  assert.equal(writes.length,0);
 });
}

test('admin fetches one week at a time and requests history only when opened',async t=>{
 const {page,start,urls,responder,writes}=await setup(t,'admin');
 responder.documents.workspace=multiple;
 await start();
 const card=await biologyCard(page);
 assert.deepEqual(lessonUrls(urls),[]);
 await button(card,'Open lesson editor').click();
 await editor(page).waitFor();
 assert.equal(await editor(page).innerText(),'Cell walls');
 assert.deepEqual(lessonUrls(urls),['/api/lessons/p','/api/lessons/p/weeks/w']);
 await page.getByLabel('Tool group').selectOption('Review');
 await button(page,'Saved revision history').click();
 await page.getByRole('button',{name:/Restore version/}).waitFor();
 assert.equal(lessonUrls(urls).at(-1),'/api/lessons/p/weeks/w/history');
 responder.failures.w2=502;
 await page.locator('[title="Next week"]').click();
 await button(page,'Retry lesson').waitFor();
 assert.equal(await editor(page).count(),0);
 delete responder.failures.w2;
 await button(page,'Retry lesson').click();
 await editor(page).waitFor();
 assert.equal(await editor(page).innerText(),'Second week only');
 assert.deepEqual(lessonUrls(urls).slice(3),['/api/lessons/p/weeks/w2','/api/lessons/p/weeks/w2']);
 assert.equal(writes.length,0);
 await replaceText(page,'Changed the second week');
 await page.locator('.doc-save').getByText('Saved',{exact:true}).waitFor();
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].body.changes.map(c=>[c.kind,c.projectId,c.weekId]),[['week','p','w2']]);
 assert.doesNotMatch(JSON.stringify(writes[0].body),/Third week|Historical version|Other term|deferredWeek/);
});

test('subject view opens the same saved Biology note and does not duplicate it',async t=>{
 const {page,start,responder,urls,writes}=await setup(t,'admin');
 responder.documents.workspace=multiple;
 await start();
 await button(page,'By subject').click();
 await page.getByLabel('School level').selectOption('Senior Secondary');
 await page.locator('.class-export-fields select').last().selectOption(term);
 await page.locator('.academic-class-card').filter({hasText:/^Biology/}).click();
 const card=page.locator('.class-export-panel').filter({has:page.getByRole('heading',{name:'SS 1',exact:true})});
 await waitForText(card,'3 saved weeks');
 await button(card,'Open lesson notes').click();
 await editor(page).waitFor();
 assert.equal(await editor(page).innerText(),'Cell walls');
 assert.deepEqual(lessonUrls(urls),['/api/lessons/p','/api/lessons/p/weeks/w']);
 assert.equal(writes.length,0);
});

test('an empty subject is a read-only preview until explicitly created',async t=>{
 const {page,start,responder,urls,writes}=await setup(t,'admin');
 responder.documents.workspace=null;
 await start();
 const card=await biologyCard(page);
 await button(card,'Open lesson editor').click();
 await button(page,'Create lesson notes').waitFor();
 await wait(1000);
 assert.equal(writes.length,0);
 assert.equal(await editor(page).count(),0);
 assert.equal(urls.filter(u=>u.startsWith('/api/schemes/')).length,1);
 const saved=page.waitForResponse(r=>r.request().method()==='PUT');
 await button(page,'Create lesson notes').click();
 await editor(page).waitFor();
 await saved;
 assert.equal(writes.length,1);
 assert.equal(writes[0].body.revision,0);
 const [created]=writes[0].body.value.projects;
 assert.equal(created.subjectId,biology.id);
 assert.equal(created.term,term);
 assert.ok(created.weeks.length>1&&created.weeks.every(w=>typeof w.content==='string'));
});

test('changing staff selection cancels the older request without replacing the new week',async t=>{
 const {page,start,responder,writes}=await setup(t,'editor');
 responder.documents.workspace=multiple;
 let release;
 responder.hold.w=new Promise(r=>{release=r});
 try{
  await start();
  await staffOpen(page);
  await waitForText(page,'Loading lesson…');
  await page.locator('.staff-pickers select').last().selectOption('w3');
  await editor(page).waitFor();
  release();
  await wait(150);
  assert.equal(await editor(page).innerText(),'Third week only');
  assert.equal(writes.length,0);
 }finally{release()}
});

test('selected week preview and Word download skip all other weeks and preserve the editor',async t=>{
 const {page,start,responder,writes,urls}=await setup(t,'admin');
 responder.documents.workspace=multiple;
 await start();
 await button(await biologyCard(page),'Open lesson editor').click();
 await editor(page).waitFor();
 await page.locator('.desk-menu summary').click();
 await button(page,'Page setup and downloads').click();
 await page.locator('.desk-menu summary').click();
 await page.getByLabel('Export scope').selectOption('selected');
 await page.locator('.export-week-list input').first().uncheck();
 await page.locator('.export-week-list input').last().uncheck();
 await button(page,'Show contents preview').click();
 await waitForText(page.locator('.toc-preview'),'Second week only');
 assert.equal(await page.locator('.export-week-preview').count(),1);
 const download=page.waitForEvent('download');
 await button(page,'Download Word (.docx)').click();
 assert.match((await download).suggestedFilename(),/\.docx$/);
 assert.deepEqual(lessonUrls(urls),['/api/lessons/p','/api/lessons/p/weeks/w','/api/lessons/p/weeks/w2']);
 assert.equal(await editor(page).innerText(),'Cell walls');
 assert.equal(writes.length,0);
});

test('combined Word and PDF exports load only checked projects and recover from failed reads',async t=>{
 const {page,start,responder,writes,urls}=await setup(t,'admin',{export:503});
 const chemistry=library.subjects.find(s=>s.classId==='ss-1'&&s.name.toLowerCase()==='chemistry');
 responder.documents.workspace={...multiple,projects:[...multiple.projects,
  {...project,id:'chem',subjectId:chemistry.id,subject:'Chemistry',name:'SS 1 Chemistry'}]};
 await start();
 await biologyCard(page);
 await button(page,'Download class lesson notes').click();
 await page.locator('.class-export-body .class-export-fields select').last().selectOption(term);
 await button(page,'Clear selection').click();
 await page.locator('.class-export-subjects label').filter({hasText:/^Biology/}).locator('input').check();
 await waitForText(page,'1 selected · 3 saved weeks');
 await button(page,'Download combined Word (.docx)').click();
 await waitForText(page,'Download failed');
 assert.deepEqual(lessonUrls(urls),['/api/lessons/p/export']);
 delete responder.failures.export;
 const word=page.waitForEvent('download');
 await button(page,'Download combined Word (.docx)').click();
 assert.match((await word).suggestedFilename(),/\.docx$/);
 const pdf=page.waitForEvent('download',{timeout:20000});
 await button(page,'Download PDF').click();
 assert.match((await pdf).suggestedFilename(),/\.pdf$/);
 assert.deepEqual(lessonUrls(urls),Array(3).fill('/api/lessons/p/export'));
 assert.equal(writes.length,0);
});

test('an edited linked heading preserves other curriculum schemes and all unseen weeks',async t=>{
 const {page,start,responder,writes,urls}=await setup(t,'admin');
 const scheme=library.schemes.find(s=>s.term===term&&s.subjectId===biology.id);
 const w={...project.weeks[0],content:'<h2>Cells</h2><p>Original paragraph</p>',sourceWeekId:scheme.weeks[0].id};
 responder.documents.workspace={...workspace,projects:[{...project,sourceSchemeId:scheme.id,weeks:[w,cellProject.weeks[1]]}]};
 await start();
 await button(await biologyCard(page),'Open lesson editor').click();
 await editor(page).waitFor();
 await page.getByText('Loading linked scheme…').waitFor({state:'hidden'});
 assert.ok(!urls.includes('/api/documents/curriculum'));
 await editor(page).locator('h2').click();
 await page.keyboard.press('End');
 await page.keyboard.insertText(' edited');
 await page.locator('.doc-save').getByText('Saved',{exact:true}).waitFor();
 const saved=writes.find(r=>r.path==='/api/documents/curriculum');
 assert.ok(saved);
 assert.equal(urls.filter(path=>path==='/api/documents/curriculum').length,1);
 assert.deepEqual(Object.keys(saved.body.changes),['schemes']);
 assert.equal(saved.body.changes.schemes.put.length,1);
 const [changed]=saved.body.changes.schemes.put;
 assert.equal(changed.id,scheme.id);
 assert.equal(changed.weeks[0].topics[0].title,'Cells edited');
 assert.deepEqual(changed.weeks.slice(1),scheme.weeks.slice(1));
 assert.equal(changed.weekCount,undefined);
 assert.ok(JSON.stringify(saved.body).length<JSON.stringify(library).length/50);
 assert.deepEqual(lessonUrls(urls),['/api/lessons/p','/api/lessons/p/weeks/w']);
});

test('return to dashboard refreshes the last week on reopen without saving partial data',async t=>{
 const {page,start,responder,writes,urls}=await setup(t,'admin');
 responder.documents.workspace=multiple;
 await start();
 await button(await biologyCard(page),'Open lesson editor').click();
 await editor(page).waitFor();
 await page.locator('[title="Next week"]').click();
 await editor(page).getByText('Second week only').waitFor();
 await button(page,'Return to classes and subjects').click();
 const card=page.locator('.subject-managed-card').filter({hasText:'Biology'});
 await button(card,'Open lesson editor').waitFor();
 responder.documents.workspace={...multiple,projects:[{...cellProject,weeks:cellProject.weeks.map(
  w=>w.id==='w2'?{...w,content:'<p>Updated on another device</p>'}:w)},otherProject]};
 await button(card,'Open lesson editor').click();
 await editor(page).getByText('Updated on another device').waitFor();
 assert.deepEqual(lessonUrls(urls).slice(-2),['/api/lessons/p','/api/lessons/p/weeks/w2']);
 assert.equal(writes.length,0);
});

test('a failed first week leaves the other week titles available without reloading the directory',async t=>{
 const {page,start,responder,urls,writes}=await setup(t,'admin',{w:503});
 responder.documents.workspace=multiple;
 await start();
 await button(await biologyCard(page),'Open lesson editor').click();
 await button(page,'Retry lesson').waitFor();
 await button(page,'Week 2 · Diffusion').click();
 await editor(page).getByText('Second week only').waitFor();
 assert.deepEqual(lessonUrls(urls),['/api/lessons/p','/api/lessons/p/weeks/w','/api/lessons/p/weeks/w2']);
 assert.equal(writes.length,0);
});

test('empty lesson accepts typing from a blank page click',async t=>{
 const {page,start,responder}=await setup(t,'editor');
 responder.documents.workspace={...workspace,projects:[{...project,weeks:[{...project.weeks[0],content:'<p></p>'}]}]};
 await page.setViewportSize({width:1280,height:1200});
 await start();await staffOpen(page);await editor(page).waitFor();
 const rect=await page.locator('.live-sheet').boundingBox();assert.ok(rect);
 await page.mouse.click(rect.x+rect.width*.5,rect.y+rect.height*.5);
 await page.waitForFunction(()=>document.activeElement?.matches('.live-sheet .ProseMirror[contenteditable="true"]'));
 await page.keyboard.type('Cursor works');
 assert.match(await editor(page).textContent(),/Cursor works/);
 await button(page,'Start typing').click();
 await page.waitForFunction(()=>document.activeElement?.matches('.live-sheet .ProseMirror[contenteditable="true"]'));
 await page.keyboard.type(' again');
 assert.equal(await editor(page).textContent(),'Cursor works again');
});
test('multi-page lesson supports selection, clipboard, cut, undo and continuous editing',async t=>{
 const {page,start,responder}=await setup(t,'editor');
 const content=Array.from({length:120},(_,i)=>'<p>Lesson paragraph '+String(i).padStart(3,'0')+' with enough content to fill several A4 pages.</p>').join('');
 responder.documents.workspace={...workspace,projects:[{...project,weeks:[{...project.weeks[0],content}]}]};
 await page.setViewportSize({width:1440,height:1700});
 await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin});
 await start();await staffOpen(page);await editor(page).waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('.studio-sheet').length>=2);
 await page.getByLabel('Page zoom').selectOption('50');
 const points=await page.evaluate(()=>{
   const sheets=[...document.querySelectorAll('.studio-sheet')],ed=document.querySelector('.live-sheet .ProseMirror'),flow=document.querySelector('.live-sheet .sheet-flow');
   const bounds=flow.getBoundingClientRect(),stride=sheets[0].getBoundingClientRect().width+24*.5,points=[];
   for(const p of ed.querySelectorAll('p')){
    if(!p.firstChild)continue;
    const r=document.createRange();r.setStart(p.firstChild,0);r.setEnd(p.firstChild,1);
    const rect=r.getBoundingClientRect(),col=Math.round((rect.left-bounds.left)/stride);
    if(col<0||col>1||points[col])continue;
    points[col]={x:rect.left-col*stride+.25,y:rect.top+sheets[col].getBoundingClientRect().top-sheets[0].getBoundingClientRect().top+rect.height/2};
   }
   return points;
 });
 assert.ok(points[0]&&points[1]);
 await page.mouse.move(points[0].x,points[0].y);await page.mouse.down();
 await page.mouse.move(points[1].x,points[1].y,{steps:24});await page.mouse.up();
 await page.waitForFunction(()=>document.querySelectorAll('.cross-page-highlight').length>0);
 const selected=await page.evaluate(()=>getSelection()?.toString()??'');assert.match(selected,/Lesson paragraph 000/);assert.ok(selected.length>100);
 await page.keyboard.press('Control+c');assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/Lesson paragraph 000/);
 await page.keyboard.press('Control+x');assert.doesNotMatch(await editor(page).textContent(),/Lesson paragraph 000/);
 await page.keyboard.press('Control+z');assert.match(await editor(page).textContent(),/Lesson paragraph 000/);
 await button(page,'Continuous view').click();await editor(page).click();await page.keyboard.press('Control+a');await page.keyboard.press('Control+c');
 const all=await page.evaluate(()=>navigator.clipboard.readText());assert.match(all,/Lesson paragraph 000/);assert.match(all,/Lesson paragraph 119/);
 await button(page,'A4 pages').click();await page.waitForFunction(()=>document.querySelectorAll('.studio-sheet').length>=2);
});

test('file drop inserts an image into the lesson and undo removes it',async t=>{
 const {page,start}=await setup(t,'editor');
 await start();await staffOpen(page);await editor(page).waitFor();
 const bounds=await editor(page).boundingBox();assert.ok(bounds);
 const transfer=await page.evaluateHandle(()=>{
  const d=new DataTransfer();const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1sAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
  d.items.add(new File([bytes],'diagram.png',{type:'image/png'}));return d;
 });
 await page.locator('.paper-viewport').dispatchEvent('drop',{dataTransfer:transfer,clientX:bounds.x+5,clientY:bounds.y+5});
 await editor(page).locator('img[alt="diagram.png"]').waitFor();
 await waitForText(page,'Image added.');
 await page.keyboard.press('Control+z');assert.equal(await editor(page).locator('img[alt="diagram.png"]').count(),0);
 await transfer.dispose();
});
test('existing image can move between paragraphs without duplication',async t=>{
 const {page,start,responder}=await setup(t,'editor');
 const img='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1sAAAAASUVORK5CYII=';
 responder.documents.workspace={...workspace,projects:[{...project,weeks:[{...project.weeks[0],content:'<p>First paragraph</p><img src="'+img+'" alt="Move me" data-width="20"><p>Last paragraph</p>'}]}]};
 await start();await staffOpen(page);await editor(page).waitFor();
 await button(page,'Continuous view').click();
 const source=editor(page).locator('img[alt="Move me"]'),target=editor(page).locator('p').last();
 await source.waitFor();const box=await target.boundingBox();assert.ok(box);
 const transfer=await page.evaluateHandle(()=>new DataTransfer());
 await source.dispatchEvent('dragstart',{dataTransfer:transfer});
 await target.dispatchEvent('drop',{dataTransfer:transfer,clientX:box.x+box.width-1,clientY:box.y+box.height-1});
 await waitForText(page,'Image moved.');
 assert.equal(await source.count(),1);
 await page.keyboard.press('Control+z');assert.equal(await source.count(),1);
 await transfer.dispose();
});

test('lesson breadcrumb navigates topics and weeks for staff without losing the current note',async t=>{
 const {page,start,responder,writes}=await setup(t,'editor');
 const w1={...project.weeks[0],content:'<h2>Cells</h2><p>First topic</p><h2>Tissues</h2><p>Second topic</p>'};
 const w2={id:'w2',title:'Organs',content:'<h2>Organs</h2><p>Next week</p>'};
 responder.documents.workspace={...workspace,projects:[{...project,weeks:[w1,w2]}]};
 await start();await staffOpen(page);await editor(page).waitFor();
 const nav=page.getByRole('navigation',{name:'Lesson breadcrumb'});
 await nav.waitFor();
 assert.match(await nav.innerText(),/SS 1.*Biology.*Second Term/s);
 await page.getByLabel('Jump to lesson topic').getByRole('option',{name:'2. Tissues'}).waitFor({state:'attached'});
 await button(nav,'Next lesson topic').click();
 assert.equal(await page.getByLabel('Jump to lesson topic').inputValue(),'1');
 assert.equal(writes.length,0);
 await button(nav,'Previous lesson topic').click();
 assert.equal(await page.getByLabel('Jump to lesson topic').inputValue(),'0');
 await button(nav,'Next lesson week').click();
 await editor(page).getByText('Next week').waitFor();
 assert.equal(await page.getByLabel('Jump to lesson week').inputValue(),'w2');
 assert.ok(await button(nav,'Next lesson week').isDisabled());
 await button(nav,'Previous lesson week').click();
 await editor(page).getByText('First topic').waitFor();
 assert.equal(writes.length,0);
 await replaceText(page,'Keep my unsaved note');
 page.once('dialog',dialog=>dialog.dismiss());
 await button(nav,'Next lesson week').click();
 assert.match(await editor(page).textContent(),/Keep my unsaved note/);
 assert.equal(await page.getByLabel('Jump to lesson week').inputValue(),'w');
});
test('admin breadcrumb jumps to a different week using existing save navigation',async t=>{
 const {page,start,responder,writes}=await setup(t,'admin');
 responder.documents.workspace=multiple;
 await start();await button(await biologyCard(page),'Open lesson editor').click();
 await editor(page).waitFor();
 const nav=page.getByRole('navigation',{name:'Lesson breadcrumb'});
 await button(nav,'Next lesson week').click();
 await editor(page).getByText('Second week only').waitFor();
 assert.equal(await page.getByLabel('Jump to lesson week').inputValue(),'w2');
 await page.getByLabel('Jump to lesson week').selectOption('w');
 await editor(page).getByText('Cell walls').waitFor();
 assert.equal(writes.length,0);
});

test('phone editor starts full width, retains A4 preview and supports touch-size navigation',async t=>{
 const {page,start,responder}=await setup(t,'editor');
 await page.setViewportSize({width:360,height:800});
 responder.documents.workspace={...workspace,projects:[{...project,weeks:[{...project.weeks[0],content:'<h2>Cells</h2><p>Mobile note</p><h2>Tissues</h2><p>Second topic</p>'},{id:'w2',title:'Organs',content:'<p>Next note</p>'}]}]};
 await start();await staffOpen(page);await editor(page).waitFor();
 assert.equal(await page.locator('.continuous-live').count(),1);
 const sizing=await editor(page).evaluate(el=>({font:parseFloat(getComputedStyle(el).fontSize),width:el.getBoundingClientRect().width,viewport:innerWidth,overflow:document.documentElement.scrollWidth}));
 assert.ok(sizing.font>=16);assert.ok(sizing.width>=sizing.viewport*.75);assert.ok(sizing.overflow<=sizing.viewport+2);
 await button(page,'Topics').click();
 await page.getByLabel('Jump to lesson topic').selectOption('1');
 assert.equal(await page.getByLabel('Jump to lesson topic').inputValue(),'1');
 const navButton=page.getByRole('button',{name:'Next lesson week',exact:true});
 assert.ok((await navButton.boundingBox()).height>=44);
 await editor(page).locator('p').first().click();
 await page.keyboard.press('End');await page.keyboard.insertText(' edited');
 assert.match(await editor(page).textContent(),/Mobile note edited/);
 await button(page,'A4 pages').click();
 await page.locator('.studio-sheet').first().waitFor();
 await button(page,'Edit full width').click();await page.locator('.continuous-live').waitFor();
 assert.match(await editor(page).textContent(),/Mobile note edited/);
});
test('phone class dashboard keeps tabs and class cards inside viewport',async t=>{
 const {page,start}=await setup(t,'admin');
 await page.setViewportSize({width:360,height:800});
 await start();await page.locator('.academic-class-card').first().waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 const tabs=page.getByRole('navigation',{name:'Main navigation'});
 for(const name of ['Classes & Subjects','Curriculum Import','Settings & Tools']){
  const box=await button(tabs,name).boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=360&&box.height>=44);
 }
 await button(await biologyCard(page),'Open lesson editor').click();await editor(page).waitFor();
 assert.equal(await page.locator('.continuous-live').count(),1);
});

test('an old partial curriculum draft restores just the reviewed week and ignores unopened schemes',async t=>{
 const {page,start,writes}=await setup(t,'admin');
 await start();
 await button(page,'Settings & Tools').click();
 await page.getByRole('button',{name:/Backups & Recovery/}).click();
 const file=page.getByLabel('Open curriculum draft (.json)');
 await file.waitFor();
 const target=library.schemes.find(s=>s.term===term&&s.subjectId===biology.id);
 const draft=structuredClone(target);
 draft.weeks[0].topics[0].title='Recovered heading from an old tab';
 const partial={...library,catalogue:true,schemes:library.schemes.map(s=>s.id===draft.id?draft:{
  id:s.id,classId:s.classId,subjectId:s.subjectId,sessionId:s.sessionId,term:s.term,weeks:[],weekCount:s.weeks.length,topicCount:0
 })};
 await file.setInputFiles({name:'sowa-curriculum-draft.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({format:'sowa-academic-library-v1',updatedAt:new Date().toISOString(),library:partial}))});
 const review=page.getByRole('region',{name:'Review curriculum draft'});
 await review.locator('summary').filter({hasText:/SS 1.*Biology.*Week 1/}).click();
 await waitForText(page,'Recovered heading from an old tab');
 assert.equal(writes.length,0);
 page.once('dialog',d=>d.accept());
 const save=page.waitForResponse(r=>r.request().method()==='PATCH');
 await button(page,'Restore this week').click();
 await save;
 assert.equal(writes.length,1);
 assert.deepEqual(Object.keys(writes[0].body.changes),['schemes']);
 const {put,remove}=writes[0].body.changes.schemes;
 assert.deepEqual(remove,[]);
 assert.equal(put.length,1);
 assert.equal(put[0].id,target.id);
 assert.deepEqual(put[0].weeks,draft.weeks);
});

test('admin can install, find and open all three SS3 subjects without mixing their weeks',async t=>{
 const {planLessonImport}=await import('../server/lessonPackageImport.mjs');
 const {loadSs3Package}=await import('../server/ss3Package.mjs');
 const batch=await loadSs3Package();
 const {page,start,responder,urls}=await setup(t,'admin');
 const next=planLessonImport(library,workspace,batch,{fillMissing:true});
 await page.route('**/api/lessons/import-ss3',async route=>{
  assert.equal(route.request().headers()['x-studio-account'],'admin/admin1');
  responder.documents={curriculum:next.curriculum,workspace:next.workspace};
  await route.fulfill({status:200,json:{ok:true,results:next.results,changed:['curriculum','workspace']}});
 });
 await start();
 await button(page,'Import Lesson Notes').click();
 await button(page,'Install SS3 lessons').click();
 await waitForText(page,'Import complete.');
 for(const r of next.results)await button(page,'Open '+r.subject).waitFor();
 assert.ok(!urls.includes('/api/documents/workspace'));
 assert.ok(!urls.includes('/api/documents/curriculum'));
 await button(page,'Classes & Subjects').click();
 for(const r of next.results){
  const card=page.locator('.subject-managed-card').filter({hasText:r.subject});
  await button(card,'Open lesson editor').click();
  await editor(page).waitFor();
  const expected=next.workspace.projects.find(p=>p.id===r.projectId).weeks[0];
  await waitForText(page,expected.title);
  assert.ok(urls.includes('/api/lessons/'+encodeURIComponent(r.projectId)+'/weeks/'+encodeURIComponent(expected.id)));
  await button(page,'Return to classes and subjects').click();
 }
});

test('searching SS3 CRS clears the previous lesson, including its week selector',async t=>{
 const {page,start,responder,writes}=await setup(t,'teacher');
 const crs={...project,id:'crs',name:'SS 3 Christian Religious Studies',classId:'ss-3',className:'SS 3',
  subject:'Christian Religious Studies',subjectId:'crs',weeks:[{id:'faith',title:'Faith',content:'<p>Faith and works</p>'}]};
 responder.documents.workspace={...workspace,projects:[project,crs]};
 await start();
 await staffOpen(page);
 await editor(page).waitFor();
 await page.getByLabel('Find lesson').fill('SS3 CRS');
 const selects=page.locator('.staff-pickers select');
 assert.equal(await selects.first().inputValue(),'');
 assert.equal(await selects.last().inputValue(),'');
 assert.equal(await selects.first().locator('option').count(),2);
 assert.equal(await editor(page).count(),0);
 await staffOpen(page,'crs','faith');
 await editor(page).waitFor();
 assert.equal(await editor(page).innerText(),'Faith and works');
 assert.equal(writes.length,0);
});

test('ChatGPT lesson paste retains heading hierarchy, school defaults, manual alignment and saved HTML on reopen',async t=>{
 const {page,start,responder,writes}=await setup(t,'editor');
 responder.documents.workspace=structuredClone(workspace);
 await start();await staffOpen(page);
 await editor(page).click();await page.keyboard.press('Control+a');
 await editor(page).evaluate(el=>{
  const data=new DataTransfer();
  data.setData('text/html','<h2>Exploring other parts of the surroundings: water</h2><h3>Objectives</h3><ol><li>Define water as a liquid we drink.</li><li>List three sources of water.</li></ol><h3>Content</h3><p>Water is a clear, colourless liquid.</p><h3 style="text-align:right">Evaluation</h3><p><span style="text-decoration-line: underline">What is water?</span></p><h3>Assignment</h3><p>List four uses of water.</p>');
  el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 });
 const headings=editor(page).locator('h2,h3');
 assert.equal(await headings.count(),5);
 const computed=await headings.evaluateAll(els=>els.map(el=>{const css=getComputedStyle(el);return [el.tagName,css.textAlign,css.fontWeight,css.textDecorationLine,css.textTransform]}));
 assert.deepEqual(computed,[
  ['H2','center','700','underline','uppercase'],['H3','left','700','underline','uppercase'],
  ['H3','center','700','underline','uppercase'],['H3','right','700','underline','uppercase'],['H3','left','700','underline','uppercase']
 ]);
 assert.equal(await editor(page).locator('ol li p').first().evaluate(el=>getComputedStyle(el).textAlign),'left');
 assert.equal(await editor(page).locator('u').filter({hasText:'What is water?'}).count(),1);
 await headings.first().click();await page.keyboard.press('Control+Shift+l');
 assert.equal(await headings.first().evaluate(el=>getComputedStyle(el).textAlign),'left');
 await button(page,'Save lesson').click();await waitForText(page,'Lesson saved.');
 const saved=writes.at(-1).body.content;
 assert.match(saved,/<h2[^>]*text-align:\s*left/);
 assert.match(saved,/<h3[^>]*text-align:\s*right/);
 responder.documents.workspace.projects[0].weeks[0].content=saved;
 await page.reload();await staffOpen(page);
 await editor(page).locator('h2').waitFor();
 assert.equal(await editor(page).locator('h2').evaluate(el=>getComputedStyle(el).textAlign),'left');
 assert.equal(await editor(page).locator('h3').filter({hasText:'Content'}).evaluate(el=>getComputedStyle(el).textAlign),'center');
});


test('existing equations render, can be edited, and save only their source',async t=>{
 const {page,start,responder,writes}=await setup(t,'editor');
 responder.documents.workspace=structuredClone(workspace);
 const raw=String.raw;
 responder.documents.workspace.projects[0].weeks[0].content=raw`<p>Add \(\frac{2}{3}\) and \(\frac{1}{4}\).</p><p>\[</p><p>4\frac{1}{4}-2\frac{2}{3}=1\frac{7}{12}</p><p>\]</p><p>\[\begin{array}{r|cc}2 &amp; 4 &amp; 6\\2 &amp; 2 &amp; 3\\3 &amp; 1 &amp; 3\\ &amp; 1 &amp; 1\end{array}\]</p><p>Cost $5 and $10.</p>`;
 await start();await staffOpen(page);
 const maths=editor(page).locator('[data-lesson-math]');
 await maths.first().waitFor();
 assert.equal(await maths.count(),4);
 assert.equal(await editor(page).locator('img[data-math-image]').count(),4);
 assert.match(await editor(page).innerText(),/Cost \$5 and \$10/);
 assert.equal(writes.length,0);
 await maths.first().click();
 const dialog=page.locator('dialog.lesson-math-dialog');
 assert.equal(await dialog.locator('select').inputValue(),'1.2');
 const before=await maths.first().locator('img').evaluate(async img=>{await img.decode();return img.naturalHeight});
 await dialog.locator('textarea').fill(raw`\frac{3}{5}`);
 await dialog.locator('select').selectOption('1.44');
 await button(dialog,'Apply').click();
 assert.ok(await maths.first().locator('img').evaluate(async img=>{await img.decode();return img.naturalHeight})>before);
 await maths.nth(1).click();
 await dialog.locator('select').selectOption('1');
 await button(dialog,'Apply').click();
 await button(page,'Save lesson').click();await waitForText(page,'Lesson saved.');
 const saved=writes.at(-1).body.content;
 assert.ok(saved.includes(raw`\frac{3}{5}`));
 assert.doesNotMatch(saved,/data:image\/png/);
 assert.match(saved,/data-math-scale="1.44"/);
 assert.match(saved,/data-math-scale="1"/);
 responder.documents.workspace.projects[0].weeks[0].content=saved;
 await page.reload();await staffOpen(page);
 await maths.first().waitFor();
 assert.equal(await maths.first().getAttribute('data-lesson-math'),raw`\frac{3}{5}`);
 assert.equal(await maths.first().getAttribute('data-math-scale'),'1.44');
 assert.equal(await maths.nth(1).getAttribute('data-math-scale'),'1');
 await page.setViewportSize({width:390,height:844});
 const rendered=page.locator('.ProseMirror img[data-math-image]').first();
 await rendered.waitFor();
 assert.ok(await rendered.evaluate(img=>img.complete&&img.naturalHeight>0));
});

test('larger fractions and explicit size commands render in editor, preview, print and downloads',async t=>{
 const {page,start,responder,writes}=await setup(t,'admin',{},()=>{window.print=()=>{}});
 responder.documents.workspace=structuredClone(workspace);
 const raw=String.raw;
 const normal=raw`4\frac{1}{4}-2\frac{2}{3}=\frac{51-32}{12}=\frac{19}{12}=1\frac{7}{12}`;
 responder.documents.workspace.projects[0].weeks[0].content=raw`<p>Compare \(\frac{1}{4}\) and \({\large\frac{1}{4}}\).</p><p>\[`+normal+raw`\]</p>`;
 await start();
 await button(await biologyCard(page),'Open lesson editor').click();
 const images=editor(page).locator('img[data-math-image]');
 await images.first().waitFor();
 assert.equal(await images.count(),3);
 const sizes=await images.evaluateAll(async els=>{await Promise.all(els.map(el=>el.decode()));return els.map(el=>[el.naturalWidth,el.naturalHeight])});
 assert.ok(sizes[0][1]>=150,'Normal fraction should have enlarged digits');
 assert.ok(sizes[1][1]>sizes[0][1],'Explicit large command should be rendered');
 await page.locator('.desk-menu summary').click();
 await button(page,'Page setup and downloads').click();
 await page.locator('.desk-menu summary').click();
 await button(page,'Show contents preview').click();
 const preview=page.locator('.export-week-preview img[data-math-image]');
 await preview.first().waitFor();
 assert.equal(await preview.count(),3);
 assert.deepEqual(await preview.evaluateAll(async els=>{await Promise.all(els.map(el=>el.decode()));return els.map(el=>[el.naturalWidth,el.naturalHeight])}),sizes);
 const word=page.waitForEvent('download',{timeout:20000});
 await button(page,'Download Word (.docx)').click();
 const docx=await word;
 const wordBytes=await readFile(await docx.path());
 assert.ok(new Set(wordBytes.toString('latin1').match(/word\/media\/[^\x00-\x20]+?\.png/g)).size>=3);
 const pdf=page.waitForEvent('download',{timeout:20000});
 await button(page.locator('.print-settings'),'Download PDF').click();
 const pdfBytes=await readFile(await (await pdf).path());
 assert.match(pdfBytes.toString('latin1'),/\/Subtype\s*\/Image/);
 await button(page.locator('.print-settings'),'Print').click();
 const print=page.locator('.print-lesson-body img[data-math-image]');
 assert.equal(await print.count(),3);
 assert.deepEqual(await print.evaluateAll(async els=>{await Promise.all(els.map(el=>el.decode()));return els.map(el=>[el.naturalWidth,el.naturalHeight])}),sizes);
 assert.equal(writes.length,0);
});
