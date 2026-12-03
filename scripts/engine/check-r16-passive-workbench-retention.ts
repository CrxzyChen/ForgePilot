import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

// Separate attribution only: instrumentation may affect memory and scheduling.
// Keep actual product/frame/lifetime behavior but never reuse diagnostic RSS.
const sourcePath = process.argv[2];

const diagnosticCycles = 30;
assert(sourcePath, 'Pass current completed mixed lifecycle receipt');
const receipt = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(receipt.cases[0].status, 'PASS');
assert.deepEqual(receipt.changedInputs, []);
for (const [p, h] of Object.entries({
  ...receipt.hashes,
  ...receipt.artifactHashes,
}))
  assert.equal(hashFile(p), h, p);
const prior = dirname(receipt.cases[0].details.receipt);
mkdirSync('artifacts/engine-functional/r16-passive-workbench-retention', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-passive-workbench-retention/run-'),
);
const root = join(out, 'project'),
  appRoot = join(out, 'app');
cpSync(join(prior, 'project'), root, { recursive: true });
mkdirSync(join(appRoot, 'dist'), { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(
  join(prior, 'app/dist/electron'),
  join(appRoot, 'dist/electron'),
  'junction',
);
let probe = readFileSync(join(prior, 'probe.mjs'), 'utf8');
const cycleMatch = probe.match(/for\(let cycle=0;cycle<(6|30);cycle\+\+\)\{/g);
assert.equal(cycleMatch?.length, 1, 'Expected one original six/thirty-cycle loop');
const inputCycles = cycleMatch![0]!.includes('<30;') ? 30 : 6;
assert.equal(inputCycles,30);
const originalProbe = probe;
const edits: Array<{before:string;after:string}> = [];
function change(from: string, to: string) {
  assert.equal(probe.split(from).length,2,'Frozen probe anchor changed: '+from);
  edits.push({before:from,after:to});
  probe = probe.replace(from, () => to);
}
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'project')), JSON.stringify(root));
change(JSON.stringify(join(prior, 'app')), JSON.stringify(appRoot));
const instrumentation = join(out, 'audio-retention.js');
await build({ entryPoints: ['scripts/engine/r16-passive-audio-retention-probe.ts'], outfile: instrumentation,
  bundle: true, format: 'iife', platform: 'browser', logLevel: 'silent' });
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {getHeapStatistics,getHeapSpaceStatistics} from 'node:v8';");
change('const processObservations=[];', 'await js(' + JSON.stringify(readFileSync(instrumentation, 'utf8')) + ');\nconst processObservations=[];');
change('const sample={beforeCloseMain,', `const passiveRetention={
 rendererHeap:await win.webContents.debugger.sendCommand('Runtime.getHeapUsage'),
 dom:await win.webContents.debugger.sendCommand('Memory.getDOMCounters'),
 mainHeap:getHeapStatistics(),mainSpaces:getHeapSpaceStatistics(),
 audioWeak:await js('window.r16WeakAudio()')};
const sample={passiveRetention,beforeCloseMain,`);
change("phase:'ui2-workbench-lifecycle'", "phase:'passive-workbench-retention-diagnostic'");
change("qualification:'NOT_RUN',scope:'", "qualification:'NOT_RUN',scope:'PASSIVE DIAGNOSTIC ONLY: weak audio references and V8 heap statistics, no heap profile/snapshot/GC commands. Original product/build and all workload assertions preserved. RSS is not qualification. ");
const entry = join(out, 'probe.mjs');
writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
writeFileSync(join(out, 'syntax-check.json'), JSON.stringify({ status: syntax.status, stdout: syntax.stdout, stderr: syntax.stderr }));
assert.equal(syntax.status, 0, syntax.stderr);
const specialization=join(out,'specialization.json');writeFileSync(specialization,JSON.stringify({source:sourcePath,original:join(prior,'probe.mjs'),originalSha256:hashFile(join(prior,'probe.mjs')),candidate:entry,candidateSha256:hashFile(entry),edits,productChange:false},null,2));
assert.equal(originalProbe,readFileSync(join(prior,'probe.mjs'),'utf8'));
const electron = createRequire(import.meta.url)('electron') as string,
  files = [entry, instrumentation];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'passive-workbench-retention',
  'REAL_IPC_PASSIVE_RETENTION_NOT_PERFORMANCE',
  [
    {
      id: `actual-same-build-${diagnosticCycles}-cycles-passive-heap-and-weak-audio-observations`,
      async run() {
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const child = spawn(electron, [entry], {
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '',
          stderr = '';
        child.stdout.on('data', (b) => {
          stdout = (stdout + b).slice(-200000);
          process.stdout.write(b);
        });
        child.stderr.on('data', (b) => (stderr = (stderr + b).slice(-200000)));
        const timer = setTimeout(() => child.kill(), 900000);
        const exit = await new Promise<number | null>((yes, no) => {
          child.on('close', yes);
          child.on('error', no);
        }).finally(() => clearTimeout(timer));
        writeFileSync(
          join(out, 'process.json'),
          JSON.stringify({ exit, stdout, stderr }, null, 2),
        );
        reconstructLifecycleRecords(out);
        files.push(
          ...readdirSync(out)
            .filter((n) => /[.](json|png)$/.test(n))
            .map((n) => join(out, n)),
        );
        const result = JSON.parse(
          readFileSync(join(out, 'workbench-result.json'), 'utf8'),
        );
        assert.equal(exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cycles, diagnosticCycles);
        const rows = JSON.parse(readFileSync(join(out, 'cycles.json'), 'utf8'));
        assert.equal(rows.length, 30);
        for (const [i, row] of rows.entries()) {
          assert.equal(row.completedFrames, 120);
          assert.equal(row.audioClosed.starts, (i + 1) * 32);
          assert.equal(row.audioClosed.stops, row.audioClosed.starts);
          assert.equal(row.audioReady.resourceRequests, (i + 1) * 4);
          assert.equal(row.audioReady.wavHashes, (i + 1) * 8);
          assert.equal(row.audioReady.decodes, 4);
          const p = row.passiveRetention;
          assert.equal(p.audioWeak.created.context, i + 1);
          assert.equal(p.audioWeak.created.source, (i + 1) * 32);
          assert.equal(p.audioWeak.created.gain, (i + 1) * 32);
          assert.equal(p.audioWeak.created.pcm, 4);
          assert.equal(p.audioWeak.created.offline, 4);
          assert.equal(p.audioWeak.contextStates['context:running'] ?? 0, 0);
          assert(Number.isFinite(p.rendererHeap.usedSize) && Number.isFinite(p.mainHeap.used_heap_size));
        }
        return { receipt: join(out, 'workbench-result.json'), output: out, specialization, cycles: 30,
          scope: 'Passive actual product attribution only; no RSS acceptance.' };
      },
    },
  ],
  [
    process.argv[1]!,
    sourcePath,
    'docs/testing/R16-PASSIVE-WORKBENCH-RETENTION.json',
    'scripts/engine/r16-passive-audio-retention-probe.ts',
    'scripts/engine/lifecycle-record-writes.ts',
    ...Object.keys(receipt.hashes),
    ...Object.keys(receipt.artifactHashes),
    electron,
  ],
  () => files,
);
