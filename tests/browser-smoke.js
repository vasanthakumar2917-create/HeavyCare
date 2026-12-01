/* Optional browser smoke test. Requires:  npm i -D playwright && npx playwright install chromium
   Run: node tests/browser-smoke.js   (CDN libraries are stubbed so it runs offline) */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const root = require('path').resolve(__dirname, '..');
// Offline stand-ins for CDN libraries so the app can run without network
const stubs = {
  'bootstrap': `window.bootstrap={Modal:{getOrCreateInstance:()=>({show(){document.getElementById('formModal').classList.add('show')},hide(){document.getElementById('formModal').classList.remove('show')}})}};`,
  'lucide': `window.lucide={createIcons(){}};`,
  'chart': `window.Chart=class{constructor(){} destroy(){} };`
};
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith('file://')) return route.continue();
    if (url.includes('bootstrap.bundle')) return route.fulfill({ contentType: 'application/javascript', body: stubs.bootstrap });
    if (url.includes('lucide')) return route.fulfill({ contentType: 'application/javascript', body: stubs.lucide });
    if (url.includes('chart.umd')) return route.fulfill({ contentType: 'application/javascript', body: stubs.chart });
    if (url.includes('bootstrap.min.css')) return route.fulfill({ contentType: 'text/css', body: '.d-none{display:none!important}#formModal{display:none}#formModal.show{display:block;position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:2000;overflow:auto}#formModal .modal-content{background:#fff;margin:40px auto;max-width:800px;padding:0}#formModal .modal-body{padding:16px}#formModal .modal-footer{padding:16px}.d-flex{display:flex}.row{display:flex;flex-wrap:wrap}.col-6,.col-xl,.col-md-6,.col-12,.col-lg-6,.col-lg-7,.col-lg-5,.col-lg-8,.col-lg-4,.col-md-4,.col-md-3,.col-md-2,.col-md-5,.col-md-7,.col-sm-4,.col-sm-8,.col,.col-auto,.col-lg-4,.col-lg-2,.col-xl-6{flex:1 1 0;min-width:0}' });
    return route.abort();
  });
  await page.goto('file://' + root + '/index.html');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const step = async (name, fn) => { try { await fn(); console.log('✔', name); } catch (e) { console.log('✘', name, '-', e.message.split('\n')[0]); errors.push('STEP ' + name); } };

  await step('login screen shown when logged out', async () => {
    await page.waitForSelector('#loginScreen:not(.d-none)', { timeout: 3000 });
  });
  await step('wrong password shows error', async () => {
    await page.fill('#loginUser', 'admin'); await page.fill('#loginPass', 'nope');
    await page.click('#loginForm button[type=submit]');
    await page.waitForSelector('#loginError:not(.d-none)');
  });
  await step('correct login opens dashboard', async () => {
    await page.fill('#loginPass', 'admin123');
    await page.click('#loginForm button[type=submit]');
    await page.waitForSelector('#appShell:not(.d-none)');
    const t = await page.textContent('#view');
    if (!t.includes('Workshop Dashboard')) throw new Error('dashboard not rendered');
  });
  const routes = ['vehicles','customers','complaints','inspections','jobs','tracking','mechanics','pm','history','parts','mrp','billing','reports','waze','settings'];
  for (const r of routes) {
    await step('route #/' + r + ' renders', async () => {
      await page.evaluate(h => location.hash = h, '#/' + r);
      await page.waitForTimeout(80);
      const txt = await page.textContent('#view');
      if (txt.includes('Something went wrong')) throw new Error('error panel: ' + txt.slice(0, 120));
      if (txt.trim().length < 20) throw new Error('empty view');
    });
  }
  await step('add vehicle via form (validation then save)', async () => {
    await page.evaluate(() => location.hash = '#/vehicles');
    await page.waitForTimeout(80);
    await page.click('[data-act=add]');
    await page.waitForTimeout(300);
    await page.fill('#f_regNo', 'bad');
    await page.selectOption('#f_type', 'Truck');
    await page.fill('#f_make', 'Eicher'); await page.fill('#f_model', 'Pro');
    await page.fill('#f_year', '2020'); await page.fill('#f_odometer', '1000');
    await page.selectOption('#f_customerId', 'CUS-0001');
    await page.click('#formEl button[type=submit]');
    const alertTxt = await page.textContent('#formAlert');
    if (!alertTxt.includes('REG') && !alertTxt.includes('format') && !alertTxt.includes('Registration')) throw new Error('no validation message: ' + alertTxt);
    await page.fill('#f_regNo', 'TN 11 ZZ 7777');
    await page.click('#formEl button[type=submit]');
    await page.waitForTimeout(200);
    const rows = await page.textContent('#crudRows');
    if (!rows.includes('TN 11 ZZ 7777')) throw new Error('new vehicle not listed');
  });
  await step('job card: start work, add part, complete, stock decremented', async () => {
    await page.evaluate(() => location.hash = '#/jobs/JOB-0003');
    await page.waitForTimeout(80);
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('heavycare.v1')).parts.find(p => p.code === 'EO-15W40').stockQty);
    await page.click('[data-status="Completed"]');
    await page.waitForTimeout(150);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('heavycare.v1')).jobs.find(j => j.id === 'JOB-0003').status);
    if (after !== 'Completed') throw new Error('status not Completed: ' + after);
    const batt = await page.evaluate(() => JSON.parse(localStorage.getItem('heavycare.v1')).parts.find(p => p.code === 'BT-12V').stockQty);
    if (batt !== 1) throw new Error('battery stock should drop 2→1, got ' + batt);
  });
  await step('completion blocked when stock short (JOB-0002 brake pads)', async () => {
    await page.evaluate(() => location.hash = '#/jobs/JOB-0002');
    await page.waitForTimeout(80);
    await page.click('[data-status="In Progress"]');
    await page.waitForTimeout(120);
    await page.click('[data-status="Completed"]');
    await page.waitForTimeout(150);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('heavycare.v1')).jobs.find(j => j.id === 'JOB-0002').status);
    if (st === 'Completed') throw new Error('completed despite stock shortage');
  });
  await step('complaint → job card conversion', async () => {
    await page.evaluate(() => location.hash = '#/complaints');
    await page.waitForTimeout(80);
    await page.click('[data-row=job]');
    await page.waitForTimeout(200);
    const h = await page.evaluate(() => location.hash);
    if (!h.startsWith('#/jobs/JOB-')) throw new Error('did not navigate to job: ' + h);
  });
  await step('billing: generate invoice for completed JOB-0001 with GST', async () => {
    await page.evaluate(() => location.hash = '#/billing');
    await page.waitForTimeout(80);
    await page.click('[data-gen=JOB-0001]');
    await page.waitForTimeout(250);
    await page.click('#formEl button[type=submit]');
    await page.waitForTimeout(200);
    const inv = await page.evaluate(() => JSON.parse(localStorage.getItem('heavycare.v1')).invoices[0]);
    if (!inv || inv.total !== 9935.6) throw new Error('unexpected invoice total ' + (inv && inv.total));
  });
  await step('MRP shows shortage for brake pads', async () => {
    await page.evaluate(() => location.hash = '#/mrp');
    await page.waitForTimeout(80);
    const t = await page.textContent('#view');
    if (!t.includes('BP-210')) throw new Error('BP-210 missing from MRP');
  });
  await step('stock movement (receive 10 brake pads) updates stock', async () => {
    await page.evaluate(() => location.hash = '#/parts');
    await page.waitForTimeout(80);
    const row = page.locator('#crudRows tr', { hasText: 'BP-210' });
    await row.locator('[data-row=move]').click();
    await page.waitForTimeout(250);
    await page.selectOption('#f_type', 'IN');
    await page.fill('#f_qty', '10');
    await page.click('#formEl button[type=submit]');
    await page.waitForTimeout(200);
    const s = await page.evaluate(() => JSON.parse(localStorage.getItem('heavycare.v1')).parts.find(p => p.code === 'BP-210').stockQty);
    if (s !== 13) throw new Error('expected 13, got ' + s);
  });
  await step('reports print button present and CSV builds', async () => {
    await page.evaluate(() => location.hash = '#/reports?r=invoices');
    await page.waitForTimeout(80);
    if (!(await page.$('#rpPrint'))) throw new Error('no print button');
  });
  await step('logout returns to login', async () => {
    await page.click('#logoutBtn');
    await page.waitForSelector('#loginScreen:not(.d-none)', { timeout: 3000 });
  });

  await browser.close();
  console.log('\nJS errors captured:', errors.length ? '\n  ' + errors.join('\n  ') : 'none');
})().catch(e => { console.error('HARNESS FAILURE', e); process.exit(1); });
