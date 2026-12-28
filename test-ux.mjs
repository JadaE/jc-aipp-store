// Offline tests for the opt-in listing freshness check and the app page placeholder panels.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { checkFreshness, compareVersions, publicVersionUrl } from './tools/check-freshness.mjs';

const root = path.dirname(new URL(import.meta.url).pathname);
let failed = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ': ' + (e && e.message)); }
}
const site = { githubOwner: 'example-owner' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const app = (id, version, extra = {}) => ({ id, repo: id, version, links: { download: null }, ...extra });

console.log();
console.log('listing freshness (offline)');

await test('freshness: numeric version comparison', () => {
  assert.equal(compareVersions('0.0.9', 'v0.0.10'), 1);
  assert.equal(compareVersions('v1.2.0', '1.2'), 0);
  assert.equal(compareVersions('2.0', '1.9.9'), -1);
  assert.equal(compareVersions('0.02', '0.2'), 0);
  assert.equal(compareVersions('Unknown', '1.0'), null);
  assert.equal(compareVersions('1.0', 'latest'), null);
});

await test('freshness: warns only when a listing is behind the latest GitHub Release', async () => {
  const calls = [];
  const releases = {
    behind: { tag_name: 'v1.0.10' },
    same: { tag_name: 'v1.0.2' },
    ahead: { tag_name: 'v1.0.1' },
    draft: { tag_name: 'v9.0.0', draft: true },
    pre: { tag_name: 'v9.0.0', prerelease: true },
  };
  const fetcher = async (url) => {
    calls.push(url);
    const repo = new URL(url).pathname.split('/')[3];
    return releases[repo] ? json(releases[repo]) : json({ message: 'Not Found' }, 404);
  };
  const apps = ['behind', 'same', 'ahead', 'none', 'draft', 'pre'].map((id) => app(id, '1.0.2'));
  const before = JSON.stringify(apps);
  const r = await checkFreshness({ apps, site, fetcher });
  assert.deepEqual(r.warnings, ['behind: listing is behind: listed 1.0.2, latest published v1.0.10']);
  assert.equal(calls[0], 'https://api.github.com/repos/example-owner/behind/releases/latest');
  assert.deepEqual(r.results.filter((x) => x.status === 'skipped').map((x) => x.id), ['none', 'draft', 'pre']);
  assert.equal(JSON.stringify(apps), before);
});

await test('freshness: approved store download derives its public version file; other links are not fetched', async () => {
  const { apps } = JSON.parse(fs.readFileSync(path.join(root, 'data/apps.json'), 'utf8'));
  const stored = apps.find((a) => publicVersionUrl(a));
  assert.ok(stored, 'expected an approved store download');
  const derived = publicVersionUrl(stored);
  assert.equal(derived, new URL('version.json', stored.links.download.url).href);
  const privateUrl = ['https://', 'private-example.', 'here', '.now/secret/App.apk'].join('');
  const other = app('other', '1.0.0', { links: { download: { url: privateUrl } } });
  assert.equal(publicVersionUrl(other), null);
  const calls = [];
  const r = await checkFreshness({
    apps: [{ ...stored, version: '0.0.1' }, other], site,
    fetcher: async (url) => {
      calls.push(url);
      if (url === derived) return json({ versionName: '0.0.2', apkUrl: privateUrl });
      return json({}, 404);
    },
  });
  assert.deepEqual(calls, [derived, 'https://api.github.com/repos/example-owner/other/releases/latest']);
  assert.equal(r.warnings.length, 1);
  assert.ok(r.warnings[0].includes('0.0.2'));
  assert.ok(!JSON.stringify(r).includes('private-example'));
});

await test('freshness: network and response errors become warnings without printing links', async () => {
  const secret = ['https://', 'private-example.', 'here', '.now/secret/'].join('');
  const responses = [
    () => { throw new Error('failed to fetch ' + secret); },
    () => json({ message: secret }, 403),
    () => new Response('not json ' + secret, { status: 200 }),
    () => json({ tag_name: secret }),
  ];
  let i = 0;
  const r = await checkFreshness({
    apps: responses.map((_, n) => app('app-' + n, '1.0.0')), site,
    fetcher: async () => responses[i++](),
  });
  assert.equal(r.warnings.length, responses.length);
  assert.ok(!JSON.stringify(r).includes('private-example'));
  const unknown = await checkFreshness({ apps: [app('unknown', 'Unknown')], site, fetcher: async () => json({ tag_name: 'v1.0.0' }) });
  assert.equal(unknown.warnings.length, 1);
});

await test('freshness: default npm test does not run the live check', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['check:freshness'], 'node tools/check-freshness.mjs');
  assert.ok(!pkg.scripts.test.includes('check-freshness') && !pkg.scripts.test.includes('check:freshness'));
});

