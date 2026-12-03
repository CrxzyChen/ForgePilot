import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {walk} from '../../r10/architecture-inventory.ts';
const read=(p:string)=>readFileSync(p,'utf8');
const clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const driver='crates/platform/drivers/src/input/mod.rs',xinput='crates/platform/drivers/src/input/xinput.rs',actions='crates/engine-interaction/src/actions.rs',devices='crates/engine-interaction/src/devices.rs',tape='crates/engine-interaction/src/recording.rs',router='crates/player/src/window_router.rs',host='crates/player/src/host/mod.rs';
export function validateInputBoundaries(get=read){
 const code=(p:string)=>clean(get(p));
 for(const p of walk('crates/engine-interaction/src').filter(p=>p.endsWith('.rs')))assert(!/(?:winit|windows_sys|ai_game_platform_drivers)::/u.test(code(p)),'Interaction imports device implementation');
 for(const p of walk('crates/platform/drivers/src/input').filter(p=>p.endsWith('.rs')))assert(!/(?:ai_game_interaction|ai_game_runtime|ai_game_ui)::/u.test(code(p)),'Driver imports policy');
 assert(code(driver).includes('modxinput;')&&!code(driver).includes('pubmodxinput;'),'XInput FFI exposed');
 assert(code(xinput).includes('#![allow(unsafe_code)]')&&code(xinput).includes('XInputGetState(')&&code(xinput).includes('XInputSetState('),'Real native calls/FFI scope missing');
 assert(code(driver).includes('implDropforGamepads')&&code(driver).includes('self.stop_all()'),'Output retirement missing');
 assert(code(driver).includes('now>=t')&&code(driver).includes('self.stop(i)'),'Output deadline lost');
 assert(code(driver).includes('Instant::now()+Duration::from_millis(100)'),'Failed stop can busy-poll');
 assert(code(host).includes('self.interaction.is_bound("KeyQ")'),'Quit key ignores current mapping');
 assert(code('crates/player/src/window_commands.rs').includes('event.device().id<ai_game_platform_api::input::devices::DIAGNOSTIC_DEVICE_BASE'),'Injected pad aliases native identity');
 assert(code(router).includes('self.pads.poll(')&&code(router).includes('self.pads.deadline()'),'Ordinary native polling disconnected');
 assert(code(host).includes('self.touch_port.event(t)'),'Ordinary touch disconnected');
 assert(code(host).includes('self.devices.cancel()')&&code(host).includes('self.semantic_replay=None'),'Focus/close leaves device state');
 const mapping=code(actions);
 const install=mapping.includes('fnthumb_mapping(')
  ? 'self.cancel_devices();self.surface=Self::surface_mapping(&bindings);self.thumbs=Self::thumb_mapping(&bindings);self.bindings=bindings'
  : mapping.includes('fnsurface_mapping(')
  ? 'self.cancel_devices();self.surface=Self::surface_mapping(&bindings);self.bindings=bindings'
  : 'self.cancel_devices();self.bindings=bindings';
 assert(mapping.includes('expected!=self.mapping_revision')&&mapping.includes(install),'Rebinding bypasses version/release');
 assert(code(tape).includes('self.mapping_revision!=revision')&&code(tape).includes('self.mapping_identity!=identity'),'Replay mapping admission bypassed');
 assert(code(devices).includes('value.abs()<=zone')&&code(devices).includes('self.contacts.len()>=MAX_CONTACTS'),'Deadzone/contact bounds missing');
 assert(code(actions).includes('ifnext==0.{self.restores.remove(&action);self.releases.insert(action);}')&&code(actions).includes('self.releases.remove(&action);self.restores.insert(action,next);'),'Release leaves stale opposite fence');
 assert(code(tape).includes('self.encoded_bytes+bytes>MAX_BYTES')&&code(tape).includes('v.len()>MAX_BYTES'),'Tape exceeds transport budget');
 assert(code('studio/runtime-host/adapters/native-game-host-client.ts').includes("if(Buffer.byteLength(payload,'utf8')>4096)throwerror('NATIVE_GAME_HOST_REQUEST_LIMIT');this.#sequence=sequence;"),'Oversize IPC mutates the session');
 assert(code('crates/engine-interaction/src/ui.rs').includes('Input::Navigate{previous}=>Some('),'UI reveal bypassed');
 return {device:'Platform',mapping:'Interaction',focus:'UI',composition:'Host',semanticConsumer:'Runtime',deviceQualification:'separate'};
}
export function inputControls(){
 const rows:[string,string,(s:string)=>string][]=[
 ['release-supersedes-restore',actions,s=>s.replace('self.restores.remove(&action);self.releases.insert(action);','self.releases.insert(action);')],
 ['tape-byte-limit',tape,s=>s.replace('self.encoded_bytes + bytes > MAX_BYTES','false')],
 ['host-byte-preflight','studio/runtime-host/adapters/native-game-host-client.ts',s=>s.replace("Buffer.byteLength(payload, 'utf8') > 4096",'false')],
 ['interaction-driver',devices,s=>s+'\nuse ai_game_platform_drivers::input;'],
 ['driver-policy',driver,s=>s+'\nuse ai_game_runtime::input;'],
 ['public-ffi',driver,s=>s.replace('mod xinput;','pub mod xinput;')],
 ['native-sample',xinput,s=>s.replace('XInputGetState(','FakeGetState(')],
 ['deadline',driver,s=>s.replace(/now\s*>=\s*t/u,'false')],
 ['retirement',driver,s=>s.replace(/impl Drop for Gamepads/u,'impl Other for Gamepads')],
 ['ordinary-poll',router,s=>s.replace('self.pads.poll(','self.pads.fake(')],
 ['ordinary-touch',host,s=>s.replace('self.touch_port.event(t)','self.touch_port.fake(t)')],
 ['mapping-cas',actions,s=>s.replace(/expected\s*!=\s*self.mapping_revision/u,'false')],
 ['mapping-release-before-install',actions,s=>s.replace(/self\.cancel_devices\(\);(?=self\.(?:surface|bindings)=)/u,'')],
 ['gesture-rebind-same-map',actions,s=>s.replace('self.surface=Self::surface_mapping(&bindings);','self.surface=None;')],
 ['tape-revision',tape,s=>s.replace(/self.mapping_revision\s*!=\s*revision/u,'false')],
 ['tape-identity',tape,s=>s.replace(/self.mapping_identity\s*!=\s*identity/u,'false')],
 ['contact-limit',devices,s=>s.replace(/self.contacts.len\(\)\s*>=\s*MAX_CONTACTS/u,'false')],
 ['stop-retry',driver,s=>s.replace('Duration::from_millis(100)','Duration::ZERO')],
 ['quit-binding',host,s=>s.replace('self.interaction.is_bound("KeyQ")','false')],
 ['diagnostic-identity','crates/player/src/window_commands.rs',s=>s.replace('event.device().id<ai_game_platform_api::input::devices::DIAGNOSTIC_DEVICE_BASE','false')],
 ];
 return rows.map(([name,path,mutate])=>{assert.notEqual(mutate(read(path)),read(path),name);assert.throws(()=>validateInputBoundaries(p=>p===path?mutate(read(p)):read(p)),Error,name);return 'input-'+name;});
}
