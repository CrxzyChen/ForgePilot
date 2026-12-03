use super::*;
use ai_game_platform_api::audio::{StreamFormat,EndpointInfo,input::{InputSink,InputStream}};
use std::sync::{Arc,Mutex};
#[derive(Default)] struct Hardware{sink:Option<Arc<dyn InputSink>>,opens:usize,inventory:usize,active:bool,fail:bool}
struct Backend(Arc<Mutex<Hardware>>);
struct Stream(Arc<Mutex<Hardware>>,InputPermit);
impl InputStream for Stream{fn retire(&mut self)->Result<(),String>{self.1.revoke();let mut h=self.0.lock().unwrap();if h.fail{return Err("RETIRE_FAILED".into());}h.active=false;Ok(())}}
impl InputBackend for Backend{
 type Stream=Stream;
 fn inventory(&mut self)->Result<Vec<EndpointInfo>,String>{self.0.lock().unwrap().inventory+=1;Ok(vec![EndpointInfo{key:"mic:1".into(),label:"six discrete channels".into(),is_default:true,available:true}])}
 fn format(&self,_:&str)->Result<StreamFormat,String>{Ok(StreamFormat{channels:6,sample_rate:16000})}
 fn start(&mut self,_:&str,_:StreamFormat,p:InputPermit,s:Arc<dyn InputSink>)->Result<Stream,String>{let mut h=self.0.lock().unwrap();assert!(!h.active);h.active=true;h.opens+=1;h.sink=Some(s);Ok(Stream(self.0.clone(),p))}
}
fn setup(allow:bool)->(Session<Backend>,Arc<Mutex<Hardware>>){let h=Arc::new(Mutex::new(Hardware::default()));(Session::new(Backend(h.clone()),allow.then_some(Duration::from_secs(2))),h)}
fn request(c:Command)->Request{Request{version:"audio-input-control/1".into(),command:c}}
fn start()->Request{request(Command::Start{endpoint:"default".into()})}
#[test]fn host_denial_does_not_enumerate_or_open_and_content_cannot_grant(){
 let(mut s,h)=setup(false);assert!(s.execute(start()).unwrap_err().contains("PERMISSION_DENIED"));assert!(s.execute(request(Command::Inventory)).is_err());
 assert_eq!(h.lock().unwrap().inventory,0);assert_eq!(h.lock().unwrap().opens,0);
 assert!(serde_json::from_value::<Request>(json!({"version":"audio-input-control/1","allow":true,"command":{"kind":"start","endpoint":"default"}})).is_err());
 for args in [vec!["--allow-microphone-ms","0"],vec!["--allow-microphone-ms","2001"],vec!["--allow-microphone-ms","1","--allow-microphone-ms","1"]]{assert!(selected(&args.into_iter().map(OsString::from).collect::<Vec<_>>()).is_err());}
 assert_eq!(selected(&[]).unwrap(),None);assert_eq!(selected(&["--allow-microphone-ms".into(),"2000".into()]).unwrap(),Some(Duration::from_secs(2)));
}
#[test]fn host_scene_retirement_erases_pcm_blocks_late_callbacks_and_never_restores_consent(){
 for reason in ["scene-replaced","scene-exit"]{
  let(mut s,h)=setup(true);s.execute(start()).unwrap();let late=h.lock().unwrap().sink.clone().unwrap();late.push(&[0.1;12]);s.poll().unwrap();
  assert_eq!(s.report()["frames"],2);s.retire(reason).unwrap();assert!(!h.lock().unwrap().active);late.push(&[0.2;12]);
  assert!(!s.active());assert_eq!(s.report()["status"],reason);assert_eq!(s.report()["retirements"],1);assert!(s.execute(start()).is_err());assert_eq!(h.lock().unwrap().opens,1);
 }
}
#[test]fn host_finish_switch_and_failed_retirement_preserve_single_owner_and_deadline(){
 let(mut s,h)=setup(true);s.execute(start()).unwrap();let deadline=s.deadline;h.lock().unwrap().sink.clone().unwrap().push(&[0.1;18]);
 let done=s.execute(request(Command::Finish)).unwrap();assert_eq!(done["frames"],3);assert!(!h.lock().unwrap().active);
 s.execute(start()).unwrap();assert_eq!(s.deadline,deadline);assert_eq!(s.report()["generation"],2);
 h.lock().unwrap().fail=true;assert!(s.retire("scene-exit").is_err());assert!(s.active());assert!(s.execute(start()).is_err());assert_eq!(h.lock().unwrap().opens,2);
 h.lock().unwrap().fail=false;s.retire("scene-exit").unwrap();assert!(!s.active());assert!(!h.lock().unwrap().active);
 let(mut s,h)=setup(true);s.execute(start()).unwrap();s.deadline=Some(Instant::now()-Duration::from_secs(1));assert!(s.execute(start()).is_err());assert_eq!(h.lock().unwrap().opens,1);s.retire("scene-exit").unwrap();
}
