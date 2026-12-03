import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { capabilitiesForProject } from '../../studio/capabilities/capability-registry.ts';
import { describeRuntimeSdk, validateRuntimeSdkDescription } from '../../studio/capabilities/game-sdk-description.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const contractPath = 'docs/design/R17-DESCRIPTOR-RETURN-CONTRACT-v1.json';
const contract = readJson<{ maxReturnedJsonBytes: number; cases: string[] }>(contractPath);
const limit = contract.maxReturnedJsonBytes;
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ version: string; presets: {preset: string; root: string; sourceHashes: Record<string, string>}[] }>(fixturePath);
assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
const base = resolve('artifacts/engine-functional/r17-descriptor-return');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const projects = fixture.presets.map(seed => {
  for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
  const root = join(out, seed.preset);
  cpSync(seed.root, root, { recursive: true });
  return { ...seed, root };
});
const first = projects.find(p => p.preset === '2d')!;
const componentsPath = join(first.root, 'capabilities/components.json');
mkdirSync(join(first.root, 'capabilities'), { recursive: true });
const componentSource = (label: string) => JSON.stringify({schemaVersion: '2.0.0-alpha.1', components: [{type:'neutral:descriptor', label, fields: [{name:'value', type:'string', default:'initial'}]}]});
writeFileSync(componentsPath, componentSource('x'));
const enabled = readJson<{capabilities: string[]}>(join(first.root, 'project.aigame.json')).capabilities;
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
// Fixture calibration only: use the existing detached producer to determine
// padding, before the budgeted registry actor. This never establishes a PASS.
const componentBase = bytes(capabilitiesForProject(first.root, enabled).flatMap(c => c.components)) - 1;
const normalSdk = describeRuntimeSdk(first.root);
const sdkWithCost = (cost: string) => ({ ...structuredClone(normalSdk), costBasis: cost });
const sdkBase = bytes(sdkWithCost(''));
const observations: unknown[] = [];
const cases: EngineCase[] = [];
const inputs = [process.argv[1]!, contractPath, fixturePath, 'docs/design/R17-AUTHORING-CONTRACT-v1.json', 'package-lock.json'];
const observe = (id: string, entry: string, actor: () => unknown, rejected: boolean, exact?: number) => {
  let outcome: {status: string; returnedBytes?: number; code?: string; details?: unknown};
  try { const data = actor(); outcome = {status:'ACCEPTED', returnedBytes:bytes(data)}; }
  catch (reason) { const error = reason as Error & {code?:string; details?:unknown}; outcome = {status:'REJECTED', code:error.code, details:error.details}; }
  observations.push({id, entry, ...outcome});
  if (rejected) {
    assert.equal(outcome.code, 'DESCRIPTOR_RETURN_BUDGET_EXCEEDED', JSON.stringify(outcome));
    assert.equal((outcome.details as {maxReturnedBytes:number}).maxReturnedBytes, limit);
  } else { assert.equal(outcome.status, 'ACCEPTED', JSON.stringify(outcome)); if (exact !== undefined) assert.equal(outcome.returnedBytes, exact); }
  return outcome;
};
for (const [id, label, rejected, exact] of [
  ['component-exact-boundary', 'x'.repeat(limit-componentBase), false, limit],
  ['component-boundary-plus-one', 'x'.repeat(limit-componentBase+1), true, undefined],
  ['component-escaped-utf8-aggregate', ('中😀\n"\\\ud800').repeat(60000), true, undefined],
] as const) {
  const root = join(out, id); cpSync(first.root, root, {recursive:true});
  writeFileSync(join(root, 'capabilities/components.json'), componentSource(label));
  inputs.push(join(root,'capabilities/components.json'));
  cases.push({id, run() {
    const registry = new StudioCommandRegistry({projectRoot:root, kernelCliPath:resolve('target/debug/kernelctl.exe')}, 'memory');
    const fingerprint = workspaceFingerprint(root);
    try { return observe(id, 'studio-command', () => registry.execute('component.types').data, rejected, exact); }
    finally { assert.equal(workspaceFingerprint(root), fingerprint); registry.dispose(); }
  }});
}
for (const extra of [0,1]) {
  const id = extra ? 'sdk-schema-boundary-plus-one' : 'sdk-schema-exact-boundary';
  cases.push({id, run() { const data=sdkWithCost('x'.repeat(limit-sdkBase+extra)); assert.equal(bytes(data),limit+extra); return observe(id, 'sdk-schema-admission', () => {validateRuntimeSdkDescription(data); return data;}, !!extra, limit); }});
}
{
  const id='sdk-source-amplification'; const root=join(out,id); cpSync(first.root,root,{recursive:true});
  // Valid JSON source below its own 1 MiB admission can still amplify on return.
  const oversizedSelection=JSON.stringify({version:'x'.repeat(limit-100)});
  writeFileSync(join(root,'invalid-runtime.json'),oversizedSelection);
  inputs.push(join(root,'scripts/runtime.json'),join(root,'invalid-runtime.json'));
  cases.push({id, run() {
    const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')},'memory');
    const fingerprint=workspaceFingerprint(root), original=readFileSync(join(root,'scripts/runtime.json'),'utf8');
    try {
      writeFileSync(join(root,'scripts/runtime.json'),oversizedSelection);
      const outcomes=[];
      for(const entry of ['direct','studio-command']) {
        try { outcomes.push(observe(id,entry,()=>entry==='direct'?describeRuntimeSdk(root):registry.execute('runtime.sdk.describe').data,true)); }
        catch(error) { outcomes.push(error); }
      }
      assert(outcomes.every(o=>!(o instanceof Error)), 'Both actual SDK entries must reject oversized source-derived output; see observations.');
      return {entries:2,sourceBytes:Buffer.byteLength(readFileSync(join(root,'scripts/runtime.json')))};
    } finally { writeFileSync(join(root,'scripts/runtime.json'),original); assert.equal(workspaceFingerprint(root),fingerprint); registry.dispose(); }
  }});
}
for(const project of projects) cases.push({id:`selection-isolation-${project.preset}`,run() {
  const registry=new StudioCommandRegistry({projectRoot:project.root,kernelCliPath:resolve('target/debug/kernelctl.exe')},'memory');
  const runtimePath=join(project.root,'scripts/runtime.json'),source=readFileSync(runtimePath,'utf8');
  const fingerprint=workspaceFingerprint(project.root);
  try {
    const sdk=registry.execute('runtime.sdk.describe').data as ReturnType<typeof describeRuntimeSdk>;
    assert.equal(sdk.state,'selection-checked'); assert(bytes(sdk)<=limit);
    const expected=structuredClone(sdk); sdk.operations[0]!.cost='caller mutation'; sdk.limits.maxObjects=0;
    assert.deepEqual(describeRuntimeSdk(project.root),expected);
    const components=registry.execute('component.types').data as {label:string;fields:{default:unknown}[]}[];
    const expectedComponents=structuredClone(components); components[0]!.label='caller mutation';
    assert.deepEqual(registry.execute('component.types').data,expectedComponents);
    writeFileSync(runtimePath,JSON.stringify({version:'unsupported-selection'}));
    const changed=registry.execute('runtime.sdk.describe').data as typeof sdk;
    assert.equal(changed.state,'invalid-configuration');assert.equal(changed.manifestVersion,'unsupported-selection');assert.equal(changed.operations.length,0);
    writeFileSync(runtimePath,source); assert.deepEqual(describeRuntimeSdk(project.root),expected);
    return {sdkBytes:bytes(expected),componentBytes:bytes(expectedComponents),detached:true,sourceInvalidation:true};
  } finally {writeFileSync(runtimePath,source);assert.equal(workspaceFingerprint(project.root),fingerprint);registry.dispose();}
}});
assert.deepEqual(cases.map(c=>c.id),contract.cases);
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({baseline,limit,caseIds:cases.map(c=>c.id),componentBase,sdkBase,fixtureCalibration:'detached producers only; no acceptance credit',formalAdmission:false,qualification:'NOT_RUN'},null,2));
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-descriptor-return',baseline?'BASELINE':'DESCRIPTOR_PAYLOAD_BOUNDS',cases,[...inputs,preactor,...Object.keys(deps.metafile!.inputs),...projects.flatMap(p=>Object.keys(p.sourceHashes).map(f=>join(p.root,f)))],()=>{
  const path=join(out,'observations.json');writeFileSync(path,JSON.stringify({observations,formalAdmission:false,qualification:'NOT_RUN'},null,2));return[path];
});
