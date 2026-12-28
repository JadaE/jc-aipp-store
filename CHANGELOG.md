# Changelog

## Unreleased
- App pages with an Android download now show the file size and a collapsed install guide with the SHA-256 checksum. No store version bump.
- Local-only submission review tool (`npm run review`). It is not part of the published site, so there is no store version bump.
- Data-only listing updates can be published with `npm run publish:data-only` (or `scripts/publish-data-only.sh`) after a narrow allowlist, leak, and test check. This path does not use the release gate. Code, templates, scripts, workflows, or dependency changes still need review and `publish.sh`. No store version bump (tooling only).
- Tests accept any x.y.z Galaxy Gridiron APK on the already-approved store origin, so a listing version bump can stay data-only.
- Hardening (security review follow-ups). Every page now carries a Content-Security-Policy (same-origin only, no inline script); the theme boot script moved from an inline tag to `js/theme-boot.js`. The builder escapes or validates every data value that reaches an attribute, link or image path and stops with an error on a bad one. Tests cover hostile listing data, the CSP on every page, and the no-wake-per-submission rule. Dev-only html-validate updated to clear two npm audit findings. No visible change.
- Optional live listing freshness check (`npm run check:freshness`). App pages hide "coming soon" panels by default and show the App ID in Details. Header and footer Submit an app links are relative. Submission tests are split by concern. No store version bump.

## v0.0.18
- The "Submit an app" button under the app list on the home page is gone. The header button (next to the theme toggle) and the footer link are unchanged; both still go to /submit/.

## v0.0.17
- "Request an app" on the home page is now "Submit an app".
- Every page has a "Submit an app" button in the header (next to the theme toggle) and a "Submit an app" link in the footer. All three go to the invite-only /submit/ form, which stays off the sitemap and noindex.

## v0.0.16
- The footer no longer links to a profile-wide GitHub browse page. Each app's own GitHub links are unchanged.
- The Open button is gone from home-page cards. It still appears on an app's own page (Galaxy Gridiron).
- The home page has a "Request an app" button that goes to the invite-only /submit/ form.

## v0.0.15
- The invite-only /submit/ form now only requires name, email, app name, a short summary, and one link. Everything else is optional, and any https link works for images and downloads.

## v0.0.14
- New invite-only developer submission form at /submit/ (not linked from the footer or sitemap, noindex). Submissions are stored owner-read only; the batch stays dry-run and only pre-approved developers are processed.
- Each app page shows its App ID and a "Request an edit" panel (edit requests by email are coming soon).

## v0.0.13
- Galaxy Gridiron is listed as v0.0.14, and Download gets the v0.0.14 APK.

## v0.0.12
- No more source .zip downloads: Swipe Clean, Kanban Board and Cat Health Dashboard no longer show a Download button (the repo link and Fork are how to get the code). Swipe Clean has no public APK release yet.
- Download buttons now only appear for an app download and are labeled just "Download".

## v0.0.11
- Swipe Clean: removed the web demo from its page (the demo sentence, the Web platform and its note). Android only now.

## v0.0.9
- Galaxy Gridiron v0.0.12: Download now gets the Android APK (49.4 MB), and a new Open button starts the full web version in a new tab. Updates lists what's new in v0.0.12.
- Footer: a small disclaimer on every page (personal, non-commercial; as-is, no warranty; not affiliated with Sleeper, the NFL or any team).
- Tests allow only the approved public Galaxy Gridiron APK and web app paths on here.now; every other here.now address is still blocked.

## v0.0.7
- Header: Designer's final Lite lockup (approved 4d), the dark-background version in dark mode and the light-background version in light mode, 160px wide with clear space around it. It replaces the separate star mark and the "JC AiPP Store Lite" text. Phones too narrow to fit it (under 300px) show the main tile icon instead.
- The home page title is kept for screen readers and search but no longer shown, since the lockup right above it already says the name.
- Favicons use Designer's small-size tile; home-screen and app icons use the main tile. Every logo and icon link, including the manifest icons and the social card, carries a version stamp.
- New social card with the lockup on the plain dark background.
- Ready for an Open button on web apps (links.openWeb). Nothing shows until a web address is set, and none are set yet.
- On phones, long button labels wrap instead of running out of the button.

