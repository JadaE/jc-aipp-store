#!/usr/bin/env node
// Opt-in listing freshness check: npm run check:freshness
// Compares data/apps.json versions with the latest published GitHub Release. Warnings only; always exits 0.
// The default npm test never runs this against the network.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hereNowAllowed } from './scans.mjs';

const VERSION = /^v?[0-9]+(?:[.][0-9]+)*$/;
const SEGMENT = /^[A-Za-z0-9._-]+$/;
const validSegment = (s) => typeof s === 'string' && SEGMENT.test(s) && s !== '.' && s !== '..';

function parseVersion(v) {
  if (typeof v !== 'string' || !VERSION.test(v)) return null;
  return v.replace(/^v/, '').split('.').map((x) => BigInt(x));
}

// > 0 when b is newer than a, < 0 when a is newer, 0 when equal, null when either is not numeric.
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] ?? 0n, q = y[i] ?? 0n;
    if (p !== q) return p < q ? 1 : -1;
  }
  return 0;
}

// Some apps publish through a public version.json next to an already-approved download.
// Derive that file only from the approved download URL already in the listing.
export function publicVersionUrl(app) {
  const url = app?.links?.download?.url;
  if (typeof url !== 'string' || !hereNowAllowed(url) || !url.endsWith('.apk')) return null;
  return new URL('version.json', url).href;
}

export async function checkFreshness({ apps, site, fetcher = globalThis.fetch }) {
  const warnings = [], results = [];
  for (const app of apps) {
    const id = validSegment(app?.id) ? app.id : '(unknown app)';
    const warn = (message) => { warnings.push(id + ': ' + message); results.push({ id, status: 'warning' }); };
    const skip = () => results.push({ id, status: 'skipped' });
    try {
      if (!validSegment(site?.githubOwner) || !validSegment(app?.repo)) { warn('cannot check freshness: invalid repository name'); continue; }
      const storeUrl = publicVersionUrl(app);
      const url = storeUrl || 'https://api.github.com/repos/' + encodeURIComponent(site.githubOwner) + '/' + encodeURIComponent(app.repo) + '/releases/latest';
      const res = await fetcher(url, {
        headers: { Accept: storeUrl ? 'application/json' : 'application/vnd.github+json', 'User-Agent': 'jc-aipp-store-freshness' },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      if (res.status === 404) { skip(); continue; }
      if (!res.ok) { warn('could not check the latest release (HTTP ' + Number(res.status) + ')'); continue; }
      const data = await res.json();
      if (!storeUrl && (data?.draft || data?.prerelease)) { skip(); continue; }
      const latest = storeUrl ? (data?.versionName ?? data?.version) : data?.tag_name;
      if (!storeUrl && (latest === undefined || latest === null || latest === '')) { skip(); continue; }
      const cmp = compareVersions(app.version, latest);
      if (cmp === null) {
        if (parseVersion(latest)) warn('latest published version is ' + latest + '; the listing has no comparable version');
        else warn('could not compare the latest published version');
        continue;
      }
      if (cmp > 0) warn('listing is behind: listed ' + app.version + ', latest published ' + latest);
      else results.push({ id, status: 'current' });
    } catch {
      // Never print the error itself: network errors can contain URLs.
      warn('could not check the latest release');
    }
  }
  return { warnings, results };
}

async function main() {
  try {
    const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const { apps } = JSON.parse(fs.readFileSync(path.join(root, 'data/apps.json'), 'utf8'));
    const site = JSON.parse(fs.readFileSync(path.join(root, 'data/site.json'), 'utf8'));
    const { warnings, results } = await checkFreshness({ apps, site });
    for (const w of warnings) console.warn('warning: ' + w);
    const skipped = results.filter((r) => r.status === 'skipped').length;
    console.log(results.length + ' listing(s) checked, ' + warnings.length + ' warning(s), ' + skipped + ' skipped (no published release)');
  } catch {
    console.warn('warning: listing freshness check could not run');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
