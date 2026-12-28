import crypto from 'node:crypto';
// Build dist/ from data/apps.json + data/site.json + static/. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { resolveSiteUrl } from './siteurl.mjs';
import { resolveFrontOfficeEmail, frontOfficeReady, editRequestPanel } from './tools/edit-requests.mjs';
import { esc, findSymlinks, attr, safeSegment, safeRelPath, safeStaticPath, safeHttps, githubUserUrl, repoUrl as repoHref, CSP } from './escape.mjs';
import { FIELDS, COLLECTION, FORM_VERSION, RECORD_MAX_BYTES, PLATFORMS as SUBMIT_PLATFORMS, manifest as siteDataManifest } from './tools/submission-schema.mjs';

const root = path.dirname(new URL(import.meta.url).pathname);
const out = process.env.OUT_DIR ? path.resolve(process.env.OUT_DIR) : path.join(root, 'dist'); // OUT_DIR: tests only
const frontOffice = resolveFrontOfficeEmail(root);
const site = JSON.parse(fs.readFileSync(path.join(root, 'data/site.json'), 'utf8'));
const { apps } = JSON.parse(fs.readFileSync(path.join(root, 'data/apps.json'), 'utf8'));

const PLATFORMS = { android: 'Android', ios: 'iOS', windows: 'Windows', macos: 'macOS', web: 'Web' };
const FILTERS = ['all', 'android', 'ios', 'windows', 'macos', 'web'];
const { url: base, source: siteUrlSource } = resolveSiteUrl(root, site);
const repoUrl = (a) => repoHref(site.githubOwner, a.repo); // validated and HTML-escaped
const known = (v) => v && v !== 'Unknown';
// Placeholder panels ("coming soon") stay hidden unless data/site.json turns them on.
if (Object.hasOwn(site, 'showPlaceholderPanels') && typeof site.showPlaceholderPanels !== 'boolean') throw new Error('unsafe site.showPlaceholderPanels: expected true or false');
const showPlaceholders = site.showPlaceholderPanels === true;

// Validate every data value that ends up in an attribute, href or src BEFORE any page is written (JC-422).
// A bad value stops the build with an error; it never reaches the HTML.
{
  safeSegment(site.githubOwner, 'site.githubOwner'); safeSegment(site.lang, 'site.lang');
  for (const k of ['dark', 'light', 'tileDark', 'tileLight']) safeStaticPath(root, site.logo[k], `site.logo.${k}`);
  for (const k of ['width', 'height']) if (!Number.isInteger(site.logo[k])) throw new Error(`unsafe site.logo.${k}`);
  const dims = (img, w) => { for (const k of ['width', 'height']) if (!Number.isInteger(img[k]) || img[k] < 1) throw new Error(`unsafe ${w}.${k}`); };
  for (const a of apps) {
    safeSegment(a.id, 'app id'); safeSegment(a.repo, `${a.id} repo`);
    safeStaticPath(root, a.icon.src, `${a.id} icon.src`);
    for (const sh of a.screenshots) { safeStaticPath(root, sh.src, `${a.id} screenshot src`); dims(sh, `${a.id} screenshot`); }
    for (const p of a.platforms) if (!Object.hasOwn(PLATFORMS, p)) throw new Error(`unsafe ${a.id} platform: ${JSON.stringify(p)}`);
    for (const p of Object.keys(a.platformNotes || {})) if (!Object.hasOwn(PLATFORMS, p)) throw new Error(`unsafe ${a.id} platformNotes key: ${JSON.stringify(p)}`);
    for (const u of a.updates) if (u.date && !/^\d{4}-\d{2}-\d{2}$/.test(u.date)) throw new Error(`unsafe ${a.id} update date: ${JSON.stringify(u.date)}`);
    const download = a.links && a.links.download;
    if (download && typeof download === 'object') {
      if (Object.hasOwn(download, 'size') && (!Number.isSafeInteger(download.size) || download.size <= 0)) throw new Error('unsafe ' + a.id + ' download size: expected a positive integer number of bytes');
      if (Object.hasOwn(download, 'sha256') && (typeof download.sha256 !== 'string' || download.sha256.length !== 64 || !/^[0-9a-f]{64}$/.test(download.sha256))) throw new Error('unsafe ' + a.id + ' download sha256: expected 64 lowercase hex characters');
      if (Object.hasOwn(download, 'size') || Object.hasOwn(download, 'sha256')) {
        safeHttps(download.url, a.id + ' download url');
        const basename = new URL(download.url).pathname.split('/').pop();
        if (typeof download.file !== 'string' || !download.file || download.file !== basename) throw new Error('unsafe ' + a.id + ' download file: must match the filename in the download URL; update or remove size and sha256 when the download changes');
      }
    }
  }
}

