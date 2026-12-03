import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { hashFile, runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-p86-studio-counter-entry');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'prepared-'));
const playerBuild = 'artifacts/engine-functional/R16/release-player-build/run-tLtCKl/result.json';
const originalProducer = 'scripts/engine/check-r16-player-input-latency.ts';
const originalWindow = 'scripts/engine/check-r16-studio-ui-observation-window.ts';
const originalSpec = 'docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json';
const runtimeBuild = 'artifacts/engine-functional/R16/release-runtime-build/run-PSXkqB/result.json';
const external = new Set(['studio/runtime-host/adapters/native-runtime-client.ts', 'studio/runtime-host/native-session-host.ts']);
const all = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const runtime = JSON.parse(readFileSync(runtimeBuild, 'utf8'));
assert.equal(runtime.status, 'PASS');
assert.deepEqual(runtime.changedInputs, []);
const runtimeHashes: Record<string, string> = {};
const projections: unknown[] = [];
for (const [name, expected] of Object.entries(runtime.hashes) as [string, string][]) {
  const actual = hashFile(name);
  if (actual !== expected) {
    assert(external.has(name.replaceAll('\\', '/')), name);
    projections.push({ source: name, originalHash: expected, currentHash: actual, scope: 'External TS host only; unchanged compiled native binary/Rust/Cargo scope. Historical complete host delivery is not promoted.' });
  }
  runtimeHashes[name] = actual;
}
assert.equal(projections.length, 2);
for (const [name, expected] of Object.entries(runtime.artifactHashes) as [string, string][]) {
  assert.equal(hashFile(name), expected, name);
  runtimeHashes[name] = expected;
}
runtimeHashes[runtimeBuild] = hashFile(runtimeBuild);
const currentRuntime = join(out, 'native-runtime-source-applicability.json');
writeFileSync(currentRuntime, JSON.stringify({ identity: 'r16-p86-native-runtime-source-applicability/1', status: 'PASS',
  scope: 'UNCHANGED_NATIVE_RUNTIME_BINARY_RUST_CARGO_NOT_HISTORICAL_TS_HOST_DELIVERY', cases: [{ id: 'all-native-binary-source-and-locked-dependencies-unchanged', status: 'PASS' }],
  hashes: runtimeHashes, artifactHashes: {}, projections, changedInputs: [], failures: [], skips: [], qualification: 'NOT_RUN' }, null, 2));

const originalText = readFileSync(originalProducer, 'utf8');
const end = 'const hardware = referenceMachine();';
assert.equal(originalText.split(end).length, 2);
let prefix = originalText.split(end)[0]!;
function absoluteImports(text: string, original: string) {
  return text.replace(/from '(\.[^']+)'/g, (_all, relative: string) => "from '" + pathToFileURL(resolve(dirname(original), relative)).href + "'");
}
prefix = absoluteImports(prefix, originalProducer);
const fixtureProducer = join(out, 'prepare-source.ts');
const finish = `
const originalSource=${JSON.stringify(resolve(originalProducer))};
const packageData=JSON.parse(readFileSync(packagePath,'utf8'));
assert.equal(packageData.runtime.native.program.seed,1601);
assert.equal(packageData.runtime.native.program.audio.voices.length,32);
assert.equal(packageData.runtime.native.program.audio.clips.length,4);
const sourceFiles=readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const imports=await build({entryPoints:[originalSource],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const sourceReceipt={identity:'r16-p86-current-counter-source/1',status:'PASS',scope:'CURRENT_ORDINARY_COMPILER_PUBLIC_SDK_SOURCE_PREPARATION_NOT_WINDOW_OR_PERFORMANCE',
 cases:[{id:'unchanged-original-latency-source-preparation-current-sdk-compiler',status:'PASS',details:{root:f.root,package:packagePath,rows:200,voices:32,clips:4,seed:1601}}],
 hashes:Object.fromEntries([...new Set([...Object.keys(bound),...Object.keys(imports.metafile.inputs),originalSource,process.argv[1],...sourceFiles,'third-party/ai-game-sans-sc/AIGameSansSC.ttf'])].map(p=>[p,hashFile(p)])),
 artifactHashes:Object.fromEntries(sourceFiles.map(p=>[p,hashFile(p)])),failures:[],skips:[],changedInputs:[],qualification:'NOT_RUN'};
writeFileSync(${JSON.stringify(join(out, 'current-source.json'))},JSON.stringify(sourceReceipt,null,2));
console.log(JSON.stringify({status:'SOURCE_PREPARED_NOT_WINDOW_EXECUTED',root:f.root,package:packagePath}));
`;
writeFileSync(fixtureProducer, prefix + finish);
const command = [fixtureProducer, playerBuild];
const run = spawnSync(process.execPath, command, { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
writeFileSync(join(out, 'source-command.json'), JSON.stringify({ command: [process.execPath, ...command], exit: run.status, stdout: run.stdout, stderr: run.stderr }, null, 2));
assert.equal(run.status, 0, run.stdout + run.stderr);
const spec = JSON.parse(readFileSync(originalSpec, 'utf8'));
const contract = 'docs/testing/R16-P86-STUDIO-COUNTER-ENTRY.json';
spec.identity = 'r16-p86-studio-counter-entry/1';
spec.inherits = originalSpec;
spec.sourceInput = join(out, 'current-source.json');
spec.runtimeBuild = currentRuntime;
spec.sourceSha256 = hashFile(spec.source);
spec.ownerDeferral = 'docs/testing/R16-SECOND-OUTPUT-DEFERRAL.json';
spec.qualification = 'NOT_RUN';
spec.formalCaseAdmission = false;
spec.currentSourceScope = 'Original source producer prefix and ordinary compiler on current SDK/IR/font. Native runtime only excludes exactly two changed external TS producer files, while every Rust/Cargo/native artifact remains exact. Current entire Studio sources are built and bound anew before six real window journeys. No old full-parent PASS is inherited.';
for (const edit of spec.edits) assert.equal(readFileSync(spec.source, 'utf8').split(edit.before).length, 2);
writeFileSync(contract, JSON.stringify(spec, null, 2) + '\n');
let window = readFileSync(originalWindow, 'utf8');
const oldContract = "const contract='docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json',spec=";
const newContract = "const contract='docs/testing/R16-P86-STUDIO-COUNTER-ENTRY.json',spec=";
assert.equal(window.split(oldContract).length, 2);
window = window.replace(oldContract, newContract);
const generatedWindow = join(out, 'check-window.ts');
window = absoluteImports(window, originalWindow);
writeFileSync(generatedWindow, window);
const generatedAudit = join(out, 'check-evidence.py');
let audit = readFileSync('scripts/engine/check-r16-studio-ui-observation-evidence.py', 'utf8');
const auditRoot = 'ROOT=Path(__file__).resolve().parents[2]';
assert.equal(audit.split(auditRoot).length, 2);
audit = audit.replace(auditRoot, 'ROOT=Path(' + JSON.stringify(resolve('.')) + ')');
audit = audit.replace("spec=read('docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json')", "spec=read('docs/testing/R16-P86-STUDIO-COUNTER-ENTRY.json')");
writeFileSync(generatedAudit, audit);
const method = join(out, 'method.json');
writeFileSync(method, JSON.stringify({ identity: spec.identity, contract, originalProducer, originalProducerSha256: hashFile(originalProducer),
  producerPrefixEnd: end, prefixExactModuloImportAddressing: true, generatedProducer: fixtureProducer,
  generatedProducerSha256: hashFile(fixtureProducer), originalWindow, originalWindowSha256: hashFile(originalWindow), generatedWindow,
  generatedWindowSha256: hashFile(generatedWindow), originalAudit: 'scripts/engine/check-r16-studio-ui-observation-evidence.py',
  originalAuditSha256: hashFile('scripts/engine/check-r16-studio-ui-observation-evidence.py'), generatedAudit,
  generatedAuditSha256: hashFile(generatedAudit), nativeRuntimeApplicability: currentRuntime, qualification: 'NOT_RUN',
  countsAssertionsOrProductChanged: false, formalCaseAdmission: false }, null, 2));
await runEngineGate('R16', spec.identity, 'p86-studio-counter-entry-preparation', 'CURRENT_SOURCE_PREPARATION_NOT_REAL_WINDOW_ACCEPTANCE', [
  { id: 'current-ordinary-source-and-native-binary-scope-prepared', run() { return { contract, method, source: spec.sourceInput, generatedWindow, generatedAudit }; } },
], [process.argv[1]!, originalProducer, originalWindow, originalSpec, 'scripts/engine/check-r16-studio-ui-observation-evidence.py', contract, playerBuild, runtimeBuild, ...Object.keys(runtimeHashes)], () => all(out));
console.log(JSON.stringify({ method, window: generatedWindow, audit: generatedAudit }));
