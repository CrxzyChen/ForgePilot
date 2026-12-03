//! Explicit host entry for input functionality. Never selected from a project or SDK.
use ai_game_audio::input::InputServer;
use ai_game_platform_api::audio::input::InputPermit;
use ai_game_platform_drivers::audio::input::NativeInputs;
use serde_json::{json,Value};
use std::time::{Duration,Instant};
type Input=InputServer<NativeInputs>;
fn identity()->Result<String,String>{ai_game_runtime::admission::session_id().map_err(|_|"AUDIO_INPUT_ID".into())}
fn pump(input:&mut Input,millis:u64)->Result<usize,String>{let start=Instant::now();let mut frames=0;while start.elapsed()<Duration::from_millis(millis){std::thread::sleep(Duration::from_millis(5));frames=input.pump()?;}Ok(frames)}
pub(crate) fn run(allow:bool)->Value {
    let mut input=Input::new(NativeInputs::new(identity));
    let denied=InputPermit::granted();denied.revoke();let refusal=input.begin("input:unselected",denied,1).err();
    if !allow{return json!({"version":"audio-input-check/1","status":"DENIED_WITHOUT_CONSENT","refusal":refusal,"capturedFrames":0});}
    let endpoints=match input.inventory(){Ok(e)=>e,Err(e)=>return json!({"status":"UNAVAILABLE","error":e,"refusal":refusal})};
    let devices:Vec<_>=endpoints.iter().map(|e|json!({"key":e.key,"label":e.label,"available":e.available,"default":e.is_default})).collect();
    let Some(first)=endpoints.iter().find(|e|e.is_default&&e.available).or_else(||endpoints.iter().find(|e|e.available))else{return json!({"status":"NO_INPUT_ENDPOINT","devices":devices,"refusal":refusal})};
    let second=endpoints.iter().find(|e|e.available&&e.key!=first.key).unwrap_or(first);
    let mut cases=Vec::new();
    // At most 1000 ms requested live capture, with a process-local 2 s wall deadline.
    let deadline=Instant::now()+Duration::from_secs(2);
    let result=(||->Result<(),String>{
        let generation=input.begin(&first.key,InputPermit::granted_until(deadline),1)?;
        let frames=pump(&mut input,250)?;let clip=input.finish()?;
        if frames==0||clip.samples.is_empty(){return Err("NATIVE_AUDIO_INPUT_NO_FRAMES".into());}
        cases.push(json!({"case":"finish","generation":generation,"frames":clip.samples.len()/clip.format.channels as usize,"sampleRate":clip.format.sample_rate,"channels":clip.format.channels}));drop(clip);
        if Instant::now()>=deadline{return Err("NATIVE_AUDIO_INPUT_CHECK_DEADLINE".into());}
        input.begin(&first.key,InputPermit::granted_until(deadline),1)?;pump(&mut input,100)?;
        let next=input.begin(&second.key,InputPermit::granted_until(deadline),1)?;let frames=pump(&mut input,150)?;input.cancel()?;
        cases.push(json!({"case":"switch-cancel","generation":next,"frames":frames,"distinctEndpoint":first.key!=second.key}));
        if Instant::now()>=deadline{return Err("NATIVE_AUDIO_INPUT_CHECK_DEADLINE".into());}
        input.begin_buffered(&first.key,InputPermit::granted_until(deadline),1,Some(64))?;
        std::thread::sleep(Duration::from_millis(100));
        let error=input.pump().err();let failure=input.failure();input.cancel()?;
        if failure!=Some(ai_game_platform_api::audio::input::InputFailure::Overflow){return Err(format!("NATIVE_AUDIO_INPUT_CHECK_OVERFLOW:{error:?}"));}
        cases.push(json!({"case":"overflow","error":error}));
        Ok(())
    })();
    let retired=input.cancel();
    json!({"version":"audio-input-check/1","status":if result.is_ok()&&retired.is_ok(){"PASS"}else{"INCOMPLETE"},"error":result.err(),"retirementError":retired.err(),"refusal":refusal,"devices":devices,"cases":cases,"pcmRetained":false,"scope":"Explicit host short input check; no audio file, listening, physical endpoint matrix or performance qualification"})
}
