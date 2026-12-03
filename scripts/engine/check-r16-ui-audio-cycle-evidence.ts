import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

type Receipt = {
  status: string;
  cases: Array<{ id: string; status: string; details?: { receipt?: string } }>;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  changedInputs: unknown[];
  skips: unknown[];
  failures: unknown[];
};
type Cycle = {
  completedFrames: number;
  frames: unknown[];
  committedTicks: number;
  afterCloseTree: { rootBirth: string; rssBytes: number };
  audioReady: { liveCursors: number };
  audioClosed: { liveCursors: number; contexts: unknown[] };
  closeMs: number;
};
const json = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8'));
const currentPath = process.argv[2];
assert(currentPath, 'Pass the completed CDP combined lifecycle receipt');
const failedCycles = ['run-aodKdc', 'run-7T02uX'].map(
  (id) =>
    `artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/${id}/result.json`,
);
const idlePaths = ['run-zerVzu', 'run-oZDL4g', 'run-rSumWT'].map(
  (id) =>
    `artifacts/engine-functional/R16/idle-window-memory-attribution/${id}/result.json`,
);
const snapshotFiles = [
  ...failedCycles.map((p) => join(dirname(p), 'failure-snapshots.json')),
  join(dirname(idlePaths[0]!), 'source-snapshots.json'),
  join(dirname(idlePaths[2]!), 'failure-snapshots.json'),
];
const historicalScripts = new Map<string, string>();
for (const p of snapshotFiles) {
  const rows = json<Record<string, { snapshot: string; sha256: string }>>(p);
  for (const [source, row] of Object.entries(rows)) {
    assert.equal(hashFile(row.snapshot), row.sha256);
    historicalScripts.set(resolve(source) + ':' + row.sha256, row.snapshot);
  }
}
// Historical runs predate these production fixes. Validate their frozen source
// bytes rather than presenting their measurements as current implementation.
const productionBaselines = [
  'artifacts/engine-functional/R16/language-position-work-baseline/run-kWCB23/result.json',
  'artifacts/engine-functional/R16/workspace-json-diagnostics-baseline/run-FHzLtw/result.json',
  'artifacts/engine-functional/R16/viewport-image-retirement-baseline/run-uzfIXt/result.json',
];
for (const p of productionBaselines) {
  const baseline = json<
    Receipt & { sourceSnapshots: Record<string, string>; scope: string }
  >(p);
  assert.equal(baseline.scope, 'BASELINE');
  assert.equal(baseline.status, 'FAIL');
  assert.deepEqual(baseline.changedInputs, []);
  for (const source of [
    'studio/workspace/studio-language-service.ts',
    'studio/workspace/studio-command-registry.ts',
    'studio/electron/renderer/viewport-image-cache.ts',
  ]) {
    const snapshot = baseline.sourceSnapshots[source];
    if (!snapshot) continue;
    const path = join(dirname(p), snapshot);
    assert.equal(hashFile(path), baseline.hashes[source]);
    historicalScripts.set(
      resolve(source) + ':' + baseline.hashes[source],
      path,
    );
  }
}
function verifyReceipt(p: string) {
  const r = json<Receipt>(p);
  assert.deepEqual(r.changedInputs, []);
  assert.deepEqual(r.skips, []);
  let snapshots = 0;
  for (const [source, hash] of Object.entries(r.hashes)) {
    if (hashFile(source) === hash) continue;
    const snapshot = historicalScripts.get(resolve(source) + ':' + hash);
    assert(snapshot, 'Unexplained source change: ' + source);
    assert.equal(hashFile(snapshot), hash);
    snapshots++;
  }
  for (const [p, hash] of Object.entries(r.artifactHashes))
    assert.equal(hashFile(p), hash, p);
  return { r, snapshots };
}
function cycleFacts(p: string) {
  const { r, snapshots } = verifyReceipt(p);
  assert.equal(r.cases.length, 2);
  assert.equal(r.cases[0]!.status, 'PASS');
  const raw = dirname(r.cases[0]!.details!.receipt!);
  const cycles = json<Cycle[]>(join(raw, 'cycles.json'));
  const result = json<{ status: string }>(join(raw, 'workbench-result.json'));
  assert.equal(result.status, 'PASS');
  assert.equal(cycles.length, 30);
  const first = cycles[0].afterCloseTree;
  let maxGrowthMiB = 0,
    over = 0,
    maxCloseMs = 0;
  for (const c of cycles) {
    assert.equal(c.completedFrames, 120);
    assert.equal(c.frames.length, 120);
    assert(c.committedTicks >= 120);
    assert.equal(c.afterCloseTree.rootBirth, first.rootBirth);
    assert.equal(c.audioReady.liveCursors, 32);
    assert.equal(c.audioClosed.liveCursors, 0);
    assert.deepEqual(c.audioClosed.contexts, []);
    const growth = (c.afterCloseTree.rssBytes - first.rssBytes) / 1048576;
    maxGrowthMiB = Math.max(maxGrowthMiB, growth);
    if (growth > 32) over++;
    maxCloseMs = Math.max(maxCloseMs, c.closeMs);
  }
  const memoryPass = over === 0 && maxCloseMs <= 2000;
  assert.equal(r.cases[1]!.status, memoryPass ? 'PASS' : 'FAIL');
  assert.equal(r.status, memoryPass ? 'PASS' : 'FAIL');
  assert.equal(r.failures.length, memoryPass ? 0 : 1);
  return {
    receipt: p,
    raw,
    cycles: 30,
    frames: 3600,
    ticks: cycles.reduce((n, c) => n + c.committedTicks, 0),
    maxGrowthMiB,
    overBudgetCycles: over,
    maxCloseMs,
    memoryStatus: memoryPass ? 'PASS' : 'FAIL',
    snapshots,
    qualification: 'NOT_RUN',
  };
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'ui-audio-cycle-evidence',
  'EVIDENCE_INTEGRITY_NOT_FULL_MEMORY_ACCEPTANCE',
  [
    {
      id: 'preserved-two-full30cycle-memory-failures',
      run() {
        return failedCycles.map((p) => {
          const facts = cycleFacts(p);
          assert.equal(facts.memoryStatus, 'FAIL');
          assert.equal(facts.overBudgetCycles, 29);
          return facts;
        });
      },
    },
    {
      id: 'idle-capture-attribution-and-three-DPI-pixel-pairs',
      run() {
        const original = verifyReceipt(idlePaths[0]!).r,
          cdp = verifyReceipt(idlePaths[1]!).r;
        assert.equal(original.status, 'PASS');
        assert.equal(original.cases.length, 2);
        assert.equal(cdp.status, 'PASS');
        assert.equal(cdp.cases.length, 1);
        const originalRoot = dirname(
          Object.keys(original.artifactHashes).find((p) =>
            p.endsWith('no-capture\\samples.json'),
          )!,
        );
        const captureRoot = dirname(
          Object.keys(original.artifactHashes).find(
            (p) =>
              p.endsWith('capture\\samples.json') &&
              !p.endsWith('no-capture\\samples.json'),
          )!,
        );
        const cdpRoot = dirname(
          Object.keys(cdp.artifactHashes).find((p) =>
            p.endsWith('cdp\\samples.json'),
          )!,
        );
        const arms = [originalRoot, captureRoot, cdpRoot].map((root) => {
          const samples = json<Array<{ tree: { rssBytes: number } }>>(
            join(root, 'samples.json'),
          ).slice(1);
          assert.equal(samples.length, 12);
          const warm = samples[0].tree.rssBytes;
          return {
            root,
            cycles: 12,
            maxGrowthMiB: Math.max(
              ...samples.map((s) => (s.tree.rssBytes - warm) / 1048576),
            ),
          };
        });
        for (const dpi of [1, 1.5, 2])
          for (const method of ['cdp', 'electron']) {
            const p = join(cdpRoot, `pair-${dpi}-${method}.png`);
            assert.equal(cdp.artifactHashes[p], hashFile(p));
            assert.equal(readFileSync(p).readUInt32BE(16), 200 * dpi);
          }
        return {
          arms,
          pixelPairs: 3,
          qualification: 'NOT_RUN',
          note: 'Separate idle-process attribution; no baseline subtraction or memory acceptance.',
        };
      },
    },
    {
      id: 'preserved-debugger-and-coordinate-probe-failures',
      run() {
        const r = verifyReceipt(idlePaths[2]!).r;
        assert.equal(r.status, 'FAIL');
        assert.equal(r.failures.length, 1);
        const p =
          'artifacts/engine-functional/r16-idle-window-memory/run-eb0avf/failure-evidence.json';
        const raw = json<{ status: string; hashes: Record<string, string> }>(p);
        assert.equal(raw.status, 'FAIL');
        for (const [p, hash] of Object.entries(raw.hashes))
          assert.equal(hashFile(p), hash);
        return { coordinateReceipt: idlePaths[2], debuggerFailure: p };
      },
    },
    {
      id: 'current-full30cycle-budget-classification-and-game-pixels',
      run() {
        const facts = cycleFacts(currentPath);
        const r = json<Receipt>(currentPath);
        for (const dpi of [1, 1.5, 2])
          for (const method of ['cdp', 'electron']) {
            const p = join(facts.raw, `capture-pair-${dpi}-${method}.png`);
            assert.equal(r.artifactHashes[p], hashFile(p));
            assert.equal(readFileSync(p).readUInt32BE(16), 200 * dpi);
          }
        return facts;
      },
    },
  ],
  [
    process.argv[1]!,
    ...failedCycles,
    ...idlePaths,
    currentPath,
    ...snapshotFiles,
    ...productionBaselines,
  ],
  () => [],
);
