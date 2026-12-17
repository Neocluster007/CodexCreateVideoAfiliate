// Run only against an isolated, loopback test instance with disposable accounts.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const url = process.env.FACTORY_TEST_URL;
async function run() {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const b = await chromium.launch({executablePath: process.env.CHROME_TEST_PATH, headless:true});
  const errors = [];
  try {
    const p = await b.newPage({viewport:{width:1280,height:850}});
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(8000);
    const login = async (page, username, password) => {
      await page.goto(url+'#users');
      await page.fill('#username', username);
      await page.fill('#pass', password);
      await page.click('[type=submit]');
      await page.waitForSelector('#nav');
    };
    const result = (page,path,body) => page.evaluate(async ([path,body]) => {
      const r = await fetch('/api/'+path, body ? {method:'POST',headers:{'X-Factory':'1','Content-Type':'application/json'},body:JSON.stringify(body)} : {});
      return r.status;
    }, [path,body]);
    assert.equal((await p.request.get(url+'api/state')).status(),401);
    await login(p, 'owner', process.env.FACTORY_TEST_PASSWORD);
    await p.click('[data-do="webuser:create"]');
    const fill = async (name, val) => p.fill('#web-user-form [name='+name+']',val);
    await fill('username','staff');
    await fill('password','staff temporary');
    await fill('confirm','staff temporary');
    await p.click('#web-user-form [type=submit]');
    await p.waitForSelector('.web-user:nth-child(2)');
    const q = await b.newPage();
    await login(q, 'staff','staff temporary');
    await q.waitForURL('**/#home');
    assert.equal(await q.locator('a[href="#users"]').count(),0);
    for (const path of ['users','transfer','network']) assert.equal(await result(q,path,{op:'status'}),403);
    assert.equal(await result(q,'users'),403);
    assert.equal(await result(p,'users'),200);
    await p.click('[data-do^="webuser:edit"]');
    await p.uncheck('[name=enabled]');
    await p.click('#web-user-form [type=submit]');
    await p.getByText('ปิดใช้งาน',{exact:true}).waitFor();
    assert.equal((await q.request.get(url+'api/state')).status(),401);
    await q.close();
    p.once('dialog', d=>d.accept());
    await p.click('[data-do^="webuser:delete"]');
    await p.waitForSelector('.web-user:nth-child(2)',{state:'detached'});
    await p.setViewportSize({width:390,height:844});
    await p.click('[data-do=more]');
    await p.waitForSelector('#modal [data-go=users]');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    await p.click('#modal [data-do="network:logout"]');
    await p.waitForSelector('#username');
    assert.equal((await p.request.get(url+'api/users')).status(),401);
    assert.deepEqual(errors,[]);
    console.log('PASS desktop and mobile sign-in, user management, role enforcement, revocation and logout');
  } finally {await b.close();}
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
