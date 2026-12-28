import crypto from 'node:crypto';
// Tests: data validation, internal links/images, external-link allowlist, secret scan, HTML + a11y checks.
// Run after `node build.mjs`. Optional tools (html-validate, axe-core + playwright-core + Chrome) are skipped if missing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolveSiteUrl } from './siteurl.mjs';
import { SECRET_PATTERNS, HERE_NOW_ALLOW, hereNowAllowed } from './tools/scans.mjs';
import { resolveFrontOfficeEmail, frontOfficeReady } from './tools/edit-requests.mjs';
import { esc as escHtml, safeSegment, safeRelPath, safeHttps, repoUrl as safeRepoUrl, githubUserUrl, CSP } from './escape.mjs';

const root = path.dirname(new URL(import.meta.url).pathname);
const dist = path.join(root, 'dist');
let failed = 0;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ok = (m) => console.log(`  ok   ${m}`);
const fail = (m) => { failed++; console.log(`  FAIL ${m}`); };
const skip = (m) => console.log(`  skip ${m}`);
const section = (m) => console.log(`\n${m}`);

const site = JSON.parse(fs.readFileSync(path.join(root, 'data/site.json'), 'utf8'));
const owner = site.githubOwner;

// 0. site.json
section('site.json');
{
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const resolved = resolveSiteUrl(root, site);
  if (!/^https:\/\/[a-z0-9.-]+$/.test(resolved.url)) fail('site URL must be an https origin with no path');
  else if (site.siteUrl !== 'https://example.invalid') fail('data/site.json siteUrl must stay a placeholder; the real URL comes from config.local.json or SITE_URL');
  else if (site.version !== pkg.version) fail(`site.json version ${site.version} != package.json ${pkg.version}`);
  else if (!site.logo || !fs.existsSync(path.join(root, 'static', site.logo.dark)) ) fail('logo files missing');
  else ok(`site URL (from ${resolved.source}), version ${site.version} and logo files OK`);
}

// 1. apps.json
section('apps.json');
let apps = [];
try { apps = JSON.parse(fs.readFileSync(path.join(root, 'data/apps.json'), 'utf8')).apps; ok('valid JSON'); }
catch (e) { fail(`apps.json does not parse: ${e.message}`); }
const PLAT = ['android', 'ios', 'windows', 'macos', 'web'];
// Public here.now allowlist lives in tools/scans.mjs (semver APKs on the approved origin, plus /play/).
section('here.now allowlist');
{
  const hn = ['here', 'now'].join('.');
  const storeOrigin = `https://gleaming-tangle-8ek4.${hn}`;
  const good = [
    `${storeOrigin}/store/GalaxyGridiron-v0.0.16.apk`,
    `${storeOrigin}/store/GalaxyGridiron-v0.0.17.apk`,
    `${storeOrigin}/store/GalaxyGridiron-v1.2.3.apk`,
    `${storeOrigin}/play/`,
  ];
  const bad = [
    `${storeOrigin}/store/GalaxyGridiron-v0.0.16.zip`,
    `${storeOrigin}/store/GalaxyGridiron-v0.0.16.apk?x=1`,
    `https://evil.${hn}/store/GalaxyGridiron-v0.0.16.apk`,
    `${storeOrigin}/store/OtherApp-v0.0.16.apk`,
    `${storeOrigin}/store/GalaxyGridiron-v1.2.3.4.apk`,
    `${storeOrigin}/store/../GalaxyGridiron-v1.0.0.apk`,
    `${storeOrigin}/play`,
    `${storeOrigin}/play/extra`,
    `http://gleaming-tangle-8ek4.${hn}/store/GalaxyGridiron-v0.0.16.apk`,
  ];
  const rejected = good.filter((u) => !hereNowAllowed(u));
  const accepted = bad.filter((u) => hereNowAllowed(u));
  if (rejected.length || accepted.length) fail(`here.now allowlist misfired (rejected ${rejected.length} good, accepted ${accepted.length} bad)`);
  else ok('approved Galaxy Gridiron semver APKs and /play/ only');
}
const ids = new Set();
for (const a of apps) {
  const where = a.id || '(no id)';
  for (const k of ['id', 'name', 'repo', 'summary', 'about', 'technical', 'platforms', 'version', 'icon', 'screenshots', 'links'])
    if (a[k] === undefined || a[k] === '') fail(`${where}: missing ${k}`);
  if (!/^[a-z0-9-]+$/.test(a.id || '')) fail(`${where}: id must be kebab-case`);
  if (ids.has(a.id)) fail(`${where}: duplicate id`); ids.add(a.id);
  if (!Array.isArray(a.platforms) || !a.platforms.length || a.platforms.some((p) => !PLAT.includes(p))) fail(`${where}: bad platforms ${a.platforms}`);
  for (const k of ['about', 'technical']) if (!Array.isArray(a[k]) || !a[k].length) fail(`${where}: ${k} must be a non-empty array`);
  if ('description' in a) fail(`${where}: use about[] and technical[] instead of description`);
  const JARGON = /\b(Expo|React Native|Node\.?js|PWA|MediaStore|Cloudflare|Worker|TypeScript|Kotlin|API|OAuth|here\.now|Raspberry Pi|server|scope|dependenc)/i;
  for (const t of [a.summary, ...(a.about || []), ...Object.values(a.platformNotes || {})]) if (JARGON.test(t || '')) fail(`${where}: technical jargon "${(t.match(JARGON) || [])[0]}" in plain-language text; move it to technical[]`);
  if (a.version === 'Unknown' && !(a.todo || []).some((t) => /version/i.test(t))) fail(`${where}: Unknown version needs a TODO`);
  if (a.version !== 'Unknown' && !/^v?\d+(\.\d+)*$/.test(a.version)) fail(`${where}: version "${a.version}" is not Unknown or numeric`);
  const repoRe = new RegExp(`^https://github\\.com/${owner}/${a.repo}(/|$)`);
  if (a.links?.download && !repoRe.test(a.links.download.url) && !hereNowAllowed(a.links.download.url)) fail(`${where}: download URL must be on its public GitHub repo (needs approval otherwise): ${a.links.download.url}`);
  if (a.links?.iosAppStore != null && !/^https:\/\/apps\.apple\.com\//.test(a.links.iosAppStore)) fail(`${where}: iosAppStore must be an apps.apple.com URL`);
  // links.openWeb: reserved for a live web app URL. Present on every app (null until set); https only,
  // never the store's own here.now site, never a config.local.json value. Only rendered for web apps.
  if (!('openWeb' in (a.links || {}))) fail(`${where}: links.openWeb missing (use null)`);
  else if (a.links.openWeb != null) {
    const u = a.links.openWeb; let host = '';
    try { const x = new URL(u); host = x.hostname; if (x.protocol !== 'https:') throw 0; } catch { fail(`${where}: links.openWeb must be an https URL`); }
    const own = new URL(resolveSiteUrl(root, site).url).hostname;
    if (host && (host === own || (/\.here\.now$/.test(own) && host.endsWith('.' + own)))) fail(`${where}: links.openWeb must not point at the store's own site`);
    if (/\.here\.now$/.test(host) && !hereNowAllowed(u)) fail(`${where}: links.openWeb on here.now must be an approved public path`);
    if (fs.existsSync(path.join(root, 'config.local.json'))) {
      const vals = []; const walkV = (v) => typeof v === 'string' ? vals.push(v) : v && typeof v === 'object' && Object.values(v).forEach(walkV);
      try { walkV(JSON.parse(fs.readFileSync(path.join(root, 'config.local.json'), 'utf8'))); } catch {}
      if (vals.some((v) => v.length >= 4 && (u === v || u.includes(v)))) fail(`${where}: links.openWeb matches a config.local.json value`);
    }
  }
  for (const img of [a.icon, ...(a.screenshots || [])]) {
    if (!img?.src || !fs.existsSync(path.join(root, 'static', img.src))) fail(`${where}: image missing: ${img?.src}`);
    if (!img?.alt) fail(`${where}: image without alt: ${img?.src}`);
  }
  // Reserved download slots: present, but null or disabled until a release reviewer approves them. Never rendered.
  for (const k of ['githubRelease', 'ownDownload']) {
    if (!(k in (a.links || {}))) fail(`${where}: links.${k} missing (use null)`);
    const v = a.links?.[k];
    if (v != null && v.enabled !== false) fail(`${where}: links.${k} must be null or {enabled:false} until approved`);
    if (k === 'githubRelease' && v?.url && !new RegExp(`^https://github\\.com/${owner}/${a.repo}/releases/`).test(v.url)) fail(`${where}: links.githubRelease must be a GitHub Releases URL of its repo`);
  }
}
if (apps.length && !failed) ok(`${apps.length} apps valid`);

// 1b. screenshots: files exist, real dimensions match, alt text and captions are present, gallery is rendered
section('screenshots');
function imgSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const c = b.toString('ascii', 12, 16);
    if (c === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (c === 'VP8L') { const n = b.readUInt32LE(21); return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) }; }
    if (c === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  return null;
}
let shotCount = 0; const failedBefore = failed;
for (const a of apps) {
  const list = a.screenshots || [];
  if (!list.length && !a.screenshotsNote) fail(`${a.id}: no screenshots and no screenshotsNote explaining why`);
  if (list.length > 5) fail(`${a.id}: more than 5 screenshots`);
  const built = fs.existsSync(path.join(dist, 'apps', a.id, 'index.html')) ? fs.readFileSync(path.join(dist, 'apps', a.id, 'index.html'), 'utf8') : '';
  if (list.length && !/<ul class="gallery" tabindex="0" aria-label="[^"]+"/.test(built)) fail(`${a.id}: gallery not rendered accessibly`);
  for (const s of list) {
    shotCount++;
    const f = path.join(root, 'static', s.src || '');
    if (!s.src || !/\.(webp|png)$/.test(s.src) || !fs.existsSync(f)) { fail(`${a.id}: screenshot file missing or not WebP/PNG: ${s.src}`); continue; }
    if (!fs.existsSync(path.join(dist, s.src))) fail(`${a.id}: screenshot not copied to dist: ${s.src}`);
    if (fs.statSync(f).size > 150 * 1024) fail(`${a.id}: screenshot over 150 KB: ${s.src}`);
    if (!s.alt || s.alt.trim().length < 20) fail(`${a.id}: screenshot needs descriptive alt text (20+ chars): ${s.src}`);
    if ('caption' in s) fail(`${a.id}: screenshots have no captions: ${s.src}`);
    const sz = imgSize(f);
    if (!sz || sz.w !== s.width || sz.h !== s.height) fail(`${a.id}: width/height ${s.width}x${s.height} do not match file ${sz ? sz.w + 'x' + sz.h : '?'}: ${s.src}`);
    if (!built.includes(`alt="${s.alt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}"`)) fail(`${a.id}: built page lacks alt for ${s.src}`);
  }
  // Release assets: only a direct .apk from the app's own public repo Releases (approved per release).
  for (const m of built.matchAll(/href="([^"]*releases\/download\/[^"]*)"/g)) if (!new RegExp(`^https://github\\.com/${owner}/${a.repo}/releases/download/v[\\d.]+/[\\w.-]+\\.apk$`).test(m[1])) fail(`${a.id}: release-asset download must be a .apk on its own repo Releases: ${m[1]}`);
}
if (failed === failedBefore) ok(`${shotCount} screenshots exist, match their sizes, and have alt text (no captions)`);

