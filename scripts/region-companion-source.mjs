import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const regionSeed = 'artifacts/engine-product/N15/07-e2e-delivery/electron-windows-04/source-campaign';
export const focus = 'game-60fcaf4fe9:character/technician';
const camera = 'game-60fcaf4fe9:character/camera';
export const companion = 'wave:companion';
export const farX = 20000;

// Ordinary editable campaign sources. The companion's prefab and both behavior
// roles already exist in this project. Global and regional systems use SDK/3.
export function regionCompanionSources(root) {
  const read = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const files = {};
  const put = (path, value) => { files[path] = JSON.stringify(value, null, 2) + '\n'; };
  const manifest = read('scripts/runtime.json'), prefab = read('prefabs/wave.prefab.json');
  const scene = read(manifest.scene);
  const transform = scene.objects.find(o => o.id === focus).components.find(c => c.type === 'core:transform3d');
  // Keep the optional activity contract independent from pause.
  delete manifest.game_pause;
  manifest.modules = manifest.modules.filter(m => m.id !== 'pause:module');
  manifest.systems = manifest.systems.filter(s => !s.id.startsWith('pause:'));
  manifest.modules.push({id:'travel:module', source:'scripts/region-travel.ts'});
  for (const system of manifest.systems.filter(s => s.id.startsWith('wave:'))) system.module = 'travel:module';
  const manager = manifest.systems.find(s => s.id === 'wave:manager');
  manager.writable.push({object:focus,component:transform.id});
  manager.writable.push({object:camera,component:transform.id});
  for (const region of ['west','east']) manifest.systems.push({
    id:'travel:'+region,module:'travel:module',export:region,object_namespace:null,writable:[],
  });
  // 101 contiguous 200-world-unit cells; the player actually visits both ends.
  const cells = Array.from({length:101}, (_,i) => ({
    id:'zone:field-'+i,min:[i*200-100,-100,-100],max:[i*200+100,100,100],
  }));
  manifest.activity = {version:'native-activity/2',focus,cells,systems:{
    'travel:west':[cells[0].id], 'travel:east':[cells.at(-1).id],
  }};
  for (const object of prefab.objects) object.components.push({...structuredClone(transform),id:'travel:transform'});
  const leader = prefab.objects.find(o => o.parentId === null);
  const pose = leader.components.find(c => c.id === 'travel:transform').data;
  pose.position.z = 2;
  pose.scale = {x:0.5,y:0.5,z:0.5};
  const characterMesh = scene.objects.flatMap(o=>o.components).find(c=>c.type==='render:mesh3d');
  leader.components.push({...structuredClone(characterMesh),id:'travel:mesh'});
  for (const t of manifest.behaviors.templates) t.writable.push('travel:transform');
  put('scripts/runtime.json',manifest);
  put('prefabs/wave.prefab.json',prefab);
  const ui = read('ui/main.json');
  ui.nodes.find(n => n.id === 'wave-toggle').text = 'Travel with companion (B)';
  put('ui/main.json',ui);
  files['scripts/region-travel.ts'] = `import {defineBehavior,defineSystem} from '@aigame/sdk';
export const manager=defineSystem({onFixedUpdate(c){
  const s=(c.getState()??{births:0,trips:0,held:false,x:0,target:0,visited:[0]}) as {births:number;trips:number;held:boolean;x:number;target:number;visited:number[]};
  if(s.births===0){c.instantiatePrefab('prefab:wave','wave:companion');s.births++;}
  const pressed=Number(c.readInput('input:wave-toggle')||0)!==0;
  if(pressed&&!s.held){s.trips++;s.target=s.target===0?20000:0;}
  if(s.x!==s.target){s.x+=Math.sign(s.target-s.x)*1000;c.writeField('${focus}','instance:transform3d','/position/x',s.x);
    c.writeField('${camera}','instance:transform3d','/position/x',s.x);
    if(s.visited.length<64)s.visited.push(s.x);}
  s.held=pressed;c.writeField('wave:manager','wave:ui','/text',s.x===0?'West camp / companion':'East camp / companion');c.setState(s);
}});
function local(){return defineSystem({onFixedUpdate(c){c.setState(Number(c.getState()||0)+1);}});}
export const west=local(),east=local();
export const actor=defineBehavior({
  onInitialize(c){const b=c.behavior!;c.writeField(b.object,b.stateComponent,'/initializations',Number(c.readField(b.object,b.stateComponent,'/initializations'))+1);},
  onFixedUpdate(c){const b=c.behavior!;if(!b.parent)c.writeField(b.object,'travel:transform','/position/x',Number(c.readField('${focus}','instance:transform3d','/position/x')));
    c.writeField(b.object,b.stateComponent,'/steps',Number(c.readField(b.object,b.stateComponent,'/steps'))+1);},
  onRestore(c){const b=c.behavior!;c.writeField(b.object,b.stateComponent,'/restores',Number(c.readField(b.object,b.stateComponent,'/restores'))+1);}
});
`;
  return files;
}

function committed(v) {
  if (typeof v === 'string' && v.startsWith('{')) return committed(JSON.parse(v));
  if (v?.state?.behavior && Array.isArray(v.components)) return v;
  if (v && typeof v === 'object') for (const part of Object.values(v)) {
    const found = committed(part);
    if (found) return found;
  }
}

export function regionState(path, actors = {focus,camera}) {
  const w = committed(JSON.parse(readFileSync(path)));
  assert(w, 'ordinary save contains committed World');
  const get = (object,component) => w.components.find(([k]) => k.object === object && k.component === component)[1].value;
  const facts = w.state.behavior.facts;
  const roles = Object.entries(facts.live).map(([id,value]) => ({
    id, generation:value.generation, origin:value.origin, parent:value.parent, ...get(id,'wave:state'),
  })).sort((a,b) => a.id.localeCompare(b.id));
  const manager = w.state.systems['wave:manager'];
  return {tick:w.tick,roles,births:manager.births,trips:manager.trips,visited:manager.visited,focusX:get(actors.focus,'instance:transform3d').position.x,
    cameraX:get(actors.camera,'instance:transform3d').position.x,
    companionX:get(companion,'travel:transform').position.x,companionMesh:get(companion,'travel:mesh').mesh,
    west:w.state.systems['travel:west']??0,east:w.state.systems['travel:east']??0};
}
