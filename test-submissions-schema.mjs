// Submission schema, Site Data manifest, form, Sheet sync, config and browser behavior. Run after `node build.mjs`.
import { fs, os, path, http, execFileSync, execSync, FIELDS, COLLECTION, HONEYPOT, RATE_LIMIT, manifest, OWNER_NAME, root, dist, fail, skip, section, expect, html, at, good, finish } from './test-submissions-helpers.mjs';

// ---------- manifest
section('submissions: Site Data manifest');
{
  const m = manifest();
  const built = JSON.parse(fs.readFileSync(path.join(dist, '.herenow/data.json'), 'utf8'));
  expect(JSON.stringify(built) === JSON.stringify(m), 'dist/.herenow/data.json matches the schema module');
  const cols = Object.keys(m.collections);
  const c = m.collections[COLLECTION];
  const names = Object.keys(c.fields);
  const reserved = ['id', 'site_slug', 'collection', 'data', 'status', 'created_at', 'updated_at', 'created_by_account_id'];
  expect(cols.length <= 10 && cols.every((n) => /^[a-z][a-z0-9_]{0,63}$/.test(n)), 'collection names are valid identifiers (max 10)');
  expect(names.length <= 50 && names.every((n) => /^[a-z][a-z0-9_]{0,63}$/.test(n)) && !names.some((n) => reserved.includes(n)), `${names.length} fields, valid names, none reserved (max 50)`);
  expect(c.access.read === 'owner' && c.access.insert === 'public' && c.access.update === 'owner' && c.access.delete === 'owner' && !('publicMutation' in c), 'access: public insert only; read/update/delete owner-only (records hold contact emails)');
  expect(/^\d+\/(hour|minute)\/ip$/.test(c.rateLimit) && c.rateLimit === RATE_LIMIT, `rate limit ${c.rateLimit} (plus the site-wide create cap)`);
  expect(FIELDS.every((f) => names.includes(f.name)) && c.fields.contact_email.type === 'email', 'every form field is declared; email typed');
  expect(Object.values(c.fields).filter((f) => f.type === 'url').every((f) => JSON.stringify(f.allowedProtocols) === '["https"]'), 'URL fields allow https only');
  expect(Buffer.byteLength(JSON.stringify(m)) < 64 * 1024, 'manifest under 64 KB');
}

