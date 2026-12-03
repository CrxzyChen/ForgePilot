import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r15-controller-project-admission-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-project-admission-baseline/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','controller-project-admission-baseline','BASELINE',[{
  id:'fresh-selected-project-rejects-explicit-full-controller-selection-before-resource-admission',run(){
    const f=createSelectedRenderAnimationFixture(out),manifest=structuredClone(f.manifest);
    manifest.animation={version:'native-scene-animation/3',source:'animations/clocks.json',skins:'animations/skins.json',controllers:'animations/controllers.json',controllerHash:'a'.repeat(64)};
    f.put('scripts/runtime.json',manifest);files.push(...f.files);
    let error:any;try{prepareNativeProjectDefinition(f.root);}catch(e){error=e;}
    assert.equal(error?.code,'NATIVE_ANIMATION_INVALID');
    const raw=join(out,'rejection.json');writeFileSync(raw,JSON.stringify({manifest:manifest.animation,error:{code:error.code,message:error.message},scope:'Actual fresh project selection rejection. Controller/base resources deliberately not authored yet; this baseline does not claim a fully valid full-controller resource fixture.'},null,2));files.push(raw);
    return{raw,compiler:'FULL_SELECTION_UNAVAILABLE_BEFORE_CONSTRUCTION',basicActorCount:f.definition.command.animation!.bindings.length};
  }
}],['scripts/engine/check-r15-controller-project-admission-baseline.ts','scripts/engine/evidence.ts','scripts/engine/selected-render-animation-fixture.ts','scripts/engine/render-animation-fixture.ts',
 'docs/design/R15-CONTROLLER-PROJECT-ADMISSION-CONTRACT.json',...nativeRuntimeEvidenceSources()],()=>files);
