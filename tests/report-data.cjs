// Run with Node and Playwright. No real credentials, accounts or project data are used.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const html=fs.readFileSync(path.resolve(__dirname,'../Index.html'),'utf8');
const output=process.env.MUSTER_TEST_OUTPUT;
const source={group:'หมวดผนัง',code:'01',ref:'A!D15',name:'งานก่อผนัง',quantity:500,installment_quantity:100,unit:'ตร.ม.',labor_unit_100:100,basis_percent:70,labor_total:7000,claim_total:17000};
const project={name:'อาคาร A',contract:[{n:12,price:100000,jobs:['งานก่อผนัง','งานทาสี']},{n:'งานเพิ่ม',price:1000,jobs:['ท่อ']}],
 laborDetails:{12:[source,{...source,name:'งานทาสี',ref:'A!D16',code:'02',labor_total:1400,installment_quantity:20,claim_total:null}],
 'งานเพิ่ม':[{...source,unit:'ม.',code:'=1+1',name:'ท่อ <PVC>',labor_total:70,installment_quantity:1}]},
 splits:[{id:'12.1',parent:'12',name:'ก่อผนังชั้น 1',labor:300000,claim:510000,qty:'30 ตร.ม.',items:[{ref:'A!D15',labor:300000,claim:510000,quantity:30}]}],
 settings:{use12:true,budget12:12000,'12.1labor':10000,'12.2labor':2000,'12.2excludeLabor':true,'12.2excludeReason':'รออนุมัติ',
 '12.1qty':100,'12.1unit':'ตร.ม.','12.1start':'2026-12-28','12.1end':'2027-01-02','12.1startGaps':['2026-12-31'],'set:12:claim':'2027-01-15',reportBackOffice:true},
 notes:{},days:{
  '2026-12-15':{machine:1200,closed:true,people:{'building:A|01':{am:'12.1',pm:'12.1',half:250,struct:true},'building:A|02':{am:'12.1',pm:'12.2',half:160,struct:false}},'progress12.1':40},
  '2027-02-01':{machine:500,people:{'building:A|01':{am:'12.1',half:350,struct:true}}},
  '2027-06-01':{people:{'building:A|01':{am:'12.1',half:1000,struct:true}}}
 }};
