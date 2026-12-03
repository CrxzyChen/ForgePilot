//! Explicit source-debug process adapter. Control never waits behind a paused Tick.
use super::*;
use ai_game_runtime::script_debug::{ScriptDebugger,ModuleMap,Configuration,VERSION};
use std::sync::{Arc,Mutex,mpsc};
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Envelope {script_debug:Control}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Control {version:String,id:u64,session:String,revision:String,action:String,stop:Option<u64>,modules:Option<Vec<ModuleMap>>,configuration:Option<Configuration>}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct ProgressEnvelope {script_progress:ProgressControl}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProgressControl {version:String,id:u64,session:String,revision:String,stop:u64}
fn debug_frame(output:&Arc<Mutex<io::BufWriter<io::Stdout>>>,value:Value)->io::Result<()> {
 let mut out=output.lock().unwrap();serde_json::to_writer(&mut *out,&json!({"scriptDebug":value}))?;out.write_all(b"\n")?;out.flush()
}
pub(super) fn serve()->io::Result<()> {
 let output=Arc::new(Mutex::new(io::BufWriter::with_capacity(REPLY_BUFFER_BYTES,io::stdout())));
 let selected:Arc<Mutex<Option<ScriptDebugger>>>=Arc::default();
 let (send,receive)=mpsc::sync_channel(1);
 let reader_owner=selected.clone();let writer=output.clone();
 std::thread::spawn(move||{
  let mut input=io::stdin().lock();
  loop {
   let frame=match read_frame(&mut input,268_435_456){Ok(v)if !v.is_empty()&&v.len()<=268_435_456=>v,_=>break};
   if frame.starts_with(b"{\"scriptProgress\":"){
    if frame.len()>32768{break;}
    let control=match serde_json::from_slice::<ProgressEnvelope>(&frame){Ok(v)=>v.script_progress,Err(_)=>break};
    let result=(||{
     if control.version!=ai_game_runtime::script_debug::progress::CAPTURE_VERSION||control.id==0{return Err(error("SCRIPT_DEBUG_PROGRESS_PROTOCOL","Invalid capture envelope."));}
     let debug=reader_owner.lock().unwrap().clone().ok_or_else(||error("SCRIPT_DEBUG_CLOSED","No admitted debug session."))?;
     if !debug.matches(&control.session,&control.revision){return Err(error("SCRIPT_DEBUG_STALE_SESSION","Debug session changed."));}
     debug.capture_progress(control.stop)
    })();
    let reply=match result{Ok(value)=>json!({"id":control.id,"ok":true,"result":value}),Err(e)=>json!({"id":control.id,"ok":false,"error":e})};
    let mut out=writer.lock().unwrap();
    if serde_json::to_writer(&mut *out,&json!({"scriptProgress":reply})).is_err()||out.write_all(b"\n").is_err()||out.flush().is_err(){break;}
   } else if frame.starts_with(b"{\"scriptDebug\":"){
    if frame.len()>4*1024*1024{break;}
    let control=match serde_json::from_slice::<Envelope>(&frame){Ok(v)=>v.script_debug,Err(_)=>break};
    if control.modules.is_none()&&frame.len()>256*1024{break;}
    let result=(||{
     if control.version!=VERSION||control.id==0{return Err(error("SCRIPT_DEBUG_PROTOCOL","Invalid debug envelope."));}
     let debug=reader_owner.lock().unwrap().clone().ok_or_else(||error("SCRIPT_DEBUG_CLOSED","No admitted debug session."))?;
     if !debug.matches(&control.session,&control.revision){return Err(error("SCRIPT_DEBUG_STALE_SESSION","Debug session changed."));}
     if control.action!="configure"&&(control.modules.is_some()||control.configuration.is_some()) {return Err(error("SCRIPT_DEBUG_ARGUMENT","Unexpected debug configuration."));}
     match control.action.as_str(){
      "read" if control.stop.is_none()=>Ok(debug.snapshot()),
      "configure" if control.stop.is_none()=>debug.configure(control.modules,control.configuration.ok_or_else(||error("SCRIPT_DEBUG_CONFIG","Missing configuration."))?),
      "abort" if control.stop.is_none()=>{debug.abort();Ok(debug.snapshot())},
      "commit_tick"=>debug.commit_tick(control.stop.ok_or_else(||error("SCRIPT_DEBUG_STALE_STOP","Missing stop identity."))?),
      "continue"|"step"=>debug.control(&control.action,control.stop.ok_or_else(||error("SCRIPT_DEBUG_STALE_STOP","Missing stop identity."))?),
      _=>Err(error("SCRIPT_DEBUG_COMMAND","Unknown or invalid control."))
     }
    })();
    let reply=match result{Ok(value)=>json!({"id":control.id,"ok":true,"result":value}),Err(e)=>json!({"id":control.id,"ok":false,"error":e})};
    if debug_frame(&writer,reply).is_err(){break;}
   } else if send.try_send(frame).is_err(){break;}
  }
  if let Some(debug)=reader_owner.lock().unwrap().as_ref(){debug.abort();}
 });
 let mut connection=Connection{schedule:Default::default(),input_actions:InputDeclarations::new(),session:None,identity:None,pose_trace_remaining:0,compound_trace_remaining:0,compound_trace_after_tick:0};
 let mut reply_frame=ReplyFrame{bytes:Vec::with_capacity(REPLY_BUFFER_BYTES)};
 for frame in receive {
  let mut binary=false;let mut opened=false;let mut world_open=false;
  let result=serde_json::from_slice::<Request>(&frame).map_err(|e|error("SDK_REQUEST_INVALID",e)).and_then(|r|{
   if matches!(r.command,Command::Restore{..}|Command::RestorePhysics{..}|Command::ReplaceScene{..}|Command::Checkpoint{..}|Command::CheckpointPhysics{..}){return Err(error("SCRIPT_DEBUG_RESTART_REQUIRED","Debug source is not a persisted or cross-scene source. Restart from saved authoring."));}
   binary=matches!(&r.command,Command::AdvanceController{delivery:Some(PoseDelivery::LayoutBinaryF64),..});
   opened=matches!(&r.command,Command::Open{..}|Command::OpenDebugProgress{..}|Command::OpenDebugWorld{..});world_open=matches!(&r.command,Command::OpenDebugWorld{..});
   if r.protocol!=PROTOCOL{return Err(error("SDK_PROTOCOL_INVALID","unsupported protocol"));}
   match r.command {Command::OpenDebugWorld{candidate}=>script_debug_world::open(&mut connection,candidate).map(ProcessReply::Value),
    Command::CaptureDebugWorld{session,revision,stop}=>{connection.check(&session,&revision)?;serde_json::to_value(connection.session.as_ref().unwrap().capture_debug_world(stop)?).map(ProcessReply::Value).map_err(|e|error("SDK_RESPONSE_INVALID",e))},
    Command::OpenDebugProgress{candidate}=>script_debug_progress::open(&mut connection,candidate).map(ProcessReply::Value),command=>connection.execute_typed(Request{protocol:r.protocol,command})}
  }).and_then(|value|{
   if opened {
    let writer=output.clone();
    let emit=move|snapshot|{let _=debug_frame(&writer,json!({"event":snapshot}));};
    let debug=if world_open {connection.session.as_mut().unwrap().install_world_debug(emit)?}else{connection.session.as_mut().unwrap().install_script_debug(emit)?};
    connection.schedule.install_debug_clock(debug.clone());
    *selected.lock().unwrap()=Some(debug);
   }
   Ok(value)
  });
  write_reply_mode(&mut *output.lock().unwrap(),&mut reply_frame,result,false,binary)?;
 }
 Ok(())
}
