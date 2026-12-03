import assert from 'node:assert/strict';
import fs, { mkdtempSync, readFileSync, writeFileSync, fstatSync } from 'node:fs';
import fsp from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/ui-backend-read-'));
const baselinePath = resolve('artifacts/engine-product/N08/ui-backend-read-before/native-ui-backend-v2.ts');
assert.equal(hashFile(baselinePath), 'a9e2dd64e2cc6a1383b9ae786012886edb617d2ba566d8af2e879ee81ce53cbf');
const currentPath = resolve('studio/compiler/native-ui-backend-v2.ts');
const original = readFileSync(baselinePath, 'utf8'), from = '"../contracts/project.ts"';
assert.equal(original.split(from).length, 2);
const baselineModule = join(out, 'baseline.ts');
writeFileSync(baselineModule, original.replace(from, JSON.stringify(pathToFileURL(resolve('studio/contracts/project.ts')).href)));
const before = await import(pathToFileURL(baselineModule).href), after = await import(pathToFileURL(currentPath).href);
const artifactPaths = [baselineModule], comparisons = [];
const paths = { imageInspectorExecutable: join(out, 'decoder.bin'), uiFontPath: join(out, 'font.bin') };
const reset = (size = 131073) => {
  if (fs.existsSync(paths.imageInspectorExecutable) && fs.lstatSync(paths.imageInspectorExecutable).isDirectory()) fs.rmdirSync(paths.imageInspectorExecutable);
  writeFileSync(paths.imageInspectorExecutable, Buffer.alloc(size, 0x57));
  writeFileSync(paths.uiFontPath, Buffer.alloc(65537, 0x93));
};
const nativeOpen = fsp.open, nativeRead = fs.read;
async function exercise(module, { cancelAt, mutateAt, mutate, readFault, shortReads = false } = {}) {
  let checks = 0, reads = 0, inflight = 0, peak = 0, closes = 0;
  const handles = [], requests = [], sentinel = Error('cancelled exact identity');
  const fault = Object.assign(Error('injected read failure'), { code: 'EIO' });
  function request(length) { reads++; requests.push(length); inflight++; peak = Math.max(peak, inflight); }
  fsp.open = async (...args) => {
    const handle = await nativeOpen(...args), fd = handle.fd;
    handles.push(fd);
    const originalRead = handle.read.bind(handle), originalClose = handle.close.bind(handle);
    handle.read = async (buffer, offset, length, position) => {
      request(length);
      try {
        if (reads === readFault) throw fault;
        return await originalRead(buffer, offset, shortReads ? Math.min(length, 7001) : length, position);
      } finally { inflight--; }
    };
    handle.close = async () => { try { return await originalClose(); } finally { closes++; } };
    return handle;
  };
  fs.read = (fd, buffer, offset, length, position, callback) => {
    request(length);
    if (reads === readFault) { queueMicrotask(() => { inflight--; callback(fault, 0, buffer); }); return; }
    return nativeRead(fd, buffer, offset, shortReads ? Math.min(length, 7001) : length, position, (error, bytes, data) => {
      inflight--; callback(error, bytes, data);
    });
  };
  syncBuiltinESMExports();
  let result;
  try {
    const value = await module.nativeUiBackendIdentityAsyncV2(paths, () => {
      checks++;
      if (checks === mutateAt) mutate();
      if (checks === cancelAt) throw sentinel;
    });
    result = { value };
  } catch (error) {
    result = { code: error.code ?? null, message: error.message, exactCancellation: error === sentinel };
  } finally {
    fsp.open = nativeOpen; fs.read = nativeRead; syncBuiltinESMExports();
  }
  assert.equal(inflight, 0); assert(peak <= 1); assert.equal(closes, handles.length);
  for (const fd of handles) assert.throws(() => fstatSync(fd), error => error.code === 'EBADF');
  return { result, checks, reads, requests, peak, closes };
}
async function compare(id, setup = reset, options = {}) {
  setup(); const a = await exercise(before, options);
  setup(); const b = await exercise(after, options);
  assert.deepEqual(b, a, id); comparisons.push({ id, ...b }); return b;
}
const probe = join(out, 'allocation.mjs');
writeFileSync(probe, `import assert from 'node:assert/strict';import {Session} from 'node:inspector';import {readFileSync,writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [source,config,output]=process.argv.slice(2),backend=await import(pathToFileURL(source).href),paths=JSON.parse(readFileSync(config,'utf8'));
const expected=backend.nativeUiBackendIdentityV2(paths),s=new Session();s.connect();const call=(m,p={})=>new Promise((y,n)=>s.post(m,p,(e,v)=>e?n(e):y(v)));
const sampling={samplingInterval:4096,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
await call('HeapProfiler.startSampling',sampling);let checks=0;
for(let i=0;i<24;i++)assert.equal(await backend.nativeUiBackendIdentityAsyncV2(paths,()=>checks++),expected);
const reply=await call('HeapProfiler.stopSampling');s.disconnect();let all=0,owned=0;const url=pathToFileURL(source).href;
function walk(n,p){const owner=p||n.callFrame.url===url;all+=n.selfSize;if(owner)owned+=n.selfSize;for(const c of n.children)walk(c,owner);}walk(reply.profile.head,false);
writeFileSync(output,JSON.stringify({source,versions:process.versions,iterations:24,checks,identity:expected,sampling,estimatedAllBytes:all,estimatedBackendBytes:owned,reply,forcedGc:false,qualification:'NOT_RUN'}));`);
const inputs = [process.argv[1], process.execPath, baselinePath, baselineModule, currentPath, probe,
  'studio/contracts/project.ts', 'docs/development/contracts/N08-UI-BACKEND-READ-ALLOCATION.md'];
