// Use the isolated test server and fixture defined by the moral template smoke test.
const assert = require('node:assert/strict');
const {chromium}=require('playwright');
async function test() {
  const url=process.env.FACTORY_TEST_URL;
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/);
  const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_TEST_PATH});
  const errors=[];
  const p=await b.newPage({viewport:{width:1365,height:840}});
  p.setDefaultTimeout(10000);
  p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.goto(url+'#series::templates');
    await p.fill('#username','owner');
    await p.fill('#pass',process.env.FACTORY_TEST_PASSWORD);
    await p.click('button[type=submit]');
    await p.click('[data-do="series:moral-demo"]');
    await p.locator("video").waitFor();
    await p.locator("video").evaluate(v=>v.readyState>0?null:new Promise(done=>v.onloadedmetadata=done));
    assert.equal(await p.locator("video").evaluate(v=>v.duration),30);
    await p.click('#dismiss');
    await p.click('[data-do="series:moral"]');
    const form=p.locator('#series-moral');
    await form.locator('[name=title]').fill('ทดสอบเงินทอน');
    await form.locator('summary').click();
    await form.locator('[name=tone]').selectOption({label:'อบอุ่น'});
    await form.locator('[name=setting]').fill('ตลาดสด');
    await form.locator('button[value=draft]').click();
    await p.waitForSelector('[data-do="series:edit:1-th"]');
    await p.click('[data-do="series:edit:1-th"]');
    await p.waitForSelector('.drama-book');
    assert.equal(await p.locator('.drama-scene').count(),3);
    assert.equal(await p.locator('.drama-book details').count(),2);
    for (let i=0;i<3;i++){
      const text=await p.locator('#prompt-'+i).inputValue();
      for (let part of ['CHAR-01','CHAR-02','10 seconds','Negative prompt','9:16']) assert(text.includes(part));
    }
    await p.setViewportSize({width:390,height:844});
    await p.locator('.drama-book details').first().locator('summary').click();
    assert(await p.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await p.click('#dismiss');
    await p.click('[data-do="series:moral"]');
    assert.equal(await p.locator('#series-moral [name=setting]').inputValue(),'ตลาดสด');
    await p.click('#dismiss');
    await p.click('[data-do="series:edit:1-th"]');
    await p.click('[data-do="series:produce-moral:1"]');
    await p.waitForSelector('.series-status');
    assert.deepEqual(errors,[]);
    console.log('PASS gallery, settings, title to draft, standalone prompts, responsive layout, draft to video');
  }catch(e){console.error(errors,await p.locator('body').innerText().then(s=>s.slice(-350)));throw e;}
  finally{await b.close();}
}
test().catch(e=>{console.error(e.message);process.exitCode=1;});
