import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { ownedProcessIdentity, observeWindowProcesses, summarizeWindowObservation, type OwnedProcess } from './window-process-observation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { referenceMachine } from './reference-machine.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import contract from '../../docs/design/R16-MEASUREMENT-CONTRACT.json' with { type: 'json' };

const buildPath = process.argv[2]; assert(buildPath, 'Pass current Release Player build receipt');
const receipt = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);
const bound = { ...receipt.hashes, ...receipt.artifactHashes } as Record<string, string>;
for (const [p, h] of Object.entries(bound)) assert.equal(hashFile(p), h, p);
const observerBuildPath = process.argv[3]!; assert(observerBuildPath, 'Pass owned-window capture observer build receipt');
const observerBuild = JSON.parse(readFileSync(observerBuildPath, 'utf8'));
assert.equal(observerBuild.status, 'PASS'); assert.deepEqual(observerBuild.changedInputs, []);
const observerBound = {...observerBuild.hashes, ...observerBuild.artifactHashes} as Record<string, string>;
for (const [path, hash] of Object.entries(observerBound)) assert.equal(hashFile(path), hash, path);
const observerBinary = observerBuild.cases[0].details.binary as string;
const base = 'artifacts/engine-functional/r16-player-composed-performance-dpi200';
mkdirSync(base, { recursive: true }); const out = mkdtempSync(resolve(base, 'run-'));
const artifacts: string[] = [];
const save = (name: string, value: unknown) => {
  const p = join(out, name + '.json'); writeFileSync(p, JSON.stringify(value, null, 2)); artifacts.push(p); return p;
};
const hardware = referenceMachine(); save('hardware', hardware); assert.equal(hardware.id, contract.reference.id);
const fixture = createAudio2PublicFixture(join(out, 'fixture'), 'mixed');
assert.equal(fixture.document.nodes.filter(n => n.parent === 'list').length, 200);
assert.equal(fixture.audio.voices.length, 32);
for (const resource of contract.fixture.resources) assert.equal(hashFile(join(fixture.root, resource.projectPath)), resource.sourceHash);
const binary = resolve('target/release/ai-game-player.exe');
const compiled = createNativePlayerPackagePreparer({ imageInspectorExecutable: binary,
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') })(fixture.root,
  { id: 'fixture:r16-window-performance', name: 'R16 Window Performance', version: '1' }, fixture.manifest.scene, 'functional-r16');
assert.equal(compiled.payload.runtime.native.version, 'native-player/15');
const packagePath = join(fixture.root, 'window-performance.player.json');
writeFileSync(packagePath, JSON.stringify(compiled.payload)); artifacts.push(packagePath);
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const percentile = (values: number[]) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1]!;
type Trace = { kind: string; stage: string; tick: number; clockBridge: { unixBeforeNs: string; unixAfterNs: string };
  details: { width?: number; height?: number; failure?: unknown; status?: string } };
type Frame = { sampled: boolean; presentation: number; capture: boolean; deviceGeneration: number; hostCompletePresentationMs: number };
type GpuSample = { frame: number; renderPassMs: number };
type Cursor = { stage: string; tick: number; voice: { id: string }; liveVoices?: number };
type Clock = { frame: number; tick: number; atMs: number };
type Observation = { requested: Clock; completed: Clock; error?: string;
  os?: Awaited<ReturnType<typeof observeWindowProcesses>>; summary?: ReturnType<typeof summarizeWindowObservation> };

