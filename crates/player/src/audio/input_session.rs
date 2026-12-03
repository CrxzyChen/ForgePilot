//! Trusted Host authority and lifecycle. Audio owns all PCM and stream generations.
use ai_game_audio::input::InputServer;
use ai_game_platform_api::audio::input::{InputBackend,InputPermit};
use ai_game_platform_drivers::audio::input::NativeInputs;
use serde::Deserialize;
use serde_json::{Value,json};
use std::{ffi::OsString,time::{Duration,Instant}};

#[derive(Debug,Deserialize)]
#[serde(tag="kind",rename_all="kebab-case",deny_unknown_fields)]
pub(crate) enum Command { Inventory, Start{endpoint:String}, Status, Finish, Cancel }
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request {pub version:String,pub command:Command}
pub(crate) struct Pending {pub request:Request,pub reply:std::sync::mpsc::SyncSender<Result<Value,String>>}
pub(crate) fn submit(proxy:&winit::event_loop::EventLoopProxy<crate::scheduling_probe::ProbeEvent>,request:Request)->Result<Value,String>{
    let(reply,rx)=std::sync::mpsc::sync_channel(1);
    proxy.send_event(crate::scheduling_probe::ProbeEvent::AudioInput(Pending{request,reply})).map_err(|_|"AUDIO_INPUT_HOST_CLOSED")?;
    rx.recv_timeout(Duration::from_secs(5)).map_err(|_|"AUDIO_INPUT_HOST_TIMEOUT".to_owned())?
}
pub(crate) fn selected(args:&[OsString])->Result<Option<Duration>,String>{
    let count=args.iter().filter(|s|*s=="--allow-microphone-ms").count();
    if count==0{return Ok(None);}
    let ms=args.iter().position(|s|s=="--allow-microphone-ms").and_then(|i|args.get(i+1)).and_then(|s|s.to_str()).and_then(|s|s.parse::<u64>().ok()).filter(|n|(1..=2000).contains(n));
    if count!=1||ms.is_none(){return Err("AUDIO_INPUT_CONSENT_ARGUMENT".into());}
    Ok(ms.map(Duration::from_millis))
}
fn identity()->Result<String,String>{ai_game_runtime::admission::session_id().map_err(|_|"AUDIO_INPUT_ID".into())}
pub(crate) type NativeSession=Session<NativeInputs>;
impl Default for NativeSession {fn default()->Self{Self::new(NativeInputs::new(identity),None)}}
pub(crate) struct Session<B:InputBackend> {
    input:InputServer<B>, budget:Option<Duration>, deadline:Option<Instant>, closed:bool,
    generation:u64, frames:usize, channels:u16, sample_rate:u32,
    status:&'static str, error:Option<String>, retirements:u64,
}
impl<B:InputBackend> Session<B> {
    fn new(backend:B,budget:Option<Duration>)->Self{Self{input:InputServer::new(backend),budget,deadline:None,closed:false,generation:0,frames:0,channels:0,sample_rate:0,status:"idle",error:None,retirements:0}}
    pub(crate) fn authorize(&mut self,budget:Option<Duration>){self.budget=budget;}
    fn permitted(&self)->bool{!self.closed&&self.budget.is_some()&&self.deadline.is_none_or(|t|Instant::now()<t)}
    fn observe(&mut self){if let Some((g,f,n))=self.input.recording(){self.generation=g;self.frames=n;self.channels=f.channels;self.sample_rate=f.sample_rate;}}
    pub(crate) fn report(&self)->Value{json!({"version":"audio-input-state/1","generation":self.generation,"active":self.input.recording().is_some(),"frames":self.frames,"channels":self.channels,"sampleRate":self.sample_rate,"status":self.status,"error":self.error,"retirements":self.retirements})}
    pub(crate) fn terminal(&self)->Option<Value>{self.budget.map(|_|self.report())}
    pub(crate) fn active(&self)->bool{self.input.recording().is_some()}
    pub(crate) fn poll(&mut self)->Result<(),String>{
        if !self.active(){return Ok(());}
        if let Err(error)=self.input.pump(){self.error.get_or_insert(error);return self.cancel("failed");}
        self.observe();Ok(())
    }
    fn cancel(&mut self,reason:&'static str)->Result<(),String>{
        self.observe();let active=self.active();
        self.input.cancel()?;
        if active{self.retirements+=1;self.status=reason;}
        Ok(())
    }
    pub(crate) fn retire(&mut self,reason:&'static str)->Result<(),String>{
        // Replacing/closing a scene invalidates unused consent too. Loading cannot regrant it.
        self.closed=true;self.cancel(reason)
    }
    pub(crate) fn execute(&mut self,r:Request)->Result<Value,String>{
        if r.version!="audio-input-control/1"{return Err("AUDIO_INPUT_HOST_VERSION".into());}
        self.poll()?;
        match r.command {
            Command::Status=>{},
            Command::Inventory=>{
                if !self.permitted(){return Err("NATIVE_AUDIO_INPUT_PERMISSION_DENIED".into());}
                let endpoints=self.input.inventory()?;let mut value=self.report();
                value["endpoints"]=json!(endpoints.iter().map(|e|json!({"key":e.key,"label":e.label,"default":e.is_default,"available":e.available})).collect::<Vec<_>>());return Ok(value);
            }
            Command::Start{endpoint}=>{
                if !self.permitted(){return Err("NATIVE_AUDIO_INPUT_PERMISSION_DENIED".into());}
                if endpoint.is_empty()||endpoint.len()>128{return Err("AUDIO_INPUT_HOST_ENDPOINT".into());}
                self.cancel("switched")?;
                let inventory=self.input.inventory()?;
                let key=if endpoint=="default"{
                    let mut defaults=inventory.iter().filter(|e|e.is_default&&e.available);
                    let first=defaults.next().ok_or("NATIVE_AUDIO_INPUT_DEFAULT_UNAVAILABLE")?;
                    if defaults.next().is_some(){return Err("NATIVE_AUDIO_INPUT_DEFAULT_AMBIGUOUS".into());}first.key.as_str()
                }else{inventory.iter().find(|e|e.key==endpoint&&e.available).ok_or("NATIVE_AUDIO_INPUT_UNKNOWN")?.key.as_str()};
                let deadline=*self.deadline.get_or_insert_with(||Instant::now()+self.budget.unwrap());
                self.input.begin(key,InputPermit::granted_until(deadline),2)?;
                self.error=None;self.status="recording";self.observe();
            }
            Command::Finish=>{
                let clip=self.input.finish()?;self.generation=clip.generation;self.frames=clip.samples.len()/clip.format.channels as usize;
                self.channels=clip.format.channels;self.sample_rate=clip.format.sample_rate;drop(clip);
                self.retirements+=1;self.status="finished";
            }
            Command::Cancel=>self.cancel("cancelled")?,
        }
        Ok(self.report())
    }
}

#[cfg(test)]
#[path="input_session_tests.rs"]
mod tests;
