import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
const owners=['crates/ui/src/edit.rs','crates/engine-interaction/src/text.rs','crates/engine-presentation/src/views/text_entry.rs','crates/engine-application/src/lifecycle.rs'];
const host='crates/player/src/host/mod.rs',router='crates/player/src/window_router.rs',driver='crates/platform/drivers/src/window/clipboard.rs';
const clean=(s:string)=>s.replace(/\/\/[^\n]*/gu,'').replace(/\/\*[\s\S]*?\*\//gu,'').replace(/"(?:\\.|[^"\\])*"/gu,'""');
export function validateWindowBoundaries(get=read) {
 for(const p of owners)assert(!/\b(?:winit|windows_sys|ai_game_platform\w*|ai_game_player)\s*::/u.test(clean(get(p))),'Window owner imports device/Host: '+p);
 assert(!/\b(?:Document|WorldRuntime|Window)\s*[,>]/u.test(clean(get(owners[1]!))),'Interaction owns document/world/window');
 assert(clean(get(host)).includes('w.id()!=window_id'),'Host lost window identity admission');
 assert(!/event_loop\.exit\(\)|window_exit::request/u.test(clean(get(host))),'GameHost bypasses window retirement');
 assert(/a\.window_event\s*\(\s*e,\s*id,\s*event\s*\)/u.test(clean(get(router))) && get(router).includes('a.exit_requested'),'Router bypasses target lifetime');
 const manifest=get('crates/platform/drivers/Cargo.toml');assert(manifest.includes('unsafe_code = "deny"'),'Driver FFI default must deny unsafe');
 assert(get(driver).includes('#[allow(unsafe_code)]') && get(driver).includes('mod native {'),'Private clipboard FFI exception missing');
 const sources=readdirSync('crates/platform/drivers/src',{recursive:true}).filter(p=>typeof p==='string'&&p.endsWith('.rs')) as string[];
 // Each mobile exception is checked separately against its exact local FFI sites.
 const mobile=['crates/platform/drivers/src/mobile/android.rs','crates/platform/drivers/src/mobile/ios.rs'];
 const graphics='crates/platform/drivers/src/graphics/mod.rs';
 for(const name of sources){
  const p='crates/platform/drivers/src/'+name.replaceAll('\\','/');
  if([driver,'crates/platform/drivers/src/input/xinput.rs','crates/platform/drivers/src/camera.rs',...mobile].includes(p))continue;
  let code=clean(get(p));
  if(p===graphics)code=code.replace(/#\[allow\(unsafe_code\)\]\s*fn ray_query_token\(\) -> wgpu::ExperimentalFeatures\s*\{\s*unsafe\s*\{\s*wgpu::ExperimentalFeatures::enabled\(\)\s*\}\s*\}/u,'');
  assert(!/#!?\s*\[\s*allow\s*\([^\]]*unsafe_code/u.test(code),'Driver FFI exception escaped clipboard/XInput/mobile adapters or reviewed graphics token: '+p);
 }
 return [...owners,host,router,driver];
}
export function windowControls(){
 const rows:string[]=[];
 for(const [name,path,transform,pattern] of [
  ...owners.map((p,i)=>['owner-device-'+i,p,(s:string)=>s+'\nuse winit::window::Window;',/imports device/u] as const),
  ['identity',host,(s:string)=>s.replace('w.id()!=window_id','false')+'\n// w.id()!=window_id',/identity admission/u],
  ['global-exit',host,(s:string)=>s+'\nfn bypass(){event_loop.exit();}',/bypasses window/u],
  ['ffi-default','crates/platform/drivers/Cargo.toml',(s:string)=>s.replace('unsafe_code = "deny"','unsafe_code = "allow"'),/default must deny/u],
  ['graphics-ffi-escape','crates/platform/drivers/src/graphics/mod.rs',(s:string)=>s+'\n#[allow(unsafe_code)] mod bypass {}',/escaped clipboard/u],
  ['ffi-escape','crates/platform/drivers/src/window/ports.rs',(s:string)=>s+'\n#[allow(unsafe_code)] mod bypass {}',/escaped clipboard/u],
 ] as const){assert.throws(()=>validateWindowBoundaries(p=>p===path?transform(read(p)):read(p)),pattern);rows.push('window-'+name);}return rows;
}