// Header brand: swappable logo (dark + light variant) and a separate "Lite" label.
// Cache-busting: asset URLs carry a short content hash, so phones never pair new HTML with stale CSS/JS.
const assetHash = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'static', f))).digest('hex').slice(0, 10);
const asset = (rel, f) => esc(`${rel}${safeRelPath(f, 'asset')}?v=${assetHash(f)}`);

function logo(rel) {
  // Header: main tile mark (28px, decorative) plus the visible name words. CSS picks dark/light by theme.
  const L = site.logo;
  const word = site.name.replace(/\s*Lite$/, '');
  const img = (src, cls) => `<img class="logo ${cls}" src="${asset(rel, src)}" alt="" width="28" height="28">`;
  return img(L.tileDark, 'logo-tile logo-dark') + img(L.tileLight, 'logo-tile logo-light') + `<span class="brand-word">${esc(word)}</span><span class="brand-lite">Lite</span>`;
}
// Home: Designer's Lite lockup centered at the top of the main content.
function lockup(rel) {
  const L = site.logo;
  const img = (src, cls) => `<img class="logo ${cls}" src="${asset(rel, src)}" alt="${esc(L.alt)}" width="${L.width}" height="${L.height}">`;
  return `<div class="home-lockup">${img(L.dark, 'logo-lockup logo-dark')}${img(L.light, 'logo-lockup logo-light')}</div>`;
}

function page({ title, description, rel, canonicalPath, body, jsonLd, ogImage = 'og-image.png', scripts = '', noindex = false }) {
  const canonical = `${base}/${canonicalPath}`;
  return `<!DOCTYPE html>
<html lang="${attr(site.lang)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${esc(CSP)}">
<meta name="viewport" content="width=device-width, initial-scale=1">${noindex ? '\n<meta name="robots" content="noindex">' : ''}
<script src="${asset(rel, 'js/theme-boot.js')}"></script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<meta name="theme-color" content="#0a0e24">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(`${base}/${ogImage}?v=${assetHash(ogImage)}`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(`${base}/${ogImage}?v=${assetHash(ogImage)}`)}">
<link rel="icon" href="${asset(rel, 'favicon.ico')}" sizes="any">
<link rel="icon" href="${asset(rel, 'favicon.svg')}" type="image/svg+xml">
<link rel="icon" href="${asset(rel, 'favicon-32.png')}" sizes="32x32" type="image/png">
<link rel="manifest" href="${asset(rel, 'manifest.webmanifest')}">
<link rel="apple-touch-icon" href="${asset(rel, 'apple-touch-icon.png')}">
<link rel="stylesheet" href="${asset(rel, 'css/style.css')}">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>\n` : ''}</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header"><div class="wrap">
  <a class="brand" href="${rel}index.html">${logo(rel)}</a>
  <div class="header-actions">
    <a class="btn header-submit" href="${esc(rel + 'submit/index.html')}"${canonicalPath === 'submit/' ? ' aria-current="page"' : ''}>Submit an app</a>
    <button type="button" class="theme-toggle" data-theme-toggle aria-pressed="false" aria-label="Light mode" title="Light mode" hidden><svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/></svg><svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg></button>
  </div>
