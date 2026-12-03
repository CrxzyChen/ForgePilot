import {readFileSync,writeFileSync,mkdirSync,cpSync} from 'node:fs';
import {join} from 'node:path';
import {audioRoutingFixture} from '../audio/fixture.mjs';
import {fontFixture} from '../fonts/fixture.mjs';
import {nativeBuiltinComponents} from '../../../studio/compiler/native-project-contract.ts';

// Existing public source producers and SDK oracles, composed in one ordinary session.
export function mixedFixture(parent){
 const f=audioRoutingFixture(parent),{root,manifest,scene}=f;
 const fontRoot=join(parent,'font-source');mkdirSync(fontRoot);const fonts=fontFixture(fontRoot);
 for(const folder of ['fonts','ui'])cpSync(join(fontRoot,folder),join(root,folder),{recursive:true});
 manifest.version='game-project/10';manifest.ui={version:fonts.catalog.version,source:'ui/catalog.json'};
 manifest.renderingFeatures={version:'rendering-features/1',tier:'base',fallback:'reject',effects:{automaticExposure:'off',spatialLighting:'off'}};
 manifest.capabilities.features.push(...['server:text-project','server:rendering-features','server:storage'].map(id=>({id,contract:1,fallback:'reject'})));
 const component=(type,id,patch={})=>({id,type,enabled:true,data:{...Object.fromEntries(nativeBuiltinComponents([type],'game-project/10')[0].fields.map(f=>[f.name,structuredClone(f.default)])),...patch}});
 const object=(id,components)=>({id,name:id,parentId:null,enabled:true,visible:true,locked:false,order:0,components});
 scene.space='mixed';
 scene.objects.push(
  object('vertical:camera3d',[component('core:transform3d','vertical:camera-transform',{position:{x:0,y:0,z:6}}),component('render:camera3d','vertical:camera-view')]),
  object('vertical:cube',[component('core:transform3d','vertical:cube-transform'),component('render:mesh3d','vertical:cube-mesh',{primitive:'cube'}),component('render:material','vertical:cube-material',{color:'#49cddd'})]),
  object('vertical:rectangle',[component('core:transform2d','vertical:rectangle-transform',{position:{x:250,y:140}}),component('render:shape2d','vertical:rectangle-shape',{shape:'rectangle',size:{x:80,y:50},color:'#edbf71',layer:0})]),
 );
 manifest.builtin_components=[...new Set([...manifest.builtin_components,...scene.objects.filter(o=>o.id.startsWith('vertical:')).flatMap(o=>o.components.map(c=>c.type))])];
 for(const [path,value]of [['scripts/runtime.json',manifest],[manifest.scene,scene]])writeFileSync(join(root,path),JSON.stringify(value,null,2)+'\n');
 return {...f,fonts,manifest,scene};
}
