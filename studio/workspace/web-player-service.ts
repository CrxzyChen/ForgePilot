/** Ordinary Studio delivery composition over its existing source compiler. */
import {prepareNativePlayerPackage} from './player-build-service.ts';
import {readProjectManifest} from '../project/project-schema.ts';
import {join} from 'node:path';
import {WEB_PLAYER_VERSION,WEB_RENDERING,WEB_LIMITS,type WebPlayerPackage} from '../contracts/web-player.ts';
import {ProjectError} from '../contracts/project.ts';
export function prepareWebPlayerPackage(root:string, options:{width:number;height:number;inputBindings:Record<string,string>}):WebPlayerPackage {
  if(!options||Object.keys(options).sort().join(',')!=='height,inputBindings,width'||![options.width,options.height].every(v=>Number.isInteger(v)&&v>=1&&v<=2048)||!options.inputBindings||Array.isArray(options.inputBindings)||typeof options.inputBindings!=='object'||Object.keys(options.inputBindings).length>32)
    throw new ProjectError('WEB_OPTIONS_INVALID','Expected bounded viewport and explicit input bindings.');
  const manifest=readProjectManifest(join(root,'project.aigame.json'));
  const prepared=prepareNativePlayerPackage(root,{id:manifest.id,name:manifest.name,version:'web'},manifest.entry.scene,manifest.engine.version);
  const native=prepared.payload.runtime.native;
  if(!native)throw new ProjectError('WEB_NATIVE_PROGRAM_REQUIRED','Web uses the sole compiled Runtime program.');
  const p=native.program;
  for(const [code,action]of Object.entries(options.inputBindings))if(!/^[A-Za-z0-9]{1,32}$/u.test(code)||p.input_actions[action]!=='boolean')throw new ProjectError('WEB_INPUT_BINDING_INVALID','Bindings must select declared boolean actions.');
  if((p.behaviors && p.behaviors.version!=='native-object-behavior/1')||p.game_flow||p.game_pause||prepared.resources.length||'ui'in native||'network'in native||'controller'in native||'rendering_features'in native||'scene_catalog'in native||p.physics)
    throw new ProjectError('WEB_CAPABILITY_UNSUPPORTED','The selected Web profile supports rectangles and component checkpoints only.');
  if(!('rendering'in native)||JSON.stringify(native.rendering)!==JSON.stringify({version:'native-scene-render/1'}))
    throw new ProjectError('WEB_RENDER_SOURCE_REQUIRED','Web rectangles require the original constrained render1 source descriptors.');
  if('capabilities'in native&&(native.capabilities as {features?:unknown[]}).features?.length)
    throw new ProjectError('WEB_CAPABILITY_UNSUPPORTED','Native required capabilities are not implied by a Web profile.');
  if(p.objects.length>WEB_LIMITS.objects||p.components.length>WEB_LIMITS.components||p.modules.length>WEB_LIMITS.modules||p.systems.length>WEB_LIMITS.systems)
    throw new ProjectError('WEB_PROGRAM_BUDGET','Compiled program exceeds the bounded Web profile.');
  const value:WebPlayerPackage={version:WEB_PLAYER_VERSION,game:manifest.id,rendering:WEB_RENDERING,...options,program:p};
  if(Buffer.byteLength(JSON.stringify(value))>WEB_LIMITS.packageBytes)throw new ProjectError('WEB_PACKAGE_LIMIT','Web package exceeds 8 MiB.');
  // Application repeats authoritative admission before VM creation. Compilation
  // and export never establish actual browser/device support.
  return value;
}