</div></header>
<main id="main" class="wrap" tabindex="-1">
${body}
</main>
<footer class="site-footer"><div class="wrap">
  <p>${esc(site.footer)} <a href="${esc(rel + 'submit/index.html')}">Submit an app</a>.</p>
  <p class="fineprint">${esc(site.name)} v${esc(site.version)}</p>
  ${site.disclaimer ? `<p class="disclaimer">${esc(site.disclaimer)}</p>` : ''}
</div></footer>
<script src="${asset(rel, 'js/theme.js')}" defer></script>
${scripts}</body>
</html>
`;
}

// Open: primary action for web apps once links.openWeb is set (null = nothing renders).
const openWeb = (a) => (a.platforms.includes('web') && a.links && a.links.openWeb) || null;
const openIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.75 2h3.5a.75.75 0 0 1 0 1.5h-3.5a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25v-3.5a.75.75 0 0 1 1.5 0v3.5A1.75 1.75 0 0 1 12.25 14h-8.5A1.75 1.75 0 0 1 2 12.25v-8.5C2 2.784 2.784 2 3.75 2Zm6.854-1h4.146a.25.25 0 0 1 .25.25v4.146a.25.25 0 0 1-.427.177L13.03 4.03 9.28 7.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.75-3.75-1.543-1.543A.25.25 0 0 1 10.604 1Z"/></svg>';
const wip = (a) => a.underConstruction ? ' <span class="wip">Under construction</span>' : '';
const badges = (a) => a.platforms.map((p) => `<span class="badge ${p}">${PLATFORMS[p]}</span>`).join('');
const iconImg = (a, rel, size, eager = false) =>
  `<img src="${esc(rel + a.icon.src)}" alt="${esc(a.icon.alt)}" width="${size}" height="${size}"${eager ? '' : ' loading="lazy"'} decoding="async">`;

// ---- home
const cards = apps.map((a) => `  <li class="card" data-platforms="${esc(a.platforms.join(' '))}">
    <div class="card-head">${iconImg(a, '', 64)}<h2><a href="apps/${esc(a.id)}/index.html">${esc(a.name)}</a>${wip(a)}</h2></div>
    <p>${esc(a.summary)}</p>
    <div class="meta">${badges(a)}<span class="version">${known(a.version) ? 'v' + esc(a.version) : 'Version unknown'}</span></div>
  </li>`).join('\n');

const home = page({
  title: `${site.name}: apps for everyday things`,
  description: site.description,
  rel: '',
  canonicalPath: '',
  jsonLd: { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: `${base}/`, description: site.description },
  body: `${lockup('')}
<section class="hero" aria-labelledby="hero-title">
  <h1 id="hero-title" class="visually-hidden">${esc(site.hero.title)}</h1>
  <p>${esc(site.hero.lead)}</p>
</section>
<section aria-labelledby="apps-title">
  <h2 id="apps-title" class="visually-hidden">Apps</h2>
  <div class="filters" role="group" aria-label="Filter apps by platform" data-filters hidden>
${FILTERS.map((p) => `    <button type="button" class="chip" data-platform="${p}" aria-pressed="${p === 'all'}">${p === 'all' ? 'All' : PLATFORMS[p]}</button>`).join('\n')}
  </div>
  <p class="filter-note" data-filter-note aria-live="polite"></p>
  <ul class="grid">
${cards}
  </ul>
