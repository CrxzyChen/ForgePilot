import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
const clean=(s:string)=>s.replace(/\/\/[^\n]*/gu,'').replace(/\/\*[\s\S]*?\*\//gu,'').replace(/"(?:\\.|[^"\\])*"/gu,'""');
export function validateFontBoundaries(get=read){
 const text='crates/servers/text/Cargo.toml';
 assert(get(text).includes('harfrust = "=0.16.0"')&&get(text).includes('unicode-bidi = "=0.3.18"'),'Text shaping versions must be pinned');
 for(const root of ['crates/ui/src','crates/servers/rendering/src','crates/platform/drivers/src']) {
  for(const n of readdirSync(root,{recursive:true}).filter(n=>typeof n==='string'&&n.endsWith('.rs')) as string[]){
   const p=root+'/'+n.replaceAll('\\','/');assert(!/\b(?:harfrust|unicode_bidi)\s*::/u.test(clean(get(p))),'Shaping escaped Text: '+p);
  }
 }
 const flow='crates/servers/text/src/project_flow.rs',source='crates/engine-presentation/src/ui/bundle_v3.rs',stage='studio/workspace/player-diagnostic-worker.ts';
 assert(/spec\.validate\(\)/u.test(clean(get(source)))&&clean(get(source)).includes('Lease::read')&&clean(get(source)).includes('Fonts::load'),'Font admission bypasses verified Resources/Text');
 assert(!/\b(?:wgpu|winit|ai_game_platform\w*|ai_game_world|ai_game_runtime)\s*::/u.test(clean(get(flow))),'Text layout owns device/world');
 assert(clean(get(stage)).includes('prepared.fontClosure.files'),'Preview dropped font closure');
 assert(clean(get('crates/engine-presentation/src/ui/styled.rs')).includes('TextServer::with_fonts'),'Painter dropped admitted font owner');
 assert(clean(get('crates/servers/text/src/run.rs')).includes('layout.shaped'),'Renderer path re-derived project text');
 return {versions:['text-font-set/1','native-ui-catalog/6','native-ui-bundle/4'],owner:'Text',bytes:'Resources',window:'Presentation'};
}
export function fontControls(){
 const rows=[];
 for(const [name,path,transform] of [
  ['pin','crates/servers/text/Cargo.toml',(s:string)=>s.replace('=0.16.0','0.16')],
  ['ui-shaping','crates/ui/src/lib.rs',(s:string)=>s+'\nuse harfrust::Font;'],
  ['gpu-shaping','crates/servers/rendering/src/lib.rs',(s:string)=>s+'\nuse unicode_bidi::BidiInfo;'],
  ['driver-shaping','crates/platform/drivers/src/lib.rs',(s:string)=>s+'\nuse harfrust::Font;'],
  ['bytes','crates/engine-presentation/src/ui/bundle_v3.rs',(s:string)=>s.replace('Lease::read','Bypass::read')],
  ['comment-mask','crates/engine-presentation/src/ui/bundle_v3.rs',(s:string)=>s.replace('Fonts::load','Bypass::load')+'\n// Fonts::load'],
  ['world','crates/servers/text/src/project_flow.rs',(s:string)=>s+'\nuse ai_game_world::World;'],
  ['stage','studio/workspace/player-diagnostic-worker.ts',(s:string)=>s.replace('prepared.fontClosure.files','[]')],
  ['paint','crates/engine-presentation/src/ui/styled.rs',(s:string)=>s.replace('TextServer::with_fonts','TextServer::new')],
 ] as const){assert.throws(()=>validateFontBoundaries(p=>p===path?transform(read(p)):read(p)));rows.push(name);}
 return rows;
}
if(import.meta.url===new URL(process.argv[1]!, 'file:///').href)console.log(JSON.stringify({status:'PASS',boundaries:validateFontBoundaries(),negativeControls:fontControls()}));
