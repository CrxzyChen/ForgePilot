import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { perRecordObserverSource, reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const contract = 'docs/testing/R16-PCM-ENCODED-RETIREMENT-CONTROL.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));

const base = resolve('artifacts/engine-functional/r16-pcm-encoded-retirement-control');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const electron = createRequire(import.meta.url)('electron') as string;
const inputs = new Set<string>([contract, electron,
  'scripts/engine/check-r16-pcm-encoded-retirement-control.ts', 'scripts/engine/evidence.ts',
  'scripts/engine/owned-process-observer-source.ts', 'scripts/engine/owned-process-tree.py',
  'scripts/engine/lifecycle-record-writes.ts', 'package-lock.json']);
const files: string[] = [];
for (const mode of ['baseline', 'candidate']) {
  const renderer = join(out, mode + '.js');
  const bundled = await build({ entryPoints: ['scripts/engine/r16-pcm-copy-control-probe.ts'],
    bundle: true, format: 'esm', platform: 'browser', outfile: renderer, metafile: true, logLevel: 'silent',
    plugins: [{ name: 'private-encoded-retirement-control', setup(plugin) {
      plugin.onLoad({ filter: /(?:native-audio-pcm-cache|r16-pcm-copy-control-probe)\.ts$/ }, args => {
        let contents = readFileSync(args.path, 'utf8'); const original = contents;
        if (args.path.endsWith('r16-pcm-copy-control-probe.ts')) {
          const needle = "Uint8Array.from(atob(waves[resource.projectPath]!), c => c.charCodeAt(0))";
          assert.equal(contents.split(needle).length, 2);
          contents = contents.replace(needle, 'Uint8Array.fromBase64(waves[resource.projectPath]!)');
          contents += `
const transfer = ArrayBuffer.prototype.transfer;
let retiredEncodedBytes = 0, retiredEncodedBuffers = 0;
ArrayBuffer.prototype.transfer = function (...args) {
 const size = this.byteLength, result = Reflect.apply(transfer, this, args);
 if (args[0] === 0) { retiredEncodedBytes += size; retiredEncodedBuffers++; }
 return result;
};
const w = window as unknown as { decoderCycle: () => Promise<object>; decoderSemantics: () => Promise<object> };
const originalCycle = w.decoderCycle, originalSemantics = w.decoderSemantics;
w.decoderCycle = async () => ({ ...await originalCycle(), retiredEncodedBytes, retiredEncodedBuffers });
w.decoderSemantics = async () => ({ ...await originalSemantics(), retiredEncodedBytes, retiredEncodedBuffers });
`;
        } else if (mode === 'candidate') {
          const needle = 'if (hit) {'; assert.equal(contents.split(needle).length, 2);
          contents = contents.replace(needle, 'if (hit) { bytes.transfer(0);');
        }
        const snapshot = join(out, mode + '-' + args.path.split(/[\\/]/).at(-1));
        writeFileSync(snapshot, contents); files.push(snapshot); inputs.add(args.path);
        writeFileSync(snapshot + '.json', JSON.stringify({ source: args.path, sha256: hashFile(args.path), modified: contents !== original }));
        files.push(snapshot + '.json'); return { contents, loader: 'ts' };
      });
    } }],
  });
  for (const p of Object.keys(bundled.metafile!.inputs)) inputs.add(p);
  files.push(renderer);
}
type Pcm = { rate: number; frames: number; channels: number; hashes: string[] };
type Arm = { mode: string; pid: number; rootBirth: string; semantics: { contexts: number; [key: string]: unknown }; cycles: Array<{
  cycle: number; frame: { contexts: number; copiedBytes: number; retiredEncodedBytes: number; retiredEncodedBuffers: number; loads: number; starts: number; stops: number; cacheRequests: number; cacheEntries: number; cacheBytes: number; pcm: Pcm[] }; renderer: { rssBytes: number; birth: string; pid: number }; tree: { rssBytes: number };
}>; raw: string };
const arms: Arm[] = [];
let aborted = false;
await runEngineGate('R16', 'r16-game-ui-audio/1', 'pcm-encoded-retirement-control', 'PRIVATE_ENCODED_RETIREMENT_CONTROL_NOT_ACCEPTANCE', [
  ...(spec.arms as string[]).map((mode, index) => ({ id: `independent-parent-${index}-${mode}`, async run() {
    assert(!aborted, 'Prior arm incomplete; no overlapping or replacement arm');
    const arm = join(out, 'arm-' + index + '-' + mode); mkdirSync(arm);
    const html = join(arm, 'index.html'), main = join(arm, 'main.mjs');
    writeFileSync(html, `<html><body><script type="module" src="../${mode}.js"></script></body></html>`);
    writeFileSync(main, `import assert from 'node:assert/strict';import {execFile} from 'node:child_process';import {writeFileSync} from 'node:fs';import {app,BrowserWindow} from 'electron';
const out=${JSON.stringify(arm)},write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value));
app.setPath('userData',out+'/user-data');
${perRecordObserverSource(ownedProcessObserverSource(resolve('scripts/engine/owned-process-tree.py')))}
app.whenReady().then(async()=>{let win,failed,rendererPid,rendererBirth,semantics;const cycles=[];
try{win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});await win.loadFile(${JSON.stringify(html)});
assert.equal(await win.webContents.executeJavaScript('typeof window.decoderCycle==="function"'),true);rendererPid=win.webContents.getOSProcessId();write('initial-tree',await tree('initial'));
for(let cycle=0;cycle<30;cycle++){const frame=await win.webContents.executeJavaScript('window.decoderCycle()');
assert.equal(frame.pcm.length,4);assert(frame.pcm.every(p=>p.rate===48000&&p.frames===48000&&p.channels===2));assert.equal(frame.contexts,4);assert.equal(frame.copiedBytes,(cycle+1)*1536000);assert.equal(frame.loads,(cycle+1)*4);assert.equal(frame.cacheRequests,(cycle+1)*4);assert.equal(frame.starts,(cycle+1)*32);assert.equal(frame.stops,frame.starts);assert.equal(frame.cacheEntries,4);assert.equal(frame.cacheBytes,1536000);assert.equal(frame.retiredEncodedBuffers,${mode === 'candidate' ? 'cycle*4' : '0'});assert.equal(frame.retiredEncodedBytes,${mode === 'candidate' ? 'cycle*' + spec.encodedBytesPerCycle : '0'});
const owned=await tree('closed-'+cycle);assert.equal(win.webContents.getOSProcessId(),rendererPid);const renderer=owned.processes.find(p=>p.pid===rendererPid);assert(renderer);rendererBirth??=renderer.birthFileTime100ns;assert.equal(renderer.birthFileTime100ns,rendererBirth);assert.equal(owned.rssBytes,owned.processes.reduce((n,p)=>n+p.rssBytes,0));
const row={cycle,frame,renderer:{pid:rendererPid,birth:rendererBirth,rssBytes:renderer.rssBytes,privateBytes:renderer.privateBytes},tree:owned};cycles.push(row);write('cycle-'+cycle,row);}
semantics=await win.webContents.executeJavaScript('window.decoderSemantics()');
}catch(error){failed=String(error.stack??error);}finally{write('result',{status:failed?'FAIL':'PASS',failed,mode:${JSON.stringify(mode)},pid:process.pid,rootBirth,rendererPid,rendererBirth,cycles,semantics,versions:process.versions,qualification:'NOT_RUN',scope:'Real32voice WebAudio per cycle; all devices closed. Private candidate only; no forced GC or exclusions.'});win?.destroy();app.exit(failed?1:0);}});`);
    files.push(html, main);
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const started = Date.now(); let stdout = '', stderr = '';
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', data => { stdout += data; });
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-65536); });
    const timer = setTimeout(() => { aborted = true; child.kill(); }, 120000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    if (exit !== 0) aborted = true;
    writeFileSync(join(arm, 'process.json'), JSON.stringify({ exit, stdout, stderr, elapsedMs: Date.now() - started }));
    const records = reconstructLifecycleRecords(arm);
    for (const name of readdirSync(arm)) if (name.endsWith('.json')) files.push(join(arm, name));
    assert.equal(exit, 0, stderr); assert.equal(records.cycles, 30); assert.equal(records.observations, 31);
    const result = JSON.parse(readFileSync(join(arm, 'result.json'), 'utf8')) as Arm & { status: string };
    assert.equal(result.status, 'PASS');
    result.raw = arm; arms.push(result);
    console.log(JSON.stringify({ arm: index, mode, cycles: 30, contexts: result.cycles.at(-1)!.frame.contexts }));
    return { receipt: join(arm, 'result.json'), pid: result.pid, rootBirth: result.rootBirth, records };
  } })),
  { id: 'exact-native-pcm-and-predeclared-residency-decision', run() {
    assert.equal(arms.length, 6); assert.equal(new Set(arms.map(a => a.pid + ':' + a.rootBirth)).size, 6);
    const expected = arms[0]!.cycles[0]!.frame.pcm;
    for (const arm of arms) {
      for (const [i, row] of arm.cycles.entries()) {
        assert.equal(row.cycle, i); assert.deepEqual(row.frame.pcm, expected);
        assert.equal(row.frame.contexts, 4);
        assert.equal(row.frame.retiredEncodedBuffers, arm.mode === 'candidate' ? i * 4 : 0);
        assert.equal(row.frame.retiredEncodedBytes, arm.mode === 'candidate' ? i * spec.encodedBytesPerCycle : 0);
        assert.equal(row.frame.copiedBytes, (i + 1) * 1536000);
        assert.equal(row.frame.loads, (i + 1) * 4);
        assert.equal(row.frame.cacheRequests, (i + 1) * 4);
        assert.equal(row.frame.starts, (i + 1) * 32);
        assert.equal(row.frame.stops, row.frame.starts);
        assert.equal(row.frame.cacheEntries, 4);
        assert.equal(row.frame.cacheBytes, 4 * 48000 * 2 * 4);
      }
      const { retiredEncodedBytes: _bytes, retiredEncodedBuffers: _buffers, ...semantics } = arm.semantics;
      const { retiredEncodedBytes: _baseBytes, retiredEncodedBuffers: _baseBuffers, ...baselineSemantics } = arms[0]!.semantics;
      assert.deepEqual(semantics, baselineSemantics);
      assert.equal(semantics.cycles, 30);
      assert.equal(semantics.contexts, 4);
      assert.equal(semantics.loads, 120);
      assert.equal(semantics.starts, 960);
      assert.equal(semantics.stops, 960);
    }
    const rows = arms.map(a => {
      const warm = a.cycles[0]!.renderer.rssBytes, treeWarm = a.cycles[0]!.tree.rssBytes;
      const growth = a.cycles.map(c => (c.renderer.rssBytes - warm) / 1048576);
      return { mode: a.mode, pid: a.pid, peakRendererMiB: Math.max(...growth), finalRendererMiB: growth.at(-1),
        peakTreeMiB: Math.max(...a.cycles.map(c => (c.tree.rssBytes - treeWarm) / 1048576)), raw: a.raw };
    });
    const median = (mode: string) => rows.filter(r => r.mode === mode).map(r => r.peakRendererMiB).sort((a, b) => a - b)[1]!;
    const baselineMedian = median('baseline'), candidateMedian = median('candidate');
    const pairsLower = [0, 2, 4].every(i => {
      const pair = rows.slice(i, i + 2); return pair.find(r => r.mode === 'candidate')!.peakRendererMiB < pair.find(r => r.mode === 'baseline')!.peakRendererMiB;
    });
    const signal = pairsLower && baselineMedian - candidateMedian >= spec.signal.minimumMedianPeakRendererReductionMiB && candidateMedian <= baselineMedian * spec.signal.maximumCandidateToBaselinePeakRatio;
    const analysis = { rows, baselineMedian, candidateMedian, pairsLower, diagnosticSignal: signal, productAdopted: false, qualification: 'NOT_RUN', decision: signal ? 'RSS_SIGNAL_PASSED_REQUIRES_PRODUCT_SEMANTIC_VERIFICATION' : 'NO_RSS_SIGNAL_DO_NOT_RUN_FULL_WORKBENCH_CANDIDATE' };
    const path = join(out, 'analysis.json'); writeFileSync(path, JSON.stringify(analysis, null, 2)); files.push(path); return analysis;
  } },
], [...inputs], () => files);