</section>`,
  scripts: `<script src="${asset('', 'js/filter.js')}" defer></script>\n`,
});

// ---- app pages
// Download details: generated once here for every app with an APK download.
function formatBytes(n) {
  if (n >= 10000000) return Math.round(n / 1000000) + ' MB';
  if (n >= 1000000) return Number((n / 1000000).toFixed(1)) + ' MB';
  if (n >= 1000) return Math.round(n / 1000) + ' KB';
  return n + (n === 1 ? ' byte' : ' bytes');
}
function downloadDetails(dl) {
  if (!dl) return '';
  const size = Object.hasOwn(dl, 'size') ? ', ' + esc(formatBytes(dl.size)) : '';
  const hash = Object.hasOwn(dl, 'sha256')
    ? '<p class="download-hash"><strong>SHA-256:</strong> <code>' + esc(dl.sha256) + '</code></p><p>This code is optional: it helps confirm that your downloaded file is exactly the same as the file listed here.</p>'
    : '';
  return '<div class="download-details">' +
    '<p class="download-summary">Android APK' + size + '</p>' +
    '<details class="install-help"><summary>How to install</summary>' +
    '<ol>' +
    '<li>On your Android phone, tap Download.</li>' +
    "<li>Open the downloaded file from your browser's downloads or the Downloads folder.</li>" +
    '<li>If Android asks, allow your browser (or the app you opened the file with) to install apps from this source. Then go back and tap the file again if needed.</li>' +
    '<li>Tap Install. Google Play Protect may show a warning because this app is not from the Google Play Store. Only continue if you trust the app; if you are unsure, cancel and delete the file.</li>' +
    '</ol>' + hash +
    '</details></div>' + '\n';
}
function appPage(a) {
  const rel = '../../';
  const repo = repoUrl(a);
  const dl = a.links && a.links.download;
  // Accessible gallery: a keyboard-scrollable list of figures; each image links to its full-size file.
  // Gallery: keyboard-focusable, horizontally scrolling list; alt text only, no captions or how-to text.
  const shots = a.screenshots.length
    ? `<ul class="gallery" tabindex="0" aria-label="${esc(a.name)} screenshots">
