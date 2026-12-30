// Browser regression for display precision and local processing, with remote requests blocked.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const html=fs.readFileSync(path.resolve(__dirname,'../Index.html'),'utf8');
const sample={group:'งานผนัง',code:'1.12345',ref:'S1!D8',name:'ฉาบผนัง',quantity:1234.567891,
 installment_quantity:33.3333333,unit:'ตร.ม.',labor_unit_100:30.123456789,basis_percent:70,
 labor_total:700.00123456,claim_total:3000.0019876};
const testProject={name:'อาคารทดสอบ',contract:[{n:'12',price:50000,jobs:['ฉาบผนัง','งานสี']}],
 settings:{use12:true,budget12:3000,'12.1labor':1000,'12.2labor':2000,'12.1qty':'33.3333333','12.1unit':'ตร.ม.'},
 notes:{},days:{'2027-02-15':{'progress12.1':'72.567891',machine:'501.23567',closed:true}},
 laborDetails:{12:[sample,{...sample,ref:'S1!D9',name:'งานสี',installment_quantity:33.3333333,labor_total:1400}]}};
(async()=>{
 const browser=await chromium.launch({channel:process.env.MUSTER_BROWSER||'msedge',headless:true});
 try{
  const errors=[],external=[],page=await browser.newPage({viewport:{width:1320,height:900}});
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
  await page.route('**/*',r=>{
   if(r.request().url()==='https://muster.test/')return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
   if(['fetch','xhr'].includes(r.request().resourceType()))external.push(r.request().url());
   return r.abort();
  });
  await page.addInitScript(project=>localStorage.setItem('tman-plan-1',JSON.stringify({v:1,projects:{A:project}})),testProject);
  await page.goto('https://muster.test/');
  const click=s=>page.locator(s).first().click(),tab=n=>click('[data-tab="'+n+'"]');
  const input=s=>page.locator(s).first().inputValue();
  await page.fill('#pDate','2027-02-15');
  // Compare the actual text handed off by both buttons with the original released prompts.
  await page.evaluate(()=>{
   window.promptCopies=[];
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.promptCopies.push(text)}});
  });
  await click('#copyContractPrompt');
  await click('#planner details.pbox > summary');
  await click('#copyLaborPrompt');
  const copies=await page.evaluate(()=>window.promptCopies);
  assert.deepEqual(copies.map(t=>require('node:crypto').createHash('sha256').update(t).digest('hex')),[
   'f33fac4fcc89abc44d44dd03779741e973f960365927087d0652836cc84200d5',
   'e512e920b15b429e735576e88264ae7ce7f74a72723676b5fb82347c8f4d0b4c'
  ]);
  console.log('PASS · original labor and installment prompts copied unchanged');
  // Simulate the decoded cells produced by SheetJS. Change both row and column offsets.
  const checked=await page.evaluate(()=>{
   const utils={encode_cell:({r,c})=>String.fromCharCode(65+c)+(r+1),decode_range:()=>({s:{r:0,c:0},e:{r:38,c:16}})};
   function run(r,c,change=''){
    const sheet={'!ref':'A1:Q39'};
    const put=(y,x,v)=>sheet[utils.encode_cell({r:r+y,c:c+x})]={v};
    ['ลำดับ','รายละเอียด\nงาน','หน่วย','ปริมาณ','ปริมาณงวด','ค่าแรงรวม'].forEach((label,i)=>put(0,i,label));
    put(1,5,.7);put(1,6,'ค่าแรง 100%');
    put(2,0,'ก');put(2,1,'ฉาบผนัง');
    put(3,0,1);put(3,1,'ฉาบผนังห้องน้ำ');put(3,2,'ตร.ม.');put(3,3,123.456789);
    put(3,4,33.3333333);put(3,5,700);put(3,6,30);
    put(4,0,'ข');put(4,1,'งานสี');
    put(5,0,1);put(5,1,'ทาสี');put(5,5,1400);
    put(6,1,'สรุปค่าแรงประจำงวด');put(6,5,change==='badTotal'?2101:2100);
    if(change==='duplicate'){put(0,8,'ค่าแรงรวม');put(1,8,.7)}
    const data=laborWorkbookData({Sheets:{12:sheet}},p().contract,utils);
    if(change)return [data.installments.length,data.issues.length];
    const parsed=parseLaborImport(data);
    return [parsed.changes[0].budget,parsed.changes[0].jobs[0].after,parsed.detailsByInstallment[12][0].installment_quantity,
     parsed.detailsByInstallment[12][0].ref];
   }
   const results=[run(1,2),run(31,6),run(1,2,'badTotal'),run(31,6,'duplicate')];
   const lines=['งวดที่ 12.123  จำนวนเงิน 1,250.00 บาท','- ฉาบผนัง'];
   const [group]=parseContract(contractDraft(lines));
   return {results,group};
  });
  assert.deepEqual(checked.results,[[3000,1000,33.3333333,'12!D5'],[3000,1000,33.3333333,'12!H35'],[0,1],[0,1]]);
  assert.equal(checked.group.n,'12.123');assert.equal(checked.group.price,1250);
  await page.evaluate(async()=>{
   window.pdfjsLib={getDocument:()=>({promise:Promise.resolve({numPages:2,getPage:async n=>({
    getTextContent:async()=>({items:n===2?[]:[{str:'งวดที่ 12.123 จำนวนเงิน 1,250.00 บาท',hasEOL:true},{str:'- ฉาบผนัง',hasEOL:true}]})
   })})})};
   await readContract(new File(['fixture'],'document.pdf'));
  });
  assert.equal(await page.inputValue('#draftContract'),'งวด 12.123 | 1,250.00\nฉาบผนัง');
  assert.equal(await page.locator('script[src*=tesseract]').count(),0);
  assert.match(await page.innerText('#review'),/หน้า 2/);
  assert.equal(await page.isDisabled('#acceptContract'),true);
  await click('#review [type=checkbox]');
  assert.equal(await page.isEnabled('#acceptContract'),true);
  assert.deepEqual(await page.evaluate(()=>[
   planQuantityText('12.555000 ตร.ม. + 1,234.567891 ม.'),planQuantityText('1e-7 ม.'),planQuantityText('43.006ตร.ม.'),
   quantityText(0),quantityText(.008),planQuantityText('12.1.12345'),money(24.5),money(-132.756)
  ]),['12.56 ตร.ม. + 1,234.57 ม.','<0.01 ม.','43.01ตร.ม.','0','0.01','12.1.12345','24.5','-132.76']);
  await tab(3);
  assert.match(await page.innerText('#rawStats'),/66\.67 ตร\.ม\./); // full precision, not 33.33 + 33.33
  const raw=await page.locator('.raw-table tbody tr').first().locator('td').allTextContents();
  assert.deepEqual(raw.slice(2,10),['1,234.57','33.33','ตร.ม.','30.12','1,000','70','700','3,000']);
  assert.match(raw[0],/1\.12345/);
  await click('[data-record="0"]');
  assert.match(await page.innerText('.raw-record'),/1,234\.57/);
  assert.doesNotMatch(await page.innerText('.raw-record'),/33\.333|30\.123/);
  await click('.raw-record button');
  const csv=await page.evaluate(()=>rawCsv('source',rawSourceData(p().contract)).text());
  assert.match(csv,/33\.3333333/);assert.match(csv,/30\.123456789/);
  await click('[data-raw-view="tasks"]');
  assert.match(await page.innerText('#rawResults'),/33\.33 ตร\.ม\./);
  await tab(2);
  const print=await page.evaluate(()=>timeline(true));
  assert.match(print,/33\.33 ตร\.ม\./);assert.match(print,/72\.57/);
  assert.doesNotMatch(print,/33\.33333|72\.56789|501\.23567/);
  await click('[data-report-task="quantity"]');
  assert.equal(await input('[name=quantity]'),'33.33');
  await page.selectOption('[name=preset]','0');
  assert.equal(await input('[name=quantity]'),'33.33');
  await click('.report-task-editor .crew-save');
  assert.equal(await page.evaluate(()=>cfg()['12.1qty']),'33.3333333');
  await click('[data-report-task="progress"]');
  assert.equal(await input('[name=progress]'),'72.57');
  await click('.report-task-editor .crew-save');
  assert.equal(await page.evaluate(()=>day()['progress12.1']),'72.567891');
  await click('[data-machine-day="2027-02-15"]');
  assert.equal(await input('.machine-editor [name=amount]'),'501.24');
  await click('.machine-editor .crew-save');
  assert.equal(await page.evaluate(()=>day().machine),'501.23567');
  assert.equal(await page.evaluate(()=>day().closed),true);
  await click('[data-wage-budget="12"]');
  assert.equal(await input('[data-job-share]'),'33.33');
  await click('.wage-dialog .crew-save');
  assert.equal(await page.evaluate(()=>Number(cfg()['12.1labor'])),1000);
  await tab(0);await click('[data-add-split="12"]');
  await click('[data-split-group="0"]');
  await click('[data-edit-source]');
  assert.equal(await input('.source-editor [name=quantity]'),'1234.57');
  assert.equal(await input('.source-editor [name=labor_unit_100]'),'30.12');
  await click('.source-editor .crew-save');
  await click('[data-line]');
  assert.equal(await input('[data-line-quantity]'),'33.33');
  await click('.split-dialog .crew-save');
  assert.deepEqual(await page.evaluate(()=>p().laborDetails[12][0]),sample);
  assert.equal(await page.evaluate(()=>p().splits[0].items[0].quantity),sample.installment_quantity);
  assert.equal(await page.evaluate(()=>p().splits[0].labor),100000);
  await click('[data-edit-split="12.1"]');
  await click('[data-split-group="0"]');
  assert.equal(await input('[data-line-quantity]'),'33.33');
  await click('[data-edit-source]');
  await page.fill('.source-editor [name=installment_quantity]','100.12345');
  await page.locator('.source-editor [name=installment_quantity]').blur();
  assert.equal(await input('.source-editor [name=installment_quantity]'),'100.12');
  const full=100.12345*sample.labor_unit_100;
  assert.equal(await input('.source-editor [name=labor100]'),full.toFixed(2));
  assert.ok(Math.abs(await page.evaluate(()=>Number(numericValue(document.querySelector('.source-editor [name=labor100]'))))-full)<1e-9);
  await click('.source-editor [type=button]');await click('[data-close-split]');
  await tab(2);await click('[data-report-task="progress"]');
  await page.fill('[name=progress]','17.987654');
  await page.locator('[name=progress]').blur();
  assert.equal(await input('[name=progress]'),'17.99');
  await click('.report-task-editor .crew-save');
  assert.equal(await page.evaluate(()=>day()['progress12.1']),'17.987654');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS · raw, CSV, print, task, machine, wage and split precision without remote services');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