await runEngineGate('N08', 'engine-product-development/1', 'ui-backend-read-allocation', 'SCOPED_ADMISSION_REGRESSION', [
  { id: 'identical-full-content-boundaries-short-reads-and-single-read-lane', async run() {
    for (const size of [0, 1, 65535, 65536, 65537, 131072, 131073]) {
      const row = await compare('size-' + size, () => reset(size));
      assert.equal(row.result.value, after.nativeUiBackendIdentityV2(paths));
      assert(row.requests.every(n => n > 0 && n <= 65536));
    }
    const short = await compare('short-reads', reset, { shortReads: true });
    assert.equal(short.result.value, after.nativeUiBackendIdentityV2(paths));
    return { sizes: 7, shortReadBytes: 7001, peakInFlight: 1 };
  } },
  { id: 'every-reachable-cancellation-checkpoint-closes-owned-descriptors', async run() {
    reset(); const baseline = await exercise(before);
    for (let cancelAt = 1; cancelAt <= baseline.checks; cancelAt++) {
      const row = await compare('cancel-' + cancelAt, reset, { cancelAt });
      assert.equal(row.result.exactCancellation, true); assert.equal(row.checks, cancelAt);
    }
    return { checkpoints: baseline.checks, exactErrorIdentity: true, descriptorsClosed: true };
  } },
  { id: 'changes-read-failures-and-invalid-backends-preserve-errors-and-retirement', async run() {
    for (const [name, mutate] of [
      ['growth', () => fs.appendFileSync(paths.imageInspectorExecutable, 'x')],
      ['truncation', () => fs.truncateSync(paths.imageInspectorExecutable, 65536)],
      ['same-length', () => { const fd = fs.openSync(paths.imageInspectorExecutable, 'r+'); try { fs.writeSync(fd, Buffer.from('changed'), 0, 7, 65536); } finally { fs.closeSync(fd); } }],
    ]) {
      const row = await compare(name, reset, { mutateAt: 5, mutate });
      if (name === 'same-length') assert.equal(row.result.value, after.nativeUiBackendIdentityV2(paths));
      else assert.equal(row.result.code, 'NATIVE_UI_BACKEND_CHANGED');
    }
    for (const readFault of [1, 2, 4]) {
      const row = await compare('read-fault-' + readFault, reset, { readFault });
      assert.equal(row.result.code, 'NATIVE_UI_BACKEND_UNAVAILABLE');
    }
    const missing = await compare('missing', () => { reset(); fs.unlinkSync(paths.imageInspectorExecutable); });
    assert.equal(missing.result.code, 'NATIVE_UI_BACKEND_UNAVAILABLE');
    const directory = await compare('directory', () => { reset(); fs.unlinkSync(paths.imageInspectorExecutable); fs.mkdirSync(paths.imageInspectorExecutable); });
    assert.equal(directory.result.code, 'NATIVE_UI_BACKEND_UNAVAILABLE');
    fs.rmdirSync(paths.imageInspectorExecutable);
    return { mutations: 3, readFailures: 3, invalidBackends: 2, descriptorsClosed: true };
  } },
  { id: 'fixed-content-read-work-reduces-sampled-transient-allocations', run() {
    reset(8 * 1024 * 1024); writeFileSync(paths.uiFontPath, Buffer.alloc(8 * 1024 * 1024, 0x93));
    const config = join(out, 'paths.json'); writeFileSync(config, JSON.stringify(paths)); artifactPaths.push(config);
    const rows = {};
    for (const [name, source] of [['baseline', baselineModule], ['candidate', currentPath]]) {
      const output = join(out, name + '-allocation.json');
      const child = spawnSync(process.execPath, [probe, source, config, output], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
      const log = join(out, name + '-process.json'); writeFileSync(log, JSON.stringify({ exit: child.status, stdout: child.stdout, stderr: child.stderr, error: child.error?.message }));
      artifactPaths.push(output, log); assert.equal(child.status, 0, child.stderr); rows[name] = JSON.parse(readFileSync(output, 'utf8'));
    }
    assert.equal(rows.candidate.identity, rows.baseline.identity); assert.equal(rows.candidate.checks, rows.baseline.checks);
    assert(rows.candidate.estimatedBackendBytes < rows.baseline.estimatedBackendBytes);
    return { iterations: 24, bytesPerIdentity: 16 * 1024 * 1024, checks: rows.candidate.checks,
      baselineEstimatedBytes: rows.baseline.estimatedBackendBytes, candidateEstimatedBytes: rows.candidate.estimatedBackendBytes,
      ratio: rows.candidate.estimatedBackendBytes / rows.baseline.estimatedBackendBytes, qualification: 'NOT_RUN' };
  } },
], inputs, () => {
  const path = join(out, 'comparisons.json'); writeFileSync(path, JSON.stringify(comparisons, null, 2));
  return [...artifactPaths, path];
});
console.log(JSON.stringify({ out }));