${a.screenshots.map((s, i) => `  <li class="${s.width > s.height ? 'wide' : 'tall'}"><a href="${esc(rel + s.src)}"><img src="${esc(rel + s.src)}" alt="${esc(s.alt)}" width="${s.width}" height="${s.height}" loading="${i ? 'lazy' : 'eager'}" decoding="async"></a></li>`).join('\n')}
</ul>`
    : `<div class="shot-placeholder" role="note"><p><strong>Screenshots coming soon.</strong></p></div>`;
  const updates = a.updates.length
    ? a.updates.slice(0, 1).map((u) => `<h3>Version ${esc(u.version)}${u.date ? ` <span class="upd-date">(<time datetime="${esc(u.date)}">${new Date(u.date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}</time>)</span>` : ''}</h3><ul>${u.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`).join('')
    : '<p>No release notes published yet.</p>';
  const notes = Object.entries(a.platformNotes || {}).map(([p, n]) => `<li><strong>${PLATFORMS[p]}:</strong> ${esc(n)}</li>`).join('');
  const iosNote = a.platforms.includes('ios') ? '' : a.platforms.includes('web')
    ? '<li><strong>iPhone and iPad:</strong> no native iOS app yet; use the Web version in Safari.</li>' : '';
  const ld = {
    '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: a.name, description: a.summary,
    applicationCategory: a.category, operatingSystem: a.platforms.map((p) => PLATFORMS[p]).join(', '),
    url: `${base}/apps/${a.id}/`, image: `${base}/${a.icon.src}`, sameAs: [repoHref(site.githubOwner, a.repo)],
    author: { '@type': 'Person', name: site.githubOwner, url: `https://github.com/${site.githubOwner}` },
  };
  if (known(a.version)) ld.softwareVersion = a.version;
  if (dl) { safeHttps(dl.url, `${a.id} download url`); ld.downloadUrl = dl.url; }
  if (a.links.iosAppStore) { safeHttps(a.links.iosAppStore, `${a.id} iosAppStore`); ld.installUrl = a.links.iosAppStore; }
  const dlIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-2.5a.75.75 0 0 1 1.5 0v2.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25v-2.5a.75.75 0 0 1 1.5 0v2.5A1.75 1.75 0 0 1 13.25 14ZM7.25 7.689V2a.75.75 0 0 1 1.5 0v5.689l1.97-1.969a.749.749 0 1 1 1.06 1.06l-3.25 3.25a.749.749 0 0 1-1.06 0L4.22 6.78a.749.749 0 1 1 1.06-1.06l1.97 1.969Z"/></svg>';
  const gh = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.25a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Zm0 2.122a2.25 2.25 0 1 0-1.5 0v.878A2.25 2.25 0 0 0 5.75 8.5h1.5v2.128a2.251 2.251 0 1 0 1.5 0V8.5h1.5a2.25 2.25 0 0 0 2.25-2.25v-.878a2.25 2.25 0 1 0-1.5 0v.878a.75.75 0 0 1-.75.75h-4.5A.75.75 0 0 1 5 6.25v-.878Zm3.75 7.378a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Zm3-8.75a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Z"/></svg>';
  return page({
    title: `${a.name} | ${site.name}`,
    description: a.summary,
    rel,
    canonicalPath: `apps/${a.id}/`,
    jsonLd: ld,
    body: `<nav class="crumbs" aria-label="Breadcrumb"><a href="${rel}index.html">All apps</a> <span aria-hidden="true">/</span> <span aria-current="page">${esc(a.name)}</span></nav>
<section class="app-hero" aria-labelledby="app-title">
  ${iconImg(a, rel, 96, true)}
  <div><h1 id="app-title">${esc(a.name)}${wip(a)}</h1><p>${esc(a.summary)}</p><p class="author">By <a href="${githubUserUrl(site.githubOwner)}">${esc(site.githubOwner)}</a></p></div>
</section>
<div class="actions${openWeb(a) ? ' has-open' : ''}" role="group" aria-label="Get ${esc(a.name)}">
  ${openWeb(a) ? `<a class="btn action open" href="${safeHttps(openWeb(a), `${a.id} openWeb`)}" target="_blank" rel="noopener" aria-label="Open ${esc(a.name)} web app (opens in a new tab)">${openIcon}Open</a>` : ''}
  ${dl ? `<a class="btn action dl" href="${safeHttps(dl.url, `${a.id} download url`)}">${dlIcon}${/^Download /.test(dl.label) ? `<span>Download<span class="more"> ${esc(dl.label.slice(9))}</span></span>` : esc(dl.label)}</a>` : ''}
  <a class="btn action fork" href="${repo}/fork">${gh}<span>Fork<span class="more"> on GitHub</span></span></a>
  ${a.links.iosAppStore ? `<a class="btn action" href="${safeHttps(a.links.iosAppStore, `${a.id} iosAppStore`)}">App Store</a>` : ''}
</div>
${downloadDetails(dl)}<div class="app-layout">
  <div>
    <section class="panel" aria-labelledby="shots-title"><h2 id="shots-title">Screenshots</h2>${shots}</section>
    <section class="panel" aria-labelledby="about-title" data-section="about"><h2 id="about-title">About</h2>${a.about.map((p) => `<p>${esc(p)}</p>`).join('')}</section>
    <section class="panel updates" aria-labelledby="updates-title" data-section="updates"><h2 id="updates-title">Updates</h2>${updates}</section>
    ${showPlaceholders ? '<section class="panel soon" aria-labelledby="forks-title"><h2 id="forks-title">Vetted forks</h2><p>Vetted forks coming soon. Forks that pass review will be listed here.</p></section>' : ''}
    ${(showPlaceholders || frontOfficeReady(frontOffice)) ? editRequestPanel(a, frontOffice, esc) : ''}
  </div>
  <aside class="panel" aria-labelledby="facts-title">
    <h2 id="facts-title">Details</h2>
    <dl class="facts">
      <dt>Version</dt><dd>${known(a.version) ? esc(a.version) : 'Unknown'}</dd>
      <dt>Platforms</dt><dd><span class="meta">${badges(a)}</span></dd>
      ${a.builtWith ? `<dt>Built with</dt><dd>${esc(a.builtWith)}</dd>` : ''}
      <dt>Source</dt><dd><a href="${repo}">${esc(site.githubOwner)}/${esc(a.repo)}</a></dd>
      ${a.appId ? `<dt>App ID</dt><dd>${esc(a.appId)}</dd>` : ''}
    </dl>
    ${notes || iosNote ? `<ul class="notes">${notes}${iosNote}</ul>` : ''}
    <section class="technical" aria-labelledby="tech-title" data-section="technical"><h3 id="tech-title">Technical details</h3>${a.technical.map((p) => `<p>${esc(p)}</p>`).join('')}</section>
  </aside>
</div>`,
  });
}

