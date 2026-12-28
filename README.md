# JC AiPP Store Lite

A small static app store for open-source apps.

- `data/apps.json` – the single source of truth for every app (add new apps here).
- `data/site.json` – site-wide settings: name, version, hero and footer copy, logo. `siteUrl` there is a placeholder; the real URL for canonical/OG/sitemap is read at build time from `config.local.json` (`site.siteUrl`, else `herenow.slug`) or `SITE_URL`.
- `static/` – CSS, JS, favicon and optimized app images, copied as-is into the build.
- `build.mjs` – generates `dist/` (home page, one page per app, sitemap, robots).
- `test.mjs` – data validation, link/image checks, secret scan, HTML + accessibility checks.
- `publish.sh` – publishes `dist/` to here.now (needs a release reviewer's approval first).
- `scripts/publish-data-only.sh` (`npm run publish:data-only`) – publishes a data-only listing update (only `data/apps.json`, `data/site.json`, and `CHANGELOG.md`) after allowlist, leak, and test checks. Use `--dry-run` to run the checks without publishing. Anything else still goes through Review & Release and `publish.sh`.

## Build and test
```bash
npm install        # optional: html-validate, axe-core, playwright-core for the HTML/a11y checks
npm run build      # -> dist/
npm test
npm run test:publish-data-only   # allowlist / dry-run checks for scripts/publish-data-only.sh
npm run check:freshness          # optional live check: warns when a listing is behind its latest release
```

`npm test` runs offline. Submission tests are split by concern into `test-submissions-schema.mjs`,
`test-submissions-batch.mjs`, `test-submissions-cleanup.mjs` and `test-submissions-review.mjs` (shared fixtures in
`test-submissions-helpers.mjs`); they run one after another. `node test-submissions.mjs` runs those four groups in order.
`test-ux.mjs` covers the freshness comparison with a fake fetcher and the placeholder panels.

`npm run check:freshness` contacts GitHub to compare each listing with the latest published release of
`site.githubOwner/<repo>`. For an approved public store download, it reads the `version.json` file next to that download
instead. It only prints warnings, skips apps with no published release, and never changes listing data.

## Data-only listing updates
When only an app listing, `data/site.json`, or a changelog line changed (no code, templates, scripts, workflows, or dependencies), publish with:

```bash
# after committing the data-only change
npm run publish:data-only -- --dry-run   # checks only; nothing is published or pushed
npm run publish:data-only                # publish dist/ to here.now and verify the live listing
```

The script refuses to run if any other file changed, if a symlink or untracked file is present, or if leak checks or tests fail. It does not call the release gate. Anything outside that allowlist must be reviewed and published with `publish.sh`. `gitleaks` and the standard leak-check tool must be on PATH or set via `GITLEAKS` / `LEAK_CHECK_SH` or `config.local.json` (`release.gitleaks`, `release.leakCheckScript`).

## Config
Copy `config.example.json` to `config.local.json` (gitignored) and fill in your own values,
or set `HERENOW_API_KEY` in the environment. Never commit real keys or site URLs.

## Themes
Dark is the default. The header toggle switches to light mode and stores the choice in `localStorage` (`aipp-theme`);
a tiny inline script in `<head>` applies it before paint. Colors live in CSS variables at the top of `static/css/style.css`.

## Logo
One placeholder mark, `static/assets/logo.svg`, is used in both themes. Replace it with the final artwork and update
`logo.width`/`logo.height` in `data/site.json`; set `logo.includesWordmark` to `true` if it contains the store name.
CSS and JS URLs carry a content hash (`?v=`), so browsers never mix new pages with old cached styles.

## App text
Each app in `data/apps.json` has `about` (plain language for non-technical people: what it does and why you'd want it)
and `technical` (stack, hosting, requirements). Release notes go in `updates` ({version, date?, notes[]}, newest first,
only from public release notes) and show in their own Updates section. `builtWith` (AI model or service) is shown in
Details when set; it is null for now. They are never mixed: About sits under the screenshots, and Technical
details is the last part of the Details box. `npm test` fails if words like Expo, Node.js or PWA show up in `summary`,
`about` or `platformNotes`.

## Screenshots
Each app has 0 to 4 screenshots in `static/assets/apps/<id>/shot-N.webp`, listed in `data/apps.json` with `src`, `alt`,
`caption`, `width` and `height`. They are rendered from a fresh clone of the app's public repo, using only fictional demo
data (for example Kida and Micah, and made-up pet names) and placeholder images: never real accounts, IDs, emails, photos
or private URLs. App pages show them in a keyboard-scrollable gallery; `npm test` checks that every file exists, its size
matches the data, and it has alt text and a caption.

## Download data model
Downloads are **source-only** for now. Each app's `links` object has:

| Field | Now | Meaning |
|---|---|---|
| `download` | APK or `null` | The only download the site renders: an `.apk` on the repo's GitHub Releases or an approved here.now path, labeled just `Download`. `null` shows no Download button. Never a source `.zip`; the repo link and Fork cover code. |
| `githubRelease` | `null` | Reserved: a GitHub Releases asset, e.g. `{"url": "https://github.com/<owner>/<repo>/releases/download/<tag>/<file>", "label": "...", "enabled": false}`. |
| `ownDownload` | `null` | Reserved: an owner-hosted download link, e.g. `{"url": "...", "label": "...", "enabled": false}`. |
| `iosAppStore` | `null` | Reserved: an `apps.apple.com` listing. |

`githubRelease` and `ownDownload` must stay `null` or `"enabled": false` (the tests enforce this) and the build never
renders them. Turning either one on needs release-review approval (including the legal question about direct app
downloads) and a build change. Unlisted app URLs never go in this repo.

Under the Download button, each app page with an APK shows a short download line and a collapsed "How to install"
section. `links.download` accepts these additional fields:

- `size`: the file size in bytes, a positive integer (shown rounded, using decimal units: 1 MB = 1,000,000 bytes).
- `sha256`: the file's SHA-256 checksum, exactly 64 lowercase hex characters. It appears inside "How to install".
- `file`: required when `size` or `sha256` is set. It must exactly equal the APK filename at the end of `links.download.url` (for example `App-v1.0.0.apk`).

Download the exact file at `links.download.url` and compute both values from it. When the download changes, update `size`,
`sha256` and `file` together, or remove them, so the page does not show details for an old file. A missing `size` or
`sha256` is simply not shown. The build stops before writing anything if a value is invalid, or if `file` is missing or
does not match the download URL while either metadata field is set. Do not commit APK files.

## Release notes
See `CHANGELOG.md`.


## Review submissions (local only)
A public `/review/` page is not shipped. The here.now owner API
(`GET https://here.now/api/v1/publishes/<slug>/data/<collection>`) is for agents
and scripts, not browser pages: it does not allow CORS, and the same-origin
Site Data routes reject owner-only reads (see
[Site Data owner API](https://here.now/docs#sitedata-owner-api) and
[browser API](https://here.now/docs#sitedata-browser-api)).

`npm run review` starts a server on `127.0.0.1` only. It reads the API key from
`HERENOW_API_KEY` or `~/.aipp-store/config.json` (`{ "apiKey", "slug" }`; the
gitignored `config.local.json` is a fallback), lists submissions, and records
approve or reject in `~/.aipp-store/decisions.json`. Approving a submission that
has a GitHub repo also adds that repo to `~/.aipp-store/approved-apps.json`.
Those files stay outside the repo. Submitter emails appear only on this local
page or in the terminal; they are never written to the allowlist, the site, or
git. Nothing is published.

```bash
npm run review                              # http://127.0.0.1:8787/ on this computer only
node tools/review.mjs --list                # list submissions in the terminal
node tools/review.mjs --decide RECORD_ID approve
node tools/review.mjs --decide RECORD_ID reject
```

## Developer submissions (JC-28)
`/submit/` is the public submission form. Its fields come from `tools/submission-schema.mjs`, which also generates the
here.now Site Data manifest `dist/.herenow/data.json`: one `submissions` collection with **public insert only**, owner-only
read/update/delete (records hold contact emails), a `3/hour/ip` write limit and https-only URL fields. The manifest only
takes effect when a reviewed build is published. The form has a hidden honeypot field (`hp_website`) and client-side
checks; the batch checks everything again.

The daily batch, `tools/submissions-batch.mjs`, reads new records with the owner API, drops honeypot hits, anything over
`perEmailPerHour` per email and duplicates (by record ID, repo URL, or email + app name), then checks up to `batchSize`
records: required fields, link rules and reachability, secret / private-link / personal-name scans (shared with
`test.mjs` in `tools/scans.mjs`) and a hidden-instruction scan. A hidden-instruction hit quarantines the record; reports
name only the record ID and rule. Records that pass get the next free `JCA-` ID (the reserved range is skipped) and go into
one **draft** PR in the data repo. A person merging that PR is the publish step; the batch never merges, emails or edits
records.

```bash
node tools/submissions-batch.mjs --dry-run --no-network --fixtures records.json --out /tmp/batch   # test run, writes only to --out
node tools/submissions-batch.mjs                 # DEFAULT is a dry run: reads live records (read-only), opens nothing, saves no state
node tools/submissions-batch.mjs --live          # live: opens the draft PR and updates the local state file
```

Settings live under `submissions` in `config.example.json` (approver, `licenseRequired`, reserved IDs, `frontOfficeEmail`,
data repo, batch size, per-email limit). Override them in the gitignored `config.local.json`; private names and terms to
block go in `config.local.json` `submissions.privateTerms` only. The batch's state file (processed record IDs, app ID to
record ID) is kept outside the repo.

### Verifying the live collection (after an approved publish)
Public create must work and public read must not:
```bash
SITE="$SITE_URL"   # the store's public origin (from config.local.json); SLUG is its site slug
curl -s -o /dev/null -w '%{http_code}\n' "$SITE/.herenow/data/submissions"                 # expect 401/403, never 200
curl -s -o /dev/null -w '%{http_code}\n' "$SITE/.herenow/data/submissions/ANY_ID"          # expect 401/403/404, never 200
curl -s -X POST "$SITE/.herenow/data/submissions" -H "Origin: $SITE" -H 'content-type: application/json' \
  -H "Idempotency-Key: $(uuidgen)" -d @probe.json                                           # expect 201 + {record:{id}}
curl -s -o /dev/null -w '%{http_code}\n' "$SITE/.herenow/data/submissions/$PROBE_ID"         # expect 401/403/404 (not readable)
curl -s "https://here.now/api/v1/publishes/$SLUG/data/submissions?limit=5" -H "Authorization: Bearer $HERENOW_API_KEY"  # owner sees it
curl -s -X DELETE "https://here.now/api/v1/publishes/$SLUG/data/submissions/$PROBE_ID" -H "Authorization: Bearer $HERENOW_API_KEY"  # clean up
```

## Request an edit (JC-8)
Each app has a public `appId` in `data/apps.json` (the store owner's own apps use the reserved `JCA-0001` to `JCA-0005`).
App pages show that ID in the Details list. When `submissions.frontOfficeEmail` is a real address, app pages also show a
"Request an edit" panel with a mailto link whose subject and body quote the app ID with a short template (what to change, the new text, send
it from the email on file). While it is `"TBD"` (or invalid) that panel is hidden by default. Setting
`"showPlaceholderPanels": true` in `data/site.json` shows the "coming soon" panels for Vetted forks and Request an edit
(plain text, not a disabled link, since a disabled link can't be focused or explained to screen readers). The front-office address is public
by design; set it in `config.example.json` or `config.local.json` (`FRONT_OFFICE_EMAIL` overrides for a build).

Edits are accepted only from the email on file: `tools/edit-requests.mjs` `verifyEditRequest(msg, { emailOnFile })`
takes one parsed email (`subject`, `body`, `from`, `senderAuthenticated` = the inbox's SPF/DKIM/DMARC pass for From) and
returns `{ accepted, appId, reason }` (`ok`, `no-app-id`, `several-app-ids`, `unknown-app`, `sender-not-authenticated`,
`sender-mismatch`). The app ID must be in the subject and be the only ID in the message. `makeEmailOnFile` looks the
address up privately: reserved IDs from `config.local.json` `submissions.reservedContacts`, submitted apps from their
owner-only Site Data record (app ID to record ID comes from the batch state file). Addresses never go into results,
logs, public data or the repo. There is no inbox reading or sending here; a later, human-approved step will call this check.

## Confirmation email drafts (JC-9)
The batch writes a confirmation email **draft** (`<name>.json` with to/subject/body plus a matching `.eml`, mode 0600)
for every accepted record (app ID, listing summary, next steps: add `jc-aipp-store.txt` with the app ID, then a human
review; replies to the thread handle changes and status), every rejected record (which fields to fix) and every record
blocked by the scans (categories only; the flagged value is never repeated). Quarantined, honeypot, rate-limited and
duplicate records get no draft. `frontOfficeEmail` is the Reply-To; while it is `"TBD"` the draft has no Reply-To and is
marked `X-JC-Draft-Status: hold-front-office-email-tbd`.

Drafts go to a private folder: `<out>/drafts` for `--dry-run`, `submissions.draftsDir/<date>` (default
`~/.aipp-store/drafts`) for live runs, or `--drafts <dir>`. The batch refuses a folder inside the repo unless it is
gitignored (`drafts/` and `batch-out/` are). Recipient addresses exist only in those files: never in the PR, listings,
summaries, state or logs. Nothing here sends mail, calls a mail API or creates mailbox drafts; a person sends each draft
later through an approval step.

## Hardening after the security review
- **Fixed-text drafts (P1-1):** confirmation drafts are written for accepted records only and hold only store text and the
  JCA ID (no submitted names, text or links). The first mail asks the developer to reply from the same address; only a
  DMARC-aligned reply from the on-file address verifies it (`verifyContactReply`, flag stored by app ID). Edit requests need a
  verified email and a passed ownership proof. Drafts are sendable only when the owner switch `sendDraftsApproved` is on, Reply-To
  is set, and they are under the caps (10 per day, 1 per recipient per 30 days, tracked by hash). Every send is its own approval.
- **Steering attempts (P1-2):** a hidden-instruction hit bans the submitter (email hash, handle, repo owner), pauses the batch
  and stops the run (no PR, no drafts). A paused batch checks nothing until the owner runs `--unpause --owner-ok`.
  `tools/manifest-disabled.json` is the emergency manifest (public insert off, records kept); Review & Release publishes it only
  with the owner's OK or the standing switch `emergencyManifestPreapproved`. Record IDs and timestamps are validated before use.
  Data-repo templates (`tools/data-repo-template/`: CODEOWNERS for the owner handle, a CI workflow) run `tools/check-listings.mjs`,
  which re-scans every listing and checks repo ownership, forks and the `jc-aipp-store.txt` proof.
- **Floods (P1-3):** the summary is capped at 8 KB (counts, reasons, 20-ID samples); more than `floodThreshold` (50) records in
  24 h or `floodTotal` (2,000) stored pauses the batch; fetching resumes from a saved cursor and aborts with `fetch-cap` instead of
  truncating. `tools/submissions-cleanup.mjs` plans retention deletes (junk after 7 days, everything after 90, drafts after 30);
  `--apply` works only with the owner switch `cleanupDeletesApproved`.
- **Link checks (P2-1):** HEAD only, manual redirects (3 hops), link rules on every hop, DNS checked against private ranges, and
  only "unreachable" is reported. **Listings (P2-2, P2-3):** duplicates of pending listings are reported, not dropped; SVG images
  are refused; download pages outside the repo's GitHub Releases and any website are flagged for manual review.

## Escaping and Content-Security-Policy (JC-422)
- `escape.mjs` holds the builder's guards. Every value from `data/*.json` that lands in an attribute, href or src goes through `esc`, `safeSegment` (repo, owner, app id, language: `^[A-Za-z0-9._-]+$`), `safeStaticPath` (a relative file under `static/`, no `..`, scheme, query or leading slash, and the file must exist) or `safeHttps` (https only, no credentials). A bad value stops the build with an error; no page is written.
- Every page, including `/submit/`, carries a Content-Security-Policy as a `<meta http-equiv>` tag right after the charset (here.now serves static files, so there is no header to set). It allows only same-origin scripts, styles, images, fonts, fetches and form posts, and no objects, frames, `<base>` or inline script. The theme boot snippet is the file `static/js/theme-boot.js`, loaded in the head. Do not add inline `<script>`, `<style>`, `style=` or `on...=` handlers, and do not loosen the policy with `unsafe-inline`. The tests fail if you do.
- A meta tag cannot enforce `frame-ancestors` or `X-Frame-Options`; clickjacking protection needs a response header, which here.now does not offer for this site today.

## Submissions stay batched and manual
No bot is woken per submission. Nothing in the store (the form, the Sheet sync, the batch, the review tool) pings a chat, sends mail or wakes an agent when a record arrives. Review is the batched dry run plus the local review tool, run by a person. `test.mjs` fails if tooling gains a webhook, chat, mail or agent-wake call.