## v0.0.4
- Fixed the theme switch on phones. Browsers kept old cached styles from v0.0.1 next to the new pages, which also caused the doubled logo. Styles and scripts now load with a version stamp, so this can't happen again.
- The theme switch is now a small sun/moon icon.
- One logo mark in the header.
- A shorter, warmer welcome on the home page; the footer line is the only place that explains downloading and forking.
- Download and Fork are both colored buttons of equal size, with readable text in both themes.
- Removed usage tips and the captions under screenshots; screenshots scroll sideways.
- New Updates section on each app page with what's new per version (Galaxy Gridiron v0.0.11 and v0.0.10, Swipe Clean v0.0.6 and v0.0.5, Kanban Board v0.02). Galaxy Gridiron now lists v0.0.11.
- Hero line: "Apps for everyday things, all in one place. Have a look around." The meta description matches.
- New social card image with the store name and the hero line.
- "Built with" detail: Grok Bot from Cursor for Swipe Clean, Kanban Board and Cat Health Dashboard (Galaxy Gridiron pending, hidden).
- Updates filled from the projects' release notes: Swipe Clean v0.0.6 and v0.0.5, Kanban Board v0.02 and v0.01, Cat Health Dashboard v0.0.2 and v0.0.1.
- Cat Health Dashboard is now listed as v0.0.2, with the tagged source download.
- New Swipe Clean screenshots of the Android app (placeholder images only).
- Cat Health Dashboard screenshots retaken for a single owner (no "logged by" names).

## v0.0.3
- App pages: Download comes first, and Download and Fork now look the same (Fork is no longer highlighted). The Download label says plainly that you get the source code as a .zip, and a short hint under the buttons explains what Download and Fork give you.
- The "View repo" button is gone; the repo link stays under Details > Source.
- New order: buttons, then Screenshots, then About, then Details.
- Each app now has a plain-language About (what it does and why you'd want it) and separate Technical details (stack, hosting, requirements), shown last in the Details box. Home-page blurbs and platform notes are simpler too.
- Tests check the button order and style, that the View repo button is gone, the section order, and that technical words stay out of the plain-language text.

## v0.0.2
- Stars: the background starfield is now visible, still subtle, with a gentle twinkle (no motion with reduced motion on).
- Light mode: a "Light mode" toggle in the header switches to a soft dawn theme with faint stars. Dark stays the default, and your choice is remembered.
- New wording: the hero, page description and footer now say you can download apps the easy way, like any app store, or fork them on GitHub if you're tech-savvy or have an AI agent.
- Canonical, Open Graph and sitemap links now use the live site address (filled in at build time from local config, not stored in the repo).
- Header logo is ready to swap for the designer's "JC AiPP Store" logo (dark and light variants), with "Lite" kept as separate text.
- Social preview image updated to the new wording. Downloads are still source-only.
- Screenshots: every app page now has a gallery of 3 or 4 real screenshots, rendered from fresh clones of the public repos with fictional demo data and placeholder images. The gallery scrolls sideways with the keyboard, each image has alt text and a caption, and opens full size.
- Descriptions: each app's About text now summarises its latest release notes.
- Cat Health Dashboard keeps its name (it has cat-specific features like the litter box log) and notes that forks can adapt it to other animals.
- Data model: reserved `githubRelease` and `ownDownload` download slots (off for now, not shown). Downloads stay source-only.
- Tests: new screenshot check (file exists, size matches, alt text and caption present) and download-slot check.
- Publishing runs the release gate before upload.

## v0.0.1
- First release: app grid with platform filter, one page per app, Fork and source-download buttons.
