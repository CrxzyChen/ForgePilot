import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

assert(process.argv[2], 'Pass a neutral static-world.player.json package');
const packagePath = resolve(process.argv[2]);
const executable = resolve('target/release/ai-game-player.exe');
const root = mkdtempSync(resolve('artifacts/r10-scheduling-probe-'));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const runs = [];
const control = spawnSync(
  executable,
  ['--package', packagePath, '--smoke', '2', '--smoke-tick', '2'],
  { windowsHide: true, encoding: 'utf8', timeout: 15000 },
);
writeFileSync(join(root, 'control.stdout.json'), control.stdout ?? '');
writeFileSync(join(root, 'control.stderr.txt'), control.stderr ?? '');
assert.equal(control.status, 0, control.stderr);
const controlReport = JSON.parse(control.stdout);
assert.equal(controlReport.schedulingProbe.enabled, false);
assert.equal(controlReport.schedulingProbe.holdStartedAtTick, null);
assert.deepEqual(controlReport.schedulingProbe.receipts, []);
assert.equal(controlReport.ticksExecuted, 2);
for (let repeat = 0; repeat < 3; repeat++) {
  const child = spawnSync(
    executable,
    ['--package', packagePath, '--smoke', '32', '--smoke-scheduling-probe'],
    {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 45000,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  writeFileSync(join(root, `${repeat}.stdout.json`), child.stdout ?? '');
  writeFileSync(join(root, `${repeat}.stderr.txt`), child.stderr ?? '');
  assert.equal(child.status, 0, child.stderr);
  const report = JSON.parse(child.stdout);
  const probe = report.schedulingProbe;
  assert.equal(probe.enabled, true);
  assert(probe.holdStartedAtTick >= 120);
  assert(probe.heldMs >= 500);
  assert.deepEqual(
    probe.receipts.map((r) => r.sequence),
    [1, 2, 3, 4],
  );
  assert(
    probe.receipts.every(
      (r) => Number.isFinite(r.dispatchLatencyMs) && r.dispatchLatencyMs >= 0,
    ),
  );
  runs.push({
    repeat,
    probe,
    dispatchBudgetMs: 100,
    dispatchBudgetResult: probe.receipts.every(
      (r) => r.dispatchLatencyMs <= 100,
    )
      ? 'PASS'
      : 'FAIL',
  });
}
const rejected = spawnSync(
  executable,
  ['--package', packagePath, '--smoke-scheduling-probe'],
  { windowsHide: true, encoding: 'utf8', timeout: 10000 },
);
assert.notEqual(rejected.status, 0);
assert.match(rejected.stderr, /requires live bounded --smoke/);
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      kind: 'r10-scheduling-dispatch-probe',
      instrumentation: 'PASS',
      qualification: 'NOT_RUN',
      executableHash: hash(readFileSync(executable)),
      packageHash: hash(readFileSync(packagePath)),
      runs,
      limitations: [
        'Winit user events, not OS input',
        'Hold injected at simulation call site, not gameplay code',
        'No cancellation, close, queue-capacity or input-to-visible assertions',
      ],
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    evidence: root,
    dispatchResults: runs.map((r) => r.dispatchBudgetResult),
    maxDispatchMs: runs.map((r) =>
      Math.max(...r.probe.receipts.map((s) => s.dispatchLatencyMs)),
    ),
  }),
);
