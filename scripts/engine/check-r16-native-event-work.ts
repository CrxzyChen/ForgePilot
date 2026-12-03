import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { installNativeEventWorkProbe } from './r16-native-event-work-probe.ts';

const sourcePath = 'artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-2SQOPR/result.json';
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.status, 'FAIL'); assert.equal(source.cases[0].status, 'PASS');
assert.deepEqual(source.changedInputs, []); assert.deepEqual(source.skips, []);
for (const [path, hash] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(path), hash, path);
const previous = dirname(source.cases[0].details.receipt);
const appRoot = join(previous, 'app');
const base = resolve('artifacts/engine-functional/r16-native-event-work');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
cpSync(join(previous, 'project'), root, { recursive: true });
const originalPath = join(previous, 'probe.mjs');
let probe = readFileSync(originalPath, 'utf8');
const edits: Array<{ before: string; after: string }> = [];
function replace(before: string, after: string) {
  assert.equal(probe.split(before).length, 2, before);
  probe = probe.replace(before, () => after); edits.push({ before, after });
}
replace(`const out=${JSON.stringify(previous)},root=${JSON.stringify(join(previous, 'project'))},appRoot=${JSON.stringify(appRoot)};`,
  `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
replace('for(let cycle=0;cycle<30;cycle++){', `
const installed=await js(${JSON.stringify('(()=>{window.r16NativeEventWork=(' + installNativeEventWorkProbe.toString() + ')();const p=window.r16NativeEventWork;return{slots:p.slots,skipped:p.skipped,selfCheck:p.selfCheck}})()')});write('event-probe-installed',installed);
async function eventWork(label){const result=await js('window.r16NativeEventWork.flush()');write('event-work-'+label,result);assert.equal(result.overflow,false);}
for(let cycle=0;cycle<6;cycle++){`);
replace(' for(let frame=0;frame<120;frame++){', " await eventWork('startup-'+cycle);\n for(let frame=0;frame<120;frame++){");
replace('if(frame===60){expectedDpi=[1,1.5,2][(cycle+1)%3];await scale(expectedDpi);}',
  "if(frame===60){await eventWork('steady-first-'+cycle);expectedDpi=[1,1.5,2][(cycle+1)%3];await scale(expectedDpi);await eventWork('scale-'+cycle);}");
replace(" await click('.titlebar-run button[title=\"暂停\"]');", " await eventWork('steady-second-'+cycle);\n await click('.titlebar-run button[title=\"暂停\"]');");
replace("write('cycles',cycles);console.log", "write('cycles',cycles);await eventWork('closed-'+cycle);if(cycle===5)write('event-probe-restored',await js('(()=>{const result=window.r16NativeEventWork.restore();delete window.r16NativeEventWork;return result})()'));console.log");
replace('total:30,ticks:', 'total:6,ticks:');
replace('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement', 'six-original-lifetimes-with-main-world-native-event-work-observation');
replace("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.", "scope:'DIAGNOSTIC six lifetimes with native event-call/handler-setter counting; not live-listener counts or RSS qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.");
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const manifest = join(out, 'specialization.json');
writeFileSync(manifest, JSON.stringify({ source: sourcePath, original: originalPath, originalSha256: hashFile(originalPath),
  candidate: entry, candidateSha256: hashFile(entry), edits, appRoot, productChange: false }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
const allFiles = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
await runEngineGate('R16', 'r16-native-event-work/1', 'native-event-work', 'NATIVE_EVENT_CALL_ATTRIBUTION_NOT_RSS', [
  { id: 'current-build-six-original-lifetimes-and-native-event-observations', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; process.stdout.write(data); });
    child.stderr.on('data', data => { stderr += data; });
    const timer = setTimeout(() => child.kill(), 300000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ executable: electron, args: [entry], exit, stdout, stderr }, null, 2));
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, 6);
    assert.deepEqual(raw.errors, []); assert.equal(raw.cases.length, 1); assert.equal(raw.cases[0].status, 'PASS');
    for (let cycle = 0; cycle < 6; cycle++) for (const phase of ['startup', 'steady-first', 'scale', 'steady-second', 'closed']) {
      const sample = JSON.parse(readFileSync(join(out, `event-work-${phase}-${cycle}.json`), 'utf8'));
      assert.equal(sample.overflow, false); assert(Array.isArray(sample.rows));
      for (const row of sample.rows) assert(Number.isSafeInteger(row.calls) && row.calls > 0 && row.targets.length <= row.calls);
    }
    const restored = JSON.parse(readFileSync(join(out, 'event-probe-restored.json'), 'utf8'));
    assert.equal(restored.restored, true); assert.equal(restored.overflow, false); assert(restored.descriptors > 2);
    return { output: out, appRoot, cycles: 6, specialization: manifest, restored, qualification: 'NOT_RUN' };
  } },
], [...new Set([...Object.keys(source.hashes), ...Object.keys(source.artifactHashes), sourcePath, electron,
  ...allFiles(root).filter(p => !p.includes('.aigame\\local')),
  'scripts/engine/check-r16-native-event-work.ts', 'scripts/engine/r16-native-event-work-probe.ts', 'docs/testing/R16-NATIVE-EVENT-WORK.json'])],
() => allFiles(out).filter(p => !p.includes('\\project\\')));
