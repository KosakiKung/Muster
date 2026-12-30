// No network, no production records. Run with Node and Playwright.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../Index.html'),'utf8');
const dest=process.env.MUSTER_TEST_OUTPUT;
const fixture={
 name:'อาคาร A',contract:[{n:12,jobs:['งานฉาบชั้น 1','งานฉาบชั้น 2','งานพื้น'],price:800000},{n:14,jobs:['งานทาสี'],price:500000}],
 settings:{use12:true,budget12:'240000','12.1labor':'100000','12.2labor':'80000','12.3labor':'60000',budget14:120000,'14.1labor':'120000',
  'set:12:claim':'2027-01-20',reportRange:{month:'2027-01',months:2}},
 notes:{},days:{
  '2027-01-01':{machine:'2000.01'},
  '2027-01-19':{machine:'7000',people:{
   'building:A|1':{am:'12.1',pm:'12.1',half:45000,struct:true},
   'building:A|2':{am:'12.2',half:35000,struct:true},
   'building:A|3':{am:'12.3',half:55000,struct:true},
   'building:A|4':{am:'12.3',half:124,struct:false}}},
  '2027-01-20':{machine:'3000','progress12.1':'100','progress12.3':100},
  '2027-01-21':{machine:600,people:{'building:A|2':{am:'12.2',half:200,struct:true}}}
 }};
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.MUSTER_BROWSER||'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:1366,height:920}});
  const errors=[],alerts=[];
  page.setDefaultTimeout(4200);
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.stack)});
  page.on('dialog',d=>{alerts.push(d.message());d.accept()});
  await page.route('**/*',route=>route.request().url()==='https://muster.test/'?route.fulfill({contentType:'text/html; charset=utf-8',body:source}):route.abort());
  const open=async target=>{
   await page.goto('https://muster.test/');
   await page.evaluate(building=>{
    localStorage.setItem('tman-plan-1',JSON.stringify({v:1,projects:{A:building,B:{name:'B',days:{},notes:{},settings:{},contract:[]}}}));
   },target);
   await page.reload();await page.fill('#pDate','2027-01-20');
  };
  const get=s=>page.locator(s),click=s=>get(s).click(),tab=n=>click('[data-tab="'+n+'"]');
  const snap=async n=>{if(dest)await page.screenshot({path:path.join(dest,n+'.png'),fullPage:false})};
  const action=(kind,id)=>click('[data-book-action="'+kind+'"]'+(id?'[data-ref="'+id+'"]':''));
  const line=(i,k)=>'[data-close-line="'+i+'"] [data-'+k+']';
  const submit=async()=>{
   await get('#reviewClose').check();
   assert.equal(await get('#confirmClose').isEnabled(),true,await page.innerText('.flow-dialog [role=alert]'));
   await click('#confirmClose');
   if(await get('.flow-dialog[open]').count())throw Error('Not saved '+await page.innerText('.flow-dialog [role=alert]')+' '+alerts.join(' / '));
  };
  const checkMoney=async(expected)=>{
   const result=await page.evaluate(()=>{const f=forecast(date),t=projectTotals(date);return [f.budget,f.labor,f.machine,t.actual].map((n,i)=>i<3?asCents(n):n)});
   assert.deepEqual(result,expected);
  };
  await open(fixture);
  await page.fill('#workPlanName','งวด 12');await click('#saveNewWorkPlan');
  assert.equal((await page.innerText('#workPlanPick option:checked')).trim(),'งวด 12');
  await snap('registry');
  assert.equal(await get('.plan-entry.chosen').count(),1);
  await action('close');
  await get(line(0,'claim')).selectOption('approved');
  await get(line(2,'claim')).selectOption('filed');
  await get(line(2,'work')).selectOption('done');
  await get('[data-close-line="2"] [data-wait]').fill('86000');
  await get('[data-follow="14"]').check();
  await page.fill('#nextName','แผนรอบสอง');await snap('closing');
  assert.match(await page.innerText('#closeTotals'),/161,000/);
  await get(line(1,'claim')).selectOption('approved');
  assert.match(await page.innerText('.flow-dialog [role=alert]'),/ตรวจสถานะ/);
  await get(line(1,'claim')).selectOption('none');
  await submit();
  assert.deepEqual(await page.evaluate(()=>jobs().map(j=>j.id)),['12.2','14.1']);
  assert.match(await page.innerText('.plan-pending'),/งานพื้น/);
  assert.match(await page.innerText('.plan-pending'),/86,000/);
  assert.deepEqual(await page.evaluate(()=>book().history[0].lines.map(j=>j.share)),[400001,400000,400000]);
  await checkMoney([20000000,3520000,460000,19280001]);
  await tab(4);await snap('dashboard');
  const savedAfterClose=await page.evaluate(()=>JSON.stringify(p()));
  await page.evaluate(()=>{
   p().days['2027-01-22']={machine:'123.45','progress14.1':'42',people:{
    'building:A|5':{am:'14.1',pm:'12.2',half:234.56,struct:true}
   }};
   cfg()['12.2start']='2027-01-22';
   storePlan();draw();
  });
  const beforeUndo=await page.evaluate(()=>[JSON.stringify(p().days),projectTotals('2027-01-22').actual,p().activeWorkPlanId]);
  await action('undo');await snap('undo');
  assert.match(await page.innerText('.flow-dialog'),/723.45/);
  assert.equal(await get('.flow-dialog [type=submit]').isDisabled(),true);
  await click('.flow-dialog [data-cancel]');
  assert.equal(await page.evaluate(()=>book().cut),'2027-01-20');
  await action('undo');await page.fill('#undoReason','แก้ไขการเบิก');await get('#reviewUndo').check();
  await click('.flow-dialog [type=submit]');
  assert.deepEqual(await page.evaluate(()=>[book().cut,book().history.length,activeWorkPlan()?.name,date]),['',0,'งวด 12','2027-01-20']);
  assert.deepEqual(await page.evaluate(()=>[JSON.stringify(p().days),projectTotals('2027-01-22').actual]),beforeUndo.slice(0,2));
  await page.reload();await tab(2);await action('close');
  assert.equal(await get('#nextName').inputValue(),'แผนรอบสอง');
  await page.fill('#closeDate','2027-01-22');
  assert.match(await page.innerText('.flow-dialog [role=alert]'),/คร่อมข้อมูล/);
  await page.fill('#closeDate','2027-01-20');await submit();
  assert.deepEqual(await page.evaluate(()=>[JSON.stringify(p().days),projectTotals('2027-01-22').actual,p().activeWorkPlanId]),beforeUndo);
  assert.deepEqual(await page.evaluate(()=>[cfg()['12.2start'],book().history.length,savedWorkPlans().length]),['2027-01-22',1,2]);
  console.log('PASS reopen, preserve later shifts, re-close without duplicate costs or plans');
  await open(JSON.parse(savedAfterClose));await page.fill('#pDate','2027-01-21');await tab(4);
  assert.equal(await page.evaluate(()=>projectTotals(date).savings),599999);
  await action('send','12.1');
  await page.selectOption('#transferTo','14.1');await page.fill('#transferAmount','6000');
  assert.equal(await page.evaluate(()=>document.querySelector('.flow-dialog form').checkValidity()),false);
  await page.fill('#transferAmount','2000');
  await page.fill('#cycleReason','   ');await click('.flow-dialog [type=submit]');
  assert.match(await page.innerText('.flow-dialog [role=alert]'),/เหตุผล/);
  await page.fill('#cycleReason','เพิ่มแรงทาสี');await click('.flow-dialog [type=submit]');
  await action('undo');
  assert.match(await page.innerText('.flow-dialog [role=alert]'),/โอนงบ/);
  await click('.flow-dialog [data-cancel]');
  await checkMoney([20200000,3520000,460000,19280001]);
  assert.equal(await page.evaluate(()=>projectTotals(date).savings),399999);
  await action('approve','12.3');await click('.flow-dialog [type=submit]');
  await tab(2);assert.equal(await get('.plan-pending').count(),0);
  await page.fill('#pDate','2027-01-31');await action('close');
  await get(line(0,'work')).selectOption('done');await get(line(0,'claim')).selectOption('approved');
  await get(line(1,'work')).selectOption('hold');
  await page.fill(line(1,'reason'),'รอพื้นที่');await submit();
  assert.equal(await page.evaluate(()=>book().history.length),2);
  assert.deepEqual(await page.evaluate(()=>book().history[1].lines.map(r=>r.share)),[30000,30000]);
  assert.equal(await page.evaluate(()=>cycleItem('12.2').machine),430000);
  assert.equal(await page.evaluate(()=>cycleItem('12.2').labor),3520000);
  await action('resume','14.1');await page.fill('#cycleReason','ส่งมอบพื้นที่แล้ว');await click('.flow-dialog [type=submit]');
  await page.fill('#pDate','2027-02-01');await checkMoney([12200000,0,30000,19280001]);
  await tab(4);await action('fix','12.1');await page.fill('#fixLabor','250');await page.fill('#cycleReason','แก้ตามใบค่าแรง');await click('.flow-dialog [type=submit]');
  await checkMoney([12200000,0,30000,19305001]);
  await page.reload();await tab(4);
  assert.equal(await page.evaluate(()=>book().history.length),2);
  assert.equal(await page.evaluate(()=>book().events.filter(e=>e.correction).length),1);
  await get('.book-panel details summary').last().click();await get('[data-book-action=archive]').last().click();
  assert.match(await page.innerText('.report-sheet'),/2027-01-20/);
  assert.match(await page.innerText('.report-sheet .cost-summary'),/180,000\.00/);
  assert.match(await page.innerText('.report-sheet .cost-summary'),/12,000\.01/);
  const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1);
  if(dest)fs.writeFileSync(path.join(dest,'archive-check.pdf'),pdf);
  await page.waitForTimeout(90);
  assert.equal(await get('.view-archive').count(),1);
  await action('back');
  assert.equal(await page.evaluate(()=>historyIntegrity(decodeCloudWorkspace(JSON.parse(JSON.stringify(encodeCloudWorkspace(workspaceData())))).planner.projects.A)),true);
  await page.selectOption('#projectPick','B');
  assert.equal(await page.evaluate(()=>book().history.length),0);
  console.log('PASS close carry, pending, savings, corrections, snapshots, building isolation');
  await open(fixture);
  await page.fill('#workPlanName','แผนก่อนซอย');await click('#saveNewWorkPlan');
  await page.evaluate(()=>{
   p().splits=[1,2].map(n=>({id:'12.'+n,parent:'12',name:'ชั้น '+n,labor:12000000,claim:40000000,items:[],qty:'20 ตร.ม.'}));
   p().splits.forEach(s=>p().settings=withSplitSettings(cfg(),s));date='2027-01-21';redraw();
  });
  assert.match(await get('.plan-entry').last().innerText(),/ผ่านงวดแม่ 12 · แผนก่อนซอย/);
  await action('split','12');
  await page.fill('[name=labor0]','90000');await page.fill('[name=labor1]','90200');
  await page.fill('.flow-dialog [name=reason]','ตามบันทึกงาน');await click('.flow-dialog [type=submit]');
  assert.deepEqual(await page.evaluate(()=>jobs().map(j=>j.id)),['12.1.1','12.2.1']);
  await checkMoney([24000000,18020000,1260001,19280001]);
  await action('close');
  await get(line(0,'work')).selectOption('done');await get(line(0,'claim')).selectOption('approved');
  await submit();
  assert.deepEqual(await page.evaluate(()=>jobs().map(j=>j.id)),['12.2.1']);
  await checkMoney([12000000,9020000,630000,19280001]);
  console.log('PASS split and retroactive allocation');
  await open(fixture);
  await click('[data-advanced] summary');
  await page.fill('[data-field="initial:cut"]','2026-12-31');
  await page.fill('[data-field="initial:base"]','2000');
  await page.fill('[data-field="initial:openingMachine"]','500');
  await action('close');
  await page.fill('#cycleMachineStart','2027-01-02');
  await click('[data-all-work="carry"]');
  await get('[data-opening]').first().fill('1000');
  assert.match(await page.innerText('.flow-dialog [role=alert]'),/500/);
  await get('[data-opening]').last().fill('500');
  await submit();
  await checkMoney([24000000,18170000,1110000,19480001]);
  assert.equal(await page.evaluate(()=>book().history[0].machine),1000000);
  const oldDays=await page.evaluate(()=>JSON.stringify(p().days));
  await page.evaluate(()=>saveMachineCost('2027-01-19','9999'));
  assert.equal(await page.evaluate(()=>JSON.stringify(p().days)),oldDays);
  assert.match(alerts.at(-1),/ปิดแผน/);
  await action('close');await click('[data-all-work="approved"]');await submit();
  assert.equal(await page.evaluate(()=>jobs().length),0);
  assert.equal(await page.evaluate(()=>book().history[1].machine),60000);
  assert.equal(await page.evaluate(()=>book().history[1].lines.reduce((s,r)=>s+r.labor+r.machine,0)),19280000);
  assert.equal(await page.evaluate(()=>restorePlan(JSON.parse(JSON.stringify(planStore)),true)),true);
  assert.equal(await page.evaluate(()=>book().history.length),2);
  console.log('PASS opening, bounded machine dates, all carry, all approved, locked history, restore');
  await tab(4);await action('undo');await page.fill('#undoReason','ย้อนเฉพาะรอบสอง');await get('#reviewUndo').check();
  await click('.flow-dialog [type=submit]');
  assert.equal(await page.evaluate(()=>book().history.length),1);
  assert.equal(await page.evaluate(()=>book().cut),'2027-01-20');
  assert.equal(await page.evaluate(()=>Object.values(book().items).reduce((s,r)=>s+r.machine,0)),1050000);
  const many=JSON.parse(JSON.stringify(fixture));
  many.contract[0].jobs=Array.from({length:42},(_,i)=>'รายการงาน '+(i+1));
  await open(many);await tab(2);
  for(const width of [1366,390]){
   await page.setViewportSize({width,height:800});await page.waitForTimeout(110);
   await page.evaluate(()=>{
    const s=document.querySelector('.scrollplan');s.scrollIntoView({block:'start'});s.scrollTop=370;s.scrollLeft=600;
   });
   await page.waitForTimeout(100);
   const position=await page.evaluate(()=>{
    const q=s=>document.querySelector(s).getBoundingClientRect(),a=q('.scrollplan'),b=q('.calendar thead'),c=q('.calendar thead th');
    return [Math.abs(b.top-a.top),Math.abs(a.left-c.left),document.documentElement.scrollWidth-innerWidth];
   });
   console.log('pinned headers',width,position);assert.ok(position.every(v=>v<=2));
   await snap('header-'+width);
   await page.evaluate(()=>window.scrollBy(0,64));await page.waitForTimeout(100);
   assert.ok(Math.abs(await page.locator('.calendar thead').evaluate(el=>el.getBoundingClientRect().top))<2);
  }
  await action('close');await snap('close-mobile');
  assert.ok(await get('.flow-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  assert.deepEqual(errors,[]);console.log('PASS');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

