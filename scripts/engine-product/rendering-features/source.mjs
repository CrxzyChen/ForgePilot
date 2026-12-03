import {inspectGameRuntimeSelection} from '../../../studio/capabilities/runtime-support.ts';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {renderingFixture,featureRequest} from './fixture.mjs';
import {parseRenderingFeatures,admitRenderingFeatureComponents} from '../../../studio/resource-validation/rendering-features.ts';
import {prepareNativeProjectDefinition} from '../../../studio/compiler/native-project-loader.ts';
import {compileNativePlayerPackage} from '../../../studio/compiler/native-player-package.ts';
import {validatePlayerPresentation} from '../../../studio/presentation/player-preflight.ts';
const out=resolve('artifacts/engine-product/N12','rendering-tiers-source-'+process.argv[2]);mkdirSync(out);const cases=[];
const check=async(name,fn)=>{await fn();cases.push({name,status:'PASS'});console.log('PASS',name)};
for(const tier of ['base','enhanced'])await check('ordinary-compiler-'+tier,()=>{
 const f=renderingFixture(join(out,tier),tier);assert.equal(inspectGameRuntimeSelection(f.root).problem,undefined);const d=prepareNativeProjectDefinition(f.root);validatePlayerPresentation(d);
 const p=compileNativePlayerPackage(f.root,{id:'neutral:features',name:'Features',version:'1'},f.manifest.scene,'test',validatePlayerPresentation);
 assert.equal(p.payload.runtime.native.version,'native-player/15');assert.deepEqual(p.payload.runtime.native.rendering_features,featureRequest(tier));assert.deepEqual(d.renderingFeatures,featureRequest(tier));
 writeFileSync(join(out,tier+'.json'),JSON.stringify(p.payload,null,2)+'\n');
 delete f.manifest.renderingFeatures;f.put('scripts/runtime.json',f.manifest);
 assert.throws(()=>prepareNativeProjectDefinition(f.root),e=>e.code==='NATIVE_PROJECT_VERSION');
});
await check('strict-version-mode-unknown-and-base-required',()=>{
 const good=featureRequest('enhanced');for(const bad of [null,{...good,version:'rendering-features/0'},{...good,tier:'auto'},{...good,extra:true},{...good,effects:{...good.effects,automaticExposure:'sometimes'}},{...featureRequest('base'),fallback:'base'},{...featureRequest('base'),effects:{automaticExposure:'required',spatialLighting:'optional'}}])assert.throws(()=>parseRenderingFeatures(bad,'game-project/10'));
 assert.throws(()=>parseRenderingFeatures(good,'game-project/9'));
 assert.deepEqual(parseRenderingFeatures({effects:{spatialLighting:'optional',automaticExposure:'optional'},fallback:'reject',tier:'enhanced',version:good.version},'game-project/10'),good);
});
await check('disabled-source-components-rejected',()=>{const f=renderingFixture(join(out,'off-source'));f.manifest.renderingFeatures.effects.automaticExposure='off';f.put('scripts/runtime.json',f.manifest);assert(inspectGameRuntimeSelection(f.root).problem);assert.throws(()=>prepareNativeProjectDefinition(f.root),e=>e.code==='RENDER_FEATURE_EFFECT_NOT_DECLARED');const request={...featureRequest('enhanced'),effects:{automaticExposure:'off',spatialLighting:'off'}};for(const type of ['render:camera-exposure','render:exposure-zone','render:spatial-lighting'])assert.throws(()=>admitRenderingFeatureComponents(request,[type]));});
await check('catalog-policy-canonical-equality-and-conflict',()=>{
 const f=renderingFixture(join(out,'catalog'),'enhanced'),next=structuredClone(f.manifest),scene=structuredClone(f.scene);
 next.scene=f.manifest.scene.replace(/\.json$/u,'-next.json');scene.id='neutral:next';
 next.renderingFeatures={effects:{spatialLighting:'optional',automaticExposure:'optional'},fallback:'reject',tier:'enhanced',version:'rendering-features/1'};
 f.put(next.scene,scene);f.put('scripts/next.json',next);f.put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'neutral:next':{manifest:'scripts/next.json'}}});
 const compile=()=>compileNativePlayerPackage(f.root,{id:'neutral:features',name:'Features',version:'1'},f.manifest.scene,'test',validatePlayerPresentation);
 const p=compile();assert.equal(p.payload.runtime.native.version,'native-player/16');assert.deepEqual(p.payload.runtime.native.scene_catalog['neutral:next'].native.rendering_features,f.manifest.renderingFeatures);
 next.renderingFeatures.tier='base';f.put('scripts/next.json',next);assert.throws(compile,e=>e.code==='RENDER_FEATURE_PROJECT_CONFLICT');
});
writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',cases,scope:'Source/compiler contracts; native closure and GPU policy tested independently'},null,2)+'\n');
