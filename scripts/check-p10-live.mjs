import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
assert(args.length === 1 && args[0].trim(), 'Pass the path to a disposable live authoring project.');
for (const script of ['check-p10-live-agent.ts', 'check-p10-live-repair.ts']) {
  const child = spawnSync(process.execPath, [
    '--import', './scripts/workspace-environment.mjs', 'scripts/' + script, ...args,
  ], { stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
}