// ---- developer submission form (JC-28). Posts to the owner-only Site Data collection on this same site.
function submitPage() {
  const rel = '../';
  const field = (f) => {
    safeSegment(f.name, 'form field name'); const id = `f-${f.name}`, hid = `${id}-help`, eid = `${id}-err`;
    const help = f.help ? `<p class="hint" id="${hid}">${esc(f.help)}</p>` : '';
    const desc = `${f.help ? hid + ' ' : ''}${eid}`;
    const req = f.required ? ' required' : '';
    const star = f.required && f.kind !== 'checkbox' ? ' <span class="req" aria-hidden="true">*</span>' : '';
    const data = `${f.minLength ? ` minlength="${f.minLength}"` : ''}${f.pattern ? ` data-pattern="${esc(f.pattern)}"` : ''}${f.pairsWith ? ` data-pairs-with="${esc(f.pairsWith)}"` : ''}`;
    const err = `<p class="field-error" id="${eid}" hidden></p>`;
    if (f.kind === 'checkbox') return `<div class="field check"><input type="checkbox" id="${id}" name="${f.name}" aria-describedby="${desc}"${req}><label for="${id}">${esc(f.label)}</label>${help}${err}</div>`;
    if (f.kind === 'platforms') return `<fieldset class="field platforms" id="${id}" aria-describedby="${eid}" data-group="${f.name}"><legend>${esc(f.label)}${star}</legend>${SUBMIT_PLATFORMS.map(([v, l]) => `<div class="check"><input type="checkbox" id="${id}-${v}" name="${f.name}[]" value="${v}"><label for="${id}-${v}">${esc(l)}</label></div>`).join('')}${err}</fieldset>`;
    if (f.kind === 'select') return `<div class="field"><label for="${id}">${esc(f.label)}${star}</label>${help}<select id="${id}" name="${f.name}" aria-describedby="${desc}"${req}>${f.required ? '<option value="">Choose one</option>' : ''}${f.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>${err}</div>`;
    if (f.kind === 'textarea') return `<div class="field"><label for="${id}">${esc(f.label)}${star}</label>${help}<textarea id="${id}" name="${f.name}" rows="4" maxlength="${f.maxLength}" aria-describedby="${desc}"${req}${data}></textarea>${err}</div>`;
    const type = f.kind === 'email' ? 'email' : f.kind === 'url' ? 'url' : 'text';
    const ac = f.autocomplete ? ` autocomplete="${esc(f.autocomplete)}"` : type === 'url' ? ' inputmode="url" autocomplete="off"' : ' autocomplete="off"';
    return `<div class="field"><label for="${id}">${esc(f.label)}${star}</label>${help}<input type="${type}" id="${id}" name="${f.name}" maxlength="${f.maxLength}"${ac} aria-describedby="${desc}"${req}${data}${type === 'url' ? ' placeholder="https://"' : ''}>${err}</div>`;
  };
  const group = (sec, title, intro = '') => `<fieldset class="panel form-section"><legend>${esc(title)}</legend>${intro}${FIELDS.filter((f) => f.section === sec).map(field).join('\n')}</fieldset>`;
  const hp = FIELDS.find((f) => f.kind === 'honeypot');
  return page({
    title: `Submit an app | ${site.name}`,
    description: 'Invite only: list a pre-approved app on the store.',
    rel,
    canonicalPath: 'submit/',
    noindex: true,
    body: `<nav class="crumbs" aria-label="Breadcrumb"><a href="${rel}index.html">All apps</a> <span aria-hidden="true">/</span> <span aria-current="page">Submit an app</span></nav>
<section class="app-hero no-icon" aria-labelledby="submit-title"><div><h1 id="submit-title">Submit an app</h1><p>This form is invite only, so get the store owner's okay first. The owner reviews every submission before anything goes live. Links are fine for images and downloads (Google Photos, Drive or Imgur work); uploads aren't supported.</p></div></section>
<section class="panel setup" aria-labelledby="setup-title">
  <h2 id="setup-title">Before you start</h2>
  <p>Only the fields marked * are required: your name or handle, an email, the app name, a one-line summary and at least one link. Fill in more if you like. Keep keys, private links and personal data out of the app and the listing.</p>
  <p class="privacy"><strong>Privacy:</strong> your contact email is stored privately with this site's form storage and seen only by the store owner and the store's review tools. It is never shown on the store or put in any repo. We aim to delete submissions within 90 days after review. To have yours deleted sooner, reply to your confirmation email.</p>
</section>
<form class="submit-form" id="submit-form" novalidate data-endpoint="${esc(`${rel}.herenow/data/${COLLECTION}`)}" data-form-version="${esc(FORM_VERSION)}" data-max-bytes="${esc(RECORD_MAX_BYTES)}">
<div class="error-summary" id="error-summary" tabindex="-1" role="alert" hidden><h2>Please fix these fields</h2><ul></ul></div>
<p class="hint">Fields marked <span class="req" aria-hidden="true">*</span><span class="visually-hidden">with an asterisk</span> are required.</p>
${group('dev', 'About you')}
${group('app', 'The app')}
${group('media', 'Icon and screenshots')}
${group('links', 'Links')}
${group('agree', 'Agreements')}
<div class="hp-field" aria-hidden="true"><label for="f-${hp.name}">${esc(hp.label)}</label><input type="text" id="f-${hp.name}" name="${esc(hp.name)}" tabindex="-1" autocomplete="off" maxlength="${hp.maxLength}"></div>
<div class="form-actions"><button type="submit" class="btn primary">Submit app</button></div>
<div class="form-status" id="form-status" role="status" aria-live="polite"></div>
</form>`,
    scripts: `<script src="${asset(rel, 'js/submit.js')}" defer></script>\n`,
  });
}

