import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const host='crates/player/src/media_session.rs',cpu='crates/servers/media/src/lib.rs',driver='crates/platform/drivers/src/camera.rs',gpu='crates/servers/rendering/src/gpu_wgpu/media.rs',native='crates/platform/drivers/src/camera_windows.cpp';
const obligations:[string,string,string][]=[
 ['authority-before-backend',cpu,'if!permit.live(){returnErr("CAMERA_PERMISSION_DENIED".into());}'],
 ['frame-budget','crates/engine-core/src/media.rs','self.rgba.len()!=self.widthasusize*self.heightasusize*4'],
 ['source-identity',driver,'Sha256::digest(id.as_bytes())'],
 ['no-name-fallback',driver,'self.devices.iter().find(|(k,_)|k==key).ok_or("CAMERA_ENDPOINT_UNKNOWN")?'],
 ['format-bound','crates/platform/api/src/camera.rs','!(1..=30).contains(&self.fps)'],
 ['source-retire-before-switch',cpu,'self.retire("switched")?;'],
 ['retirement-revokes',cpu,'permit.revoke();pixels.fill(0);'],
 ['retirement-owner-retained',cpu,'ifletSome(s)=stream{s.retire()?;}'],
 ['late-frame-sequence',cpu,'ifstamp.sequence<=*last{returnErr("CAMERA_FRAME_STALE".into());}'],
 ['bounded-container','crates/servers/media/src/video.rs','bytes.len()>MAX_ENCODED'],
 ['bounded-frame-count','crates/servers/media/src/video.rs','!(1..=300).contains(&count)'],
 ['no-mismatched-jpeg','crates/servers/media/src/video.rs','decoder.dimensions()!=(width,height)'],
 ['decode-memory','crates/servers/media/src/video.rs','limits.max_alloc=Some(16*1024*1024);'],
 ['generation-before-upload',gpu,'frame.generation<self.generation||(frame.generation==self.generation&&frame.sequence<=self.sequence)'],
 ['camera-no-readback','crates/servers/rendering/src/gpu_wgpu/renderer.rs','ifself.media.private()&&capture_path.is_some(){returnErr("MEDIA_CAMERA_READBACK_FORBIDDEN".into());}'],
 ['rendering-retirement','crates/servers/rendering/src/gpu_wgpu/service.rs','let_=self.media_clear(self.media_generation);'],
 ['rendering-no-resurrection','crates/servers/rendering/src/gpu_wgpu/service.rs','ifself.media_closed{returnErr("MEDIA_GPU_RETIRED".into());}'],
 ['host-no-regrant',host,'self.deadline.get_or_insert_with(||Instant::now()+budget)'],
 ['host-consent-bound',host,'(1..=2000).contains(ms)'],
 ['host-ordinary-camera-argument','crates/player/src/native_game_host.rs','|"--allow-camera-ms"'],
 ['host-ordinary-media-argument','crates/player/src/native_game_host.rs','|"--media-root"'],
 ['host-one-credit',host,'ifself.pending.is_some(){returnOk(());}'],
 ['host-idempotent-retirement',host,'ifself.retired{returnOk(());}'],
 ['host-failed-retirement-retry',host,'self.retired=result.is_ok();'],
 ['host-path-containment',host,'if!file.starts_with(root){returnErr("MEDIA_PATH_ESCAPE".into());}'],
 ['host-scene-close','crates/player/src/host/mod.rs','letmedia_retired=self.media.retire("scene-exit",self.render_owner.as_mut(),self.render_output.as_mut());'],
 ['host-other-retirement','crates/player/src/host/mod.rs','letaudio_retired=audio_retired.and(media_retired);'],
 ['host-scene-replacement','crates/player/src/host/persistence.rs','self.media.retire("scene-replaced",self.render_owner.as_mut(),self.render_output.as_mut())?;'],
 ['native-deadline',native,'GetTickCount64()>=s->deadline'],
 ['native-retirement-real',native,'owner->worker.join();if(s->retirement_error)returns->retirement_error;deleteowner;'],
 ['native-retirement-failure',native,'if(!done)return-6;'],
 ['native-asynchronous',native,'MF_SOURCE_READER_ASYNC_CALLBACK'],
 ['native-row-order',native,'data+ptrdiff_t(y)*pitch'],
 ['native-frame-format',native,'w!=s->width||h!=s->height'],
 ['xr-explicit-reject','crates/platform/api/src/xr.rs','Err("XR_BACKEND_UNSUPPORTED".into())'],
];
export function validateMediaBoundaries(get=read){
 for(const[name,path,needle]of obligations)assert(clean(get(path)).includes(needle),'media-'+name);
 let ffi=clean(get(driver));
 for(const site of ['unsafeextern"C"','letcount=unsafe','letowner=unsafe','letcode=unsafe'])ffi=ffi.replaceAll('#[allow(unsafe_code)]'+site,site);
 assert(!/#!?\[allow\([^\]]*unsafe_code/u.test(ffi),'media ffi escaped local audited calls');
 const source=get(cpu)+get('crates/servers/media/src/video.rs');assert(!/\b(?:wgpu|winit|ai_game_(?:world|runtime|rendering|platform_drivers))\s*::/u.test(source),'media CPU owner imports devices or World');
 assert(!/\b(?:fs|net|process)\s*::/u.test(source),'media CPU owner bypasses ports');
 const callback=clean(get(native)).split('HRESULTSTDMETHODCALLTYPEOnReadSample')[1]?.split('structOwner')[0];assert(callback&&callback.includes('std::try_to_lock'),'media callback must not wait');assert(!/resize\(|push_back\(|newState|sleep_for\(/u.test(callback),'media callback allocation/wait');
 return {camera:'Windows Media Foundation; other backends explicitly unsupported',video:'bounded AGMJPEG1',xr:'UNSUPPORTED, no device qualification',ownership:'Platform native stream; Media CPU frame/clock; Rendering GPU; Host consent'};
}
export function mediaControls(){
 const rows:string[]=[];for(const[name,path,needle]of obligations){assert.throws(()=>validateMediaBoundaries(p=>p===path?clean(read(p)).replaceAll(needle,'REMOVED_MEDIA_GUARD'):read(p)));rows.push('media-'+name);}
 for(const add of ['#![allow(unsafe_code)]','#[allow(unsafe_code)] fn bypass() {}']){assert.throws(()=>validateMediaBoundaries(p=>read(p)+(p===driver?add:'')),/ffi escaped/u);rows.push('media-ffi-'+add);}
 for(const add of ['use ai_game_rendering::RenderingServer;','use std::fs; fn bypass(){fs::read("file");}']){assert.throws(()=>validateMediaBoundaries(p=>read(p)+(p===cpu?add:'')),/media CPU/u);rows.push('media-owner-'+add);}
 return rows;
}
