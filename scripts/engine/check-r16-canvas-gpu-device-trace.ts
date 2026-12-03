import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const policyPath = 'docs/testing/R16-CANVAS-GPU-DEVICE-TRACE.json';
const policy = JSON.parse(readFileSync(policyPath, 'utf8'));
for (const [path, expected] of Object.entries(policy.inputs)) assert.equal(hashFile(path), expected, path);
const electron = createRequire(import.meta.url)('electron') as string;
const all = (root: string): string[] => readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const sourceReceipt = JSON.parse(readFileSync(policy.fixtureReceipt, 'utf8'));
assert.equal(sourceReceipt.status, 'PASS');
assert.deepEqual(sourceReceipt.failures, []); assert.deepEqual(sourceReceipt.skips, []);
assert.deepEqual(sourceReceipt.changedInputs, []);
assert.equal(sourceReceipt.artifactHashes[policy.fixturePackage], hashFile(policy.fixturePackage));
const sourceRoot = dirname(policy.fixturePackage);
// Only the immutable fixture subtree is reused; its old complete receipt is not readmitted.
const fixtureInputs = Object.entries({ ...sourceReceipt.hashes, ...sourceReceipt.artifactHashes })
  .filter(([path]) => resolve(path).startsWith(resolve(sourceRoot) + '\\'));
