import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const path = process.argv[2]; assert(path, 'Pass the current 39-cycle Workbench receipt');
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const gate = read(path);
assert.equal(gate.status, 'PASS');
assert.equal(gate.cases.length, 2);
for (const field of ['failures', 'skips', 'changedInputs']) assert.deepEqual(gate[field], []);
for (const [p, h] of Object.entries({ ...gate.hashes, ...gate.artifactHashes })) assert.equal(hashFile(p), h, p);
const rawPath = gate.cases[0].details.receipt, root = dirname(rawPath), raw = read(rawPath);
const assessment = read(join(root, 'memory-assessment.json'));
const cycles = Array.from({ length: 39 }, (_, i) => read(join(root, `cycle-${i}.json`)));
const key = (p: { pid: number; birthFileTime100ns: string }) => `${p.pid}:${p.birthFileTime100ns}`;
await runEngineGate('N06', 'engine-studio-natural-retirement/1', 'studio-natural-retirement', 'OBSERVED_RESOURCE_RETIREMENT_NOT_MEMORY_QUALIFICATION', [
  { id: 'same-parent-all-39-cycles-have-distinct-native-owners-and-complete-retirement', run() {
    assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, 39); assert.deepEqual(raw.errors, []); assert.deepEqual(raw.consoleErrors, []);
    const parent = cycles[0].parent, seen = new Set<string>();
    for (const [i, c] of cycles.entries()) {
      assert.equal(c.cycle, i); assert.deepEqual(c.parent, parent);
      assert.equal(c.completedFrames, 120); assert.equal(c.frames.length, 120);
      assert.equal(new Set(c.frames.map((f: { captureSha256: string }) => f.captureSha256)).size, 120);
      assert(c.committedTicks >= 120); assert(c.closeMs <= 2000);
      const before = c.beforeCloseTree, after = c.afterCloseTree;
      for (const tree of [before, after]) {
        assert.equal(tree.status, 'MEASURED'); assert.equal(tree.rootPid, parent.pid);
        assert.equal(tree.rootBirth, cycles[0].beforeCloseTree.rootBirth);
        assert.deepEqual(tree.uncertainAncestry, []);
        assert(tree.processes.every((p: { status: string }) => p.status === 'MEASURED'));
      }
      const native = before.processes.filter((p: { name: string }) => p.name === 'game-runtime.exe' || p.name === 'ui-runtime-v2.exe');
      assert.equal(native.filter((p: { name: string }) => p.name === 'game-runtime.exe').length, 2);
      assert.equal(native.filter((p: { name: string }) => p.name === 'ui-runtime-v2.exe').length, 1);
      const retained = new Set(after.processes.map(key));
      for (const p of native) { assert(!seen.has(key(p)), 'previous native owner reappeared'); seen.add(key(p)); assert(!retained.has(key(p))); }
      assert(after.processes.every((p: { name: string }) => p.name === 'electron.exe'), 'native process or console owner survived close');
    }
    assert.equal(seen.size, 117);
    return { parent, cycles: 39, warmup: 9, measured: 30, retiredNativeProcessIdentities: seen.size, actualFrames: 4680,
      committedTicks: cycles.reduce((n, c) => n + c.committedTicks, 0), maxCloseMs: Math.max(...cycles.map(c => c.closeMs)),
      scheduler: 'Actual game-runtime.exe children are checked by PID+birth; obsolete clock executable naming is not used.' };
  } },
  { id: 'observed-font-canvas-audio-owners-retire-naturally-without-resetting-parent', run() {
    assert.equal(new Set(cycles.map(c => c.token)).size, 39);
    for (const [i, c] of cycles.entries()) {
      assert.equal(c.liveFonts.filter((f: { family: string }) => f.family.startsWith('NativeUiPinned_')).length, 1);
      assert.equal(c.closedFonts.filter((f: { family: string }) => f.family.startsWith('NativeUiPinned_')).length, 0);
      assert.deepEqual(c.retiredObserver, { width: 0, height: 0 });
      assert.equal(c.audioReady.liveCursors, 32); assert.equal(c.audioReady.contexts.length, 1);
      assert.equal(c.audioClosed.liveCursors, 0); assert.deepEqual(c.audioClosed.contexts, []);
      assert.equal(c.audioReady.decodes, 4); assert.equal(c.audioClosed.decodes, 4);
      assert.equal(c.audioClosed.starts, (i + 1) * 32); assert.equal(c.audioClosed.stops, (i + 1) * 32);
    }
    return { retiredContexts: 39, balancedVoices: 1248, sharedDecodes: 4, fontLeasesAfterClose: 0,
      resourceScope: 'Observed native processes, font leases, canvas observer and WebAudio owners only; not an exhaustive allocator census.',
      memory: { status: 'NOT_QUALIFIED', originalAssessment: join(root, 'memory-assessment.json'),
        rssAlertMiB: Math.max(...assessment.rssAlert.originalFirstCloseGrowthMiB), boundarySamplePeakMiB: assessment.peak.sampledRssMiB,
        missing: ['three independent parent runs', '100ms continuous native peak timeline', 'v3 positive-owner private-commit drift guards'],
        authority: 'docs/design/ENGINE-MEMORY-ACCEPTANCE-v3.json' } };
  } },
], [import.meta.filename, 'docs/development/contracts/N06-CROSS-DOMAIN-RETIREMENT.md', 'docs/design/ENGINE-MEMORY-ACCEPTANCE-v3.json', path,
  ...Object.keys(gate.hashes), ...Object.keys(gate.artifactHashes)]);