await runEngineGate('R16', 'r16-game-ui-audio/1', 'player-composed-performance-dpi200',
  'ACTUAL_DPI200_COMPOSITOR_AND_NATIVE_TIMING_LAYERS_NOT_FULL_QUALIFICATION',
  [0, 1, 2].map(repetition => ({
    id: 'current-system-dpi-full-neutral-window-repetition-' + repetition,
    async run() {
      const args = ['--package', packagePath, '--native-window-input-trace', '--native-audio-cursor-trace', '--audio-device-stdio', '--profile-frames', '1320'];
      const captureRoot = join(out, 'capture-' + repetition); mkdirSync(captureRoot);
      let compositor: ChildProcess | undefined;
      let compositorResult: Promise<{code: number | null; error?: string; stdout: string; stderr: string}> | undefined;
      const started = performance.now(), startedUnixMs = Date.now();
      const child = spawn(binary, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      assert(child.pid);
      let identity: OwnedProcess | undefined, stdout = '', stderr = '', buffer = '', frame = 0, tick = 0;
      const traces: Trace[] = [], observations: Observation[] = [], pending: Promise<void>[] = [];
      const milestones = new Set([160, 400, 640, 880, 1200]);
      const clock = () => ({ frame, tick, atMs: performance.now() - started });
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      let outputBuffer = '';
      type DeviceReply = { protocol: string; requestId: string; hostSession: string; inventoryRevision: number; generation: number; status: string; selected: string | null; error: {code: string} | null; devices: {id: string; available: boolean}[] };
      let device: DeviceReply | undefined;
      const inventoryRequests: {request: object; clock: Clock}[] = [];
      const inventoryReplies: DeviceReply[] = [];
      const requestInventory = () => {
        if (!device || inventoryRequests.length >= 3) return;
        const request = {protocol: 'native-audio-device/1', requestId: 'performance:inventory-' + inventoryRequests.length,
          hostSession: device.hostSession, inventoryRevision: device.inventoryRevision, operation: {op: 'inventory'}};
        inventoryRequests.push({request, clock: clock()}); child.stdin.write(JSON.stringify(request) + '\n');
      };
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk; outputBuffer += chunk;
        for (;;) {
          const i = outputBuffer.indexOf('\n'); if (i < 0) break;
          const line = outputBuffer.slice(0, i); outputBuffer = outputBuffer.slice(i + 1);
          let value: DeviceReply; try { value = JSON.parse(line) as DeviceReply; } catch {continue;}
          if (value.protocol !== 'native-audio-device/1') continue;
          device = value;
          if (value.requestId.startsWith('performance:inventory-')) {
            inventoryReplies.push(value);
            if (value.error?.code === 'NATIVE_AUDIO_INVENTORY_STALE') requestInventory();
          }
        }
      });
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk; buffer += chunk;
        for (;;) {
          const i = buffer.indexOf('\n'); if (i < 0) break;
          const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
          let event: Trace; try { event = JSON.parse(line) as Trace; } catch { continue; }
          if (event.kind !== 'native-window-input-trace/1') continue;
          traces.push(event);
          if (event.stage !== 'present-submitted') continue;
          frame++; tick = event.tick;
          if (frame === 160) requestInventory();
          if (milestones.has(frame)) {
            const requested = clock();
            pending.push((async () => {
              assert(identity, 'PID birth missing before warm sample');
              const os = await observeWindowProcesses([identity]);
              observations.push({ requested, completed: clock(), os, summary: summarizeWindowObservation(os) });
            })().catch(error => { observations.push({ requested, completed: clock(), error: String(error) }); }));
          }
        }
      });
      const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null; exitUnixMs: number }>((yes, no) => {
        child.once('error', no); child.once('close', (code, signal) => yes({ code, signal, exitUnixMs: Date.now() }));
      });
      const timeout = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); }, 180000);
      try {
        identity = await ownedProcessIdentity(child.pid, 'release:r16-player');
        compositor = spawn('python', ['-X', 'utf8', resolve('scripts/engine/capture-r16-owned-window-dpi200.py'), String(child.pid), identity.startUtcTicks, observerBinary, captureRoot], {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
        let compositorStdout = '', compositorStderr = '';
        compositor.stdout!.setEncoding('utf8'); compositor.stderr!.setEncoding('utf8');
        compositor.stdout!.on('data', (chunk: string) => {compositorStdout += chunk;});
        compositor.stderr!.on('data', (chunk: string) => {compositorStderr += chunk;});
        compositorResult = new Promise(yes => {
          compositor!.once('error', error => yes({code: null, error: String(error), stdout: compositorStdout, stderr: compositorStderr}));
          compositor!.once('close', code => yes({code, stdout: compositorStdout, stderr: compositorStderr}));
        });

        const end = await ended; await Promise.all(pending);
        const composition = await compositorResult;
        const captureReceipt = join(captureRoot, 'result.json');
        artifacts.push(...readdirSync(captureRoot, {recursive: true, withFileTypes: true}).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)));
        save('raw-' + repetition, { binary, args, identity, end, stdout, stderr, traces, observations, inventoryRequests, inventoryReplies, composition, captureReceipt });
        assert.equal(composition.code, 0, composition.stdout + composition.stderr + (composition.error ?? ''));
        const captured = JSON.parse(readFileSync(captureReceipt, 'utf8'));
        assert.equal(captured.status, 'PASS'); assert.equal(captured.compositor.frames.length, 720);
        assert.equal(captured.dpi, 2);

        assert.equal(end.code, 0, stderr.slice(-1600)); assert.equal(end.signal, null);
        const output = stdout.trim().split('\n').map(line => JSON.parse(line));
        const r = output.find(row => row.kind === 'ai-game-player/window-smoke');
        const audio = output.find(row => row.kind === 'native-audio-cursor-trace/1');
        assert.equal(inventoryRequests.length, inventoryReplies.length);
        assert(inventoryReplies.length > 0 && inventoryReplies.length <= 3);
        const inventory = inventoryReplies.at(-1)!;
        assert.equal(inventory.error, null); assert.equal(inventory.status, 'ready');
        assert(inventory.selected && inventory.devices.some(d => d.id === inventory.selected && d.available));
        assert.equal(inventory.generation, 1);
        assert(r && audio); assert.equal(r.framesPresented, 1320);
        assert.equal(frame, r.completeFrameTimings.completedPresentations);
        assert.equal(r.completeFrameTimings.status, 'MEASURED'); assert.equal(r.completeFrameTimings.pendingCallbacks, 0);
        assert(!traces.some(t => t.stage === 'trace-truncated' || t.details?.failure || t.details?.status === 'failed'));
        const ui = r.nativeUi; assert.equal(ui.version, 'native-ui-window/2');
        assert.equal(r.nativeUiRetirement.status, 'completed'); assert.equal(r.nativeUiRetirement.after.closed, true);
        assert.deepEqual(r.nativeUiRetirement.after.glyphResidency, {entries: 0, leasedEntries: 0, payloadBytes: 0});
        assert.deepEqual(ui.viewport, [1280, 720]); assert.equal(ui.dpi, 2);
        assert.equal(ui.retained.filter((n: { id: string }) => n.id.startsWith('row-')).length, 20);
        const submitted = traces.filter(t => t.stage === 'present-submitted');
        assert(submitted.slice(120).every(t => t.details.width === 2560 && t.details.height === 1440));
        assert(submitted.slice(0, 120).every(t => (t.details.width === 1280 && t.details.height === 720) || (t.details.width === 2560 && t.details.height === 1440)));
        const scaleTransitionPresentation = submitted.findIndex(t => t.details.width === 2560 && t.details.height === 1440) + 1;
        assert(scaleTransitionPresentation > 0 && scaleTransitionPresentation <= 120);
        const frames = (r.completeFrameTimings.rows as Frame[]).filter(row => row.sampled);
        assert.equal(frames.length, 1320);
        assert.equal(r.gpuFrameTimings.status, 'MEASURED');
        const gpu = r.gpuFrameTimings.samples as GpuSample[];
        assert.equal(gpu.length, 1320);
        assert(gpu.every((row, i) => row.frame === i + 1 && Number.isFinite(row.renderPassMs) && row.renderPassMs >= 0));
        const selected = frames.slice(120, 720);
        assert(selected.every(row => !row.capture && row.deviceGeneration === 1 && Number.isFinite(row.hostCompletePresentationMs)));
        const hostP95 = percentile(selected.map(row => row.hostCompletePresentationMs));
        const selectedGpu = selected.map(row => {
          const sample = gpu.find(sample => sample.frame === row.presentation);
          assert(sample, 'Selected presentation lacks its exact GPU timestamp pair'); return sample;
        });
        const gpuP95 = percentile(selectedGpu.map(row => row.renderPassMs));
        assert.equal(audio.status, 'complete'); assert(audio.retired && !audio.truncated && !audio.clockFailed && !audio.failure);
        const starts = (audio.records as Cursor[]).filter(row => row.stage === 'device-start-accepted');
        const stops = (audio.records as Cursor[]).filter(row => row.stage === 'device-stop-issued');
        assert.equal(starts.length, 32); assert.equal(stops.length, 32);
        assert.equal(new Set(starts.map(row => row.voice.id)).size, 32);
        assert(starts.every(row => row.tick <= 120));
        assert(stops.every(row => row.tick >= submitted.at(-1)!.tick));
        const live = new Set<string>();
        for (const row of audio.records as Cursor[]) {
          if (row.stage === 'device-start-accepted') { assert(!live.has(row.voice.id)); live.add(row.voice.id); }
          else if (row.stage === 'device-stop-issued') assert(live.delete(row.voice.id), 'Unknown stopped cursor');
          else if (row.stage === 'device-batch-committed') assert.equal(row.liveVoices, live.size);
        }
        assert.equal(live.size, 0, 'Cursor remained live after retired device close');
        observations.sort((a, b) => a.requested.frame - b.requested.frame);
        assert.equal(observations.length, 5);
        const points = observations.map(o => {
          const s = o.summary; assert(s?.processStatus === 'MEASURED');
          assert(typeof s.cpuMs === 'number' && typeof s.rssBytes === 'number' && typeof s.peakRssUpperBoundBytes === 'number');
          return { ...o, cpuMs: s.cpuMs, rssBytes: s.rssBytes, peakRssUpperBoundBytes: s.peakRssUpperBoundBytes };
        });
        const warm = points[0]!, last = points.at(-1)!;
        assert(warm.requested.tick >= 120);
        const minTicks = last.requested.tick - warm.completed.tick, maxTicks = last.completed.tick - warm.requested.tick;
        assert(minTicks >= 600 && maxTicks >= minTicks, 'Insufficient conservative source-Tick interval');
        const cpuDelta = last.cpuMs - warm.cpuMs; assert(cpuDelta >= 0);
        const peak = Math.max(...points.map(o => o.peakRssUpperBoundBytes)) / 1048576;
        const growth = Math.max(...points.map(o => o.rssBytes - warm.rssBytes)) / 1048576;
        const afterExit = await observeWindowProcesses([identity], false);
        assert.equal(afterExit.processes[0].status, 'NOT_RUN'); assert.equal(afterExit.processes[0].rssBytes, undefined);
        const values = { frameProcessingP95Ms: hostP95, gpuMainPassP95Ms: gpuP95,
          meanProcessCpuMsPerTick: cpuDelta / minTicks, playerPeakRssMiB: peak, warmRssGrowthMiB: growth };
        const failures = Object.entries(values).filter(([key, value]) => value > contract.budgets[key as keyof typeof values]);
        const measurement = { repetition, scaleTransitionPresentation, captureReceipt, composedWarmFrames: 120, composedMeasuredFrames: 600, dpi: ui.dpi, logical: ui.viewport, physical: [1280 * ui.dpi, 720 * ui.dpi],
          frames: 1320, frameWindow: [121, 720], measuredFrames: 600, ticks: r.ticksExecuted,
          values, limits: contract.budgets, failures, processCpuPerTickInterval: [cpuDelta / maxTicks, cpuDelta / minTicks],
          sourceTickInterval: [minTicks, maxTicks], identity, afterExit, inventory, starts: starts.length, stops: stops.length,
          nativeUiRetirement: r.nativeUiRetirement, firstSubmittedUnixMsUpper: Number(BigInt(submitted[0].clockBridge.unixAfterNs)) / 1e6 - startedUnixMs,
          qualification: 'NOT_RUN', scope: 'ActualDPI2 Release nativecallback/GPU-mainpass/process costs and separately measured HWND compositor frames. No exact per-frame native/compositor pairing, physical photon, otherDPI orfullqualification. Audio owner calls are not endpoint sound.' };
        save('measurement-' + repetition, measurement);
        console.log(JSON.stringify({ repetition, dpi: ui.dpi, values, failures }));
        assert.deepEqual(failures, [], 'Frozen budget failures preserved');
        return measurement;
      } finally {
        clearTimeout(timeout);
        if (compositor && compositor.exitCode === null && compositor.signalCode === null) {compositor.kill(); if (compositorResult) await compositorResult;}
        if (child.exitCode === null && child.signalCode === null) { child.kill(); await ended; }
      }
    },
  })), [process.argv[1]!, 'scripts/engine/check-r16-player-composed-performance-dpi150.ts', 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py', 'scripts/engine/check-r16-player-composed-performance.ts', 'scripts/engine/capture-r16-owned-window.py', 'scripts/engine/check-r16-mixed-player-dpi200-input-window.py', 'docs/testing/R16-PLAYER-COMPOSED-PERFORMANCE-DPI200.json', observerBuildPath, ...Object.keys(observerBound), 'scripts/engine/capture-r16-owned-window-dpi200.py', 'scripts/engine/check-r16-mixed-player-input-window.py', 'scripts/engine/check-r16-player-window-performance.ts', 'docs/testing/R16-PLAYER-COMPOSED-PERFORMANCE.json', buildPath, ...Object.keys(bound), ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs), ...fixture.files, packagePath,
    'docs/design/R16-MEASUREMENT-CONTRACT.json', 'docs/testing/R16-PLAYER-WINDOW-PERFORMANCE.json',
    'third-party/ai-game-sans-sc/AIGameSansSC.ttf'], () => artifacts);
