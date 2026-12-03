/** Source-bound targeted verification; not a replacement for the full Rust gate. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { rustInputs } from '../r10/architecture-rust-regression.ts';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/player-commit-clock-build-'));
const hashes = Object.fromEntries([...rustInputs(), import.meta.filename,
  'docs/development/contracts/N08-COMMIT-CLOCK.json'].map(p => [p, hashFile(p)]));
const commands = [
  ['test', '--locked', '-p', 'ai-game-player', '--bin', 'ai-game-player', 'commit_ledger', '--', '--test-threads=1'],
  ['build', '--locked', '--release', '-p', 'ai-game-player', '--bin', 'ai-game-player'],
];
const runs = [];
for (const [i, args] of commands.entries()) {
  const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 900000, maxBuffer: 16 * 1024 * 1024 });
  const log = join(out, `cargo-${i}.log`), output = child.stdout + '\n' + child.stderr;
  writeFileSync(log, output);
  const coverage = i === 0 ? /test result: ok\. (\d+) passed; 0 failed; 0 ignored;/.exec(output) : null;
  const status = child.status === 0 && !child.error && (i !== 0 || Number(coverage?.[1]) === 5) ? 'PASS' : 'FAIL';
  runs.push({ command: ['cargo', ...args], exit: child.status, error: child.error?.message, status, log, logHash: hashFile(log),
    coverage: i === 0 ? { passed: Number(coverage?.[1] ?? 0), required: 5, failedAndIgnoredZero: Boolean(coverage) } : null });
  console.log(JSON.stringify({ out, stage: args[0], status }));
  if (status !== 'PASS') break;
}
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h);
const status = runs.length === 2 && runs.every(r => r.status === 'PASS') && !changedInputs.length ? 'PASS' : 'FAIL';
const binary = resolve('target/release/ai-game-player.exe');
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'n08-targeted-player-build/1', status, hashes, changedInputs, runs,
  binaries: status === 'PASS' ? { [binary]: hashFile(binary) } : {},
  scope: 'Five commit-ledger tests including actual worker authority comparison, then current Release build. Full Rust regression NOT_RUN; no installation/publication or performance qualification.' }, null, 2));
assert.equal(status, 'PASS');
