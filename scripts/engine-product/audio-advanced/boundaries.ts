import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const input='crates/servers/audio/src/input.rs',driver='crates/platform/drivers/src/audio/input.rs',graph='crates/servers/audio/src/graph.rs',host='crates/player/src/audio/input_check.rs';
const obligations:[string,string,string][]=[
 ['explicit-profile','crates/servers/audio/src/state_v2.rs','ifsource.version=="native-audio-controls/4"{plan.select_advanced('],
 ['old-source-exact','crates/servers/audio/src/source.rs','#[serde(deny_unknown_fields)]pubstructSource'],
 ['compiled-explicit','studio/compiler/native-audio-v4.ts',"if(!validate.validate(value))thrownewProjectError('NATIVE_AUDIO_ADVANCED_INVALID'"],
 ['host-only-input','crates/servers/audio/src/lib.rs','sdk:ai_game_core::capabilities::SdkAccess::EngineConsumed,requires:&[("platform:audio-input",1)]'],
 ['consent-before-open',input,'if!permit.live(){returnErr("NATIVE_AUDIO_INPUT_PERMISSION_DENIED".into());}'],
 ['single-owner-switch',input,'self.cancel()?;'],
 ['maximum-recording',input,'constMAX_SECONDS:u32=10;'],
 ['stream-format-bound',input,'!(1..=8).contains(&format.channels)||!(8000..=192000).contains(&format.sample_rate)'],
 ['buffer-frame-bound',input,'!(64..=format.sample_rate*2).contains(&frames)'],
 ['buffer-overflow',input,'samples.len()>self.capacity-ring.len()'],
 ['prevalidation-budget',input,'ifsamples.len()>self.capacity{'],
 ['cancel-acquire-race',input,'if!self.active.load(Ordering::Acquire)||!self.permit.live(){return;}'],
 ['driver-callback-budget',driver,'ifdata.len()>16384{'],
 ['driver-negotiated-format',driver,'config.channels()!=format.channels||config.sample_rate().0!=format.sample_rate'],
 ['finite-master','crates/servers/audio/src/advanced.rs','ifinput.iter().any(|v|!v.is_finite())'],
 ['master-amplitude-bound','crates/servers/audio/src/advanced.rs','v.clamp(-128.,128.)'],
 ['recording-overflow',input,'ring.len()>r.limit-r.samples.len()'],
 ['invalid-pcm',input,'samples.iter().any(|s|!s.is_finite())'],
 ['late-callback-retired',input,'if!self.active.load(Ordering::Acquire){return;}'],
 ['driver-permit',driver,'if!callback_permit.live()'],
 ['endpoint-budget',driver,'current.len()==64'],
 ['exact-format',driver,'self.format(key)?!=format'],
 ['no-default-fallback',driver,'ok_or("NATIVE_AUDIO_INPUT_UNKNOWN")?'],
 ['native-stream-drop',driver,'drop(self.stream.take());'],
 ['failed-retirement-owner',input,'r.samples.clear();r.stream.retire()?;'],
 ['revoked-output-history',graph,'self.contributors[i]&&v.as_ref().is_some_and(|voice|!voice.permitted())'],
 ['master-bypass','crates/servers/audio/src/effects.rs','!self.plan.graph.advanced_bypass'],
 ['spatial-history-reset',graph,'forspatialin&mutself.spatial{spatial.reset();}'],
 ['no-automatic-recording',host,'if!allow{returnjson!'],
 ['recording-deadline',host,'InputPermit::granted_until(deadline)'],
 ['discrete-frame-alignment',driver,'letstride=512/usize::from(channels)*usize::from(channels);'],
 ['incomplete-frame-rejected',driver,'data.len()%usize::from(channels)!=0'],
 ['conversion-permit',driver,'if!permit.live(){sink.fail(InputFailure::PermissionDenied);return;}'],
 ['mac-physical-identity','crates/platform/drivers/src/audio/endpoint.rs','a.is_same_device(b)'],
 ['coreaudio-identity','third-party/cpal/src/host/coreaudio/macos/mod.rs','self.audio_device_id==other.audio_device_id'],
 ['host-scene-retirement','crates/player/src/host/mod.rs','letinput_retired=self.audio_input.retire("scene-exit");'],
 ['host-remaining-retirement','crates/player/src/host/mod.rs','letoutput_retired=self.audio.finish();letaudio_retired=input_retired.and(output_retired);'],
 ['host-replacement-retirement','crates/player/src/host/persistence.rs','ifresult.snapshot.is_some(){self.audio_input.retire("scene-replaced")?;}'],
 ['host-regrant-blocked','crates/player/src/audio/input_session.rs','self.closed=true;self.cancel(reason)'],
 ['host-deadline-stable','crates/player/src/audio/input_session.rs','self.deadline.get_or_insert_with(||Instant::now()+self.budget.unwrap())'],
 ['host-privacy-bound','crates/player/src/audio/input_session.rs','(1..=2000).contains(n)'],
 ['host-no-pcm-protocol','crates/player/src/audio/input_session.rs','drop(clip);'],
 ['permit-expiry','crates/platform/api/src/audio/input.rs','std::time::Instant::now()<t'],
];
export function validateAdvancedAudioBoundaries(get=read){
 const counts:Record<string,number>={'recording-overflow':2,'invalid-pcm':2,'late-callback-retired':2,'driver-permit':1,'no-default-fallback':2,'recording-deadline':4};
 for(const [name,path,needle]of obligations)assert.equal(clean(get(path)).split(needle).length-1,counts[name]??1,name);
 const code=clean(get(input)),callback=code.slice(code.indexOf('implInputSinkforBuffer'),code.indexOf('structRecording<'));
 assert(callback.includes('samples.try_lock()'),'capture callback must not wait');
 assert(!/\.lock\(|Vec::|vec!|Box::|Arc::new|std::fs|sleep\(/u.test(callback),'capture callback allocates, waits or performs I/O');
 const conversion=clean(get(driver)).split('#[cfg(test)]')[0].split('fnconvert<')[1];
 assert(conversion&&!/Vec::|vec!|Box::|\.lock\(|sleep\(/u.test(conversion),'input conversion allocates or waits');
 const dsp=clean(get('crates/servers/audio/src/advanced.rs')).split('#[cfg(test)]')[0];
 for(const marker of ['pubfnframe(&mutself,input:','pubfnframe(&mutself,mono:']){assert(dsp.includes(marker),'DSP frame missing');const body=dsp.slice(dsp.indexOf(marker));assert(!/Vec::|vec!|Box::|\.lock\(|sleep\(/u.test(body),'DSP callback allocation/wait');}
 return {input:'Platform stream and explicit host permit; Audio CPU recording',output:'Audio fixed compact-room-binaural/1',world:'intent only',qualification:'FUNCTIONAL_ONLY'};
}
export function advancedAudioControls(){
 const mutations:[string,string,string,string][]=obligations.map(([name,path,needle])=>[name,path,needle,'REMOVED_N13_07_GUARD']);
 mutations.push(['conversion-allocation',driver,'letmutblock=[0f32;512];','let_=Vec::new();letmutblock=[0f32;512];']);
 mutations.push(['conversion-wait',driver,'letmutblock=[0f32;512];','sleep(1);letmutblock=[0f32;512];']);
 mutations.push(['capture-callback-wait',input,'samples.try_lock()','samples.lock()']);
 mutations.push(['capture-callback-allocation',input,'fn push(&self,samples:&[f32])'.replaceAll(' ',''),'fnpush(&self,samples:&[f32]){let_=Vec::new();}fnunused()']);
 mutations.push(['dsp-allocation','crates/servers/audio/src/advanced.rs','self.dirty=true;self.delay[self.cursor]=mono;','let_=Vec::new();self.dirty=true;self.delay[self.cursor]=mono;']);
 return mutations.map(([name,path,needle,replacement])=>{const original=clean(read(path)),changed=original.replace(needle,replacement);assert.notEqual(changed,original,name);assert.throws(()=>validateAdvancedAudioBoundaries(p=>p===path?changed:read(p)),Error,name);return 'audio-advanced-'+name;});
}