// ---------- form page (static)
section('submissions: form page');
{
  if (!html) fail('dist/submit/index.html missing');
  const missing = [], unlabeled = [], reqBad = [];
  for (const f of FIELDS.filter((x) => x.kind !== 'honeypot')) {
    if (f.kind === 'platforms') { if (!new RegExp(`<fieldset[^>]*data-group="${f.name}"[\\s\\S]*?<legend>`).test(html)) missing.push(f.name); continue; }
    const el = (html.match(new RegExp(`<(input|select|textarea)[^>]*\\bname="${f.name}"[^>]*>`)) || [])[0];
    if (!el) { missing.push(f.name); continue; }
    const id = (el.match(/\bid="([^"]+)"/) || [])[1];
    if (!id || !html.includes(`<label for="${id}">`)) unlabeled.push(f.name);
    if (/\srequired(\s|>)/.test(el) !== !!f.required) reqBad.push(f.name);
    if (f.maxLength && f.kind !== 'checkbox' && f.kind !== 'select' && !el.includes(`maxlength="${f.maxLength}"`)) reqBad.push(`${f.name} maxlength`);
  }
  expect(!missing.length, `every spec field is on the form${missing.length ? ` (missing: ${missing})` : ` (${FIELDS.length - 1} fields)`}`);
  expect(!unlabeled.length, `every control has a <label for>${unlabeled.length ? ` (unlabeled: ${unlabeled})` : ''}`);
  expect(!reqBad.length, `required/maxlength match the schema${reqBad.length ? ` (${reqBad})` : ''}`);
  const hp = (html.match(/<div class="hp-field" aria-hidden="true">[\s\S]*?<\/div>/) || [''])[0];
  expect(/name="hp_website"/.test(hp) && /tabindex="-1"/.test(hp) && /autocomplete="off"/.test(hp) && !/required/.test(hp), 'honeypot: aria-hidden wrapper, tabindex -1, autocomplete off, not required');
  expect(/<form[^>]*novalidate[^>]*data-endpoint="\.\.\/\.herenow\/data\/submissions"/.test(html), 'form posts to the same-site Site Data endpoint (relative URL)');
  for (const t of ['invite only', 'Google Photos', 'at least one link']) if (!html.includes(t)) fail(`setup basics missing "${t}"`);
  expect(!/here\.now/i.test(html.replace(/<link rel="canonical"[^>]*>|<meta property="og:[^>]*>|<meta name="twitter:[^>]*>/g, '')), 'form copy names no hosting provider or site slug');
  expect(!new RegExp(OWNER_NAME, 'i').test(html.replace(/JadaE/g, '')), 'no owner name on the form');
  const pages = ['index.html', ...fs.readdirSync(path.join(dist, 'apps')).map((a) => `apps/${a}/index.html`), 'submit/index.html'];
  const STRIP_CANON = /<link rel="canonical"[^>]*>|<meta property="og:url"[^>]*>/g;
  const FORM_HREF = /(?:^|\/)submit\/?(?:index\.html)?$/;
  const HEADER_SUBMIT = (rel) => `<a class="btn header-submit" href="${rel}submit/index.html">Submit an app</a>`;
  const HEADER_SUBMIT_HERE = (rel) => `<a class="btn header-submit" href="${rel}submit/index.html" aria-current="page">Submit an app</a>`;
  const FOOTER_SUBMIT = (rel) => `<a href="${rel}submit/index.html">Submit an app</a>`;
  const HOME_SUBMIT = '<p class="add-app"><a class="btn" href="/submit/">Submit an app</a></p>';
  const formAnchors = (html) => [...html.replace(STRIP_CANON, '').matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)]
    .map((m) => m[0])
    .filter((a) => FORM_HREF.test(((a.match(/\bhref="([^"]*)"/) || [])[1] || '').split(/[?#]/)[0]) || /Submit an app|Request an app/.test(a));
  const expectedLinks = (p) => {
    const rel = p === 'index.html' ? '' : p === 'submit/index.html' ? '../' : '../../';
    return p === 'submit/index.html' ? [HEADER_SUBMIT_HERE(rel), FOOTER_SUBMIT(rel)]
      : [HEADER_SUBMIT(rel), FOOTER_SUBMIT(rel)];
  };
  let formLinkOk = true;
  const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  if (home.includes(HOME_SUBMIT) || /class="add-app"/.test(home)) { fail('index.html: the Submit an app button under the app list must be gone'); formLinkOk = false; }
  for (const p of pages) {
    const links = formAnchors(fs.readFileSync(path.join(dist, p), 'utf8'));
    const want = expectedLinks(p);
    if (links.length !== want.length || links.some((a, i) => a !== want[i])) { fail(`${p}: form should be linked only from the header button and the footer link (both relative links to the form), got ${JSON.stringify(links)}`); formLinkOk = false; }
  }
  expect(formLinkOk, 'form is linked only from the header button and the footer link (both relative links to the form); home-page button under the app list is gone');
  expect(!fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8').includes('/submit/'), 'form is not in the sitemap');
  expect(/<meta name="robots" content="noindex">/.test(html), 'form page is noindex');
  expect(/okay first/i.test(html), 'form says apps need the store owner\'s okay first');
}

// ---------- Google Sheet sync script (tools/sheets-sync.gs, runs in the owner's own Apps Script)
section('submissions: sheet sync script');
{
  const vm = await import('node:vm');
  const src = fs.readFileSync(path.join(root, 'tools/sheets-sync.gs'), 'utf8');
  const ctx = {}; vm.createContext(ctx); vm.runInContext(src, ctx);
  const names = FIELDS.filter((f) => f.kind !== 'honeypot').map((f) => f.name);
  expect(JSON.stringify([...ctx.FIELDS]) === JSON.stringify(names) && ctx.HONEYPOT === HONEYPOT, 'sheet columns match the form fields');
  const seen = { old1: true };
  const rows = ctx.newRows_([{ id: 'old1', data: {} }, { id: 'n1', created_at: 'x', data: { app_name: '=HYPERLINK("http://evil")', summary: '+1', dev_name: 'A'.repeat(9000) } }, { id: 'n2', data: { [HONEYPOT]: 'bot' } }, { id: 7, data: {} }, null], seen);
  expect(rows.length === 1 && rows[0][0] === 'n1' && rows[0].length === names.length + 2, 'one new row; seen IDs, honeypot hits and bad records skipped');
  const col = (n) => rows[0][2 + names.indexOf(n)];
  expect(col('app_name').startsWith("'=") && col('summary') === "'+1" && col('dev_name').length === 5000, 'cells are plain text: formulas neutralized, length capped');
  expect(ctx.newRows_([{ id: 'n1', data: {} }], seen).length === 0, 'no duplicate rows on the next run');
  const bypasses = [' =HYPERLINK("x")', '\n=1', '\t=1', '\r=1', '\u00a0=1', '\u200b=1', '\ufeff=1', '\u3000=1', '\uff1dIMPORTXML("x")', '\uff0b1', '\uff0d1', '\uff20x', '=1', '+1', '-1', '@x'];
  expect(bypasses.every((b) => ctx.cell_(b).startsWith("'")), 'leading space, newline, NBSP, zero-width, BOM, fullwidth = + - @ are all prefixed');
  expect(ctx.cell_('My App') === 'My App' && ctx.cell_('0123') === '0123', 'normal text is unchanged');
  expect(ctx.newRows_([{ id: '', data: {} }, { id: 'a b', data: {} }, { id: 'x'.repeat(65), data: {} }], {}).length === 0, 'empty or odd record IDs skipped');
  expect(/^\/\*\* @OnlyCurrentDoc \*\//.test(src) && /setNumberFormat\('@'\)[\s\S]*setValues/.test(src), 'script limited to this Sheet; rows written as plain text');
  expect(!/[A-Za-z0-9_-]{32,}/.test(src.replace(/https?:\/\/\S+/g, '')) && !/\.here\.now/.test(src), 'script holds no keys or site slug');
}

// ---------- config
section('submissions: config');
{
  const ex = JSON.parse(fs.readFileSync(path.join(root, 'config.example.json'), 'utf8')).submissions || {};
  expect(ex.approver && ex.licenseRequired === false && ex.reservedIds?.from === 'JCA-0001' && ex.reservedIds?.to === 'JCA-0005' && ex.frontOfficeEmail === 'TBD', 'config.example.json defaults: approver, licenseRequired false, JCA-0001..0005 reserved, frontOfficeEmail TBD');
  expect(Array.isArray(ex.privateTerms) && !ex.privateTerms.length, 'private terms live only in config.local.json');
  let ignored = false; try { ignored = !!execSync('git check-ignore config.local.json', { cwd: root }).toString().trim(); } catch {}
  let tracked = ''; try { tracked = execSync('git ls-files config.local.json', { cwd: root }).toString().trim(); } catch {}
  expect(ignored && !tracked, 'config.local.json is gitignored and untracked');
}

// ---------- browser: client validation, honeypot, POST
section('submissions: form in a browser');
const chrome = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
let pw = null; try { pw = await import('playwright-core'); } catch {}
const axePath = path.join(root, 'node_modules/axe-core/axe.min.js');
if (!pw || !chrome || !fs.existsSync(axePath)) skip('playwright-core / axe-core / Chrome not available');
else {
  const posts = []; let reply = 201;
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === `/.herenow/data/${COLLECTION}`) {
      let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { posts.push({ method: req.method, headers: req.headers, body: b }); res.writeHead(reply, { 'content-type': 'application/json' }); res.end(reply < 300 ? '{"record":{"id":"r1"}}' : '{"error":"rate_limit_exceeded"}'); });
      return;
    }
    let f = path.join(dist, decodeURIComponent(u.pathname)); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(dist) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/submit/`;
  const browser = await pw.chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const fill = async (p, d) => {
    for (const [k, v] of Object.entries(d)) {
      if (k === 'platforms') { for (const x of v.split(',')) await p.check(`#f-platforms-${x}`); continue; }
      const sel = `[name="${k}"]`;
      if (typeof v === 'boolean') { if (v) await p.check(sel); continue; }
      if (await p.$eval(sel, (e) => e.tagName) === 'SELECT') await p.selectOption(sel, v); else await p.fill(sel, v);
    }
  };
  const sample = (() => { const d = { ...good().data }; for (const k of ['form_version']) delete d[k]; return d; })();
  try {
    // 1. empty submit: errors, summary focused, no POST; axe clean in the error state, both themes
    let p = await browser.newPage();
    await p.goto(url);
    await p.click('button[type=submit]');
    const st = await p.evaluate(() => ({ shown: !document.getElementById('error-summary').hidden, focus: document.activeElement.id, items: document.querySelectorAll('#error-summary li').length, invalid: document.querySelectorAll('[aria-invalid=true]').length }));
    const reqCount = FIELDS.filter((f) => f.required).length + 1; // + the one-link rule
    expect(st.shown && st.focus === 'error-summary' && st.items === reqCount && st.invalid >= reqCount && posts.length === 0, `empty submit: error summary focused with ${st.items}/${reqCount} required-field errors, fields marked aria-invalid, nothing sent`);
    await p.evaluate(fs.readFileSync(axePath, 'utf8')); // evaluate, not addScriptTag: the pages' CSP blocks injected inline scripts
    for (const theme of ['dark', 'light']) {
      await p.evaluate((t) => { if (t === 'light') document.documentElement.setAttribute('data-theme', 'light'); else document.documentElement.removeAttribute('data-theme'); }, theme);
      const v = (await p.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } }))).violations;
      expect(!v.length, `axe clean with errors showing (${theme})${v.length ? `: ${v.map((x) => x.id).join(', ')}` : ''}`);
    }
    // error link moves focus to the field
    await p.click('#error-summary li:first-child a');
    expect(await p.evaluate(() => document.activeElement.id) === 'f-dev_name', 'error summary links move focus to the field');
    // 2. invalid values: bad email, http link
    await fill(p, { ...sample, contact_email: 'not-an-email', download_page_url: 'http://example.com/a' });
    await p.click('button[type=submit]');
    const errs = await p.$$eval('#error-summary li', (l) => l.map((x) => x.textContent));
    expect(posts.length === 0 && errs.some((e) => /email/i.test(e)) && errs.some((e) => /https/.test(e)), `format checks block the send (${errs.length} errors)`);
    await p.close();
    // 3. valid submit: one POST with the right fields and an Idempotency-Key, no honeypot key
    p = await browser.newPage(); await p.goto(url);
    await fill(p, sample);
    await p.click('button[type=submit]');
    await p.waitForFunction(() => /Thanks/.test(document.getElementById('form-status').textContent));
    const body = posts[0] && JSON.parse(posts[0].body);
    const want = Object.keys(sample).filter((k) => sample[k] !== '' && sample[k] !== undefined);
    expect(posts.length === 1 && posts[0].method === 'POST' && posts[0].headers['idempotency-key'] && posts[0].headers['content-type'] === 'application/json', 'valid submit sends exactly one JSON POST with an Idempotency-Key');
    expect(body && want.every((k) => String(body[k]) === String(sample[k])) && !(HONEYPOT in body) && body.form_version === 1 && body.under_construction === false, 'posted record has every filled field, booleans, form_version, and no honeypot key');
    await p.close();
    // 4. honeypot filled (a bot): looks like success, nothing sent
    p = await browser.newPage(); await p.goto(url);
    await fill(p, sample);
    await p.evaluate(() => { document.querySelector('[name=hp_website]').value = 'http://spam.example'; });
    await p.click('button[type=submit]');
    const msg = await p.textContent('#form-status');
    expect(posts.length === 1 && /Thanks/.test(msg), 'honeypot filled: shows "Thanks", sends nothing');
    const hpBox = await p.$eval('[name=hp_website]', (e) => { const r = e.getBoundingClientRect(); return [r.right < 0 || r.width <= 1, e.tabIndex]; });
    expect(hpBox[0] && hpBox[1] === -1, 'honeypot is off-screen and out of the tab order');
    await p.close();
    // 5. server rate limit (429) shows a clear message and re-enables the button
    reply = 429; p = await browser.newPage(); await p.goto(url);
    await fill(p, sample); await p.click('button[type=submit]');
    await p.waitForFunction(() => /Too many/.test(document.getElementById('form-status').textContent));
    expect(!(await p.isDisabled('button[type=submit]')), '429 from Site Data: "Too many submissions" message, button usable again');
    await p.close();
    // 6. phones
    for (const dev of ['iPhone 13', 'Pixel 7']) {
      const ctx = await browser.newContext({ ...pw.devices[dev] }); const mp = await ctx.newPage(); await mp.goto(url);
      const over = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(!over, `${dev}: form fits the screen (no sideways scroll)`); await ctx.close();
    }
    // 7. JC-8 page with a real edit link: axe clean in both themes
    if (!globalThis.__jc8Out) {
      globalThis.__jc8Out = fs.mkdtempSync(path.join(os.tmpdir(), 'aipp-jc8-'));
      execFileSync('node', ['build.mjs'], { cwd: root, env: { ...process.env, OUT_DIR: globalThis.__jc8Out, FRONT_OFFICE_EMAIL: 'frontoffice@example.com' }, stdio: 'ignore' });
    }
    if (globalThis.__jc8Out) {
      const ep = await browser.newPage();
      const ef = fs.readdirSync(path.join(globalThis.__jc8Out, 'apps'))[0];
      await ep.goto(`file://${path.join(globalThis.__jc8Out, 'apps', ef, 'index.html')}`);
      await ep.evaluate(fs.readFileSync(axePath, 'utf8'));
      for (const theme of ['dark', 'light']) {
        await ep.evaluate((t) => { if (t === 'light') document.documentElement.setAttribute('data-theme', 'light'); else document.documentElement.removeAttribute('data-theme'); }, theme);
        const v = (await ep.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } }))).violations;
        expect(!v.length, `axe clean on an app page with the edit link (${theme})${v.length ? `: ${v.map((x) => x.id).join(', ')}` : ''}`);
      }
      await ep.close();
    }
  } finally { await browser.close(); server.close(); if (globalThis.__jc8Out) fs.rmSync(globalThis.__jc8Out, { recursive: true, force: true }); }
}

finish();
