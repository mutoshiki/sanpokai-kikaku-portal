const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

let BASE = '';

function startDistServer() {
  const root = path.join(process.cwd(), 'dist');
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const assetPath = pathname.replace(/^\/sanpokai-kikaku-portal\/?/, '') || 'index.html';
    const relativePath = assetPath.endsWith('/') ? `${assetPath}index.html` : assetPath;
    const filePath = path.resolve(root, relativePath);
    if (!filePath.startsWith(`${root}${path.sep}`) && filePath !== path.join(root, 'index.html')) {
      response.writeHead(403).end();
      return;
    }
    fs.readFile(filePath, (error, content) => {
      if (error) { response.writeHead(404).end(); return; }
      const extension = path.extname(filePath);
      response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' })[extension] || 'application/octet-stream');
      response.end(content);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    BASE = `http://127.0.0.1:${server.address().port}/sanpokai-kikaku-portal/`;
    resolve(server);
  }));
}

async function run(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: width <= 390 ? 667 : 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__copiedLinks = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { async writeText(value) { window.__copiedLinks.push(value); }, async readText() { return window.__copiedLinks.at(-1) || ''; } } });
  });
  const errors = [];
  const writes = [];
  const admissionSlots = new Map();
  let savedJob = null;
  page.on('pageerror', error => errors.push(error.message));

  await page.route('https://identitytoolkit.googleapis.com/**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ localId: 'browser-smoke-uid', idToken: 'smoke-id-token', refreshToken: 'smoke-refresh-token', expiresIn: '3600' }),
  }));
  await page.route('https://securetoken.googleapis.com/**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ user_id: 'browser-smoke-uid', id_token: 'smoke-id-token', refresh_token: 'smoke-refresh-token', expires_in: '3600' }),
  }));
  await page.route('https://sanpokai-tool-default-rtdb.firebaseio.com/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/status.json')) return route.fulfill({ json: { accepting: true, state: 'ready', dailyCount: 1, dailyLimit: 40 } });
    const slotMatch = url.pathname.match(/\/formMakerV1\/admission\/slots\/(\d+)\.json$/);
    if (slotMatch) {
      if (request.method() === 'PUT') {
        admissionSlots.set(slotMatch[1], request.postDataJSON());
        return route.fulfill({ json: null });
      }
      return route.fulfill({ json: admissionSlots.get(slotMatch[1]) ?? null });
    }
    if (url.pathname.endsWith('/jobs.json')) return route.fulfill({ json: savedJob ? { [savedJob.jobId]: savedJob } : null });
    if (url.pathname.includes('/jobs/')) {
      if (request.method() === 'PUT') {
        writes.push(request.postDataJSON());
        savedJob = { ...request.postDataJSON(), state: 'queued' };
        return route.fulfill({ json: null });
      }
      if (savedJob) {
        savedJob = {
          ...savedJob,
          state: 'completed',
          result: {
            planName: 'ブラウザ検証企画',
            formId: 'FORM-SMOKE',
            formUrl: 'https://docs.google.com/forms/d/FORM-SMOKE/viewform',
            editUrl: 'https://docs.google.com/forms/d/FORM-SMOKE/edit',
            projectId: 'ROOM-SMOKE',
            projectUrl: 'https://mutoshiki.github.io/circle-kikaku-tools/?room=ROOM-SMOKE',
            responseSheetUrl: 'https://docs.google.com/spreadsheets/d/SHEET-SMOKE',
            createdAt: 1792000000000,
          },
        };
      }
      return route.fulfill({ json: savedJob });
    }
    return route.fulfill({ status: 404, json: { error: 'not found' } });
  });

  await page.goto(`${BASE}form-maker/`);
  await page.getByRole('heading', { name: '応募フォームを作成' }).waitFor();
  const optionalDetails = page.getByRole('button', { name: '日程・募集案内を追加（任意）' });
  await optionalDetails.waitFor();
  if (await page.locator('iframe').count()) throw new Error(`${width}px: the form-maker page must not wait on an Apps Script iframe`);
  const lightHeader = await page.locator('.cds--header').evaluate(node => getComputedStyle(node).backgroundColor);
  if (lightHeader !== 'rgb(22, 22, 22)') throw new Error(`${width}px: Carbon header is not black in light mode (${lightHeader})`);
  await page.getByRole('button', { name: /表示設定を開く（現在：端末の設定に合わせる）/ }).click();
  await page.locator('label[for="theme-dark"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.carbonTheme === 'g100');
  const headerBackground = await page.locator('.cds--header').evaluate(node => getComputedStyle(node).backgroundColor);
  if (headerBackground !== 'rgb(22, 22, 22)') {
    const headerInfo = await page.locator('.cds--header').evaluate(node => ({ theme: node.getAttribute('data-carbon-theme'), className: node.className, root: document.documentElement.dataset.carbonTheme, parentBackground: getComputedStyle(node.parentElement).backgroundColor, background: getComputedStyle(node).backgroundColor, variable: getComputedStyle(node).getPropertyValue('--cds-background') }));
    throw new Error(`${width}px: dark theme did not keep the Carbon header black (${JSON.stringify(headerInfo)})`);
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /表示設定を開く（現在：ダーク）/ }).waitFor({ state: 'visible' });
  await optionalDetails.click();
  if (await optionalDetails.getAttribute('aria-expanded') !== 'true') throw new Error(`${width}px: optional event details did not open`);
  await page.getByLabel('企画名').fill('ブラウザ検証企画');
  await page.getByLabel('編集者のメールアドレス').fill('tester@example.com');
  await page.getByLabel('実施日').fill('2026-10-20');
  await page.getByLabel('応募締切日').fill('2026-10-21');
  await page.getByText('応募締切日は実施日以前の日付にしてください。').waitFor();
  if (await page.getByRole('button', { name: '応募フォームを作成' }).isEnabled()) throw new Error(`${width}px: a deadline after the event date must block form creation`);
  await optionalDetails.click();
  if (await optionalDetails.getAttribute('aria-expanded') !== 'true') throw new Error(`${width}px: the date field containing a blocking error must stay reachable`);
  await page.getByText('応募締切日は実施日以前の日付にしてください。').waitFor({ state: 'visible' });
  await page.getByLabel('応募締切日').fill('2026-10-19');
  if (!await page.getByRole('button', { name: '応募フォームを作成' }).isEnabled()) throw new Error(`${width}px: correcting the deadline must allow form creation`);
  if (width <= 390 && !await page.getByRole('button', { name: '応募フォームを作成' }).isVisible()) throw new Error(`${width}px: required inputs and the submit action are not reachable on a short screen`);
  await page.locator('label[for="include-organizer"]').click();
  await page.getByText('氏名未入力 · 企画者 · 車なし').waitFor();
  await page.getByRole('button', { name: '編集', exact: true }).click();
  await page.getByText('企画者は抽選対象外で、参加者に含まれます。').waitFor();
  await page.locator('label[for="include-organizer"]').click();
  await page.getByLabel('企画の説明').fill('合成データです');
  await page.getByRole('button', { name: '応募フォームを作成' }).click();
  await page.getByText('作成を開始しています。フォームができるとここに表示されます。').waitFor();
  await page.getByText('フォームを作成しました').waitFor({ timeout: 7000 });
  await page.locator('.toast-host').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.activeElement?.id === 'form-maker-history-heading');
  if (writes.length !== 1) throw new Error(`${width}px: expected one job creation, received ${writes.length}`);
  if (await page.getByLabel('企画名').count()) throw new Error(`${width}px: completed result should replace the input form`);
  if (await page.locator('.form-maker-job').count()) throw new Error(`${width}px: completed status should be part of the history card`);
  const copyButton = page.getByRole('button', { name: '応募リンクをコピー' });
  await copyButton.waitFor();
  if (!await copyButton.evaluate(node => node.classList.contains('cds--btn--primary'))) throw new Error(`${width}px: copying the application link should be the primary action`);
  await copyButton.click();
  if (await page.evaluate(() => navigator.clipboard.readText()) !== 'https://docs.google.com/forms/d/FORM-SMOKE/viewform') throw new Error(`${width}px: applicant copy action did not copy the response URL`);
  await page.getByText('応募リンクをコピーしました', { exact: true }).waitFor();
  await page.getByRole('button', { name: '幹事用の企画リンクをコピー', exact: true }).click();
  await page.getByText('企画リンクをコピーしました', { exact: true }).waitFor();
  const copiedLinks = await page.evaluate(() => window.__copiedLinks);
  if (copiedLinks.length !== 2 || copiedLinks[1] === copiedLinks[0] || !copiedLinks[1].includes('room=ROOM-SMOKE')) throw new Error(`${width}px: organizer copy action did not copy the project URL (${JSON.stringify(copiedLinks)})`);
  for (const label of ['応募フォームを開く', 'フォームを編集する', '企画ツールを開く', '回答シートを開く']) {
    await page.getByRole('link', { name: new RegExp(label) }).waitFor();
  }
  const matchingHistoryEntries = page.locator('.form-maker-history-list li').filter({ hasText: 'ブラウザ検証企画' });
  if (await matchingHistoryEntries.count() !== 1) throw new Error(`${width}px: completed result should appear exactly once at the top of history`);
  if (await matchingHistoryEntries.getByText('フォームを作成しました').count() !== 0) throw new Error(`${width}px: transient success should not be duplicated inside the history card`);
  if (await page.getByRole('link', { name: /企画ツールを開く（新しいタブ）/ }).getAttribute('target') !== '_blank') {
    throw new Error(`${width}px: project link should leave the form-maker tab open`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) throw new Error(`${width}px: horizontal overflow detected`);
  await page.getByRole('button', { name: '別のフォームを作る' }).waitFor();
  if (errors.length) throw new Error(`${width}px: ${errors.join(' | ')}`);
  await context.close();
}