console.log();
console.log('placeholder panels and App ID');

await test('placeholder panels: hidden by default, shown by the flag, real edit email always shown; App ID stays in Details', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aipp-panels-'));
  try {
    for (const f of ['build.mjs', 'escape.mjs', 'siteurl.mjs', 'package.json']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
    for (const d of ['tools', 'data', 'static']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
    const siteFile = path.join(dir, 'data/site.json');
    const appsFile = path.join(dir, 'data/apps.json');
    const originalSite = JSON.parse(fs.readFileSync(siteFile, 'utf8'));
    const originalApps = JSON.parse(fs.readFileSync(appsFile, 'utf8'));
    assert.equal(originalSite.showPlaceholderPanels, false);
    const out = path.join(dir, 'out');
    const build = (flag, email = 'TBD', mutate = () => {}) => {
      const s = structuredClone(originalSite);
      if (flag === undefined) delete s.showPlaceholderPanels; else s.showPlaceholderPanels = flag;
      const a = structuredClone(originalApps);
      mutate(a.apps);
      fs.writeFileSync(siteFile, JSON.stringify(s));
      fs.writeFileSync(appsFile, JSON.stringify(a));
      return spawnSync(process.execPath, ['build.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SITE_URL: 'https://example.invalid', OUT_DIR: out, FRONT_OFFICE_EMAIL: email } });
    };
    const pages = () => originalApps.apps.map((a) => [a, fs.readFileSync(path.join(out, 'apps', a.id, 'index.html'), 'utf8')]);
    for (const flag of [undefined, false, true]) {
      for (const email of ['TBD', 'frontoffice@example.com']) {
        const r = build(flag, email);
        assert.equal(r.status, 0, r.stderr);
        for (const [a, h] of pages()) {
          assert.equal(h.includes('Vetted forks coming soon'), flag === true);
          assert.equal(h.includes('Edit requests by email are coming soon.'), flag === true && email === 'TBD');
          assert.equal(h.includes('<h2 id="edit-title">Request an edit</h2>'), flag === true || email !== 'TBD');
          assert.equal(h.includes('href="mailto:frontoffice@example.com?'), email !== 'TBD');
          const facts = h.slice(h.indexOf('<dl class="facts">'), h.indexOf('</dl>'));
          assert.ok(facts.includes('<dt>App ID</dt><dd>' + a.appId + '</dd>'));
          const order = ['id="shots-title"', 'id="about-title"', 'id="updates-title"', 'id="facts-title"', '<dt>App ID</dt>', 'id="tech-title"'].map((k) => h.indexOf(k));
          assert.ok(order.every((p, i) => p >= 0 && (i === 0 || p > order[i - 1])), a.id + ': section order');
        }
      }
    }
    const payload = '<img src=x onerror=alert(1)>';
    assert.equal(build(false, 'TBD', (list) => { list[0].appId = payload; }).status, 0);
    const h = pages()[0][1];
    assert.ok(h.includes('<dt>App ID</dt><dd>&lt;img src=x onerror=alert(1)&gt;</dd>'));
    assert.ok(!h.includes(payload));
    fs.writeFileSync(path.join(out, 'keep.txt'), 'previous build');
    assert.notEqual(build('yes').status, 0);
    assert.ok(fs.existsSync(path.join(out, 'keep.txt')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

console.log();
console.log(failed ? failed + ' freshness/panel check(s) failed' : 'All freshness and panel checks passed');
process.exit(failed ? 1 : 0);