// 1c. app page layout: Download first, equal weight with Fork, no View repo button, order, About vs Technical
section('app page layout');
const layoutBefore = failed;
for (const a of apps) {
  const f = path.join(dist, 'apps', a.id, 'index.html');
  if (!fs.existsSync(f)) { fail(`${a.id}: page missing`); continue; }
  const h = fs.readFileSync(f, 'utf8');
  const actions = (h.match(/<div class="actions[^"]*"[\s\S]*?<\/div>/) || [''])[0];
  const btns = [...actions.matchAll(/<a class="([^"]+)" href="([^"]+)"/g)].filter((b) => !/\bopen\b/.test(b[1])); // optional Open (web apps) comes before these
  if (/View repo/i.test(h)) fail(`${a.id}: 'View repo' button must be removed`);
  const dlBtn = btns.find((b) => /\bdl\b/.test(b[1]));
  if (a.links?.download && /\/archive\/|\.zip$/i.test(a.links.download.url)) fail(`${a.id}: no source .zip downloads (the repo link and Fork cover code)`);
  if (a.links?.download && a.links.download.label !== 'Download') fail(`${a.id}: Download label must be just "Download"`);
  if (!!a.links?.download !== !!dlBtn) fail(`${a.id}: Download button must show exactly when links.download is set`);
  if (dlBtn && (btns[0] !== dlBtn || !(/\/releases\/download\/.+\.apk$/.test(dlBtn[2]) || hereNowAllowed(dlBtn[2])))) fail(`${a.id}: Download must be the first button (after Open, if any) and point at an APK`);
  const fork = btns[dlBtn ? 1 : 0];
  if (!fork || !/\/fork$/.test(fork[2])) fail(`${a.id}: Fork must come right after Download (or first when there is no Download)`);
  if (btns.some((b) => b[2].endsWith('/fork') && /\bprimary\b/.test(b[1]))) fail(`${a.id}: Fork must not be the highlighted button`);
  if (/<figcaption|class="shots-hint"|class="actions-hint"|Scroll sideways|source code as a \.zip/i.test(h)) fail(`${a.id}: captions or usage how-to text must not appear`);
  if ((dlBtn && !/class="btn action dl"/.test(actions)) || !/class="btn action fork"/.test(actions)) fail(`${a.id}: Download and Fork must both be colored buttons`);
  if (!Array.isArray(a.updates) || a.updates.some((u) => !u.version || !Array.isArray(u.notes) || !u.notes.length || (u.date && !/^\d{4}-\d{2}-\d{2}$/.test(u.date)))) fail(`${a.id}: updates must be [{version, date?, notes[]}]`);
  if (!('builtWith' in a)) fail(`${a.id}: builtWith missing (use null)`);
  if (a.builtWith == null && /Built with/.test(h)) fail(`${a.id}: Built with must be hidden while null`);
  if (a.about.some((x) => /^New in/i.test(x)) || /New in v/.test((h.match(/data-section="about">[\s\S]*?<\/section>/) || [''])[0])) fail(`${a.id}: release notes belong in Updates, not About`);
  const pos = ['id="shots-title"', 'id="about-title"', 'id="updates-title"', 'id="facts-title"', 'id="tech-title"'].map((k) => h.indexOf(k));
  if (pos.some((p) => p < 0) || pos.some((p, i) => i && p < pos[i - 1])) fail(`${a.id}: order must be Screenshots, About, Updates, Details, then Technical details last`);
  const about = (h.match(/data-section="about">[\s\S]*?<\/section>/) || [''])[0];
  const tech = (h.match(/data-section="technical">[\s\S]*?<\/section>/) || [''])[0];
  const aside = (h.match(/<aside[\s\S]*?<\/aside>/) || [''])[0];
  if (!tech || !aside.includes(tech) || !aside.trimEnd().replace(/<\/aside>$/, '').trimEnd().endsWith('</section>')) fail(`${a.id}: Technical details must be the last part of Details`);
  for (const t of a.technical) if (about.includes(esc(t).slice(0, 40))) fail(`${a.id}: technical text appears in About`);
  for (const t of a.about) if (tech.includes(esc(t).slice(0, 40))) fail(`${a.id}: About text appears in Technical details`);
}
if (failed === layoutBefore) ok('Download first, both buttons colored, Fork not highlighted, no View repo, no captions or how-to text, Screenshots > About > Updates > Details > Technical')
// logo: Designer's final Lite lockup (approved 4d) in the header, alt tile for favicons, main tile for app icons.
// Fails if the old 4-point star, the v0.0.6 28px header mark, or any un-tagged logo/icon URL returns.
section('logo');
{
  const lb = failed;
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
  const want = {
    'assets/lockup-lite-dark.svg': '157a458154429f3a', 'assets/lockup-lite-light.svg': 'c06640db4f739c9e',
    'assets/tile-main-dark.svg': '2496c11046c14320', 'assets/tile-main-light.svg': '180035c158c985d3',
    'favicon.svg': '420ef9014b3e2947', 'favicon.ico': '9c44d3719ab0025f', 'favicon-32.png': '97993578ddda7ef4',
    'apple-touch-icon.png': '3771a0110ff52e0c', 'icon-192.png': '4587b08e30516e6b', 'icon-512.png': '0166f41384a466f8',
  };
  for (const [f, h] of Object.entries(want)) if (!fs.existsSync(path.join(dist, f)) || sha(path.join(dist, f)) !== h) fail(`${f}: not Designer's final file`);
  for (const f of ['assets/logo.svg', 'assets/logo-light.svg']) if (fs.existsSync(path.join(dist, f))) fail(`${f}: v0.0.6 header mark must be gone`);
  const OLD = /M16 4\.5 18\.6 13\.4|viewBox="0 0 32 32"><rect width="32" height="32" rx="7"/;
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(dist).filter((f) => /\.(svg|html|css|js|webmanifest)$/.test(f))) if (OLD.test(fs.readFileSync(f, 'utf8'))) fail(`${path.relative(dist, f)}: old star mark found`);
  const LOGO_REF = /(?:src|href)="([^"]*(?:assets\/(?:lockup|tile|logo)[^"]*|favicon[^"]*|apple-touch-icon[^"]*|icon-\d+\.png[^"]*|manifest\.webmanifest[^"]*|og-image\.png[^"]*))"|content="([^"]*og-image\.png[^"]*)"/g;
  for (const f of walk(dist).filter((f) => f.endsWith('.html'))) {
    const h = fs.readFileSync(f, 'utf8'), rf = path.relative(dist, f);
    for (const m of h.matchAll(LOGO_REF)) if (!/\?v=[0-9a-f]{10}$/.test(m[1] || m[2])) fail(`${rf}: un-tagged logo/icon URL ${m[1] || m[2]}`);
    const header = (h.match(/<header[\s\S]*?<\/header>/) || [''])[0];
    for (const [cls, file] of [['logo-tile logo-dark', 'tile-main-dark.svg'], ['logo-tile logo-light', 'tile-main-light.svg']])
      if ((header.match(new RegExp(`<img class="logo ${cls}" src="[^"]*assets/${file.replace('.', '\\.')}\\?v=[0-9a-f]{10}" alt=""`, 'g')) || []).length !== 1) fail(`${rf}: header needs exactly one ${cls} (${file})`);
    if ((header.match(/<img /g) || []).length !== 2) fail(`${rf}: header must hold only the two tile images`);
    if (!/<a class="brand" href="[^"]*index\.html">/.test(header)) fail(`${rf}: logo must link home`);
    if (!header.replace(/<[^>]+>/g, '').includes(site.name.replace(/\s*Lite$/, ''))) fail(`${rf}: header must show the site name words`);
    if (/<h1/.test(header)) fail(`${rf}: header words must not be an h1`);
  }
  const man = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.webmanifest'), 'utf8'));
  for (const i of man.icons) if (!/^icon-\d+\.png\?v=[0-9a-f]{10}$/.test(i.src)) fail(`manifest icon not tagged: ${i.src}`);
  const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  if (!/<h1 id="hero-title" class="visually-hidden">/.test(home)) fail('home h1 should stay for SEO/screen readers but not repeat the lockup visually');
  if ((home.match(/<h1/g) || []).length !== 1) fail('home must have exactly one h1');
  const lk = (home.match(/<div class="home-lockup">[\s\S]*?<\/div>/) || [''])[0];
  for (const [cls, file] of [['logo-lockup logo-dark', 'lockup-lite-dark.svg'], ['logo-lockup logo-light', 'lockup-lite-light.svg']])
    if (!new RegExp(`<img class="logo ${cls}" src="assets/${file.replace('.', '\\.')}\\?v=[0-9a-f]{10}" alt="${esc(site.logo.alt)}"`).test(lk)) fail(`home: lockup needs ${cls}`);
  if (home.indexOf('class="home-lockup"') > home.indexOf('id="hero-title"') || home.indexOf('class="home-lockup"') < home.indexOf('<main')) fail('home: lockup must sit at the top of main, above the intro');
  if (failed === lb) ok('header: tile + name words; home: centered Lite lockup above intro; alt tile favicons, main tile app icons; old marks absent; every logo/icon URL tagged');
}
// Open button: only on the app detail page for web apps with links.openWeb; never on home cards
{ const ob = failed; const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  for (const a of apps) {
    const h = fs.readFileSync(path.join(dist, 'apps', a.id, 'index.html'), 'utf8');
    const card = (home.match(new RegExp(`<li class="card"[^>]*>(?:(?!</li>)[\\s\\S])*apps/${a.id}/index\\.html(?:(?!</li>)[\\s\\S])*</li>`)) || [''])[0];
    const should = !!(a.links.openWeb && a.platforms.includes('web'));
    const has = /class="btn action open"/.test(h), cardHas = /class="btn action open"/.test(card);
    if (has !== should) fail(`${a.id}: Open button should ${should ? '' : 'not '}render on the app page`);
    if (cardHas) fail(`${a.id}: Open button must not render on the home card`);
    if (should && !/<div class="actions[^"]*"[^>]*>\s*<a class="btn action open"/.test(h)) fail(`${a.id}: Open must be the first action`);
    if (should && [...h.matchAll(/<a class="btn action open"[^>]*>/g)].some((m) => !/target="_blank"/.test(m[0]) || !/rel="noopener"/.test(m[0]) || !/aria-label="Open /.test(m[0]))) fail(`${a.id}: Open needs target=_blank, rel=noopener and an aria-label`);
  }
  if (failed === ob) ok('Open button only on the app page for web apps with openWeb set, first, new tab + noopener + label; never on home cards'); }
// home meta/og/twitter descriptions: general wording only
{ const h = fs.readFileSync(path.join(dist, 'index.html'), 'utf8'); const want = 'Apps for everyday things, all in one place.';
  for (const sel of ['name="description"', 'property="og:description"', 'name="twitter:description"']) { const m = h.match(new RegExp(`<meta ${sel} content="([^"]*)"`)); if (m && m[1] !== want) fail(`index.html: ${sel} must be "${want}"`); }
  ok('home descriptions use the general wording'); }
// footer line appears exactly once per page and is not repeated elsewhere; one logo mark
const FOOT = (rel) => `${esc(site.footer)} <a href="${rel + 'submit/index.html'}">Submit an app</a>.`;
const footBefore = failed;
for (const f of ['index.html', ...apps.map((a) => `apps/${a.id}/index.html`)]) {
  const h = fs.readFileSync(path.join(dist, f), 'utf8');
  const foot = FOOT(f === 'index.html' ? '' : '../../');
  if (h.split(foot).length !== 2) fail(`${f}: footer line must appear exactly once`);
  const rest = h.replace(foot, '');
  for (const ph of ['the easy way', 'a developer', 'AI agent', 'fork any of them', 'Browse the repos']) if (rest.includes(ph)) fail(`${f}: footer wording "${ph}" repeated outside the footer`);
  if (!/css\/style\.css\?v=[0-9a-f]{10}"/.test(h)) fail(`${f}: stylesheet URL must be cache-busted`);
}
if (!site.disclaimer) fail('site.json: disclaimer missing');
for (const f of [path.join(dist, 'index.html'), ...apps.map((a) => path.join(dist, 'apps', a.id, 'index.html'))]) if (site.disclaimer && !fs.readFileSync(f, 'utf8').includes(`<p class="disclaimer">${esc(site.disclaimer)}</p>`)) fail(`${path.relative(dist, f)}: footer disclaimer missing`);
if (failed === footBefore) ok('footer line exactly once per page and not repeated; one logo mark; cache-busted assets; disclaimer on every page');

// 2. links and images in the build
section('links and images');
if (!fs.existsSync(path.join(dist, 'index.html'))) { fail('dist/ missing; run node build.mjs'); }
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const htmlFiles = fs.existsSync(dist) ? walk(dist).filter((f) => f.endsWith('.html')) : [];
const allowedExternal = [
  new RegExp(`^https://github\\.com/${owner}/?$`),
  ...apps.map((a) => new RegExp(`^https://github\\.com/${owner}/${a.repo}(/(fork|releases.*))?$`)),
  /^https:\/\/apps\.apple\.com\//,
  ...(frontOfficeReady(resolveFrontOfficeEmail(root)) ? [new RegExp(`^mailto:${resolveFrontOfficeEmail(root).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?subject=[^"]*&body=[^"]*$`)] : []),
  ...HERE_NOW_ALLOW,
  ...apps.filter((a) => a.links?.openWeb).map((a) => new RegExp(`^${a.links.openWeb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)),
];
const base = resolveSiteUrl(root, site).url;
let internal = 0, external = 0;
for (const f of htmlFiles) {
  const html = fs.readFileSync(f, 'utf8');
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    const url = m[1].replace(/&amp;/g, '&');
    if (url.startsWith('#')) { if (url.length > 1 && !html.includes(`id="${url.slice(1)}"`)) fail(`${path.relative(dist, f)}: missing anchor ${url}`); continue; }
    if (/^[a-z]+:/i.test(url)) {
      if (url.startsWith(base + '/') || url === base) continue; // canonical placeholder
      external++;
      if (!allowedExternal.some((r) => r.test(url))) fail(`${path.relative(dist, f)}: external link not allowlisted (needs approval): ${url}`);
      continue;
    }
    internal++;
    const rawPath = url.split(/[?#]/)[0];
    let target = rawPath.startsWith('/') ? path.join(dist, rawPath.slice(1)) : path.resolve(path.dirname(f), rawPath);
    if (rawPath.endsWith('/')) target = path.join(target, 'index.html');
    if (!fs.existsSync(target)) fail(`${path.relative(dist, f)}: broken link ${url}`);
  }
  if (/<img(?![^>]*\balt=)[^>]*>/.test(html)) fail(`${path.relative(dist, f)}: <img> without alt`);
}
ok(`${htmlFiles.length} pages, ${internal} internal refs, ${external} external links checked`);

{
  const noDir = !fs.existsSync(path.join(dist, 'review')) && !fs.existsSync(path.join(dist, 'review', 'index.html'));
  const noMap = !fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8').includes('/review/');
  const noLink = !htmlFiles.some((f) => /href=["'][^"']*\/review\//.test(fs.readFileSync(f, 'utf8')));
  if (noDir && noMap && noLink) ok('no public /review/ page, sitemap entry or in-build link');
  else fail(`public review page leaked (dir=${noDir}, sitemap=${noMap}, links=${noLink})`);
}

// 2b. no local box paths in public data
for (const f of fs.readdirSync(path.join(root, 'data')).filter((n) => n.endsWith('.json'))) {
  const t = fs.readFileSync(path.join(root, 'data', f), 'utf8');
  if (/\/workspace|\/home\//.test(t)) fail(`data/${f}: contains a local path (/workspace or /home/)`);
}

// 3. secret / private URL scan
section('secret scan (tracked + unignored files and dist/)');
let files = [];
try { files = execSync('git ls-files -co --exclude-standard', { cwd: root }).toString().split('\n').filter(Boolean).map((f) => path.join(root, f)); }
catch { files = walk(root).filter((f) => !f.includes('/node_modules/') && !f.includes('/.git/')); }
files = [...new Set([...files, ...walk(dist)])].filter((f) => fs.existsSync(f) && !/\.(png|webp|jpg|jpeg|gif|ico)$/.test(f));
const patterns = SECRET_PATTERNS; // shared with the submissions batch (tools/scans.mjs)
const localCfg = path.join(root, 'config.local.json');
const localValues = [];
if (fs.existsSync(localCfg)) {
  const collect = (v) => typeof v === 'string' ? (v.length >= 6 && localValues.push(v)) : v && typeof v === 'object' && Object.values(v).forEach(collect);
  try { const lc = JSON.parse(fs.readFileSync(localCfg, 'utf8')); if (lc.submissions) delete lc.submissions.frontOfficeEmail; /* public mailto target by design */ collect(lc); } catch { fail('config.local.json does not parse'); }
}
try { if (execSync('git ls-files config.local.json', { cwd: root }).toString().trim()) fail('config.local.json is tracked by git'); } catch {}
let hits = 0;
for (const f of files) {
  if (path.basename(f) === 'config.local.json') continue;
  // The store's own public URL is expected in the built canonical/OG/sitemap tags (dist only, never tracked files).
  const raw0 = fs.readFileSync(f, 'utf8').replace(/https:\/\/gleaming-tangle-8ek4\.here\.now\/[^\s"'<>)]*/g, (m) => hereNowAllowed(m) ? '' : m); const txt = f.startsWith(dist + path.sep) ? raw0.split(base).join('') : raw0;
  for (const [re, name] of patterns) if (re.test(txt)) { hits++; fail(`${path.relative(root, f)}: looks like a ${name}`); }
  for (const v of localValues) if (txt.includes(v)) { hits++; fail(`${path.relative(root, f)}: contains a config.local.json value`); }
}
// Owner name must not appear in site copy, except inside the GitHub handle used in repo URLs.
const ownerName = ['J', 'a', 'd', 'a'].join('');
const handle = new RegExp(`${owner}`, 'g');
for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8').replace(handle, '');
  if (new RegExp(ownerName, 'i').test(txt)) { hits++; fail(`${path.relative(root, f)}: mentions the owner's name outside ${owner} GitHub URLs`); }
}
for (const f of htmlFiles) if (/small apps|open skies/i.test(fs.readFileSync(f, 'utf8'))) { hits++; fail(`${path.relative(dist, f)}: old hero copy`); }
if (!hits) ok(`${files.length} files clean${localValues.length ? ` (also checked ${localValues.length} config.local.json values)` : ' (no config.local.json present)'}`);

// 3b. escaping and Content-Security-Policy (JC-422)
section('escaping and Content-Security-Policy');
{
  const before = failed;
  const throws = (fn) => { try { fn(); return false; } catch { return true; } };
  // helpers: bad values throw, good values pass
  const badSeg = ['', '.', '..', 'foo/bar', 'foo"onclick', 'foo?bar', '../x', 'a b', 'a\\b', 'x>y'];
  const goodSeg = ['jc-aipp-store', 'Some_Repo.v2', site.githubOwner];
  const badPaths = ['', 'javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', '//evil.example/app', '/etc/passwd', '../etc/passwd', 'assets/../../etc/passwd', 'assets\\x', 'assets/./x.png', 'assets//x.png', 'a.png?x=1', 'a.png#x', 'assets/x.webp"><script>alert(1)<\/script>', 'x" onerror="alert(1)', 'assets/dir/'];
  const goodPaths = ['assets/apps/x/icon.webp', 'css/style.css', 'index.html', 'js/theme-boot.js'];
  const badUrls = ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'javascript:alert(1)//https://github.com/x/y', 'data:text/html,<script>alert(1)<\/script>', 'vbscript:x', 'file:///etc/passwd', 'http://evil.example/', '//evil.example/app', 'https://user:pw@evil.example/', 'https://evil.example/a b', 'https://evil.example/\\x', ' https://evil.example/', 'https://', '', 'not a url'];
  const goodUrls = [{ in: 'https://github.com/' + site.githubOwner + '/x/releases/download/v1.0.0/x.apk', out: 'https://github.com/' + site.githubOwner + '/x/releases/download/v1.0.0/x.apk' }, { in: 'https://example.org/?a=1&b=2', out: 'https://example.org/?a=1&amp;b=2' }];
  const helperBad = [...badSeg.filter((s) => throws(() => safeSegment(s)) === false), ...badPaths.filter((p) => throws(() => safeRelPath(p)) === false), ...badUrls.filter((u) => throws(() => safeHttps(u)) === false)];
  const helperGood = goodSeg.every((s) => safeSegment(s) === s) && goodPaths.every((p) => safeRelPath(p) === p) && goodUrls.every((u) => safeHttps(u.in) === u.out);
  if (helperBad.length) fail('escape.mjs accepted bad values: ' + JSON.stringify(helperBad));
  else if (!helperGood) fail('escape.mjs rejected a good value');
  else if (!throws(() => safeRepoUrl(site.githubOwner, 'a/b')) || !throws(() => githubUserUrl('x"y')) || safeRepoUrl(site.githubOwner, 'r') !== 'https://github.com/' + site.githubOwner + '/r') fail('repoUrl / githubUserUrl guards misfired');
  else if (escHtml('<a href="x" onclick=\'y\'>&') !== '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;') fail('esc() does not escape & < > " \'');
  else ok('escape helpers: ' + (badSeg.length + badPaths.length + badUrls.length) + ' bad segments/paths/URLs throw; good ones pass; esc covers & < > " \'');

  // build fixtures: copy the builder into a temp dir, mutate data, build with the same code
  const mk = (mutate) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aipp-esc-'));
    for (const f of ['build.mjs', 'escape.mjs', 'siteurl.mjs', 'package.json']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
    fs.cpSync(path.join(root, 'tools'), path.join(dir, 'tools'), { recursive: true });
    fs.cpSync(path.join(root, 'data'), path.join(dir, 'data'), { recursive: true });
    fs.cpSync(path.join(root, 'static'), path.join(dir, 'static'), { recursive: true }); // a real copy: the builder copies static/ into OUT_DIR, and a symlink would send those writes into the repo
    const sj = JSON.parse(fs.readFileSync(path.join(dir, 'data/site.json'), 'utf8'));
    const aj = JSON.parse(fs.readFileSync(path.join(dir, 'data/apps.json'), 'utf8'));
    mutate(aj.apps, sj, dir);
    fs.writeFileSync(path.join(dir, 'data/site.json'), JSON.stringify(sj));
    fs.writeFileSync(path.join(dir, 'data/apps.json'), JSON.stringify(aj));
    const r = spawnSync(process.execPath, ['build.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SITE_URL: 'https://example.invalid', OUT_DIR: path.join(dir, 'out') } });
    return { dir, r, out: path.join(dir, 'out') };
  };
  const rmDir = (d) => fs.rmSync(d, { recursive: true, force: true });
  const webApp = (apps) => apps.find((a) => a.platforms.includes('web') && a.links.openWeb) || apps[0];
  const cases = {
    'icon.src is a javascript: URL': (a) => { a[0].icon.src = 'javascript:alert(1)'; },
    'icon.src breaks out of the attribute': (a) => { a[0].icon.src = 'x" onerror="alert(1)'; },
    'icon.src traverses out of static/': (a) => { a[0].icon.src = '../package.json'; },
    'icon.src is protocol-relative': (a) => { a[0].icon.src = '//evil.example/i.png'; },
    'screenshot src has ..': (a) => { a[0].screenshots[0].src = 'assets/../../package.json'; },
    'screenshot src is a data: URL': (a) => { a[0].screenshots[0].src = 'data:image/svg+xml,<svg onload=alert(1)>'; },
    'screenshot src file does not exist': (a) => { a[0].screenshots[0].src = 'assets/apps/nope.webp'; },
    'repo has a slash': (a) => { a[0].repo = 'x/../../evil'; },
    'repo has a quote': (a) => { a[0].repo = 'x"onclick="alert(1)'; },
    'app id has a slash': (a) => { a[0].id = 'x/../y'; },
    'githubOwner has a quote': (a, s) => { s.githubOwner = 'x"><script>alert(1)<\/script>'; },
    'lang breaks out of the attribute': (a, s) => { s.lang = 'en" onload="alert(1)'; },
    'logo path traverses': (a, s) => { s.logo.dark = '../package.json'; },
    'update date is not a date': (a) => { a[0].updates[0].date = '2026-01-01" onclick="alert(1)'; },
    'platform is not a known platform': (a) => { a[0].platforms = ['android" onclick="x']; },
    'download URL is javascript:': (a) => { const x = a.find((v) => v.links.download); x.links.download.url = 'javascript:alert(1)'; },
    'download URL is http:': (a) => { const x = a.find((v) => v.links.download); x.links.download.url = 'http://evil.example/x.apk'; },
    'openWeb URL is javascript:': (a) => { const x = webApp(a); x.links.openWeb = 'javascript:alert(1)'; },
    'iosAppStore URL is data:': (a) => { a[0].links.iosAppStore = 'data:text/html,<script>alert(1)<\/script>'; },
    'icon.src is a symlink to a file outside static/': (a, s, dir) => { fs.symlinkSync('/etc/hostname', path.join(dir, 'static/assets/linkprobe.png')); a[0].icon.src = 'assets/linkprobe.png'; },
    'icon.src is a symlink to a file inside static/': (a, s, dir) => { fs.symlinkSync(path.join(dir, 'static', a[0].icon.src), path.join(dir, 'static/assets/linkprobe2.png')); a[0].icon.src = 'assets/linkprobe2.png'; },
    'screenshot src is a symlink': (a, s, dir) => { fs.symlinkSync('/etc/hostname', path.join(dir, 'static/assets/shotlink.webp')); a[0].screenshots[0].src = 'assets/shotlink.webp'; },
    'icon.src is a directory': (a) => { a[0].icon.src = 'assets'; },
    'logo path is a directory': (a, s) => { s.logo.dark = 'assets'; },
    'icon.src goes through a symlinked directory': (a, s, dir) => { fs.symlinkSync('/etc', path.join(dir, 'static/assets/etclink')); a[0].icon.src = 'assets/etclink/hostname'; },
    'an unreferenced symlink sits elsewhere under static/': (a, s, dir) => { fs.symlinkSync('/etc/hostname', path.join(dir, 'static/js/unused-link.js')); },
    'an unreferenced symlink points inside static/': (a, s, dir) => { fs.symlinkSync(path.join(dir, 'static/css/style.css'), path.join(dir, 'static/assets/unused-link.css')); },
  };
  const notStopped = [];
  for (const [name, mutate] of Object.entries(cases)) {
    const f = mk(mutate);
    if (f.r.status === 0 || fs.existsSync(path.join(f.out, 'index.html'))) notStopped.push(name);
    rmDir(f.dir);
  }
  if (notStopped.length) fail('build did not stop for: ' + notStopped.join('; '));
  else ok('build stops (non-zero, no pages written) for ' + Object.keys(cases).length + ' hostile data values: javascript:/data:/http: URLs, quote break-outs, .., //, bad repo/id/owner/lang/date/platform');

  // hostile text is escaped everywhere it is shown, including alt text, JSON-LD and the edit link
  const PAYLOAD = '<img src=x onerror=alert(1)>"\'&<\/script><script>alert(2)<\/script>';
  const f = mk((a, s) => {
    const x = a[0];
    x.name = 'N' + PAYLOAD; x.summary = 'S' + PAYLOAD; x.about = ['A' + PAYLOAD]; x.technical = ['T' + PAYLOAD];
    x.icon.alt = 'I' + PAYLOAD; x.screenshots[0].alt = 'SH' + PAYLOAD; x.builtWith = 'B' + PAYLOAD;
    x.updates = [{ version: 'V' + PAYLOAD, notes: ['U' + PAYLOAD] }]; x.platformNotes = { android: 'P' + PAYLOAD };
    s.footer = 'F' + PAYLOAD; s.disclaimer = 'D' + PAYLOAD; s.hero.lead = 'H' + PAYLOAD;
  });
  if (f.r.status !== 0) fail('fixture with hostile TEXT should still build: ' + (f.r.stderr || '').slice(0, 200));
  else {
    const escP = escHtml(PAYLOAD);
    const htmls = walk(f.out).filter((p) => p.endsWith('.html')).map((p) => [path.relative(f.out, p), fs.readFileSync(p, 'utf8')]);
    const problems = [];
    for (const [rel, h] of htmls) {
      const noLd = h.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
      if (/<img src=x|<script>alert|onerror=alert/.test(noLd.replace(/&lt;img src=x onerror=alert\(1\)&gt;/g, ''))) problems.push(rel + ': raw payload in HTML');
      for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) { if (m[1].includes('<')) problems.push(rel + ': JSON-LD has a raw <'); try { JSON.parse(m[1]); } catch { problems.push(rel + ': JSON-LD does not parse'); } }
    }
    const app0 = htmls.find(([rel]) => rel === 'apps/' + JSON.parse(fs.readFileSync(path.join(f.dir, 'data/apps.json'), 'utf8')).apps[0].id + '/index.html')[1];
    const home0 = htmls.find(([rel]) => rel === 'index.html')[1];
    for (const [label, h, s] of [['app name', app0, 'N' + PAYLOAD], ['summary', app0, 'S' + PAYLOAD], ['about', app0, 'A' + PAYLOAD], ['technical', app0, 'T' + PAYLOAD], ['update notes', app0, 'U' + PAYLOAD], ['footer', app0, 'F' + PAYLOAD], ['card name', home0, 'N' + PAYLOAD], ['hero', home0, 'H' + PAYLOAD]])
      if (!h.includes(escHtml(s))) problems.push(label + ' not shown in escaped form');
    if (!app0.includes('alt="' + escHtml('I' + PAYLOAD) + '"') || !app0.includes('alt="' + escHtml('SH' + PAYLOAD) + '"')) problems.push('alt text not attribute-escaped');
    if (problems.length) fail('escaping: ' + problems.join('; '));
    else ok('hostile <img onerror>, quotes, & and <\/script> in names, summaries, about, notes, alt text, footer and hero come out escaped; JSON-LD stays valid with no raw <');
  }
  rmDir(f.dir);

  // APK download details
  {
    const db = failed;
    const problems = [];
    const block = (h) => (h.match(/<div class="download-details">[\s\S]*?<\/details><\/div>/) || [''])[0];
    const checkPage = (h, a, label) => {
      const d = a.links.download;
      const b = block(h);
      if (!d) {
        if (/download-details|install-help|How to install|Android APK/.test(h)) problems.push(label + ': details without a download');
        return;
      }
      if (!b || h.split('class="download-details"').length !== 2) { problems.push(label + ': expected one download details block'); return; }
      const actionsEnd = h.indexOf('</div>', h.indexOf('<div class="actions'));
      if (h.indexOf(b) < actionsEnd || h.indexOf(b) > h.indexOf('<div class="app-layout">')) problems.push(label + ': details must sit under the Download button');
      const button = (h.match(/<a class="btn action dl"[\s\S]*?<\/a>/) || [''])[0];
      if (button.replace(/<[^>]+>/g, '') !== 'Download') problems.push(label + ': Download label changed');
      if (!b.includes('<details class="install-help"><summary>How to install</summary>')) problems.push(label + ': install guide must start collapsed');
      for (const t of ['allow your browser', 'tap the file', 'Play Protect', 'Google Play Store']) if (!b.includes(t)) problems.push(label + ': install guide missing ' + t);
      const inner = b.slice(b.indexOf('<details'));
      const summary = (b.match(/<p class="download-summary">([^<]*)<\/p>/) || [])[1];
      if (Object.hasOwn(d, 'size')) { if (!/^Android APK, [0-9.]+ (MB|KB|bytes?)$/.test(summary || '')) problems.push(label + ': size missing'); }
      else if (summary !== 'Android APK') problems.push(label + ': missing size should be omitted');
      if (Object.hasOwn(d, 'sha256')) {
        if (!inner.includes('<code>' + escHtml(d.sha256) + '</code>')) problems.push(label + ': checksum must be inside the install guide');
      } else if (h.includes('SHA-256')) problems.push(label + ': missing checksum should be omitted');
      if (/<style|\sstyle=|<script/i.test(b)) problems.push(label + ': inline style or script');
    };
    for (const a of apps) checkPage(fs.readFileSync(path.join(dist, 'apps', a.id, 'index.html'), 'utf8'), a, a.id);
    const gg = fs.readFileSync(path.join(dist, 'apps', 'galaxy-gridiron', 'index.html'), 'utf8');
    const ggApp = apps.find((a) => a.id === 'galaxy-gridiron');
    if (ggApp?.links.download?.size === 49477063 && !gg.includes('<p class="download-summary">Android APK, 49 MB</p>')) problems.push('size formatting');

    const variants = [
      ['no optional fields', (d) => { delete d.size; delete d.sha256; delete d.file; }],
      ['size only', (d) => { delete d.sha256; d.size = 1500; }],
      ['checksum only', (d) => { delete d.size; d.sha256 = 'ab'.repeat(32); }],
    ];
    for (const [label, change] of variants) {
      let expected;
      const fx = mk((list) => { for (const a of list) if (a.links.download) change(a.links.download); expected = list; });
      try {
        if (fx.r.status !== 0) problems.push(label + ': build failed');
        else for (const a of expected) checkPage(fs.readFileSync(path.join(fx.out, 'apps', a.id, 'index.html'), 'utf8'), a, label + ' ' + a.id);
      } finally { rmDir(fx.dir); }
    }
    if (problems.length) fail('APK download details: ' + problems.join('; '));
    else ok('APK download details: size and collapsed install guide under Download, checksum inside the guide, optional fields omitted, nothing on pages without a download');

    // Reuse one fixture to check that invalid values leave an existing output directory untouched.
    const fx = mk(() => {});
    try {
      const dataFile = path.join(fx.dir, 'data', 'apps.json');
      const original = fs.readFileSync(dataFile, 'utf8');
      const badValues = {
        size: [null, 0, -1, 1.5, '123', true, [], {}, 9007199254740992],
        sha256: [null, 123, '', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64), 'a'.repeat(64) + String.fromCharCode(10), '<img src=x onerror=alert(1)>', ['a'.repeat(64)]],
      };
      const accepted = [];
      let count = 0;
      for (const a of apps) {
        const d = a.links.download;
        if (d && (Object.hasOwn(d, 'size') || Object.hasOwn(d, 'sha256')) && d.file !== new URL(d.url).pathname.split('/').pop()) fail(a.id + ': download file does not match its URL');
      }
      for (const [field, values] of Object.entries(badValues)) {
        for (const value of values) {
          count++;
          fs.rmSync(fx.out, { recursive: true, force: true });
          fs.mkdirSync(fx.out, { recursive: true });
          fs.writeFileSync(path.join(fx.out, 'keep.txt'), 'previous build');
          const data = JSON.parse(original);
          data.apps.find((a) => a.links.download).links.download[field] = value;
          fs.writeFileSync(dataFile, JSON.stringify(data));
          const r = spawnSync(process.execPath, ['build.mjs'], { cwd: fx.dir, encoding: 'utf8', env: { ...process.env, SITE_URL: 'https://example.invalid', OUT_DIR: fx.out } });
          const kept = fs.existsSync(fx.out) && fs.readdirSync(fx.out).join(',') === 'keep.txt' && fs.readFileSync(path.join(fx.out, 'keep.txt'), 'utf8') === 'previous build';
          if (r.status === 0 || !kept || !String(r.stderr).includes('download ' + field)) accepted.push(field + '=' + JSON.stringify(value));
        }
      }
      // A later listing update that changes the URL but leaves the old metadata behind must stop the build.
      const stale = [
        ['missing file', (d) => { delete d.file; }],
        ['missing file with size only', (d) => { delete d.file; delete d.sha256; }],
        ['missing file with checksum only', (d) => { delete d.file; delete d.size; }],
        ['null file', (d) => { d.file = null; }],
        ['empty file', (d) => { d.file = ''; }],
        ['mismatched file', (d) => { d.file = 'Other-v9.9.9.apk'; }],
        ['changed URL with old metadata', (d) => { d.url = new URL('Updated-v9.9.9.apk', d.url).href; }],
        ['changed URL with old size', (d) => { delete d.sha256; d.url = new URL('Updated-v9.9.9.apk', d.url).href; }],
        ['changed URL with old checksum', (d) => { delete d.size; d.url = new URL('Updated-v9.9.9.apk', d.url).href; }],
      ];
      const staleAccepted = [];
      for (const [label, change] of stale) {
        fs.rmSync(fx.out, { recursive: true, force: true });
        fs.mkdirSync(fx.out, { recursive: true });
        fs.writeFileSync(path.join(fx.out, 'keep.txt'), 'previous build');
        const data = JSON.parse(original);
        change(data.apps.find((a) => a.links.download).links.download);
        fs.writeFileSync(dataFile, JSON.stringify(data));
        const r = spawnSync(process.execPath, ['build.mjs'], { cwd: fx.dir, encoding: 'utf8', env: { ...process.env, SITE_URL: 'https://example.invalid', OUT_DIR: fx.out } });
        const kept = fs.existsSync(fx.out) && fs.readdirSync(fx.out).join(',') === 'keep.txt' && fs.readFileSync(path.join(fx.out, 'keep.txt'), 'utf8') === 'previous build';
        if (r.status === 0 || !kept || !String(r.stderr).includes('download file:')) staleAccepted.push(label);
      }
      if (staleAccepted.length) fail('download file check did not stop for: ' + staleAccepted.join('; '));
      else ok('download file: ' + stale.length + ' missing, mismatched or stale cases stop the build before the output directory is touched');

      if (accepted.length) fail('download details validation accepted or did not stop for: ' + accepted.join('; '));
      else if (failed === db) ok('download size and sha256: ' + count + ' invalid values stop the build before the output directory is touched');
    } finally { rmDir(fx.dir); }
  }

  // every built page: CSP meta first, no inline scripts, no inline styles or handlers, only safe URL schemes
  const csp = ('<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="' + escHtml(CSP) + '">\n');
  const cspBad = [];
  if (/unsafe-|\*|data:|http:/.test(CSP) || !/default-src 'none'/.test(CSP) || !/script-src 'self'(;|$)/.test(CSP) || !/object-src 'none'/.test(CSP) || !/base-uri 'none'/.test(CSP) || !/form-action 'self'/.test(CSP) || !/connect-src 'self'/.test(CSP)) cspBad.push('policy text is too loose or missing a required directive');
  for (const f2 of htmlFiles) {
    const h = fs.readFileSync(f2, 'utf8'), rf = path.relative(dist, f2);
    if (!h.includes(csp)) cspBad.push(rf + ': CSP meta missing or not right after charset');
    if ((h.match(/http-equiv="Content-Security-Policy"/g) || []).length !== 1) cspBad.push(rf + ': need exactly one CSP meta');
    for (const m of h.matchAll(/<script\b([^>]*)>/g)) if (!/\bsrc="[^"]+"/.test(m[1]) && !/type="application\/ld\+json"/.test(m[1])) cspBad.push(rf + ': inline script');
    if (/<script\b(?![^>]*\bsrc=)(?![^>]*ld\+json)/.test(h)) cspBad.push(rf + ': inline script');
    if (/<style\b|\sstyle=|\son[a-z]+=|<base\b|<iframe|<object|<embed|http-equiv="refresh"/i.test(h)) cspBad.push(rf + ': inline style, event handler, base, frame or refresh');
    for (const m of h.matchAll(/\s(?:href|src|action)="([^"]*)"/g)) {
      const u = m[1].replace(/&amp;/g, '&');
      if (/^\s*(javascript|data|vbscript|file|blob):/i.test(u) || /^\/\//.test(u) || /^http:/i.test(u)) cspBad.push(rf + ': unsafe URL ' + u.slice(0, 60));
      else if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^(https|mailto):/i.test(u)) cspBad.push(rf + ': unexpected URL scheme ' + u.slice(0, 60));
    }
    if (/src="[^"]*theme-boot\.js\?v=[0-9a-f]{10}"/.test(h) === false) cspBad.push(rf + ': theme-boot.js missing');
    else if (h.indexOf('theme-boot.js') > h.indexOf('<title>')) cspBad.push(rf + ': theme-boot.js must load in the head before the title');
  }
  if (!fs.existsSync(path.join(root, 'static/js/theme-boot.js'))) cspBad.push('static/js/theme-boot.js missing');
  if (cspBad.length) fail('CSP: ' + cspBad.slice(0, 8).join('; '));
  else ok('CSP meta right after charset on all ' + htmlFiles.length + ' pages (incl. /submit/); no inline scripts (JSON-LD aside), styles or handlers; only https:, mailto: or relative URLs; theme boot is a file in the head');
  if (failed === before) ok('escaping and CSP checks done');
}

// 3c. no per-submission wake (P3-2): store tooling stays batched and manual
section('submissions stay batched and manual (no wake)');
{
  // tools/scans.mjs is skipped: it lists agent-tool names as injection-detection patterns, it never calls them
  const files3 = ['build.mjs', ...fs.readdirSync(path.join(root, 'tools')).filter((n) => /\.(mjs|gs)$/.test(n) && n !== 'scans.mjs').map((n) => 'tools/' + n), ...fs.readdirSync(path.join(root, 'scripts')).map((n) => 'scripts/' + n), ...fs.readdirSync(path.join(root, 'static/js')).map((n) => 'static/js/' + n)];
  const WAKE = /SendToAgent|send_to_agent|sendToAgent|wakeAgent|wake[_ -]?(?:up|bot|agent)|webhooks?\b|hooks\.slack\.com|discord(?:app)?\.com\/api|slack\.com\/api|api\.telegram\.org|MailApp|GmailApp|\.sendMail\(|sendEmail\(|\bnotify\(/i;
  const hits3 = files3.filter((f2) => WAKE.test(fs.readFileSync(path.join(root, f2), 'utf8')));
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  if (hits3.length) fail('store tooling must not push a notification or wake a bot per submission: ' + hits3.join(', '));
  else if (!/No bot is woken per submission/.test(readme)) fail('README must keep the "No bot is woken per submission" rule');
  else ok(files3.length + ' tooling, script and page files have no webhook, chat, mail or agent-wake calls; README states the batched, manual rule');
}

// 4. HTML validation
section('HTML validation');
const hv = path.join(root, 'node_modules/.bin/html-validate');
if (fs.existsSync(hv)) {
  const r = spawnSync(hv, ['--formatter', 'text', ...htmlFiles], { cwd: root, encoding: 'utf8' });
  if (r.status === 0) ok(`html-validate: ${htmlFiles.length} pages valid`); else fail(`html-validate:\n${r.stdout}${r.stderr}`);
} else skip('html-validate not installed (npm install)');

// 5. Accessibility (axe-core in headless Chrome)
section('accessibility (axe-core, WCAG 2 A/AA)');
const chrome = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
let pw, axePath;
try { pw = await import('playwright-core'); axePath = path.join(root, 'node_modules/axe-core/axe.min.js'); if (!fs.existsSync(axePath)) throw 0; } catch { pw = null; }
if (!pw || !chrome) skip('axe-core/playwright-core or Chrome not available');
else {
  const browser = await pw.chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--allow-file-access-from-files'] });
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    for (const f of htmlFiles) {
      const page = await browser.newPage({ viewport: vp });
      await page.goto(pathToFileURL(f).href);
      await page.evaluate(fs.readFileSync(axePath, 'utf8')); // evaluate, not addScriptTag: the pages' CSP blocks injected inline scripts
      for (const theme of ['dark', 'light']) {
        await page.evaluate((t) => { if (t === 'light') document.documentElement.setAttribute('data-theme', 'light'); else document.documentElement.removeAttribute('data-theme'); }, theme);
        const res = await page.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } }));
        const v = res.violations;
        if (v.length) fail(`${path.relative(dist, f)} @${vp.width}px ${theme}: ${v.map((x) => `${x.id} (${x.nodes.length}): ${x.nodes[0].target}`).join('; ')}`);
      }
      await page.close();
    }
  }
  // keyboard + filter behaviour on the home page
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.join(dist, 'index.html')).href + '#web');
  const pressed = await page.getAttribute('button[data-platform="web"]', 'aria-pressed');
  await page.click('button[data-platform="android"]');
  const visibleAndroid = await page.$$eval('[data-platforms]', (els) => els.filter((e) => !e.hidden).map((e) => e.dataset.platforms));
  await page.click('button[data-platform="ios"]');
  const visibleIos = await page.$$eval('[data-platforms]', (els) => els.filter((e) => !e.hidden).length);
  const webCount = apps.filter((a) => a.platforms.includes('web') || a.platforms.includes('ios')).length;
  const fresh = await browser.newPage();
  await fresh.goto(pathToFileURL(path.join(dist, 'apps', apps[0].id, 'index.html')).href);
  await fresh.keyboard.press('Tab');
  const firstFocus = await fresh.evaluate(() => document.activeElement.className);
  if (pressed !== 'true') fail('hash #web did not preselect the Web filter');
  else if (!visibleAndroid.every((p) => p.includes('android'))) fail('Android filter shows non-Android apps');
  else if (visibleIos !== webCount) fail(`iOS filter should show ${webCount} web/iOS apps, showed ${visibleIos}`);
  else if (firstFocus !== 'skip-link') fail('first Tab stop is not the skip link');
  else ok(`axe clean on ${htmlFiles.length} pages x 2 viewports x 2 themes; filters, hash state and skip link work`);

  // theme toggle: dark by default even when the OS prefers light; keyboard toggles; choice persists
  const ctx = await browser.newContext({ colorScheme: 'light' });
  const tp = await ctx.newPage();
  const home = pathToFileURL(path.join(dist, 'index.html')).href;
  await tp.goto(home);
  const t0 = await tp.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const btnVisible = await tp.isVisible('[data-theme-toggle]');
  await tp.focus('[data-theme-toggle]');
  await tp.keyboard.press('Enter');
  const t1 = await tp.evaluate(() => [document.documentElement.getAttribute('data-theme'), document.querySelector('[data-theme-toggle]').getAttribute('aria-pressed'), localStorage.getItem('aipp-theme')]);
  await tp.goto(pathToFileURL(path.join(dist, 'apps', apps[0].id, 'index.html')).href);
  const t2 = await tp.evaluate(() => [document.documentElement.getAttribute('data-theme'), document.querySelector('[data-theme-toggle]').getAttribute('aria-pressed')]);
  await tp.keyboard.press('Tab'); await tp.keyboard.press('Tab'); await tp.keyboard.press('Tab'); await tp.keyboard.press('Tab');
  const focused = await tp.evaluate(() => document.activeElement.hasAttribute('data-theme-toggle'));
  await tp.keyboard.press('Space');
  const t3 = await tp.evaluate(() => [document.documentElement.getAttribute('data-theme'), localStorage.getItem('aipp-theme')]);
  if (t0 !== null || !btnVisible) fail(`default theme should be dark with a visible toggle (got ${t0}, visible ${btnVisible})`);
  else if (t1.join() !== 'light,true,light') fail(`Enter on toggle should switch to light and persist (got ${t1})`);
  else if (t2.join() !== 'light,true') fail(`light choice not restored on next page (got ${t2})`);
  else if (!(focused && t3[0] === null && t3[1] === 'dark')) fail(`keyboard toggle back to dark failed (focused ${focused}, got ${t3})`);
  else ok('theme: dark by default under OS light preference; toggle works by keyboard, aria-pressed updates, choice persists across pages');
  await ctx.close();
  for (const dev of ['iPhone 13', 'Pixel 7']) {
    const mctx = await browser.newContext({ ...pw.devices[dev] });
    const mp = await mctx.newPage();
    await mp.goto(pathToFileURL(path.join(dist, 'apps', apps[0].id, 'index.html')).href);
    const th = () => mp.evaluate(() => [document.documentElement.getAttribute('data-theme') || 'dark', getComputedStyle(document.body).color, document.querySelector('[data-theme-toggle]').getAttribute('aria-label')]);
    const m0 = await th(); await mp.tap('[data-theme-toggle]'); const m1 = await th(); await mp.tap('[data-theme-toggle]'); const m2 = await th();
    const size = await mp.$eval('[data-theme-toggle]', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, e.textContent.trim()]; });
    if (m0[0] !== 'dark' || m1[0] !== 'light' || m2[0] !== 'dark' || m0[1] === m1[1]) fail(`${dev}: tapping the toggle should switch dark -> light -> dark and change colors (got ${m0[0]}, ${m1[0]}, ${m2[0]})`);
    else if (!m0[2] || size[2] || size[0] > 48 || size[0] < 24) fail(`${dev}: toggle must be a small icon-only button with an aria-label (got ${size})`);
    else ok(`${dev} emulation: real taps switch dark -> light -> dark; small icon-only toggle with aria-label`);
    for (const t of ['dark', 'light']) {
      await mp.evaluate((x) => { if (x === 'light') document.documentElement.setAttribute('data-theme', 'light'); else document.documentElement.removeAttribute('data-theme'); }, t);
      const vis = await mp.$$eval('.brand img', (els) => els.filter((e) => e.offsetParent !== null).map((e) => [e.getAttribute('src'), e.getBoundingClientRect().width, e.complete && e.naturalWidth > 0]));
      const words = await mp.$eval('.brand', (e) => e.innerText.replace(/\s+/g, ' ').trim());
      const pos = await mp.$eval('.site-header', (e) => [getComputedStyle(e).position, getComputedStyle(e).backgroundColor]);
      if (vis.length !== 1 || !vis[0][0].includes(`tile-main-${t}.svg?v=`) || !vis[0][2] || words !== site.name) fail(`${dev} ${t}: header should show the ${t} tile plus "${site.name}" (got ${JSON.stringify(vis)} "${words}")`);
      else if (pos[0] !== 'sticky' || /rgba\(.*, 0(\.\d+)?\)$/.test(pos[1])) fail(`${dev} ${t}: header must be sticky with an opaque background (got ${pos})`);
      else ok(`${dev} ${t}: sticky opaque header shows the ${t} tile and the site name`);
    }
    const hp = await mctx.newPage();
    await hp.goto(pathToFileURL(path.join(dist, 'index.html')).href);
    for (const t of ['dark', 'light']) {
      await hp.evaluate((x) => { if (x === 'light') document.documentElement.setAttribute('data-theme', 'light'); else document.documentElement.removeAttribute('data-theme'); }, t);
      const lv = await hp.$$eval('.home-lockup img', (els) => els.filter((e) => e.offsetParent !== null).map((e) => [e.getAttribute('src'), e.getBoundingClientRect().width, e.complete && e.naturalWidth > 0]));
      if (lv.length !== 1 || !lv[0][0].includes(`lockup-lite-${t}.svg?v=`) || lv[0][1] < 160 || !lv[0][2]) fail(`${dev} ${t}: home should show only the ${t} Lite lockup, loaded, >=160px (got ${JSON.stringify(lv)})`);
      else ok(`${dev} ${t}: home shows the ${t} Lite lockup at ${Math.round(lv[0][1])}px`);
    }
    await mctx.close();
  }
  // CSP enforced in a real browser: no violations on any page, scripts still work, injected inline script is blocked
  {
    const viol = []; let injected = null;
    for (const f2 of htmlFiles) {
      const cp = await browser.newPage();
      cp.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) viol.push(path.relative(dist, f2) + ': ' + m.text().slice(0, 120)); });
      cp.on('pageerror', (e) => viol.push(path.relative(dist, f2) + ': page error ' + e.message.slice(0, 100)));
      await cp.goto(pathToFileURL(f2).href);
      await cp.waitForLoadState('load');
      await cp.close();
    }
    const ip = await browser.newPage(); // separate page: its own (expected) violation is not counted above
    await ip.goto(pathToFileURL(path.join(dist, 'index.html')).href);
    injected = await ip.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__injected = 1'; document.head.appendChild(s); return window.__injected || 0; });
    await ip.close();
    if (viol.length) fail('CSP violations in the browser: ' + viol.slice(0, 4).join(' | '));
    else if (injected !== 0) fail('an injected inline script ran despite the CSP');
    else ok('real browser: zero CSP violations on ' + htmlFiles.length + ' pages (theme, filters and form scripts load as files); an injected inline script is blocked');
  }
  await browser.close();
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
