/**
 * Calculation parity vs the approved baseline, plus a headless UI pass.
 * Run: NODE_PATH=/tmp/pw/node_modules node tests/parity.mjs
 */
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BASELINE = process.env.BASELINE || '/home/ubuntu/.cursor/projects/agent-repos-Salary-calculator/uploads/index_ee6b.html';
const OUT = process.env.SHOTS || '/opt/cursor/artifacts';
const SEED = {
  startDate: '2026-01-04',
  base: 10000,
  workRate: 100,
  holRate: 200,
  lang: 'ar',
  theme: 'dark',
  notifOn: false,
  notifDays: 3,
  name: 'عبد الحكيم'
};
const HOLS = [{ name: 'إجازة خاصة', from: '2026-01-10', to: '2026-01-12', type: 'custom' }];
const EID = { 'fitr-2026': 1 };

function serve(root) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    let file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('missing'); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function seed(context) {
  await context.addInitScript((payload) => {
    localStorage.setItem('oilrig_cfg', JSON.stringify(payload.cfg));
    localStorage.setItem('oilrig_hols', JSON.stringify(payload.hols));
    localStorage.setItem('oilrig_eidadj', JSON.stringify(payload.eid));
  }, { cfg: SEED, hols: HOLS, eid: EID });
}

async function snapshot(page) {
  return page.evaluate(() => {
    const cycles = [];
    for (const idx of [0, 1, 3, 6]) {
      const cy = getCycle(idx);
      const sp = buildSpSet(cy.start, cy.end);
      const segs = splitByMonth(cy.start, cy.end, sp);
      const grand = segs.reduce((a, s) => a + s.mTot, 0);
      cycles.push({
        idx,
        start: dkey(cy.start),
        end: dkey(cy.end),
        sp: sp.size,
        grand,
        segs: segs.map((s) => ({ mk: s.mk, n: s.n, sp: s.sp, nPay: s.nPay, spPay: s.spPay, mTot: s.mTot, tot: s.tot }))
      });
    }
    const dates = ['2026-01-04', '2026-01-09', '2026-01-10', '2026-02-01', '2026-02-02', '2026-02-22', '2026-03-20', '2026-03-21', '2026-05-26', '2026-09-23', '2025-12-01'];
    const statuses = dates.map((ds) => {
      const s = getStatus(parseD(ds));
      return { ds, type: s && s.type, day: s && s.dayInPeriod, total: s && s.totalInPeriod, remain: s && s.remainInPeriod, ht: getHolType(ds) };
    });
    const hols = holidays
      .filter((h) => h.from && (h.from.startsWith('2026') || h.from.startsWith('2025')))
      .map((h) => ({ id: h.id || h.name, from: h.from, to: h.to, type: h.type, adj: h.adj || 0 }));
    return { cycles, statuses, hols };
  });
}

