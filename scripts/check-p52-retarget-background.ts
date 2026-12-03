import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
const output=mkdtempSync(resolve('artifacts/p52-retarget-background-'));
const checks:string[]=[];
async function check(registry:StudioCommandRegistry,command:string,input:Record<string,unknown>) {
  const expected=registry.execute(command,input).data;
  const actual=await registry.executeAsync(command,input);
  assert.deepEqual(actual.data,expected);assert.equal(actual.changed,false);
  await assert.rejects(registry.executeAsync(command,input,{signal:AbortSignal.abort()}),/abort|cancel/i);
  checks.push(command);
}
const fixture=JSON.parse(readFileSync('artifacts/p51-retarget-profile-itTVqF/result.json','utf8'));
const registry=new StudioCommandRegistry({projectRoot:fixture.root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
try {
  const {clipId,simulationTick,simulationTicksPerSecond,loop,...refs}=fixture.args;
  await check(registry,'animation.retarget.preview',{...refs,profile:JSON.parse(registry.readText(refs.profilePath).source)});
  await check(registry,'animation.retarget.sample',{...refs,clipId,simulationTick,simulationTicksPerSecond,loop});
} finally {registry.dispose();}
const morphFixture=JSON.parse(readFileSync('artifacts/p51-morph-retarget-runtime-QZp3Ze/result.json','utf8'));
const morphRegistry=new StudioCommandRegistry({projectRoot:morphFixture.root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
try {
  const scene=JSON.parse(morphRegistry.readText('scenes/main.game.json').source);
  const mesh=scene.objects[0].components.find((c:{type:string})=>c.type==='render:mesh3d').data;
  const reference=(sourcePath:string,morphPath:string,skinId:string)=>{
    const source=morphRegistry.readText(sourcePath),morph=morphRegistry.readText(morphPath);
    const dependencies=morphRegistry.execute('animation.dependencies',{path:sourcePath,expectedSourceHash:source.hash}).data as {meshes:{skinId:string;sourcePath:string;sourceHash:string}[]};
    const model=dependencies.meshes.find(m=>m.skinId===skinId)!;
    return {sourcePath,morphPath,skinId,modelPath:model.sourcePath,expectedSourceHash:source.hash,expectedMorphHash:morph.hash,expectedModelHash:model.sourceHash};
  };
  const driver=mesh.morph.retarget;
  const profile=morphRegistry.readText(driver.profilePath);
  const refs={source:reference(driver.sourcePath,driver.morphPath,driver.skinId),target:reference(mesh.animation.sourcePath,mesh.morph.morphPath,mesh.animation.skinId),profilePath:driver.profilePath,expectedProfileHash:profile.hash};
  await check(morphRegistry,'animation.morph.retarget.preview',{...refs,profile:JSON.parse(profile.source)});
  await check(morphRegistry,'animation.morph.retarget.sample',{...refs,state:mesh.animation.state,simulationTick:30});
} finally {morphRegistry.dispose();}
writeFileSync(join(output,'result.json'),JSON.stringify({passed:true,checks,synchronousParity:true,cancellation:true},null,2));
console.log('PASS retarget background parity/cancellation: '+output);