const fixture={v:1,projects:{A:project,B:{name:'อาคาร B',contract:[{n:'12',jobs:['งาน B'],price:50000}],notes:{},settings:{use12:true},days:{}}}};
(async()=>{
 const browser=await chromium.launch({channel:process.env.MUSTER_BROWSER||'msedge',headless:true});
 try{
  const errors=[],context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
  page.on('dialog',d=>{console.log('dialog',d.message());d.accept()});
  await context.route('**/*',route=>route.request().url()==='https://muster.test/'?route.fulfill({contentType:'text/html; charset=utf-8',body:html}):route.abort());
  await page.addInitScript(plan=>{
   if(localStorage.getItem('tman-plan-1'))return;
   localStorage.setItem('tman-plan-1',JSON.stringify(plan));
   localStorage.setItem('scan-roster',JSON.stringify({'building:A':{'01':{n:'ทดสอบ หนึ่ง'},'02':{n:'ทดสอบ สอง'}}}));
   localStorage.setItem('scan-days',JSON.stringify({'building:A':{'2026-12-15':{'01':[28800],'02':[28800]}}}));
  },fixture);
  await page.goto('https://muster.test/');
  const click=s=>page.locator(s).click(),tab=n=>click('[data-tab="'+n+'"]');
  const snap=async n=>{if(output)await page.screenshot({path:path.join(output,n+'.png')})};
  const range=async(m,count,days)=>{
   assert.equal(await page.inputValue('#pMonth'),m);
   assert.equal(await page.inputValue('#spanMonths'),String(count));
   if(days)assert.equal(await page.locator('#pReport thead [data-date]').count(),days);
  };
  const pdf=async (name,count)=>{
   const buffer=await page.pdf({preferCSSPageSize:true,printBackground:true});
   if(output)fs.writeFileSync(path.join(output,name+'.pdf'),buffer);
   await page.waitForSelector('#pReport:not(.report-paper)');
   const pages=buffer.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;
   assert.equal(pages,count);console.log(name,'pages',pages);
  };
  await page.fill('#pDate','2026-12-18');await tab(2);
  await range('2026-12',1,31);
  await click('#addPrevMonth');await range('2026-11',2,61);
  await click('#addNextMonth');await range('2026-11',3,92);
  await page.fill('#pDate','2027-02-15');await range('2026-11',3,92);
  await tab(0);await page.fill('#workPlanName','แผนทดสอบ');await click('#saveNewWorkPlan');await tab(2);
  await range('2026-11',3,92);await snap('report');
  await pdf('three',1);await range('2026-11',3,92);
  await click('#addNextMonth');await range('2026-11',4,120);
  await click('#openScan');await click('#openPlan');await range('2026-11',4,120);
  await page.selectOption('#projectPick','B');await range('2027-02',1,28);
  await page.selectOption('#projectPick','A');await range('2026-11',4,120);
  await page.reload();await tab(2);await range('2026-11',4,120);
  await tab(0);await click('#openWorkPlan');await range('2026-11',4,120);
  await page.fill('#pDate','2027-02-15');
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  const pages=await page.locator('.report-sheet').evaluateAll(parts=>parts.map(part=>({
   dates:part.querySelectorAll('thead [data-date]').length,
   last:part.querySelector('thead [data-date]:last-child').dataset.date,
   totals:[...part.querySelectorAll('[data-report-cost^="accumulated"]')].map(tr=>tr.querySelector('[data-date]').innerText),
   private:part.querySelectorAll('[data-report-metric]').length
  })));
  console.log(pages);
  assert.deepEqual(pages.map(p=>p.dates),[92,28]);assert.deepEqual(pages[1].totals,['850','1,700']);
  assert.ok(pages.every(p=>p.private===0));
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await page.waitForSelector('#pReport:not(.report-paper)');
  await pdf('four',2);
  await tab(3);await click('[data-raw-view=monthly]');
  const months=await page.locator('#rawResults tr').allTextContents();
  assert.equal(months.length,5);
  assert.match(months[2],/8205001,2001,700/);
  assert.match(months[4],/350350500850/);
  assert.match(await page.innerText('#rawStats'),/2,550 บาท/);
  await snap('monthly');
  await page.fill('#pDate','2026-12-18');
  assert.match(await page.innerText('#rawResults'),/ยังไม่ถึงเดือนนี้/);
  assert.match(await page.innerText('#rawStats'),/1,700 บาท/);
  await page.fill('#pDate','2027-02-15');await tab(2);
  await page.selectOption('#spanMonths','12');await range('2026-11',12,365);
  assert.equal(await page.isDisabled('#addPrevMonth'),true);
  await pdf('twelve',4);
  await click('#reportDateMonth');await range('2027-02',1,28);
  await click('#jumpClaimDate');await range('2027-01',2,59);
  await page.fill('#pMonth','2028-01');await range('2028-01',2,60);
  await tab(3);await snap('raw');
  const rows=()=>page.locator('#rawResults tbody tr').count(),stats=()=>page.innerText('#rawStats');
  assert.equal(await rows(),3);
  assert.match(await stats(),/12,100 บาท/);assert.match(await stats(),/120 ตร\.ม\. · 1 ม\./);
  await page.selectOption('#rawUnit','ตร.ม.');assert.equal(await rows(),2);
  await page.fill('#rawSearch','D15');assert.equal(await rows(),1);
  await click('#rawClear');
  const download=page.waitForEvent('download');await click('#rawExport');
  const csv=fs.readFileSync(await (await download).path(),'utf8');
  assert.ok(csv.startsWith('\ufeff'));assert.ok(csv.includes("'=1+1"));assert.equal(csv.split('\r\n').length,4);
  await page.selectOption('#rawGroup','id:12.1');assert.equal(await rows(),1);
  assert.match(await stats(),/3,000 บาท/);assert.match(await stats(),/30 ตร\.ม\./);
  await page.selectOption('#rawGroup','selected');await click('[data-raw-view=tasks]');
  assert.equal(await rows(),2);assert.match(await stats(),/10,000 บาท/);assert.match(await stats(),/1,170 บาท/);
  assert.match(await page.innerText('#rawResults'),/รออนุมัติ/);await snap('jobs');
  await click('[data-raw-view=shifts]');assert.equal(await rows(),5);assert.match(await stats(),/850 บาท/);
  await page.fill('#rawFrom','2027-01-01');assert.equal(await rows(),1);
  await page.fill('#rawTo','2026-01-01');assert.equal(await rows(),0);
  await click('#rawClear');await snap('shifts');
  await page.fill('#pDate','2026-12-18');assert.equal(await rows(),4);
  await page.fill('#pDate','2027-02-15');assert.equal(await rows(),5);
  await page.selectOption('#projectPick','B');assert.equal(await rows(),1);
  assert.doesNotMatch(await page.innerText('#rawResults'),/งานก่อผนัง/);
  await page.selectOption('#projectPick','A');
  await page.setViewportSize({width:390,height:844});
  const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  await snap('raw-mobile');assert.equal(await overflow(),0);
  await click('[data-record="0"]');assert.match(await page.innerText('.raw-record'),/A!D15/);
  await snap('record-mobile');await click('.raw-record button');
  await click('[data-raw-view=shifts]');await snap('shifts-mobile');assert.equal(await overflow(),0);
  await tab(2);await range('2028-01',2,60);await snap('report-mobile');assert.equal(await overflow(),0);
  await pdf('mobile',1);
  await page.evaluate(()=>{const building=planStore.projects.A;building.contract[0].jobs=Array.from({length:35},(_,i)=>'งานทดสอบชื่อยาว แผนก่อสร้างและตกแต่งภายนอกอาคาร '+i);draw()});
  await page.selectOption('#spanMonths','5');await pdf('long',2);
  await page.evaluate(()=>{const building=planStore.projects.A;const [row]=building.laborDetails[12];building.laborDetails[12]=Array.from({length:90},(_,i)=>({...row,ref:'row'+i}));draw()});
  await tab(3);assert.equal(await rows(),80);await click('[data-step="1"]');assert.equal(await rows(),11);
  await click('[data-record="0"]');assert.match(await page.innerText('.raw-record'),/row80/);await click('.raw-record button');
  await tab(2);
  await page.evaluate(()=>displayWorkspace(decodeCloudWorkspace(JSON.parse(JSON.stringify(encodeCloudWorkspace(workspaceData()))))));
  await range('2028-01',5,152);
  await page.evaluate(()=>{cfg().reportRange={month:'bad-value',months:-3};p().savedWorkPlans=[];draw()});
  await range('2027-02',1,28);
  await page.evaluate(()=>{localStorage.removeItem('tman-plan-1');localStorage.removeItem('scan-roster');localStorage.removeItem('scan-days')});
  const fresh=await page.context().newPage();
  fresh.on('pageerror',e=>errors.push(e.message));
  await fresh.goto('https://muster.test/');
  await fresh.locator('[data-tab="3"]').click();
  assert.ok(await fresh.locator('.raw-table tbody tr').count()>0);
  await fresh.locator('[data-raw-view="source"]').click();
  assert.match(await fresh.innerText('#rawResults'),/ยังไม่มีรายละเอียด/);
  await fresh.locator('[data-raw-view="monthly"]').click();
  assert.match(await fresh.innerText('#rawResults'),/ยังไม่ได้เลือกงวด/);
  await fresh.close();
  assert.deepEqual(errors,[]);console.log('PASS');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
