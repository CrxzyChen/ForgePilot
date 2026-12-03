import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { build } from 'esbuild';
import { hashFile, runEngineGate, type EngineCase } from './evidence.ts';

const contract = 'docs/testing/R16-UI-VALIDATION-CONSTANTS.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
assert.equal(hashFile(spec.snapshot), spec.sha256);
const original = readFileSync(spec.source, 'utf8');
const ast = ts.createSourceFile(spec.source, original, ts.ScriptTarget.Latest, true);
const edits: Array<{ start: number; end: number; before: string; after: string; definition: string }> = [];
function visit(node: ts.Node) {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'record') {
    const fields = node.arguments[1];
    if (fields && ts.isArrayLiteralExpression(fields)) {
      assert(fields.elements.every(ts.isStringLiteral));
      const name = `admissionFields${edits.length}`, before = fields.getText(ast);
      edits.push({ start: fields.getStart(ast), end: fields.end, before, after: name,
        definition: `const ${name}: readonly string[] = Object.freeze(${before});` });
    }
  }
  if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
    const before = node.getText(ast), flags = before.slice(before.lastIndexOf('/') + 1);
    assert(!flags.includes('g') && !flags.includes('y'));
    const name = `admissionPattern${edits.length}`;
    edits.push({ start: node.getStart(ast), end: node.end, before, after: name,
      definition: `const ${name} = ${before};` });
  }
  ts.forEachChild(node, visit);
}
visit(ast); assert(edits.length > 0);
let candidate = original;
for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
  assert.equal(candidate.slice(edit.start, edit.end), edit.before);
  candidate = candidate.slice(0, edit.start) + edit.after + candidate.slice(edit.end);
}
const header = edits.map(e => e.definition).join('\n') + '\n';
candidate = header + candidate;
let reversed = candidate.slice(header.length);
for (const edit of edits) {
  assert.equal(reversed.split(edit.after).length, 2);
  reversed = reversed.replace(edit.after, edit.before);
}
assert.equal(reversed, original);
const out = mkdtempSync(resolve('artifacts/engine-functional/r16-ui-validation-constants/run-'));
const originalPath = join(out, 'original.ts'), candidatePath = join(out, 'candidate.ts');
writeFileSync(originalPath, original); writeFileSync(candidatePath, candidate);
const manifest = join(out, 'specialization.json');
writeFileSync(manifest, JSON.stringify({ edits, exactReverse: true, source: spec.source, sourceSha256: spec.sha256 }, null, 2));
const files = [originalPath, candidatePath, manifest];
const inputs = [spec.source, spec.snapshot, contract, process.argv[1]!, 'scripts/engine/evidence.ts', 'package-lock.json', process.execPath];
for (const [mode, contents] of [['baseline', original], ['candidate', candidate]] as const) {
  const path = join(out, mode + '.mjs');
  const built = await build({ stdin: { contents, resolveDir: resolve(dirname(spec.source)), loader: 'ts', sourcefile: resolve(spec.source) },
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
const fixturePath = join(out, 'fixtures.json'); writeFileSync(fixturePath, JSON.stringify(values)); files.push(fixturePath);
const worker = join(out, 'worker.mjs');
writeFileSync(worker, `import assert from 'node:assert/strict';import {Session} from 'node:inspector';import {readFileSync,writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [source,fixture,out]=process.argv.slice(2),{copyNativeUiPublicationV2:copy}=await import(pathToFileURL(source).href),values=JSON.parse(readFileSync(fixture,'utf8'));
for(const value of values)assert.deepEqual(copy(value),value);
const inspector=new Session();inspector.connect();const call=(method,params={})=>new Promise((yes,no)=>inspector.post(method,params,(e,r)=>e?no(e):yes(r)));
const sampling={samplingInterval:4096,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};await call('HeapProfiler.startSampling',sampling);
let total=0,last;const started=performance.now();for(let repeat=0;repeat<30;repeat++)for(const value of values){last=copy(value);total+=last.sequence;}const elapsedMs=performance.now()-started;
const raw=await call('HeapProfiler.stopSampling');inspector.disconnect();assert.equal(total,30*600*601/2);assert.deepEqual(last,values[599]);
writeFileSync(out+'/profile.json',JSON.stringify(raw));writeFileSync(out+'/result.json',JSON.stringify({status:'PASS',publications:18000,total,elapsedMs,sampling,pid:process.pid,versions:process.versions}));`);
files.push(worker);
const modes = ['baseline', 'candidate', 'candidate', 'baseline', 'baseline', 'candidate'];
const cases: EngineCase[] = [{ id: 'exact-source-reversal-complete-values-independent-copies-and-rejections', async run() {
  const a = await import(pathToFileURL(join(out, 'baseline.mjs')).href);
  const b = await import(pathToFileURL(join(out, 'candidate.mjs')).href);
  for (const input of values) {
    const left = a.copyNativeUiPublicationV2(input), right = b.copyNativeUiPublicationV2(input);
    assert.deepEqual(left, right); assert.deepEqual(right, input);
    assert.notEqual(left, right); assert.notEqual(right.updates[0].bounds, input.updates[0]!.bounds);
    assert(Object.isFrozen(right) && Object.isFrozen(right.updates) && Object.isFrozen(right.updates[0].bounds));
  }
  const errors: Array<{ code: string; message: string }> = [];
  const error = (copy: (v: unknown) => unknown, value: unknown) => {
    try { copy(value); assert.fail('Malformed input accepted'); }
    catch (e) { const x = e as { code: string; message: string }; assert.equal(x.code, 'NATIVE_UI_PUBLICATION_INVALID'); return { code: x.code, message: x.message }; }
  };
  let getters = 0;
  const malformed: unknown[] = [null, [], {}, { ...fixture(1), extra: true },
    { ...fixture(1), [Symbol('extra')]: true }, { ...fixture(1), get token() { getters++; return 'bad'; } },
    Object.defineProperty(fixture(1), 'token', { value: 'hidden', enumerable: false }),
    { ...fixture(1), sequence: -1 }, { ...fixture(1), documentSha256: 'wrong' },
    { ...fixture(1), token: 'session:\u0000' }];
  for (const text of ['\ud800', '\udc00', 'x'.repeat(65537)]) {
    const value = fixture(1); value.updates[0]!.text = text; malformed.push(value);
  }
  for (const input of malformed) { const left = error(a.copyNativeUiPublicationV2, input), right = error(b.copyNativeUiPublicationV2, input); assert.deepEqual(left, right); errors.push(right); }
  assert.equal(getters, 0);
  return { sourceEdits: edits.length, exactReverse: true, values: 600, identicalErrors: errors.length, getters };
} }];
for (const [i, mode] of modes.entries()) cases.push({ id: `${i + 1}-${mode}-18000-ordinary-one-leaf-validations`, async run() {
  const arm = mkdtempSync(join(out, mode + '-'));
  const result = spawnSync(process.execPath, [worker, join(out, mode + '.mjs'), fixturePath, arm], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  const log = join(arm, 'process.json'); writeFileSync(log, JSON.stringify({ exit: result.status, stdout: result.stdout, stderr: result.stderr })); files.push(log);
  for (const name of ['profile.json', 'result.json']) if (existsSync(join(arm, name))) files.push(join(arm, name));
  assert.equal(result.status, 0, result.stderr);
  return { mode, repetition: Math.floor(i / 2) + 1, receipt: join(arm, 'result.json'), profile: join(arm, 'profile.json') };
} });
await runEngineGate('R16', spec.identity, 'ui-validation-constants', 'ISOLATED_CANDIDATE_COST_NOT_RSS', cases, [...new Set(inputs)], () => files);
