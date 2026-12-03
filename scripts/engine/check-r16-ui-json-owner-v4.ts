import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { hashFile, runEngineGate, type EngineCase } from './evidence.ts';

const contractPath = process.argv[2]!;
const spec = JSON.parse(readFileSync(contractPath, 'utf8'));
assert.equal(spec.status, 'FROZEN_BEFORE_EXECUTION');
assert.equal(hashFile(spec.source), spec.sourceSha256);
const prepared = dirname(contractPath);
for (const [path, hash] of Object.entries(JSON.parse(readFileSync(join(prepared, 'preparation-bindings.json'), 'utf8'))))
  assert.equal(hashFile(path), hash, path);
const original = readFileSync(spec.original, 'utf8');
assert.equal(original, readFileSync(spec.source, 'utf8'));
const candidate = readFileSync(spec.candidate, 'utf8').replaceAll('\r\n', '\n');
assert(candidate.endsWith(spec.append));
let reversed = candidate.slice(0, -spec.append.length);
for (const edit of [...spec.edits].reverse()) {
  assert.equal(reversed.split(edit.after).length, 2);
  reversed = reversed.replace(edit.after, () => edit.before);
}
assert.equal(reversed, original.replaceAll('\r\n', '\n'));
const out = mkdtempSync(join(prepared, 'measurement-'));
const files: string[] = [];
const inputs = [contractPath, join(prepared, 'preparation-bindings.json'), spec.source, spec.original, spec.candidate,
  process.argv[1]!, 'scripts/engine/evidence.ts', 'package-lock.json', process.execPath];
