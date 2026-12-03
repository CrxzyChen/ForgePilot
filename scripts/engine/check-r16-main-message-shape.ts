import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2]!;
const count = 3;
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []);
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-main-message-shape'); mkdirSync(base, { recursive: true });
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
const helperPath=resolve('scripts/engine/r16-main-message-observer.mjs');
const helperUrl=(await import('node:url')).pathToFileURL(helperPath).href;
change('let win,started=false;', `const messageObserver=(await import(${JSON.stringify(helperUrl)})).installMainMessageObserver();let win,started=false;`);
change('win=w;w.webContents', 'win=w;messageObserver.attach(w.webContents);w.webContents');
change('for(let cycle=0;cycle<30;cycle++){','for(let cycle=0;cycle<3;cycle++){');
change('total:30,ticks:','total:3,ticks:');
change('same-real-Workbench-parent-30-cycles120-','diagnostic-main-message-shape-three-cycles120-');
change("phase:'ui2-workbench-lifecycle'", "phase:'main-message-shape'");
change("scope:'Mixed UI200/audio32", "scope:'DIAGNOSTIC MAIN MESSAGE SHAPE;three lifetimes,not RSS qualification. Mixed UI200/audio32");
change("write('workbench-result',{", "write('message-shape',messageObserver.finish());write('workbench-result',{");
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
await runEngineGate('R16', 'r16-main-message-shape/1', 'main-message-shape', 'MESSAGE_SHAPE_DIAGNOSTIC_NOT_QUALIFICATION', [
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
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, count); assert.deepEqual(raw.errors, []);assert.equal(raw.consoleErrors.filter((e:{level:number})=>e.level>=3).length,0);const shape=JSON.parse(readFileSync(join(out,'message-shape.json'),'utf8'));assert.deepEqual(shape.errors,[]);assert(shape.rows.length>0);assert(shape.rows.every((r:{truncated:number;accessors:number})=>r.truncated===0&&r.accessors===0));
    return { output: out, receipt: join(out, 'workbench-result.json'), manifest, cycles: count };
  } },
], [...new Set([process.argv[1]!,sourcePath,originalPath,entry,manifest,electron,helperPath,
 'docs/testing/R16-MAIN-MESSAGE-SHAPE.json','scripts/engine/lifecycle-record-writes.ts',...Object.keys(source.hashes),...Object.keys(source.artifactHashes)])],files);
