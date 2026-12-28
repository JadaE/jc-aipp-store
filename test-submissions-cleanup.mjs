// Retention cleanup of submission records. Run after `node build.mjs`.
import { ok, section, expect, cfg, T0, at, finish } from './test-submissions-helpers.mjs';

// ---------- retention cleanup
section('submissions: cleanup');
{
  // cleanup (P1-3 item 4 / P2-5): plan by default; deletes only with the owner switch ON
  const { planCleanup, applyCleanup } = await import('./tools/submissions-cleanup.mjs');
  const now = new Date(T0), d = (days) => new Date(T0 - days * 864e5).toISOString();
  const st = { processed: { j1: { result: 'honeypot', at: d(8) }, j2: { result: 'rejected', at: d(3) }, a1: { result: 'accepted', at: d(30) }, a2: { result: 'accepted', at: d(91) }, 'bad id!': { result: 'honeypot', at: d(99) } } };
  const plan = planCleanup(st, { now, cfg });
  expect(plan.sort().join() === 'a2,j1', `cleanup plan: junk older than 7 days + anything older than 90 days (${plan})`);
  let off = ''; try { await applyCleanup(plan, { cfg: { ...cfg, cleanupDeletesApproved: false }, fetchImpl: async () => { throw new Error('should not call'); } }); } catch (e) { off = e.message; }
  const calls = []; const done = await applyCleanup(plan, { cfg: { ...cfg, cleanupDeletesApproved: true, apiKey: 'k', slug: 's' }, fetchImpl: async (u, o) => { calls.push(o.method); return { ok: true, status: 204 }; } });
  expect(/OFF/.test(off) && done.length === 2 && calls.every((m) => m === 'DELETE'), 'switch OFF: nothing deleted; ON: owner-API DELETE per planned record');
}

finish();
