import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {transform} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const source='studio/electron/renderer/Workbench.tsx',text=readFileSync(source,'utf8'),start=text.indexOf('function documentKind('),end=text.indexOf('\nfunction sceneWorld(',start),fn=text.slice(start,end);assert(start>=0&&end>start);
const compiled=await transform(fn+'\nglobalThis.route=documentKind;', {loader:'ts',format:'iife'});const route=Function(compiled.code+';return globalThis.route;')();delete globalThis.route;
const rows=[['assets/navigation/neutral.nav.json','asset','code'],['assets/native-resources.json','asset','code'],['assets/docs/readme.md','asset','code'],['assets/settings.toml','asset','code'],['assets/notes.txt','asset','code'],['assets/module.ts','asset','code'],['assets/hero.model.json','asset','model'],['assets/hero.import.json','asset','model'],['assets/x.material.json','asset','material'],['assets/x.animation.json','asset','animation'],['assets/x.wgsl','asset','material'],['scenes/main.game.json','scene','scene-2d'],['prefabs/x.prefab.json','prefab','prefab'],['assets/image.png','asset','resource'],['assets/audio.wav','asset','resource'],['assets/mesh.glb','asset','resource'],['assets/mesh.obj','asset','resource']];
await runEngineGate('R17','r17-studio-ai-delivery/1','source-document-routing','SCOPED',rows.map(([path,kind,expected])=>({id:path,run(){assert.equal(route({path,kind}),expected);return{path,kind,expected};}})),[source,'docs/design/R17-WORKBENCH-SOURCE-ERROR-REPAIR-v1.json']);

