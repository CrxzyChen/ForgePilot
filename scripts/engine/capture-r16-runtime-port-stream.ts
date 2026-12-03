import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const sourcePath = 'artifacts/engine-functional/R16/studio-retained-owners-cycles-6/run-3ZBq8Z/result.json';
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []); assert.deepEqual(source.skips, []);
for (const [path, hash] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(path), hash, path);
const previous = dirname(source.cases[0].details.receipt), appRoot = join(previous, 'app');
const base = resolve('artifacts/engine-functional/r16-runtime-port-stream'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
cpSync(join(previous, 'project'), root, { recursive: true });
const originalPath = join(previous, 'probe.mjs'), original = readFileSync(originalPath, 'utf8');
let probe = original;
const edits: Array<{ before: string; after: string }> = [];
function replace(before: string, after: string) { assert.equal(probe.split(before).length, 2, before); probe = probe.replace(before, () => after); edits.push({ before, after }); }
replace(original.split('\n').find(line => line.startsWith('const out='))!, `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
replace("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {serialize,deserialize} from 'node:v8';const packets=[];");
replace('for(let cycle=0;cycle<6;cycle++){', 'for(let cycle=0;cycle<1;cycle++){');
replace('total:6,ticks:', 'total:1,ticks:');
const terminal = original.slice(original.indexOf('// Only after all original close/RSS samples;'), original.indexOf('cases.push({id:\'same-real-Workbench-parent-6-'));
assert(terminal.includes('HeapProfiler.takeHeapSnapshot'));
replace(terminal, "writeFileSync(out+'/runtime-packets.json',JSON.stringify(packets.map(b=>b.toString('base64'))));write('packet-capture',{count:packets.length,limit:128,qualification:'NOT_RUN',rows:packets.map(bytes=>{const p=deserialize(bytes);return {version:p.version,render:p.render.kind,status:p.runtime.status,tick:p.runtime.tick,bytes:bytes.length};})});assert.equal(packets.length,128);\n");
replace('same-real-Workbench-parent-6-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement','one-cycle-live-runtime-stream-capture-not-lifecycle-qualification');
replace("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.", "scope:'DIAGNOSTIC ONE CYCLE ONLY,128captured packets,no terminal heap snapshot,no RSS qualification. Inherited workload description: Mixed UI200/audio32 actual complete Workbench lifecycle.");
replace("win=w;w.webContents.on('console-message'", `win=w;const send=w.webContents.send;w.webContents.send=function(channel,...args){if(channel==='studio:workspace:runtime-state'&&packets.length<128)packets.push(serialize(args[0]));return Reflect.apply(send,this,[channel,...args]);};w.webContents.on('console-message'`);
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const manifest = join(out, 'specialization.json'); writeFileSync(manifest, JSON.stringify({ source: sourcePath, original: originalPath, originalSha256: hashFile(originalPath), candidate: entry, candidateSha256: hashFile(entry), edits, appRoot, productChange: false }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
await runEngineGate('R16', 'r16-message-port-transport-diagnostic/1', 'runtime-port-stream', 'ONE_CYCLE_ORDERED_PACKET_CAPTURE_NOT_QUALIFICATION', [
  { id: 'actual-current-workbench-128-original-runtime-deliveries', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 120000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8')); assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, 1); assert.deepEqual(raw.errors, []);
    const stream: string[] = JSON.parse(readFileSync(join(out, 'runtime-packets.json'), 'utf8')); assert.equal(stream.length, 128);
    const rows = JSON.parse(readFileSync(join(out, 'packet-capture.json'), 'utf8')).rows as Array<{ render: string; status: string; tick: number; bytes: number }>;
    assert.equal(rows.length,128); for (const [i, bytes] of stream.entries()) assert.equal(Buffer.from(bytes,'base64').length,rows[i]!.bytes);
    assert(rows.some(p => p.render === 'replace')); assert(rows.some(p => p.status === 'running' && p.tick > 0));
    return { output: out, packetFile: join(out, 'runtime-packets.json'), packets: 128, rows, specialization: manifest, qualification: 'NOT_RUN' };
  } },
], [process.argv[1]!, sourcePath, originalPath, ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes), electron, 'docs/testing/R16-MESSAGE-PORT-TRANSPORT-DIAGNOSTIC.json'], () => readdirSync(out).filter(p => /\.(json|mjs|bin|png)$/.test(p)).map(p => join(out, p)));