async function runStorageDenied(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let writes = 0;
  await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', { configurable: true, get() { throw new Error('storage blocked'); } }));
  await page.route('https://identitytoolkit.googleapis.com/**', route => route.fulfill({ status: 200, json: { localId: 'storage-smoke-uid', idToken: 'storage-token', refreshToken: 'storage-refresh', expiresIn: '3600' } }));
  await page.route('https://sanpokai-tool-default-rtdb.firebaseio.com/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/status.json')) return route.fulfill({ json: { accepting: true, state: 'ready' } });
    if (route.request().method() === 'PUT') writes += 1;
    return route.fulfill({ json: null });
  });
  try {
    await page.goto(`${BASE}form-maker/`);
    await page.getByLabel('企画名').fill('保存拒否テスト');
    await page.getByLabel('編集者のメールアドレス').fill('tester@example.com');
    await page.getByRole('button', { name: '応募フォームを作成' }).click();
    await page.getByText('作成状況を保存できませんでした。').waitFor();
    if (writes !== 0) throw new Error('A form request was sent without a persisted idempotency key');
  } finally {
    await context.close();
  }
}

async function runMaintenance(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const writes = [];
  await page.route('https://identitytoolkit.googleapis.com/**', route => route.fulfill({ status: 200, json: { localId: 'maintenance-uid', idToken: 'maintenance-token', refreshToken: 'maintenance-refresh', expiresIn: '3600' } }));
  await page.route('https://sanpokai-tool-default-rtdb.firebaseio.com/**', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/status.json')) return route.fulfill({ json: { accepting: true, state: 'ready', acceptanceMode: 'test' } });
    if (url.pathname.endsWith('/testOwners/maintenance-uid.json')) return route.fulfill({ json: null });
    if (request.method() !== 'GET') writes.push(request.method());
    return route.fulfill({ json: null });
  });
  try {
    await page.goto(`${BASE}form-maker/`);
    await page.getByText('メンテナンス中です').waitFor();
    await page.getByRole('heading', { name: '作成したフォーム' }).waitFor();
    if (await page.getByLabel('企画名').isVisible() !== true) throw new Error('form inputs should remain visible in maintenance mode');
    if (await page.getByRole('button', { name: '応募フォームを作成' }).isEnabled()) throw new Error('non-test browser must not create a form during test intake');
    if (writes.length) throw new Error(`maintenance page attempted Firebase data writes: ${writes.join(',')}`);
  } finally {
    await context.close();
  }
}

(async () => {
  const server = await startDistServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    await run(browser, 390);
    await run(browser, 1280);
    await runStorageDenied(browser);
    await runMaintenance(browser);
    console.log('Form-maker same-origin browser smoke passed at 390px, 1280px, with tab storage denied, and during test-only maintenance.');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exit(1); });
