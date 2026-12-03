import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { r17Operations } from './r17-authoring-fixture-v4.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = process.argv[2];
assert(fixturePath, 'Pass admitted frozen source/4 fixture');
const fixture = readJson<any>(fixturePath);
assert.equal(fixture.version, 'r17-neutral-authoring-source/4');
const base = resolve('artifacts/engine-functional/r17-control-tick-separation');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const rows: any[] = [];
const samples: any[] = [];
const inputs = Array.from({ length: 24 }, (_, tick) => [{ action: 'input:neutral', phase: 'value' as const, value: tick % 5 }]);
const put = (name: string, value: unknown) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); return path; };
const preactor = put('preactor.json', { fixture: fixturePath, fixtureSha256: hashFile(fixturePath), inputs, actorsStarted: 0, controls: { observe: [false, true], render: false, seed: 1701, ticksPerPreset: 24, sourceChangesPerPreset: 24 }, runtime: { path: 'target/debug/game-runtime.exe', sha256: hashFile('target/debug/game-runtime.exe') }, scope: 'Headless native control separation; no window, GPU, physical audio or runtime performance qualification' });

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-control-tick-separation', 'CURRENT_HEADLESS_CONTROL_SEPARATION_ONLY_NOT_FULL_TASK_OR_ROUND_ACCEPTANCE', [
  { id: 'P88-01-C4/native-ticks-pinned-source-and-control-work', async run() {
    for (const seed of fixture.presets) {
      for (const [file, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, file)), hash);
      const roots = ['baseline', 'edited', 'observed'].map(name => { const root = join(out, seed.preset, name); cpSync(seed.root, root, { recursive: true }); return root; });
      const sessions: NativeProjectSession[] = [];
      const registry = new StudioCommandRegistry({ projectRoot: roots[1]!, kernelCliPath: resolve('target/debug/kernelctl.exe') });
      try {
        for (const [index, root] of roots.entries()) sessions.push(await NativeProjectSession.open(root, resolve('target/debug/game-runtime.exe'), { observe: index === 2, observeSdkAccess: true, render: false, seed: 1701, compilerBackend: { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') } }));
        const sourceWork = sessions[0]!.sourceWork;
        const revisions: string[] = [];
        const coldSnapshots: number[] = [];
        for (let cycle = 0; cycle < 3; cycle++) {
          const operations = r17Operations(roots[1]!, seed.preset, cycle);
          for (const [slot, operation] of operations.entries()) {
            const before = workspaceFingerprint(roots[1]!);
            const controlStart = performance.now(), cpu = process.cpuUsage();
            registry.execute(operation.command, operation.input);
            const controlMs = performance.now() - controlStart;
            assert.notEqual(workspaceFingerprint(roots[1]!), before);
            const tickIndex = cycle * 8 + slot;
            const replies = [];
            for (const [index, session] of sessions.entries()) {
              const start = performance.now();
              const sourceBefore = session.sourceWork;
              const receipt = await session.advance([inputs[tickIndex]!]);
              samples.push({ preset: seed.preset, actor: index, cycle: cycle + 1, slot: slot + 1, nativeMs: performance.now() - start, controlMs: index === 1 ? controlMs : null, controlCpu: index === 1 ? process.cpuUsage(cpu) : null, receipt });
              assert.equal(receipt.failure, null);
              assert.equal(receipt.start_tick, tickIndex);
              assert.equal(receipt.next_tick, tickIndex + 1);
              assert.equal(receipt.sequence, tickIndex);
              assert.equal(receipt.work.module_compilations, 1);
              assert.deepEqual(session.sourceWork, sourceBefore, 'Native Tick performed source/compiler work');
              assert.deepEqual(session.sourceWork, sourceWork, 'Control edit rescanned native source');
              // Counter is cumulative and includes cold admission/VM setup. Preserve
              // that value and require no additional snapshots on every later Tick.
              coldSnapshots[index] ??= receipt.world_work!.full_world_snapshots;
              assert.equal(receipt.world_work!.full_world_snapshots, coldSnapshots[index], 'Native Tick added a full-world snapshot');
              if (index !== 2) assert.equal(session.observationWork, null);
              replies.push(receipt);
            }
            if (!revisions.length) revisions.push(...replies.map(r => r.revision));
            replies.forEach((r, i) => assert.equal(r.revision, revisions[i], 'Live revision silently followed source edits'));
            assert.equal(replies[0]!.revision, replies[1]!.revision);
            assert.deepEqual(replies[1]!.ticks, replies[0]!.ticks, 'Authoring changed admitted native Tick/state records');
            assert.deepEqual(replies[2]!.ticks, replies[0]!.ticks, 'Observation changed native Tick/state records');
          }
        }
        // The frozen fixture does not select complete solver persistence. Compare
        // every committed Tick/state record; do not fabricate checkpoint support.
        rows.push({ preset: seed.preset, roots, pids: sessions.map(s => s.pid), ticks: sessions.map(s => s.tick), admittedRevisions: revisions, finalSourceRevision: workspaceFingerprint(roots[1]!), sourceWork, observation: sessions.map(s => s.observationWork), coldSnapshots, recurringSnapshotDelta: 0, completeSolverCheckpoint: 'UNAVAILABLE_UNSELECTED', exactCommittedRecordComparisons: 48 });
      } finally { registry.dispose(); for (const session of sessions) await session.close(); }
    }
    return { presets: 3, sourceChanges: 72, orderedTicks: 216, observationEquivalent: true, perTickSourceWorkDelta: 0, recurringFullWorldSnapshotDelta: 0, fullHistoryWithoutConsumer: 'NOT_RUN_THIS_IS_A_SNAPSHOT_COUNTER', scope: 'Native admitted revision remains pinned; source inverse does not restore solver or external I/O' };
  } },
  { id: 'P88-01-C4/fixed-inputs-and-raw-separate-costs', run() { assert.equal(samples.length, 216); assert.equal(rows.length, 3); assert(samples.every(s => Number.isFinite(s.nativeMs))); return { preactor, nativeSamples: samples.length, sourceCalls: 72, queueDepth: 'NOT_RUN', childRss: 'NOT_RUN', capabilityReport: 'NOT_RUN', fullPerformanceQualification: 'NOT_RUN' }; } },
], [...new Set([process.argv[1]!, fixturePath, preactor, ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(), 'target/debug/game-runtime.exe', 'target/debug/kernelctl.exe', 'target/debug/ai-game-player.exe', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...fixture.presets.flatMap((s: any) => Object.keys(s.sourceHashes).map(p => join(s.root, p)))])], () => [put('observations.json', rows), put('raw-samples.json', samples)]);