// ---- write
// Render every page first: a bad data value throws here, before dist/ is touched.
const appPages = apps.map((a) => [a.id, appPage(a)]);
const submitHtml = submitPage();
fs.rmSync(out, { recursive: true, force: true });
{ const links = findSymlinks(path.join(root, 'static')); if (links.length) throw new Error(`symlink under static/ (not allowed): ${links.slice(0, 5).join(', ')}`); }
fs.cpSync(path.join(root, 'static'), out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), home);
{ const m = JSON.parse(fs.readFileSync(path.join(root, 'static/manifest.webmanifest'), 'utf8'));
  m.icons = m.icons.map((i) => ({ ...i, src: `${i.src.split('?')[0]}?v=${assetHash(i.src.split('?')[0])}` }));
  fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify(m)); }
for (const [id, html] of appPages) {
  fs.mkdirSync(path.join(out, 'apps', id), { recursive: true });
  fs.writeFileSync(path.join(out, 'apps', id, 'index.html'), html);
}
fs.mkdirSync(path.join(out, 'submit'), { recursive: true });
fs.writeFileSync(path.join(out, 'submit', 'index.html'), submitHtml);
// here.now Site Data manifest (owner-only read). Applied only when Review & Release publishes this build.
fs.mkdirSync(path.join(out, '.herenow'), { recursive: true });
fs.writeFileSync(path.join(out, '.herenow', 'data.json'), JSON.stringify(siteDataManifest(), null, 2) + '\n');
const urls = ['', ...apps.map((a) => `apps/${a.id}/`)]; // /submit/ is invite only: not in the sitemap
fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(`${base}/${u}`)}</loc></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);
console.log(`built ${apps.length} app pages -> ${path.relative(process.cwd(), out) || out} (site URL from ${siteUrlSource})`);
