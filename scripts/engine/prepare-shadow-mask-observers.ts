import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile} from './evidence.ts';

/** Generated diagnostic artifacts only. No source-tree/manifest/default binary writes. */
export function prepareShadowMaskObservers(output:string){
 mkdirSync(output,{recursive:true});const sources=['studio/electron/renderer/webgl3d-renderer.ts','crates/player/src/main.rs','crates/player/src/player-mesh3d.wgsl','crates/player/src/shadow-receiver.wgsl','crates/player/Cargo.toml','Cargo.toml','Cargo.lock','crates/player/src/native_ui_bundle.rs'];
 const before=Object.fromEntries(sources.map(p=>[p,hashFile(p)])),changes:{source:string;needle:string;replacement:string;count:number}[]=[];
 function once(body:string,source:string,needle:string,replacement:string){assert.equal(body.split(needle).length,2,source+': '+needle);changes.push({source,needle,replacement,count:1});return body.replace(needle,replacement);}
 const rendererPath=sources[0]!,originalRenderer=readFileSync(rendererPath,'utf8');let renderer=originalRenderer;
 renderer=once(renderer,rendererPath,'  if (uOutlinePass) result=uOutlineColor;','  if (uOutlinePass) result=uOutlineColor;\n  result=vec3(1.0-visibility);');
 renderer=once(renderer,rendererPath,'  const clear = camera?.clearColor ?? [0.03, 0.05, 0.075, 1];','  const clear = [0, 0, 0, 1];');
 renderer=renderer.replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_m,_q,p:string)=>'from '+JSON.stringify(resolve(dirname(rendererPath),p).replaceAll('\\','/')));
 const rendererOutput=join(output,'mask-renderer.ts');writeFileSync(rendererOutput,renderer);
 const shaderPath=sources[2]!,originalShader=readFileSync(shaderPath,'utf8');let shader=originalShader;
 shader=once(shader,shaderPath,'return vec4<f32>((ambient+direct*scene.ambient_and_intensity.y*visibility)*scene.light_color.rgb+local+emission,select(1.0,alpha,input.alpha_cutoff < -1.5));','return vec4<f32>(vec3<f32>(1.0-visibility),1.0);');
 shader=once(shader,shaderPath,'input.color.rgb * sampled.rgb * scene.light_color.rgb * illumination + local + emission,','vec3<f32>(1.0-visibility),');
 const shaderOutput=join(output,'mask.wgsl');writeFileSync(shaderOutput,shader);
 const uiSource='crates/player/src/native_ui_bundle.rs',uiOutput=join(output,'native_ui_bundle.rs'),uiChild=resolve('crates/player/src/native_ui_bundle/state.rs').replaceAll('\\','/');
 const uiBody=readFileSync(uiSource,'utf8');assert.equal(uiBody.split('mod state;').length,2);writeFileSync(uiOutput,uiBody.replace('mod state;','#[path = '+JSON.stringify(uiChild)+']\nmod state;'));
 const mainPath=sources[1]!,originalMain=readFileSync(mainPath,'utf8');let main=originalMain;
 const modules:string[]=[];
 main=main.replace(/^mod ([a-z0-9_]+);/gm,(_m,name:string)=>{
  const path=resolve(dirname(mainPath),name+'.rs').replaceAll('\\','/');modules.push(path);return '#[path = '+JSON.stringify(name==='native_ui_bundle'?uiOutput.replaceAll('\\','/'):path)+']\nmod '+name+';';
 });assert(modules.length>100);
 main=main.replace(/include_str!\("([^"]+)"\)/g,(_m,p:string)=>'include_str!('+JSON.stringify(p==='player-mesh3d.wgsl'?shaderOutput.replaceAll('\\','/'):resolve(dirname(mainPath),p).replaceAll('\\','/'))+')');
 main=once(main,mainPath,'load: wgpu::LoadOp::Clear(self.clear_color),','load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),');
 const mainOutput=join(output,'main.rs');writeFileSync(mainOutput,main);
 const cargoPath=join(output,'Cargo.toml');let cargo=readFileSync('crates/player/Cargo.toml','utf8');
 cargo=cargo.replace('name = "ai-game-player"','name = "ai-game-player-shadow-mask-probe"').replace('default-run = "ai-game-player"','default-run = "ai-game-player-shadow-mask-probe"');
 cargo=cargo.replace('version.workspace = true','version = "0.1.1"').replace('edition.workspace = true','edition = "2024"').replace('license.workspace = true','license = "Apache-2.0"').replace('rust-version.workspace = true','rust-version = "1.91"').replace('[lints]\r\nworkspace = true','').replace('[lints]\nworkspace = true','');
 cargo=cargo.replace(/path = "(\.\.\/[^"\n]+)"/g,(_m,p:string)=>'path = '+JSON.stringify(resolve('crates/player',p).replaceAll('\\','/')));
 cargo+='\n[workspace]\n\n[[bin]]\nname = "ai-game-player-shadow-mask-probe"\npath = "main.rs"\n';
 const rootCargo=readFileSync('Cargo.toml','utf8'),profiles=rootCargo.indexOf('[profile.');if(profiles>=0)cargo+='\n'+rootCargo.slice(profiles).replace('[profile.dev.package.ai-game-player]','[profile.dev.package.ai-game-player-shadow-mask-probe]').replace(/path = "(third-party\/[^"\n]+)"/g,(_m,p:string)=>'path = '+JSON.stringify(resolve(p).replaceAll('\\','/')));
 writeFileSync(cargoPath,cargo);const lock=join(output,'Cargo.lock');copyFileSync('Cargo.lock',lock);
 const generated=[rendererOutput,shaderOutput,mainOutput,uiOutput,cargoPath,lock],receipt=join(output,'source-diff.json');
 for(const[p,h]of Object.entries(before))assert.equal(hashFile(p),h);
 writeFileSync(receipt,JSON.stringify({identity:'r15-generated-shadow-mask-observers/1',sourceHashes:before,generatedHashes:Object.fromEntries(generated.map(p=>[p,hashFile(p)])),changes,absoluteOriginalModules:modules,scope:'OUTPUT_COLOR_CLEAR_AND_ROUTE_ONLY_NO_PRODUCTION_WRITES',defaultShader:'UNCHANGED',defaultPlayer:'UNCHANGED',performance:'NOT_RUN'},null,2));
 return {output,renderer:rendererOutput,shader:shaderOutput,main:mainOutput,manifest:cargoPath,lock,receipt,generated};
}
if(process.argv[1]?.replaceAll('\\','/').endsWith('/prepare-shadow-mask-observers.ts')){
 const path=process.argv[2];assert(path,'Provide artifact output directory');console.log(JSON.stringify(prepareShadowMaskObservers(resolve(path))));
}