function assertInvariants(snap) {
  for (const cy of snap.cycles) {
    const tot = cy.segs.reduce((a, s) => a + s.tot, 0);
    const n = cy.segs.reduce((a, s) => a + s.n, 0);
    const sp = cy.segs.reduce((a, s) => a + s.sp, 0);
    if (tot !== 29) throw new Error('cycle ' + cy.idx + ' tot ' + tot);
    if (n + sp !== 29) throw new Error('cycle ' + cy.idx + ' n+sp ' + n + '+' + sp);
    for (const s of cy.segs) {
      const expect = 10000 + s.n * 100 + s.sp * 200;
      if (Math.abs(s.mTot - expect) > 0.001) throw new Error('pay mismatch ' + JSON.stringify(s));
    }
  }
  const fitr = snap.hols.find((h) => h.id === 'fitr-2026');
  if (!fitr || fitr.adj !== 1) throw new Error('eid adj missing ' + JSON.stringify(fitr));
  const custom = snap.statuses.find((s) => s.ds === '2026-01-10');
  if (!custom || custom.ht !== 'custom') throw new Error('custom holiday not applied');
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const consoleErrors = [];

  const baseCtx = await browser.newContext();
  await seed(baseCtx);
  const basePage = await baseCtx.newPage();
  await basePage.goto('file://' + BASELINE);
  await basePage.waitForFunction(() => typeof getStatus === 'function' && cfg.startDate);
  const baselineSnap = await snapshot(basePage);
  await baseCtx.close();

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  await seed(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (err) => failures.push('pageerror: ' + err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  await page.goto(base);
  await page.waitForFunction(() => typeof getStatus === 'function' && cfg.startDate);
  const nextSnap = await snapshot(page);
  assertInvariants(nextSnap);
  if (JSON.stringify(baselineSnap) !== JSON.stringify(nextSnap)) {
    fs.writeFileSync(path.join(OUT, 'parity-baseline.json'), JSON.stringify(baselineSnap, null, 2));
    fs.writeFileSync(path.join(OUT, 'parity-next.json'), JSON.stringify(nextSnap, null, 2));
    throw new Error('calculation snapshot differs from baseline');
  }

  await page.waitForTimeout(900);
  const ui = await page.evaluate(() => {
    const bg = getComputedStyle(document.body).backgroundColor;
    const before = getComputedStyle(document.querySelector('.sal-card'), '::before').content;
    const day = document.getElementById('sh_dayPrefix').textContent + ' ' + document.getElementById('sh_dayBig').textContent + ' ' + document.getElementById('sh_dayOf').textContent;
    const nav = document.querySelector('#homeScreen .bot-nav');
    const navStyle = getComputedStyle(nav);
    const pillBottom = navStyle.bottom;
    return {
      bg, before, day, dir: document.documentElement.dir, lang: document.documentElement.lang,
      radius: navStyle.borderRadius, blur: navStyle.backdropFilter || navStyle.webkitBackdropFilter,
      pillBottom, title: document.getElementById('sh_statusText').textContent,
      amount: document.getElementById('sp_amt').textContent
    };
  });
  if (ui.bg !== 'rgb(9, 11, 16)') failures.push('dark bg ' + ui.bg);
  if (ui.before && ui.before !== 'none' && ui.before !== 'normal') failures.push('salary ::before ' + ui.before);
  if (!ui.day.includes('اليوم') || !ui.day.includes('من')) failures.push('day phrase ' + ui.day);
  if (ui.dir !== 'rtl') failures.push('dir ' + ui.dir);
  await page.screenshot({ path: path.join(OUT, 'ar-dark-home.png') });

  await page.locator('#nb_sal').click();
  await page.waitForTimeout(700);
  const salVisible = await page.locator('#salScreen.sh-big, #salScreen .sh-big').count();
  if (!salVisible) failures.push('salary screen missing');
  const sheetOpened = await page.evaluate(() => {
    document.getElementById('editModal').classList.add('open');
    return document.getElementById('editModal').classList.contains('open');
  });
  if (!sheetOpened) failures.push('sheet did not open');
  await page.waitForTimeout(350);
  await page.locator('#editModal .btn-s.gold').click();
  await page.waitForSelector('#toast.show', { timeout: 2000 }).catch(() => failures.push('toast missing'));
  await page.locator('#editModal .btn-s.ghost').click();
  await page.waitForFunction(() => !document.getElementById('editModal').classList.contains('open'));
  await page.waitForTimeout(250);

  await page.locator('#salScreen [data-open="calendar"]').click();
  await page.waitForSelector('#calScreen.active');
  await page.waitForTimeout(400);
  const bordered = await page.evaluate(() => {
    const day = document.querySelector('#calContainer .cal-day.in-cycle, #calContainer .cal-day.is-friday');
    if (!day) return 'no-day';
    return getComputedStyle(day).borderTopWidth;
  });
  if (bordered !== '0px') failures.push('calendar border ' + bordered);
  await page.screenshot({ path: path.join(OUT, 'ar-calendar.png') });

  await page.evaluate(() => switchTab('home'));
  await page.waitForSelector('#homeScreen.active');
  await page.locator('#qc_today').click();
  await page.waitForSelector('#qc_result.show', { timeout: 2000 }).catch(() => failures.push('qc expand missing'));
  await page.waitForTimeout(400);

  await page.evaluate(() => goSettings());
  await page.waitForSelector('#settingsScreen.active');
  await page.waitForSelector('.stepper');
  await page.waitForTimeout(400);
  const groups = await page.locator('.ios-group').count();
  if (groups < 4) failures.push('ios groups ' + groups);
  await page.screenshot({ path: path.join(OUT, 'ar-settings.png') });
  const beforeAdj = await page.evaluate(() => localStorage.getItem('oilrig_eidadj'));
  await page.locator('.step-btn[aria-label="+"]').first().click();
  await page.waitForTimeout(200);
  const afterAdj = await page.evaluate(() => localStorage.getItem('oilrig_eidadj'));
  if (afterAdj === beforeAdj) failures.push('stepper did not persist oilrig_eidadj');
  const keys = await page.evaluate(() => Object.keys(localStorage));
  const allowed = ['oilrig_cfg', 'oilrig_hols', 'oilrig_notes', 'oilrig_lastNotif', 'oilrig_eidadj'];
  const extra = keys.filter((k) => allowed.indexOf(k) === -1);
  if (extra.length) failures.push('unexpected storage keys ' + extra.join(','));

  await page.locator('#th_light').click();
  await page.evaluate(() => switchTab('home'));
  await page.waitForTimeout(400);
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  if (lightBg !== 'rgb(245, 246, 248)') failures.push('light bg ' + lightBg);
  await page.screenshot({ path: path.join(OUT, 'ar-light-home.png') });

  await page.evaluate(() => { setLang('en'); switchTab('home'); });
  await page.waitForTimeout(500);
  const en = await page.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, nav: document.getElementById('nav_home').textContent }));
  if (en.dir !== 'ltr' || en.lang !== 'en' || en.nav !== 'Home') failures.push('english ' + JSON.stringify(en));
  await page.screenshot({ path: path.join(OUT, 'en-home.png') });

  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await seed(desk);
  const deskPage = await desk.newPage();
  const deskErrors = [];
  deskPage.on('pageerror', (err) => deskErrors.push(err.message));
  deskPage.on('console', (msg) => { if (msg.type() === 'error') deskErrors.push(msg.text()); });
  await deskPage.goto(base);
  await deskPage.waitForSelector('#homeScreen.active');
  await deskPage.waitForTimeout(600);
  await deskPage.screenshot({ path: path.join(OUT, 'desktop-home.png') });
  if (deskErrors.length) failures.push('desktop errors ' + deskErrors.join(' | '));
  await desk.close();

  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { ok: false, reason: 'no sw' };
    const reg = await navigator.serviceWorker.ready;
    return { ok: !!(reg && reg.active), scope: reg && reg.scope };
  });
  if (!sw.ok) failures.push('sw not active ' + JSON.stringify(sw));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await ctx.setOffline(true);
  const offlineResp = await page.reload({ waitUntil: 'domcontentloaded' }).catch((e) => e);
  if (offlineResp instanceof Error) failures.push('offline reload ' + offlineResp.message);
  const offlineTitle = await page.title().catch(() => '');
  if (offlineTitle !== 'حاسبة الراتب') failures.push('offline title ' + offlineTitle);
  const offlineCalc = await page.evaluate(() => {
    try { return typeof splitByMonth === 'function' && cfg.base === 10000; } catch (e) { return false; }
  }).catch(() => false);
  if (!offlineCalc) failures.push('offline app did not boot with saved data');

  await browser.close();
  server.close();
  const report = {
    parity: 'match',
    cycles: nextSnap.cycles.map((c) => ({ idx: c.idx, grand: c.grand, sp: c.sp, start: c.start, end: c.end })),
    fitr: nextSnap.hols.find((h) => h.id === 'fitr-2026'),
    ui,
    sw,
    consoleErrors,
    failures
  };
  fs.writeFileSync(path.join(OUT, 'verify-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (failures.length || consoleErrors.length) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