for (const [path, hash] of fixtureInputs) assert.equal(hashFile(path), hash, path);
const native = policy.nativeBinaries as string[];
const base = resolve('artifacts/engine-functional/r16-canvas-gpu-device-trace');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const appRoot = join(out, 'app'), root = join(out, 'project');
mkdirSync(join(appRoot, 'target/debug'), { recursive: true });
for (const binary of native) cpSync(binary, join(appRoot, 'target/debug', binary.split('/').at(-1)!));
for (const name of ['templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(appRoot, name), 'junction');
cpSync(sourceRoot, root, { recursive: true });
const original = readFileSync(policy.originalProbe, 'utf8');
let probe = original;
const edits: Array<{ before: string; after: string }> = [];
const replace = (before: string, after: string) => {
  assert.equal(probe.split(before).length, 2); probe = probe.replace(before, () => after);
  edits.push({ before, after });
};
replace("import { readFileSync, writeFileSync } from 'node:fs';", "import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';");
replace("let win, started = false, phase = 'startup';", "let win, started = false, phase = 'startup';\nlet finishDeviceTrace = async () => {};");
replace("    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });", `    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    const traceCommand = (method, params = {}) => win.webContents.debugger.sendCommand(method, params);
    const categories = ${JSON.stringify(policy.categories)};
    await traceCommand('Tracing.start', { categories: '-*,' + categories.join(','),
      transferMode: 'ReturnAsStream', streamFormat: 'json', bufferUsageReportingInterval: 500 });
    write('gpu-device-trace-config.json', { categories, scope: 'CAPABILITY_ONLY_NOT_MAIN_PASS_QUALIFICATION' });
    finishDeviceTrace = async () => {
      const completed = new Promise((resolve, reject) => {
        const timer = setTimeout(() => { win.webContents.debugger.off('message', listener); reject(Error('GPU_DEVICE_TRACE_COMPLETION_TIMEOUT')); }, 10000);
        const listener = (_event, method, params) => {
          if (method === 'Tracing.tracingComplete') {
            clearTimeout(timer); win.webContents.debugger.off('message', listener); resolve(params);
          }
        };
        win.webContents.debugger.on('message', listener);
      });
      await traceCommand('Tracing.end'); const result = await completed;
      assert(result.stream && !result.dataLossOccurred, 'DEVICE_TRACE_MISSING_OR_TRUNCATED');
      const path = out + '/gpu-device-trace.json'; writeFileSync(path, ''); let bytes = 0;
      try {
        for (;;) {
          const part = await traceCommand('IO.read', { handle: result.stream, size: 1048576 });
          const data = Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8'); bytes += data.length;
          assert(bytes <= ${policy.maxTraceBytes}, 'GPU_DEVICE_TRACE_SIZE_LIMIT'); appendFileSync(path, data);
          if (part.eof) break;
        }
      } finally { await traceCommand('IO.close', { handle: result.stream }); }
      write('gpu-device-trace-result.json', { status: 'COLLECTED', bytes, dataLossOccurred: result.dataLossOccurred ?? false,
        qualification: 'NOT_RUN', originalInputAssertionsUnchanged: true });
    };`);
replace("    phase = 'cleanup';", "    phase = 'cleanup';\n    await finishDeviceTrace().catch(error => { report.errors.push(String(error)); report.status = 'FAIL'; });");
let restored = probe;
for (const edit of [...edits].reverse()) {
  assert.equal(restored.split(edit.after).length, 2); restored = restored.replace(edit.after, () => edit.before);
}
assert.equal(restored, original);
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const config = join(out, 'config.json');
writeFileSync(config, JSON.stringify({ out, root, appRoot, dpi: 1.5, repetition: 0,
  processObserver: resolve('scripts/engine/owned-process-tree.py') }, null, 2));
const specialization = join(out, 'specialization.json');
writeFileSync(specialization, JSON.stringify({ identity: policy.identity, originalProbe: policy.originalProbe,
  originalSha256: hashFile(policy.originalProbe), probe: entry, probeSha256: hashFile(entry), edits,
  exactReverse: true, allOriginalAssertionsUnchanged: true, currentOrdinaryBuild: true,
  nativeFixtureOnly: true, wholeHistoricalReceiptReadmitted: false }, null, 2));
const files = [entry, config, specialization];
const save = (name: string, value: unknown) => {
  const path = join(out, name + '.json'); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); files.push(path); return path;
};
async function run(executable: string, args: string[], env: NodeJS.ProcessEnv, timeout: number, label: string) {
  const child = spawn(executable, args, { env, cwd: resolve('.'), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', bytes => { stdout += bytes; }); child.stderr.on('data', bytes => { stderr += bytes; });
  const timer = setTimeout(() => child.kill(), timeout);
  const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
  const path = save(label, { executable, args, pid: child.pid, exit, stdout, stderr });
  return { exit, path, stdout, stderr };
}
const inputs = [...new Set([process.argv[1]!, policyPath, ...Object.keys(policy.inputs), electron,
  ...all('studio'), ...all('schemas'), ...all('templates'), ...fixtureInputs.map(([path]) => path)])];
await runEngineGate('R16', 'r16-game-ui-audio/1', 'canvas-gpu-device-trace',
  'CURRENT_ORDINARY_WHOLE_STUDIO_ORIGINAL20_INPUTS_WITH_DEVICE_TRACE_CAPABILITY_ONLY', [
    { id: 'exact-original-probe-reversal-and-fixture-current-input-bindings', run() {
      assert.equal(restored, original); return { specialization, originalAssertionsChanged: false,
        sourceFixtureBindings: fixtureInputs.length, historicalCompleteSourceAdmission: false };
    } },
    { id: 'current-isolated-default-Studio-build-no-renderer-overlay', async run() {
      const env = { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: join(appRoot, 'dist/electron') };
      const build = await run(process.execPath, [resolve('scripts/build-electron.mjs')], env, 300000, 'build-process');
      assert.equal(build.exit, 0, build.stderr); files.push(...all(join(appRoot, 'dist/electron')), ...all(join(appRoot, 'target')));
      console.log(JSON.stringify({ stage: 'CURRENT_DEFAULT_STUDIO_BUILT', output: out }));
      return { ...build, output: appRoot, currentDefaultBuild: true, productModified: false };
    } },
    { id: 'original20-actual-composed-inputs-and32-voice-retirement', async run() {
      const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
      for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
      const child = await run(electron, [entry, config], env, 90000, 'probe-process');
      files.push(...all(out).filter(p => !p.startsWith(appRoot + '\\') && !p.startsWith(root + '\\') && !p.includes('\\user-data\\')));
      assert.equal(child.exit, 0, child.stdout + child.stderr);
      const value = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8'));
      assert.equal(value.status, 'PASS'); assert.equal(value.actions.length, 20);
      assert.deepEqual(value.errors, []); assert(value.p95UpperBoundMs <= 100);
      assert.deepEqual(value.retiredAudio, { starts: 32, stops: 32, decodes: 4, contexts: [], liveCursors: 0 });
      return { receipt: join(out, 'result.json'), actions: 20, originalPixelDeadlineMs: 100,
        p95Ms: value.p95UpperBoundMs, voicePairs: 32, dpr: value.dpi,
        originalAssertionsPreserved: true, gpuOrNumericQualification: 'NOT_RUN' };
    } },
    { id: 'actual-GPU-device-timestamp-events-and-unmatched-scopes-inventory', run() {
      const path = join(out, 'gpu-device-trace.json'); assert(existsSync(path));
      const receipt = JSON.parse(readFileSync(join(out, 'gpu-device-trace-result.json'), 'utf8'));
      assert.equal(receipt.status, 'COLLECTED'); assert.equal(receipt.dataLossOccurred, false);
      const trace = JSON.parse(readFileSync(path, 'utf8')); assert(Array.isArray(trace.traceEvents));
      const device = trace.traceEvents.filter((event: { cat?: string }) => event.cat?.split(',').includes('disabled-by-default-gpu.device'));
      const service = trace.traceEvents.filter((event: { cat?: string }) => event.cat?.split(',').includes('disabled-by-default-gpu.service'));
      const inventory = (events: Array<{ name: string; ph: string; args?: Record<string, unknown> }>) => {
        const rows = new Map<string, { name: string; phase: string; args: Record<string, unknown> | undefined; count: number }>();
        for (const event of events) {
          const key = JSON.stringify([event.name, event.ph, event.args]);
          const previous = rows.get(key); if (previous) previous.count++;
          else rows.set(key, { name: event.name, phase: event.ph, args: event.args, count: 1 });
        }
        return [...rows.values()];
      };
      const value = { status: device.length ? 'DEVICE_EVENTS_OBSERVED_UNQUALIFIED' : 'NO_DEVICE_TIMESTAMP_EVENTS_OBSERVED',
        totalEvents: trace.traceEvents.length, deviceEvents: device.length, serviceEvents: service.length,
        deviceInventory: inventory(device), serviceInventory: inventory(service),
        gpuMainPassP95Ms: null, completeGpuFramesQualified: 0, qualification: 'NOT_RUN',
        interpretation: 'Explicit source category and real original workload. Presence is not a complete-pass/frame association; absence is not GPU zero work or a performance PASS.' };
      save('timestamp-inventory', value); return value;
    } },
  ], inputs, () => [...new Set(files)]);
