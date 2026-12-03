use super::*;
#[derive(Default)] struct Hardware {sink:Option<Arc<dyn InputSink>>,active:bool,retired:usize,fail_retire:bool}
struct Backend(Arc<Mutex<Hardware>>);
struct Stream(Arc<Mutex<Hardware>>,InputPermit);
impl InputStream for Stream {fn retire(&mut self)->Result<(),String>{self.1.revoke();let mut h=self.0.lock().unwrap();if h.fail_retire{return Err("RETIRE_FAILURE".into());}h.active=false;h.retired+=1;Ok(())}}
impl InputBackend for Backend {
    type Stream=Stream;
    fn inventory(&mut self)->Result<Vec<ai_game_platform_api::audio::EndpointInfo>,String>{Ok(vec![])}
    fn format(&self,key:&str)->Result<StreamFormat,String>{if key=="input:missing"{Err("NATIVE_AUDIO_INPUT_UNKNOWN".into())}else{Ok(StreamFormat{channels:2,sample_rate:8000})}}
    fn start(&mut self,_:&str,_:StreamFormat,permit:InputPermit,sink:Arc<dyn InputSink>)->Result<Stream,String>{let mut h=self.0.lock().unwrap();assert!(!h.active);h.active=true;h.sink=Some(sink);Ok(Stream(self.0.clone(),permit))}
}
fn setup()->(InputServer<Backend>,Arc<Mutex<Hardware>>){let h=Arc::new(Mutex::new(Hardware::default()));(InputServer::new(Backend(h.clone())),h)}
fn sink(h:&Arc<Mutex<Hardware>>)->Arc<dyn InputSink>{h.lock().unwrap().sink.as_ref().unwrap().clone()}
#[test] fn capture_failed_retirement_keeps_owner_and_blocks_switch_until_retry(){
    let(mut s,h)=setup();s.begin("input:a",InputPermit::granted(),1).unwrap();h.lock().unwrap().fail_retire=true;
    assert!(s.cancel().is_err());assert!(s.recording.is_some());assert!(s.begin("input:b",InputPermit::granted(),1).is_err());assert!(h.lock().unwrap().active);
    h.lock().unwrap().fail_retire=false;s.cancel().unwrap();assert!(!h.lock().unwrap().active);assert!(s.recording.is_none());
}
#[test] fn capture_denial_generation_switch_cancel_and_owner_drop(){
    let(mut s,h)=setup();let denied=InputPermit::granted();denied.revoke();assert!(s.begin("input:a",denied,2).unwrap_err().contains("PERMISSION_DENIED"));assert!(!h.lock().unwrap().active);
    assert_eq!(s.begin("input:a",InputPermit::granted(),2).unwrap(),1);let old=sink(&h);old.push(&[0.25,-0.25]);assert_eq!(s.pump().unwrap(),1);
    assert!(s.begin("input:missing",InputPermit::granted(),2).is_err());assert!(!h.lock().unwrap().active);old.push(&[1.,1.]);
    assert_eq!(s.begin("input:b",InputPermit::granted(),2).unwrap(),2);old.push(&[1.,1.]);assert_eq!(s.pump().unwrap(),0);sink(&h).push(&[0.5,-0.5]);let clip=s.finish().unwrap();assert_eq!(clip.samples,vec![0.5,-0.5]);assert_eq!(clip.generation,2);let wav=clip.wav_pcm16().unwrap();assert_eq!(&wav[..4],b"RIFF");assert_eq!(wav.len(),48);assert_eq!(&wav[40..44],&4u32.to_le_bytes());
    s.begin("input:a",InputPermit::granted(),1).unwrap();let last=sink(&h);drop(s);assert!(!h.lock().unwrap().active);last.push(&[1.,1.]);
}
#[test] fn capture_overflow_permission_revocation_invalid_pcm_and_duration_fail_closed(){
    for case in 0..5 {let(mut s,h)=setup();let permit=InputPermit::granted();s.begin("input:a",permit.clone(),1).unwrap();let callback=sink(&h);
        match case {0=>callback.push(&vec![0.;32002]),1=>{permit.revoke();callback.push(&[0.,0.]);},2=>callback.push(&[f32::NAN,0.]),3=>callback.push(&[0.]),_=>{callback.push(&vec![0.;16000]);s.pump().unwrap();callback.push(&[0.,0.]);}}
        assert!(s.pump().is_err());assert!(s.finish().is_err());assert!(!permit.live());assert!(s.failure().is_some());s.cancel().unwrap();assert!(!h.lock().unwrap().active);
    }
}
#[test] fn capture_busy_callback_never_waits_and_clip_bounds_are_independent(){
    let(mut s,_)=setup();s.begin("input:a",InputPermit::granted(),1).unwrap();let buffer=s.recording.as_ref().unwrap().buffer.clone();let held=buffer.samples.lock().unwrap();buffer.push(&[1.,1.]);assert_eq!(buffer.reason(),Some(InputFailure::Overflow));drop(held);s.cancel().unwrap();
    let invalid=RecordingClip{format:StreamFormat{channels:0,sample_rate:48000},samples:vec![],generation:1};assert!(invalid.wav_pcm16().is_err());
}

#[test] fn discrete_multichannel_pcm16_wav_preserves_channel_order_and_legacy_header(){
    for channels in 1..=8 {
        let samples:Vec<f32>=(0..channels*3).map(|n|n as f32/32.).collect();
        let c=RecordingClip{format:StreamFormat{channels,sample_rate:16000},samples:samples.clone(),generation:1};let wav=c.wav_pcm16().unwrap();let head=if channels>2{68}else{44};
        assert_eq!(wav.len(),head+samples.len()*2);assert_eq!(u32::from_le_bytes(wav[4..8].try_into().unwrap())as usize,wav.len()-8);
        assert_eq!(&wav[22..24],&channels.to_le_bytes());assert_eq!(&wav[head-8..head-4],b"data");
        if channels>2{assert_eq!(&wav[16..20],&40u32.to_le_bytes());assert_eq!(&wav[20..22],&0xfffeu16.to_le_bytes());assert_eq!(&wav[36..40],&[22,0,16,0]);assert_eq!(&wav[40..44],&[0;4]);assert_eq!(&wav[44..60],&[1,0,0,0,0,0,16,0,128,0,0,170,0,56,155,113]);}
        else{assert_eq!(&wav[16..20],&16u32.to_le_bytes());assert_eq!(&wav[20..22],&1u16.to_le_bytes());}
        let decoded:Vec<i16>=wav[head..].chunks_exact(2).map(|b|i16::from_le_bytes(b.try_into().unwrap())).collect();assert_eq!(decoded,samples.iter().map(|s|(s*32767.).round()as i16).collect::<Vec<_>>());
    }
    for (channels,samples) in [(9,vec![0.;9]),(6,vec![0.;7]),(6,vec![f32::NAN;6])]{assert!(RecordingClip{format:StreamFormat{channels,sample_rate:16000},samples,generation:1}.wav_pcm16().is_err());}
}
