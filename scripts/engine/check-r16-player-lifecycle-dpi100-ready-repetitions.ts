import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const buildPath = process.argv[2]!;
assert(buildPath, 'Pass current Release build receipt');
const build = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(build.status, 'PASS'); assert.deepEqual(build.changedInputs, []);
const bound = {...build.hashes, ...build.artifactHashes} as Record<string, string>;
for (const [path, hash] of Object.entries(bound)) assert.equal(hashFile(path), hash, path);
const base = resolve('artifacts/engine-functional/r16-player-lifecycle-dpi100-ready-repetitions');
mkdirSync(base, {recursive: true});
const out = mkdtempSync(join(base, 'run-'));
const childBase = resolve('artifacts/engine-functional/R16/player-lifecycle-dpi100-ready');
mkdirSync(childBase, {recursive: true});
const artifacts: string[] = [];
await runEngineGate('R16', 'r16-game-ui-audio/1', 'player-lifecycle-dpi100-ready-repetitions', 'THREE_FIXED_DPI100_REPETITIONS_NOT_ROTATING_DPI_QUALIFICATION', [1, 2, 3].map(repetition => ({
  id: `ordinary-player-dpi100-thirty-cycles-repetition-${repetition}`,
  run() {
    const prior = new Set(readdirSync(childBase));
    const args = ['scripts/engine/check-r16-player-lifecycle-dpi100-ready.ts', buildPath];
    const started = Date.now();
    const child = spawnSync(process.execPath, args, {windowsHide: true, encoding: 'utf8', timeout: 660000, maxBuffer: 8 * 1024 * 1024});
    const added = readdirSync(childBase).filter(name => !prior.has(name));
    const receipt = added.length === 1 ? join(childBase, added[0]!, 'result.json') : null;
    const path = join(out, `repetition-${repetition}.json`);
    writeFileSync(path, JSON.stringify({repetition, command: [process.execPath, ...args], startedUnixMs: started, endedUnixMs: Date.now(), exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr, receipt, discovered: added}, null, 2));
    artifacts.push(path);
    if (receipt) artifacts.push(receipt);
    assert(!child.error, child.error?.message);
    assert(receipt, 'Expected exactly one child gate receipt');
    const record = JSON.parse(readFileSync(receipt, 'utf8'));
    assert.deepEqual(record.changedInputs, []);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.equal(record.status, 'PASS'); assert.equal(record.cases.length, 1);
    return {repetition, process: path, gate: receipt, ...record.cases[0].details};
  },
})), [process.argv[1]!, 'scripts/engine/check-r16-player-lifecycle-dpi100-ready.ts', 'scripts/engine/check-r16-player-lifecycle-dpi100-ready-window.py', 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py', 'docs/testing/R16-PLAYER-LIFECYCLE-DPI100-READY.json', 'artifacts/engine-functional/R16/player-lifecycle-dpi100-repetitions/run-RSBDNq/result.json', 'scripts/engine/check-r16-player-lifecycle.ts', 'scripts/engine/check-r16-player-lifecycle.ts', 'scripts/engine/check-r16-player-lifecycle-window.py', 'scripts/engine/check-r16-mixed-player-input-window.py', 'scripts/engine/owned-process-tree.py', 'scripts/engine/evidence.ts', 'docs/testing/R16-PLAYER-LIFECYCLE-DPI100-CURRENT.json', 'docs/testing/R16-PLAYER-LIFECYCLE-OBSERVATION.json', 'docs/testing/R16-PLAYER-LIFECYCLE-WINDOW-TRACE.json', buildPath, ...Object.keys(bound)], () => artifacts);
