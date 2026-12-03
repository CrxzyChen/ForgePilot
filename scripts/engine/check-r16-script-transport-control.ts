import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2]!;
const count = 30;
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []);
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-script-transport-control'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), appRoot = join(out, 'app'), root = join(out, 'project');
cpSync(join(prior, 'project'), root, { recursive: true });
mkdirSync(join(appRoot, 'dist'), { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(join(prior,'app/dist/electron'),join(appRoot,'dist/electron'),'junction');
const originalPath = join(prior, 'probe.mjs'); let probe = readFileSync(originalPath, 'utf8');
const probeEdits: Array<{ before: string; after: string }> = [];
function change(before: string, after: string) { assert.equal(probe.split(before).length, 2); probe = probe.replace(before, () => after); probeEdits.push({ before, after }); }
const paths = probe.split('\n').find(line => line.startsWith('const out='))!;
change(paths, `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
change('const js=code=>win.webContents.executeJavaScript(code);', `const js=async code=>{
 if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');
 // CDP JSON results omit undefined properties. Preserve them explicitly for
 // these plain-data probes; opaque objects and nonfinite numbers are rejected.
 const expression='(async()=>{const value=await(0,eval)('+JSON.stringify(code)+');const missing=[];let budget=4096;const walk=(v,path)=>{if(--budget<0||path.length>32)throw Error("PROBE_RESULT_BOUND");if(v===undefined){missing.push(path);return;}if(v===null||typeof v==="string"||typeof v==="boolean")return;if(typeof v==="number"&&Number.isFinite(v)&&!Object.is(v,-0))return;if(typeof v!=="object"||(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype))throw Error("PROBE_RESULT_NOT_PLAIN");for(const key of Object.keys(v))walk(v[key],path.concat(key));};walk(value,[]);return{value,missing};})()';
 const reply=await win.webContents.debugger.sendCommand('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:false});
 if(reply.exceptionDetails){const detail=reply.exceptionDetails;if(detail.exception?.objectId)await win.webContents.debugger.sendCommand('Runtime.releaseObject',{objectId:detail.exception.objectId});throw Error('EVALUATE_FAILED: '+(detail.exception?.description??detail.text));}
 assert(!reply.result.objectId,'Unexpected remote handle');assert(!('unserializableValue'in reply.result),'Unexpected non-JSON result');
 const envelope=reply.result.value;assert(envelope&&Array.isArray(envelope.missing));
 for(const path of envelope.missing){if(!path.length)return undefined;let owner=envelope.value;for(const key of path.slice(0,-1))owner=owner[key];Object.defineProperty(owner,path.at(-1),{value:undefined,writable:true,enumerable:true,configurable:true});}
 return envelope.value;
};`);
change('async function probe(){if(started)return;started=true;let failure;try{', `async function probe(){if(started)return;started=true;let failure;try{
const parity=[];
for(const code of ['void 0','null','({unicode:"中文",number:17,flag:true,rows:[{},[],null],absent:undefined})','Promise.resolve({rows:[1,"ok"],state:"ready"})']){
 const electron=await win.webContents.executeJavaScript(code),cdp=await js(code);assert.deepEqual(cdp,electron);parity.push({code,matched:true});
}
for(const evaluate of [code=>win.webContents.executeJavaScript(code),js]){let rejected=false;try{await evaluate('Promise.reject(Error("R16_EXPECTED_EVALUATION_FAILURE"))');}catch(e){rejected=String(e).includes('R16_EXPECTED_EVALUATION_FAILURE');}assert(rejected);}
write('transport-preflight',{plainDataParity:parity,errorRejectedBoth:true,scope:'Only probe plain data,undefined,async and errors;not general API equivalence'});
`);
change("phase:'ui2-workbench-lifecycle'", "phase:'script-transport-control'");
change("scope:'Mixed UI200/audio32", "scope:'DIAGNOSTIC CDP EVALUATION TRANSPORT; not product change or qualification. Mixed UI200/audio32");
let restored=probe;for(const edit of [...probeEdits].reverse()){assert.equal(restored.split(edit.after).length,2);restored=restored.replace(edit.after,()=>edit.before);}assert.equal(restored,readFileSync(originalPath,'utf8'));
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true }); assert.equal(syntax.status, 0, syntax.stderr);
const manifest = join(out,'specialization.json');writeFileSync(manifest,JSON.stringify({sourcePath,originalPath,originalSha256:hashFile(originalPath),candidateProbe:entry,candidateProbeSha256:hashFile(entry),probeEdits,count,productChanged:false,qualification:'NOT_RUN'},null,2));
const electron = createRequire(import.meta.url)('electron') as string;
const files = () => {
  const result: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || entry.name === 'user-data' || entry.name === 'project') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path); else if (entry.isFile()) result.push(path);
    }
  }
  walk(out); return result;
};
await runEngineGate('R16', 'r16-script-transport-control/1', 'script-transport-control', 'SCRIPT_TRANSPORT_DIAGNOSTIC_NOT_QUALIFICATION', [
  { id: 'original-workload-and-retirement', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 900000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    reconstructLifecycleRecords(out);
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, count); assert.deepEqual(raw.errors, []);
    return { output: out, receipt: join(out, 'workbench-result.json'), manifest, cycles: count };
  } },
  { id: 'unchanged-every-close-32MiB-and-2000ms-budget', run() {
    const rows = JSON.parse(readFileSync(join(out, 'cycles.json'), 'utf8')); assert.equal(rows.length, count);
    const warm = rows[0].afterCloseTree.rssBytes;
    const growth = rows.map((r: { afterCloseTree: { rssBytes: number }; closeMs: number }) => (r.afterCloseTree.rssBytes - warm) / 1048576);
    const report = { status: growth.every((v: number) => v <= 32) && rows.every((r: { afterCloseTree: { rssBytes: number }; closeMs: number }) => r.closeMs <= 2000) ? 'PASS' : 'FAIL',
      maxGrowthMiB: Math.max(...growth), finalGrowthMiB: growth.at(-1), maxCloseMs: Math.max(...rows.map((r: { afterCloseTree: { rssBytes: number }; closeMs: number }) => r.closeMs)), growth, budgetMiB: 32, closeBudgetMs: 2000, qualification: 'NOT_RUN' };
    writeFileSync(join(out, 'memory-budget.json'), JSON.stringify(report, null, 2));
    assert.equal(report.status, 'PASS', JSON.stringify(report)); return report;
  } },
], [...new Set([process.argv[1]!,sourcePath,originalPath,entry,manifest,electron,
 'docs/testing/R16-SCRIPT-TRANSPORT-CONTROL.json','scripts/engine/lifecycle-record-writes.ts',...Object.keys(source.hashes),...Object.keys(source.artifactHashes)])],files);
