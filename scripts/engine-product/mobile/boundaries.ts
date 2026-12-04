import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
const clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const driver='crates/platform/drivers/src/mobile/';
const obligations:[string,string,string][]=[
 ['canvas-absent-3d-report','crates/servers/rendering/src/gpu_wgpu/service.rs','.and_then(|r|r.scene_pipeline.as_ref()).map(|p|p.quality_targets()).transpose()'],
 ['ios-retirement-final-wake','crates/player/src/host/window_input.rs','if!self.application.is_closed(){event_loop.set_control_flow(winit::event_loop::ControlFlow::WaitUntil(Instant::now()+std::time::Duration::from_millis(2)));return;}'],
 ['mobile-os-window-size','crates/platform/drivers/src/window/mod.rs','#[cfg(any(target_os="android",target_os="ios"))]{Window::default_attributes().with_title(request.title).with_active(request.activate)}'],
 ['desktop-window-size','crates/platform/drivers/src/window/mod.rs','#[cfg(not(any(target_os="android",target_os="ios")))]{letmutattributes=Window::default_attributes()'],
 ['ios-ime-focus-result',driver+'ios.m','if([fieldbecomeFirstResponder])emit(8,nil);'],
 ['ios-ime-blur',driver+'ios.m','-(void)ended{emit(9,nil);}'],
 ['ios-ime-enabled',driver+'ios.rs','8=>Event::Text{generation:event.generation,value:Ime::Enabled}'],
 ['ios-ime-disabled',driver+'ios.rs','9=>Event::Text{generation:event.generation,value:Ime::Disabled}'],
 ['android-ime-focus-result',driver+'java/com/aigame/player/GameActivity.java','if(editor.requestFocus())emit(8,"");'],
 ['android-ime-blur',driver+'java/com/aigame/player/GameActivity.java','editor.setOnFocusChangeListener((view,focused)->{if(!focused)emit(9,"");});'],
 ['android-ime-lazy-ui-thread',driver+'java/com/aigame/player/GameActivity.java','publicvoidsetTextInput(booleanenabled,longgeneration){runOnUiThread(()->{if(textEnabled==enabled&&textGeneration==generation)return;textGeneration=generation;textEnabled=enabled;if(editor==null){if(!enabled){hideGameSystemBars();return;}createTextEditor();}'],
 ['android-ime-unstyled-editor',driver+'java/com/aigame/player/GameActivity.java','privatevoidcreateTextEditor(){editor=newEditText(this,null,0){'],
 ['android-ime-enabled',driver+'android.rs','8=>Event::Text{generation:generationasu64,value:Ime::Enabled}'],
 ['android-ime-disabled',driver+'android.rs','9=>Event::Text{generation:generationasu64,value:Ime::Disabled}'],
 ['canvas-device-requirement','crates/servers/rendering/src/gpu_wgpu/renderer.rs','iffeatures.as_ref().is_some_and(|r|r.tier==crate::features::Tier::Mobile2d){limits.max_inter_stage_shader_variables=3;}'],
 ['canvas-explicit-version','crates/servers/rendering/src/features.rs','ifw.version!=w.tier.basic_version()'],
 ['canvas-version-pair','crates/servers/rendering/src/features.rs','Tier::Mobile2d=>"rendering-mobile2d/1"'],
 ['forward-version-pair','crates/servers/rendering/src/features.rs','Tier::Mobile3d=>"rendering-mobile3d/1"'],
 ['mobile-gpu-owner','crates/servers/rendering/src/gpu_wgpu/renderer.rs','letsurface_only=matches!(tier,Some(crate::features::Tier::Mobile2d|crate::features::Tier::Mobile3d))'],
 ['canvas-no-forward-owner','crates/servers/rendering/src/gpu_wgpu/renderer.rs','letmobile_forward=(tier==Some(crate::features::Tier::Mobile3d)).then(||'],
 ['canvas-no-3d-owner','crates/servers/rendering/src/gpu_wgpu/renderer.rs','Slot(ifsurface_only{None}else{Some('],
 ['canvas-dynamic-3d-rejection','crates/servers/rendering/src/gpu_wgpu/renderer.rs','returnErr("RENDER_MOBILE2D_DRAW_UNSUPPORTED".into())'],
 ['canvas-shared-painter','crates/servers/rendering/src/gpu_wgpu/render_pipeline/execution.rs','super::main_draw::canvas_item(&mutpass,draw,ordered,index)?'],
 ['canvas-inspection-deref','crates/servers/rendering/src/gpu_wgpu/scene_pipeline_slot.rs','#[cfg(any(test,feature="inspection"))]implstd::ops::DerefforSlot'],
 ['canvas-inspection-deref-mut','crates/servers/rendering/src/gpu_wgpu/scene_pipeline_slot.rs','#[cfg(any(test,feature="inspection"))]implstd::ops::DerefMutforSlot'],
 ['no-ticks-before-resumed','crates/player/src/host/mod.rs','#[cfg(any(target_os="android",target_os="ios"))]ifself.window.is_none(){event_loop.set_control_flow(ControlFlow::Wait);return;}'],
 ['android-os-file-lease','crates/platform/drivers/src/files.rs','#[cfg(target_os="android")]rustix::fs::flock(&file,rustix::fs::FlockOperation::NonBlockingLockExclusive)'],
 ['desktop-os-file-lease','crates/platform/drivers/src/files.rs','#[cfg(not(target_os="android"))]file.try_lock()'],
 ['jni-utf16-bound',driver+'android.rs','lengthasusize>TEXT_BYTES'],
 ['jni-utf8-bound',driver+'android.rs','value.len()>TEXT_BYTES'],
 ['jni-registration',driver+'android.rs','env.register_native_methods('],
 ['c-queue-bound',driver+'ios.m','count==64||bytes.length>4096'],
 ['c-retirement',driver+'ios.m','removeObserver:observer'],
 ['callback-capacity',driver+'mod.rs','self.events.len()==EVENT_CAPACITY'],
 ['text-generation',driver+'mod.rs','*generation!=self.text_generation'],
 ['aggregate-content',driver+'package.rs','iftotal>package_bytes{returnErr(Error::PackageCapacity);}'],
 ['aggregate-v1-limit',driver+'package.rs','Some("mobile-content-index/1")=>MAX_PACKAGE_BYTES,'],
 ['aggregate-v2-limit',driver+'package.rs','Some("mobile-content-index/2")=>768*1024*1024,'],
 ['content-symlink',driver+'package.rs','file_type().is_symlink()'],
 ['private-inbox-bound',driver+'control.rs','info.len()>4096'],
 ['private-outbox-bound',driver+'control.rs','bytes.len()>8192'],
 ['private-outbox-no-overwrite',driver+'control.rs','destination.try_exists()'],
 ['synchronous-surface-barrier','crates/player/src/render_service_owner.rs','received.recv_timeout(Duration::from_secs(5))'],
 ['barrier-failure-joins-owner','crates/player/src/host/mobile.rs','drop(self.render_owner.take())'],
 ['surface-generation','crates/servers/rendering/src/gpu_wgpu/service.rs','self.surface_lifetime.admit(lease.generation)?'],
 ['gpu-generation','crates/servers/rendering/src/gpu_wgpu/service.rs','renderer.graphics.device_generation!=lease.device_generation'],
 ['application-audio-policy','crates/engine-application/src/lifecycle.rs','self.suspended||self.audio_interrupted||self.closing'],
 ['audio-actual-retirement','crates/servers/audio/src/device.rs','self.retire()?;self.status="unavailable"'],
 ['audio-selected-identity','crates/servers/audio/src/device.rs','self.selected.as_ref()!=Some(&device)'],
 ['single-player-entry','crates/player/mobile-entry/src/lib.rs','ai_game_player::run_android(app)'],
 ['android-only-library','crates/player/src/lib.rs','#![cfg(target_os="android")]'],
 ['ordinary-compiler','studio/workspace/studio-mobile-build-service.ts',"awaitthis.#options.desktop.build('development',options.source,options.textureDelivery)"],
 ['source-bound-binary','studio/workspace/studio-mobile-build-service.ts','sha(binary)!==native.binarySha256'],
 ['native-host-source','studio/workspace/studio-mobile-build-service.ts',"native.version!=='mobile-native-build/1'||!native.hostSource"],
 ['mobile-network-rejection','studio/workspace/studio-mobile-build-service.ts',"if(game.runtime?.native?.network)throwError('MOBILE_NETWORK_UNSUPPORTED')"],
];
export function validateMobileOwner(source:string) {
  assert(!/ai_game_(?:runtime|world|application|rendering|audio|text|storage|networking|physics|navigation|animation)\s*::/u.test(source),'Mobile Driver imports upper/domain ownership');
}
export function validateMobileBoundaries(get=read) {
  const sites={
    'android.rs':['let(vm,activity)=unsafe{'],
    'ios.rs':['unsafeextern"C"{','unsafe{aigame_mobile_install();}','letresult=unsafe{aigame_mobile_poll(&mutevent)};','unsafe{aigame_mobile_ime(i32::from(enabled),generation);}','letaccepted=unsafe{aigame_mobile_audio(i32::from(enabled))};','unsafe{aigame_mobile_retire();}'],
  };
  for(const [path,allowed]of Object.entries(sites)) {
    let code=clean(get(driver+path));
    for(const site of allowed) {
      const needle='#[allow(unsafe_code)]'+site;
      assert(code.includes(needle),'mobile-ffi-local-site '+path);code=code.replace(needle,site);
    }
    assert(!/#!?\[allow\([^\]]*unsafe_code/u.test(code),'mobile-ffi-escaped-local-sites '+path);
    assert(clean(get(driver+'mod.rs')).includes(`#[cfg(target_os="${path==='android.rs'?'android':'ios'}")]pubmod${path.slice(0,-3)};`),'mobile-ffi-target-cfg '+path);
  }
  for(const [name,path,needle]of obligations)assert(clean(get(path)).includes(needle),'mobile-'+name);
  const activity=clean(get(driver+'java/com/aigame/player/GameActivity.java'));
  assert.equal(activity.match(/createTextEditor\(\);/gu)?.length,1,'mobile-android-ime-sole-allocation');
  for(const path of ['mod.rs','android.rs','ios.rs','ios.m','control.rs','package.rs','java/com/aigame/player/GameActivity.java'])validateMobileOwner(get(driver+path));
  const manifest=get('packaging/mobile/AndroidManifest.xml');
  assert(!/uses-permission/u.test(manifest),'First mobile subset requests an undeclared permission');
  assert(!/native-game-host|native-audio-presentation|WorldRuntime|commit\.replace/u.test(get(driver+'control.rs')),'Platform private-byte transport interprets upper protocols');
  assert(get('crates/player/src/main.rs').includes('include!("app.rs")'),'Desktop and mobile no longer share the single Player');
  return {contract:'mobile-host/1',obligations:obligations.length,control:'opt-in app-private original Host protocol',runtime:'single Player/Runtime',functional:'ACTUAL_TARGET_EXECUTION_REQUIRED',devices:'NOT_QUALIFIED',performance:'NOT_QUALIFIED'};
}
export function mobileControls() {
  const rows=obligations.map(([name,path,needle])=>{
    const original=clean(read(path)),changed=original.replaceAll(needle,'REMOVED_MOBILE_BOUNDARY');assert.notEqual(original,changed,name);
    assert.throws(()=>validateMobileBoundaries(p=>p===path?changed:read(p)));return 'mobile-'+name;
  });
  const activity=driver+'java/com/aigame/player/GameActivity.java';
  assert.throws(()=>validateMobileBoundaries(p=>p===activity?read(p).replace('super.onCreate(state);','super.onCreate(state);createTextEditor();'):read(p)),/mobile-android-ime-sole-allocation/);
  rows.push('mobile-android-ime-no-startup-allocation');
  for(const owner of ['runtime','world','application','rendering','audio','text','storage','networking','physics','navigation','animation']) {
    assert.throws(()=>validateMobileOwner(`use ai_game_${owner}::Owner;`));rows.push('mobile-driver-no-'+owner);
  }
  assert.throws(()=>validateMobileBoundaries(p=>p==='packaging/mobile/AndroidManifest.xml'?read(p)+'<uses-permission android:name="android.permission.CAMERA"/>':read(p)));rows.push('mobile-no-undeclared-permission');
  assert.throws(()=>validateMobileBoundaries(p=>p===driver+'control.rs'?read(p)+'const PROTOCOL: &str="native-game-host/1";':read(p)));rows.push('mobile-byte-port-no-host-protocol');
  for(const path of ['android.rs','ios.rs']) {
    assert.throws(()=>validateMobileBoundaries(p=>p===driver+path?'#![allow(unsafe_code)]\n'+read(p):read(p)),/ffi-escaped-local-sites/u);rows.push('mobile-ffi-no-module-allow-'+path);
    assert.throws(()=>validateMobileBoundaries(p=>p===driver+path?read(p)+'\n#[allow(unsafe_code)] fn bypass() {}':read(p)),/ffi-escaped-local-sites/u);rows.push('mobile-ffi-no-extra-site-'+path);
    assert.throws(()=>validateMobileBoundaries(p=>p===driver+'mod.rs'?read(p).replace(`#[cfg(target_os = "${path==='android.rs'?'android':'ios'}")]`,''):read(p)),/ffi-target-cfg/u);rows.push('mobile-ffi-target-only-'+path);
  }
  return rows;
}