for (const [mode, contents] of [['baseline', original], ['candidate', candidate]]) {
  const path = join(out, mode + '.mjs');
  const built = await build({ stdin: { contents, resolveDir: dirname(spec.source), sourcefile: spec.source, loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', outfile: path, metafile: true, logLevel: 'silent' });
  files.push(path); inputs.push(...Object.keys(built.metafile.inputs).filter(p => p !== '<stdin>'));
}
const fixture = (tick: number) => ({
  version: 'native-ui-publication/2', token: 'session:allocation', documentSha256: 'a'.repeat(64),
  sequence: tick, baseSequence: tick - 1, reset: false,
  updates: [{ id: 'row-000', kind: 'label', bounds: { x: 0, y: 0, width: 608, height: 24 },
    clipped: { x: 0, y: 0, width: 608, height: 24 }, visible: true, enabled: true,
    text: '帧' + tick, text_style: { size: 16, align: 'left' }, image: null }],
  removed: [], order: null, focus: null, diagnostics: [], work: null,
});
const values = Array.from({ length: 600 }, (_, i) => fixture(i + 1));
const framesPath = join(out, 'frames.json');
writeFileSync(framesPath, JSON.stringify(values.map(v => JSON.stringify(v)))); files.push(framesPath);
const worker = join(out, 'worker.mjs');
writeFileSync(worker, `import assert from 'node:assert/strict';import {Session} from 'node:inspector';import {readFileSync,writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [source,mode,fixture,out]=process.argv.slice(2),module=await import(pathToFileURL(source).href),frames=JSON.parse(readFileSync(fixture,'utf8'));
const decode=mode==='candidate'?module.privateParseNativeUiPublicationV2:frame=>module.copyNativeUiPublicationV2(JSON.parse(frame));
for(const frame of frames)assert.deepEqual(decode(frame),JSON.parse(frame));
const inspector=new Session();inspector.connect();const call=(method,params={})=>new Promise((yes,no)=>inspector.post(method,params,(e,r)=>e?no(e):yes(r)));
const sampling={samplingInterval:4096,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};await call('HeapProfiler.startSampling',sampling);
let total=0,last;const started=performance.now();for(let repeat=0;repeat<30;repeat++)for(const frame of frames){last=decode(frame);total+=last.sequence;}const elapsedMs=performance.now()-started;
const raw=await call('HeapProfiler.stopSampling');inspector.disconnect();assert.equal(total,30*600*601/2);assert.deepEqual(last,JSON.parse(frames[599]));
writeFileSync(out+'/profile.json',JSON.stringify(raw));writeFileSync(out+'/result.json',JSON.stringify({status:'PASS',mode,publications:18000,total,elapsedMs,sampling,pid:process.pid,versions:process.versions}));`);
files.push(worker);
const cases: EngineCase[] = [{ id: 'exact-private-source-reversal-and-fresh-json-values-copies-failure-scope', async run() {
  const a = await import(pathToFileURL(join(out, 'baseline.mjs')).href);
  const b = await import(pathToFileURL(join(out, 'candidate.mjs')).href);
  let comparisons = 0;
  for (const input of values) {
    const frame = JSON.stringify(input), left = a.copyNativeUiPublicationV2(JSON.parse(frame)), right = b.privateParseNativeUiPublicationV2(frame);
    assert.deepEqual(left, right); assert.deepEqual(right, input); comparisons++;
    assert.notEqual(right, input); assert.notEqual(right.updates[0].bounds, input.updates[0]!.bounds);
    assert(Object.isFrozen(right) && Object.isFrozen(right.updates) && Object.isFrozen(right.updates[0]) && Object.isFrozen(right.updates[0].bounds));
  }
  const malformed: unknown[] = [null, [], {}, { ...fixture(1), extra: true }, { ...fixture(1), sequence: -1 },
    { ...fixture(1), documentSha256: 'wrong' }, { ...fixture(1), token: 'session:\0' }];
  for (const key of Object.keys(fixture(1))) {
    const v = structuredClone(fixture(1)) as Record<string, unknown>; delete v[key]; malformed.push(v);
  }
  for (const text of ['\ud800', '\udc00', 'x'.repeat(65537)]) { const v=fixture(1);v.updates[0]!.text=text;malformed.push(v); }
  for (const key of ['id', 'kind', 'bounds', 'clipped', 'visible', 'enabled', 'text', 'text_style']) {
    const v=fixture(1); (v.updates[0] as Record<string, unknown>)[key]=null;malformed.push(v);
  }
  for (const geometry of [{x:-1,width:609},{width:-1},{x:1e10},{x:0,width:609}]) {
    const v=fixture(1);Object.assign(v.updates[0]!.clipped,geometry);malformed.push(v);
  }
  for (const size of [7,97]) {const v=fixture(1);v.updates[0]!.text_style.size=size;malformed.push(v);}
  const error=(fn:()=>unknown)=>{try{fn();assert.fail('malformed input accepted');}catch(e){const x=e as {code:string;message:string};assert.equal(x.code,'NATIVE_UI_PUBLICATION_INVALID');return{code:x.code,message:x.message};}};
  const errors=[];
  for (const v of malformed) {
    const frame=JSON.stringify(v),left=error(()=>a.copyNativeUiPublicationV2(JSON.parse(frame))),right=error(()=>b.privateParseNativeUiPublicationV2(frame));
    assert.deepEqual(left,right);errors.push(right);
    // An optimized failure cannot leave public descriptor admission disabled.
    let getterCalls=0;const hostile={...fixture(1),get token(){getterCalls++;return 'session:bad';}};
    assert.deepEqual(error(()=>a.copyNativeUiPublicationV2(hostile)),error(()=>b.copyNativeUiPublicationV2(hostile)));assert.equal(getterCalls,0);
  }
  // JSON parser and byte-only entry prevent graph injection and preserve syntax failures.
  for (const frame of ['{', '[', 'undefined', '']) assert.throws(()=>b.privateParseNativeUiPublicationV2(frame),SyntaxError);
  error(()=>b.privateParseNativeUiPublicationV2(fixture(1)));
  let getterCalls=0;const hostile: unknown[]=[{...fixture(1),[Symbol('extra')]:true},
    Object.defineProperty(fixture(1),'token',{value:'hidden',enumerable:false}),
    {...fixture(1),get token(){getterCalls++;return 'session:bad';}}];
  const sparse=fixture(1);sparse.updates.length=2;hostile.push(sparse);
  const accessor=fixture(1);Object.defineProperty(accessor.updates,'0',{enumerable:true,get(){getterCalls++;throw Error('getter');}});hostile.push(accessor);
  for (const v of hostile) assert.deepEqual(error(()=>a.copyNativeUiPublicationV2(v)),error(()=>b.copyNativeUiPublicationV2(v)));
  assert.equal(getterCalls,0);
  const path=join(out,'semantic-result.json');writeFileSync(path,JSON.stringify({comparisons,malformedJson:errors.length,strictHostile:hostile.length,getterCalls,errors},null,2));files.push(path);
  return { comparisons, malformedJson: errors.length, strictHostile: hostile.length, getterCalls, output: path };
} }];
for (const [i,mode] of (process.argv.includes('--semantics-only') ? [] : spec.cost.order).entries()) cases.push({ id: `${i+1}-${mode}-18000-fresh-json-publications`,run() {
  const arm=mkdtempSync(join(out,mode+'-'));
  const result=spawnSync(process.execPath,[worker,join(out,mode+'.mjs'),mode,framesPath,arm],{encoding:'utf8',windowsHide:true,timeout:60000});
  const log=join(arm,'process.json');writeFileSync(log,JSON.stringify({exit:result.status,stdout:result.stdout,stderr:result.stderr}));files.push(log);
  for (const name of ['profile.json','result.json']) if(existsSync(join(arm,name))) files.push(join(arm,name));
  assert.equal(result.status,0,result.stderr);
  return {mode,repetition:Math.floor(i/2)+1,receipt:join(arm,'result.json'),profile:join(arm,'profile.json')};
} });
await runEngineGate('R16',spec.identity,'ui-json-owner','PRIVATE_JSON_DESCRIPTOR_COST_NOT_RSS',cases,[...new Set(inputs)],()=>files);
