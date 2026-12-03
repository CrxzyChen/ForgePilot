import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createAuthoringTestScratch, recoverAuthoringTestScratch } from '../studio/capabilities/authoring-test-scratch.ts';

const base = resolve('artifacts/r10-authoring-scratch-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const parent = join(output, 'temporary');
mkdirSync(parent);
const paths = [
  'studio/capabilities/authoring-test-scratch.ts',
  'scripts/check-r10-authoring-scratch.ts',
];
const fingerprint = () =>
  Object.fromEntries(
    paths.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const child = spawn(process.execPath, ['-e', 'process.exit(0)'], {
  windowsHide: true,
  stdio: 'ignore',
});
await new Promise<void>((resolveExit, reject) => {
  child.once('close', () => resolveExit());
  child.once('error', reject);
});
const deadPid = child.pid!;
assert.throws(() => process.kill(deadPid, 0), { code: 'ESRCH' });
const live = await createAuthoringTestScratch(parent);
const root = live.recovery.base;
const make = (name: string, owner: unknown) => {
  const folder = join(root, name);
  mkdirSync(folder);
  writeFileSync(join(folder, '.ownership.json'), JSON.stringify(owner));
  return folder;
};
const record = (
  name: string,
  workerPid: number | null = null,
  guardPid: number | null = null,
) => ({ version: 1, directory: name, ownerPid: deadPid, workerPid, guardPid });
const allocated = make('run-allocated', record('run-allocated'));
const guarded = make('run-guarded', record('run-guarded', deadPid, deadPid));
const workerLive = make(
  'run-workerLive',
  record('run-workerLive', process.pid),
);
const guardLive = make(
  'run-guardLive',
  record('run-guardLive', deadPid, process.pid),
);
const malformed = make('run-malformed', { version: 1 });
const traversal = make('run-traversal', {
  ...record('run-traversal'),
  directory: '../outside',
});
const unknown = join(root, 'unknown');
mkdirSync(unknown);
const unclaimed = join(root, 'run-unclaimed');
mkdirSync(unclaimed);
writeFileSync(join(unclaimed, '.ownership.pending'), '{"version":');
const outside = join(output, 'outside');
mkdirSync(outside);
writeFileSync(join(outside, 'sentinel'), 'preserve');
const linked = join(root, 'run-linked');
symlinkSync(outside, linked, 'junction');
symlinkSync(outside, join(guarded, 'nested-link'), 'junction');
const recovery = await recoverAuthoringTestScratch(parent);
assert.deepEqual(recovery.removed.sort(), [allocated, guarded].sort());
for (const folder of [
  live.root,
  workerLive,
  guardLive,
  malformed,
  traversal,
  unknown,
  unclaimed,
  linked,
])
  assert(existsSync(folder));
assert.equal(readFileSync(join(outside, 'sentinel'), 'utf8'), 'preserve');
assert.deepEqual((await recoverAuthoringTestScratch(parent)).removed, []);
await live.recordWorker(deadPid);
await live.recordGuard(deadPid);
await live.remove();
assert(!existsSync(live.root));
const busy = await createAuthoringTestScratch(parent);
await busy.recordWorker(process.pid);
await assert.rejects(busy.remove(), /still alive/);
assert(existsSync(busy.root));
const tampered = await createAuthoringTestScratch(parent);
writeFileSync(
  join(tampered.root, '.ownership.json'),
  JSON.stringify(record(basename(tampered.root))),
);
await assert.rejects(tampered.remove(), /ownership changed/);
assert(existsSync(tampered.root));
assert.deepEqual(fingerprint(), hashes);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      hashes,
      recovery,
      cases: [
        'dead-owner-before-spawn',
        'dead-worker-and-guard',
        'live-owner-retained',
        'live-worker-retained',
        'live-guard-retained',
        'malformed-record-retained',
        'path-mismatch-retained',
        'unknown-directory-retained',
        'incomplete-ownership-retained',
        'root-junction-retained',
        'nested-junction-target-preserved',
        'idempotent-recovery',
        'normal-owned-removal',
        'live-child-removal-rejected',
        'ownership-tamper-rejected',
      ],
      scope:
        'Owned scratch recovery boundaries with recorded PID fixtures; real owner crash is covered separately.',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: 'PASS', output, cases: 15 }));
