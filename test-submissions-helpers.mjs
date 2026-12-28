// Shared fixtures and reporting for the submission tests. Fixture secrets and names are assembled at runtime.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, execSync } from 'node:child_process';
import { FIELDS, COLLECTION, HONEYPOT, RATE_LIMIT, manifest } from './tools/submission-schema.mjs';
import { OWNER_NAME } from './tools/scans.mjs';
import { loadConfig, triage, checkRecord, runBatch as runBatchRaw, fieldsOf, loadApproved, splitApproved, fmtId, buildSummary, SUMMARY_MAX_BYTES, fetchRecords, reachability, isPrivateAddress, validateEdit } from './tools/submissions-batch.mjs';
import { assertPrivateFile, createReviewServer, listenReviewServer, loadReviewConfig, loadDecisions, recordDecision, fetchSubmissions, reviewView, publicSafeView, PAGE_JS, pageHtml, githubRepo, defaultPaths } from './tools/review.mjs';
// Existing batch tests run with every record's repo pre-approved; the gate itself is tested in 'submissions: pre-approval gate'.
const runBatch = (recs, o = {}) => runBatchRaw(recs, { approved: recs.map((r) => fieldsOf(r).repo_url), ...o });
import { buildDraft, toEml, writeDrafts, assertPrivateDir } from './tools/confirmation-drafts.mjs';
import { resolveFrontOfficeEmail, verifyEditRequest, verifyContactReply, markEmailVerified, markOwnershipPassed, makeEmailOnFile, editMail, frontOfficeReady } from './tools/edit-requests.mjs';

const root = path.dirname(new URL(import.meta.url).pathname);
const dist = path.join(root, 'dist');
let failed = 0;
const ok = (m) => console.log(`  ok   ${m}`);
const fail = (m) => { failed++; console.log(`  FAIL ${m}`); };
const skip = (m) => console.log(`  skip ${m}`);
const section = (m) => console.log(`\n${m}`);
const expect = (cond, m) => (cond ? ok(m) : fail(m));

const formFile = path.join(dist, 'submit/index.html');
const html = fs.existsSync(formFile) ? fs.readFileSync(formFile, 'utf8') : '';
const cfg = { ...loadConfig(root), privateTerms: ['Zorblax'], localValues: ['secret-slug-value-123'], batchSize: 10, perEmailPerHour: 3, reservedFrom: 1, reservedTo: 5 };
const T0 = Date.parse('2026-11-10T12:00:00Z');
const at = (min) => new Date(T0 + min * 60e3).toISOString();
let n = 0;
const good = (over = {}, min = n) => {
  n++;
  const h = over.github_handle || `dev${n}`;
  return { id: `rec${String(n).padStart(3, '0')}`, created_at: at(min), data: {
    dev_name: `Studio ${n}`, contact_email: `dev${n}@example.com`, github_handle: h,
    app_name: `Sample App ${n}`, summary: 'A tiny sample app that tracks plants.', category: 'UtilitiesApplication',
    about: 'Keeps a list of plants and reminds you to water them.\n\nWorks offline.', platforms: 'android,web',
    version: '1.0.0', whats_new: '- First release', built_with: 'React and Vite', how_it_works: 'Data stays on your device.',
    icon_url: `https://raw.githubusercontent.com/${h}/app${n}/main/icon.png`, icon_alt: 'Sample app icon',
    shot1_url: `https://raw.githubusercontent.com/${h}/app${n}/main/shot1.png`, shot1_alt: 'List of sample plants with watering dates',
    shot2_url: `https://raw.githubusercontent.com/${h}/app${n}/main/shot2.png`, shot2_alt: 'Settings screen with reminder options shown',
    repo_url: `https://github.com/${h}/app${n}`, license: 'MIT', download_page_url: `https://github.com/${h}/app${n}/releases`,
    agree_owner: true, agree_clean: true, agree_disclaimer: true, form_version: 1, ...over,
  } };
};
const withData = (r, d) => ({ ...r, data: { ...r.data, ...d } });

export function finish() {
  console.log(failed ? `\n${failed} submission check(s) failed` : '\nAll submission checks passed');
  process.exit(failed ? 1 : 0);
}
export { fs, os, path, http, execFileSync, execSync, FIELDS, COLLECTION, HONEYPOT, RATE_LIMIT, manifest, OWNER_NAME, loadConfig, triage, checkRecord, runBatchRaw, fieldsOf, loadApproved, splitApproved, fmtId, buildSummary, SUMMARY_MAX_BYTES, fetchRecords, reachability, isPrivateAddress, validateEdit, assertPrivateFile, createReviewServer, listenReviewServer, loadReviewConfig, loadDecisions, recordDecision, fetchSubmissions, reviewView, publicSafeView, PAGE_JS, pageHtml, githubRepo, defaultPaths, buildDraft, toEml, writeDrafts, assertPrivateDir, resolveFrontOfficeEmail, verifyEditRequest, verifyContactReply, markEmailVerified, markOwnershipPassed, makeEmailOnFile, editMail, frontOfficeReady, root, dist, ok, fail, skip, section, expect, formFile, html, cfg, T0, at, good, withData, runBatch };
