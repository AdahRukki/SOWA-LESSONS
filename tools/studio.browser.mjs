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
const waitForText=async(p,text)=>p.getByText(text,{exact:false}).first().waitFor({state:'visible'});
const envelope=(value,revision=1)=>({value,revision});
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--disable-gpu']});});
after(async()=>{await browser?.close()});

async function setup(t,role,failures={},init){
  const context=await browser.newContext({acceptDownloads:true});
  const page=await context.newPage();
  const requests=[],writes=[],errors=[],metrics=[];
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
      return result(responder.saveStatus,{ok:true,revision:writes.length+1});
    }
    requests.push(key);
    if(responder.hold[key])await responder.hold[key];
    const failure=responder.failures[key];
    if(failure)return result(failure,{error:'private HTTP message'});
    if(key==='me')return result(200,{username:responder.username,role:responder.role});
    return result(200,envelope(responder.documents[key]));
  });
  const start=()=>page.goto(origin+'/studio');
  return {page,start,responder,requests,writes,metrics};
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
  await editor(page).waitFor();
  await button(page,'Retry curriculum').waitFor();
  assert.equal(await page.getByText('Records to check',{exact:false}).count(),0);
  assert.equal(await button(page,'Save lesson').count(),0);
  assert.equal(await editor(page).getAttribute('contenteditable'),'false');
  assert.equal(writes.length,0);
});

test('invalid records offer repair details without enabling empty-workspace writes',async t=>{
  const {page,start,responder,writes}=await setup(t,'admin');
  responder.documents.workspace={...workspace,projects:[{...project,weeks:[null]}]};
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
  await replaceText(page,'Download this edit');
  await button(page,'Download current draft').waitFor();
  await button(page,'Save lesson').click();
  await waitForText(page,'Lesson saved.');
  assert.equal(writes.length,1);
});

test('a draft survives refresh and is unavailable to a different signed-in account',async t=>{
  const {page,start,responder,writes}=await setup(t,'editor');
  await start();
  await replaceText(page,'Remember this edit');
  await waitForText(page,'Saved on this device');
  responder.username='other-user';
  await page.reload();
  await editor(page).waitFor();
  assert.equal(await page.getByText('Recovery drafts on this device',{exact:false}).count(),0);
  responder.username='editor1';
  await page.reload();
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
  assert.equal(writes[1].body.value.subjects.at(-1).name,'Science club');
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
  await editor(page).waitFor();
  await waitForText(page,'Schemes of work');
  assert.deepEqual(requests.sort(),['curriculum','me','me','workspace']);
});
