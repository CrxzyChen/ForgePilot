//! Trusted Host composition: consent and display handoff, never pixels in World.
use ai_game_media::Media;
use ai_game_platform_api::{camera::{Format,Permit},files::Files};
use ai_game_platform_drivers::{camera::Cameras,files::NativeFiles};
use serde::Deserialize;
use serde_json::{Value,json};
use std::{ffi::OsString,path::PathBuf,sync::mpsc::{self,Receiver,TryRecvError},time::{Duration,Instant}};
#[derive(Deserialize)]
#[serde(tag="kind",rename_all="kebab-case",deny_unknown_fields)]
pub(crate) enum Command { Status{},Capabilities{},Inventory{},Camera{endpoint:String,width:u32,height:u32,fps:u32},Video{path:String},Pause{},Resume{},Seek{frame:usize},Stop{} }
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request{pub version:String,pub command:Command}
pub(crate) struct Pending{pub request:Request,pub reply:mpsc::SyncSender<Result<Value,String>>}
pub(crate) fn submit(proxy:&winit::event_loop::EventLoopProxy<crate::scheduling_probe::ProbeEvent>,request:Request)->Result<Value,String>{let(tx,rx)=mpsc::sync_channel(1);proxy.send_event(crate::scheduling_probe::ProbeEvent::Media(Pending{request,reply:tx})).map_err(|_|"MEDIA_HOST_CLOSED")?;rx.recv_timeout(Duration::from_secs(10)).map_err(|_|"MEDIA_HOST_TIMEOUT".to_owned())?}
pub(crate) struct Session {
    media:Media<Cameras>,started:Instant,budget:Option<Duration>,deadline:Option<Instant>,root:Option<PathBuf>,closed:bool,retired:bool,touched:bool,
    pending:Option<Receiver<Result<Value,String>>>,sent_generation:u64,gpu:Value,error:Option<String>,
}
#[cfg(test)] mod tests {
    use super::*;
    fn request(command:Value)->Request{serde_json::from_value(json!({"version":"media-control/1","command":command})).unwrap()}
    #[test]fn untrusted_arguments_never_grant_device_or_video_access(){
        let mut session=Session::default();
        assert_eq!(session.execute(request(json!({"kind":"inventory"}))).unwrap_err(),"CAMERA_PERMISSION_DENIED");
        assert_eq!(session.execute(request(json!({"kind":"camera","endpoint":"camera:test","width":320,"height":240,"fps":30}))).unwrap_err(),"CAMERA_PERMISSION_DENIED");
        assert_eq!(session.execute(request(json!({"kind":"video","path":"file.bin"}))).unwrap_err(),"MEDIA_ROOT_REQUIRED");
        assert!(serde_json::from_value::<Request>(json!({"version":"media-control/1","command":{"kind":"inventory","allow":true}})).is_err());
        for kind in ["status","capabilities","inventory","pause","resume","stop"] {
            assert!(serde_json::from_value::<Request>(json!({"version":"media-control/1","command":{"kind":kind,"allow":true}})).is_err(),"{kind}");
            assert!(serde_json::from_value::<Request>(json!({"version":"media-control/1","command":{"kind":kind}})).is_ok(),"{kind}");
        }
        assert!(!session.report()["active"].as_bool().unwrap());assert_eq!(session.report()["frames"],0);
    }
    #[test]fn permission_is_bounded_not_renewed_and_scene_retirement_revokes_unused_consent(){
        let mut s=Session::default();for args in [vec!["--allow-camera-ms","2001"],vec!["--allow-camera-ms","0"],vec!["--allow-camera-ms","1","--allow-camera-ms","1"]]{assert!(s.configure(&args.into_iter().map(OsString::from).collect::<Vec<_>>()).is_err());}
        s.configure(&["--allow-camera-ms".into(),"2000".into()]).unwrap();let first=s.permit(true).unwrap();let deadline=s.deadline;assert!(first.live());let _=s.permit(true).unwrap();assert_eq!(s.deadline,deadline);
        s.retire("scene-replaced",None,None).unwrap();assert!(s.permit(true).is_err());assert_eq!(s.execute(request(json!({"kind":"video","path":"file.bin"}))).unwrap_err(),"MEDIA_SCENE_RETIRED");
    }
}
impl Default for Session {fn default()->Self{Self{media:Media::new(Cameras::default()),started:Instant::now(),budget:None,deadline:None,root:None,closed:false,retired:false,touched:false,pending:None,sent_generation:0,gpu:json!({"ready":false}),error:None}}}
impl Session {
    pub(crate) fn configure(&mut self,args:&[OsString])->Result<(),String>{
        for flag in ["--allow-camera-ms","--media-root"]{
            let indices:Vec<_>=args.iter().enumerate().filter(|(_,s)|*s==flag).map(|(i,_)|i).collect();if indices.len()>1{return Err("MEDIA_HOST_ARGUMENT".into());}
            if let Some(i)=indices.first(){let value=args.get(i+1).ok_or("MEDIA_HOST_ARGUMENT")?;
                if flag=="--allow-camera-ms"{let ms=value.to_str().and_then(|s|s.parse::<u64>().ok()).filter(|ms|(1..=2000).contains(ms)).ok_or("CAMERA_CONSENT_ARGUMENT")?;self.budget=Some(Duration::from_millis(ms));}
                else {self.root=Some(NativeFiles::canonicalize(std::path::Path::new(value)).map_err(|_|"MEDIA_ROOT_INVALID")?);}
            }
        }Ok(())
    }
    fn now(&self)->u64{self.started.elapsed().as_micros().min(u64::MAX as u128)as u64}
    fn permit(&mut self,start:bool)->Result<Permit,String>{
        if self.closed{return Err("CAMERA_PERMISSION_DENIED".into());}let budget=self.budget.ok_or("CAMERA_PERMISSION_DENIED")?;
        let deadline=if start{*self.deadline.get_or_insert_with(||Instant::now()+budget)}else{self.deadline.unwrap_or_else(||Instant::now()+budget)};
        let permit=Permit::until(deadline);if !permit.live(){return Err("CAMERA_PERMISSION_DENIED".into());}Ok(permit)
    }
    pub(crate) fn execute(&mut self,r:Request)->Result<Value,String>{
        if r.version!="media-control/1"{return Err("MEDIA_HOST_VERSION".into());}self.touched=true;
        match r.command {
            Command::Status{}=>{},
            Command::Capabilities{}=>{let mut v=self.report();v["capabilities"]=json!({"camera":ai_game_platform_drivers::camera::supported(),"video":"AGMJPEG1","xr":"UNSUPPORTED","guest":false});return Ok(v);},
            Command::Inventory{}=>{let permit=self.permit(false)?;let endpoints=self.media.inventory(&permit)?;let mut v=self.report();v["endpoints"]=json!(endpoints.iter().map(|e|json!({"key":e.key,"label":e.label})).collect::<Vec<_>>());return Ok(v);},
            Command::Camera{endpoint,width,height,fps}=>{if endpoint.is_empty()||endpoint.len()>128{return Err("CAMERA_ENDPOINT_INVALID".into());}let permit=self.permit(true)?;self.media.camera(&endpoint,Format{width,height,fps},permit)?;},
            Command::Video{path}=>{
                if self.closed{return Err("MEDIA_SCENE_RETIRED".into());}let root=self.root.as_ref().ok_or("MEDIA_ROOT_REQUIRED")?;
                if path.is_empty()||path.len()>240||path.contains('\\')||path.split('/').any(|p|p.is_empty()||p=="."||p==".."||p.contains(':')){return Err("MEDIA_PATH_INVALID".into());}
                let file=NativeFiles::canonicalize(&root.join(path)).map_err(|_|"MEDIA_FILE_UNAVAILABLE")?;if !file.starts_with(root){return Err("MEDIA_PATH_ESCAPE".into());}
                let bytes=NativeFiles::read(&file,ai_game_media::video::MAX_ENCODED as u64).map_err(|_|"MEDIA_FILE_READ")?.ok_or("MEDIA_FILE_UNAVAILABLE")?;
                self.media.video(bytes,self.now())?;
            },
            Command::Pause{}=>self.media.pause(self.now())?,Command::Resume{}=>self.media.resume(self.now())?,Command::Seek{frame}=>self.media.seek(frame,self.now())?,Command::Stop{}=>self.media.retire("stopped")?,
        }Ok(self.report())
    }
    pub(crate) fn report(&self)->Value{let(status,generation,frames,overwritten)=self.media.status();json!({"version":"media-state/1","status":status,"generation":generation,"frames":frames,"overwritten":overwritten,"active":self.media.active(),"gpu":self.gpu,"error":self.error})}
    pub(crate) fn terminal(&self)->Option<Value>{self.touched.then(||self.report())}
    pub(crate) fn active(&self)->bool{self.media.active()||self.pending.is_some()||self.sent_generation!=self.media.generation()}
    fn acknowledge(&mut self,wait:bool)->Result<(),String>{
        if let Some(rx)=self.pending.as_ref(){
            let value=if wait{Some(rx.recv_timeout(Duration::from_secs(5)).map_err(|_|"MEDIA_GPU_RETIRE_TIMEOUT".to_owned())?)}else{match rx.try_recv(){Ok(v)=>Some(v),Err(TryRecvError::Empty)=>None,Err(TryRecvError::Disconnected)=>return Err("MEDIA_GPU_OWNER_CLOSED".into())}};
            if let Some(value)=value{self.pending=None;self.gpu=value?;}
        }Ok(())
    }
    pub(crate) fn pump(&mut self,owner:Option<&mut crate::render_service_owner::RenderOwner>)->Result<(),String>{
        if self.retired||!self.touched{return Ok(());}self.acknowledge(false)?;
        if let Err(error)=self.media.poll(self.now()){self.error.get_or_insert(error);self.media.retire("failed")?;}
        if self.pending.is_some(){return Ok(());}let Some(owner)=owner else{return Ok(());};
        let generation=self.media.generation();let frame=self.media.take();if frame.is_some()||generation!=self.sent_generation{self.pending=Some(owner.media(frame,generation)?);self.sent_generation=generation;}Ok(())
    }
    pub(crate) fn retire(&mut self,reason:&'static str,owner:Option<&mut crate::render_service_owner::RenderOwner>,output:Option<&mut crate::render_output::Output>)->Result<(),String>{
        // Cancellation and final close converge here. Only proven completion is idempotent.
        if self.retired{return Ok(());}self.closed=true;if !self.touched{self.retired=true;return Ok(());}let source=self.media.retire(reason);let acknowledgement=self.acknowledge(true);
        let generation=self.media.generation();let gpu=if let Some(owner)=owner{match owner.media(None,generation){Ok(rx)=>{self.pending=Some(rx);self.acknowledge(true)},Err(e)=>Err(e)}}else if let Some(output)=output{let result=output.server.media_clear(generation);self.gpu=output.server.media_observation();result}else{Ok(())};
        self.sent_generation=generation;let result=source.and(acknowledgement).and(gpu);self.retired=result.is_ok();result
    }
}
