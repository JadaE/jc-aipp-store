// Runs all submission test groups sequentially. Run after `node build.mjs`.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const files = [
  "test-submissions-schema.mjs",
  "test-submissions-batch.mjs",
  "test-submissions-cleanup.mjs",
  "test-submissions-review.mjs"
];
let failed = false;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(root, f)], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) { failed = true; break; }
}
process.exit(failed ? 1 : 0);
