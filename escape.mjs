// Escaping and URL/path guards for the site builder (JC-422). No dependencies.
// Every value from data/*.json that lands in an HTML attribute, href or src goes through one of these.
// The guards THROW on a bad value, so the build stops instead of writing a page with it.
import fs from 'node:fs';
import path from 'node:path';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const attr = esc; // for non-URL attributes (lang, datetime, ids, names)

const bad = (what, v) => { throw new Error(`unsafe ${what}: ${JSON.stringify(String(v)).slice(0, 80)}`); };

// One path/handle segment: repo names, GitHub owner, app ids, language tags.
export function safeSegment(s, what = 'segment') {
  if (typeof s !== 'string' || !/^[A-Za-z0-9._-]+$/.test(s) || s === '.' || s === '..') bad(what, s);
  return s;
}

// A relative file path with no scheme, query, fragment, backslash, leading slash, empty or dot segments.
export function safeRelPath(p, what = 'path') {
  if (typeof p !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(p) || p.startsWith('/') || p.endsWith('/')) bad(what, p);
  if (p.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) bad(what, p);
  return p;
}

// A relative path that must be an existing file under static/ (icons, screenshots, logos).
export function safeStaticPath(root, p, what = 'static path') {
  safeRelPath(p, what);
  const base = path.resolve(root, 'static');
  const full = path.resolve(base, p);
  if (!full.startsWith(base + path.sep) || !fs.existsSync(full)) bad(what, p);
  return p;
}

// An https URL: parseable, no credentials, no whitespace, backslash or control characters. Returns the HTML-escaped URL.
export function safeHttps(u, what = 'url') {
  if (typeof u !== 'string' || /[\s\\\u0000-\u001f\u007f]/.test(u)) bad(what, u);
  let x;
  try { x = new URL(u); } catch { bad(what, u); }
  if (x.protocol !== 'https:' || x.username || x.password || !x.hostname) bad(what, u);
  return esc(u);
}

export const githubUserUrl = (owner) => safeHttps(`https://github.com/${safeSegment(owner, 'githubOwner')}`, 'GitHub owner URL');
export const repoUrl = (owner, repo) => safeHttps(`https://github.com/${safeSegment(owner, 'githubOwner')}/${safeSegment(repo, 'repo')}`, 'repo URL');

// Content-Security-Policy for every generated page. here.now serves static files and (as far as documented) lets the
// site set no response headers, so it ships as a <meta http-equiv> tag. frame-ancestors, sandbox and report-uri are
// ignored in a meta tag, so clickjacking protection still needs a response header.
export const CSP = [
  "default-src 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "form-action 'self'",
  "frame-src 'none'",
  "worker-src 'none'",
  "media-src 'none'",
].join('; ');
