use super::*;
use crate::{admission::{NativeProgram,ComponentSchemas},native_execution::{NativeCheckpoint,InputAction,InputPhase}};
use serde_json::json;
use std::time::Duration;
fn source(control:&str,game:&str)->Value {
    json!({"op":"open","input_actions":{"input:menu":"number","input:move":"number"},"project_revision":"d".repeat(64),"seed":42,
    "registry":{"schemaVersion":"native-registry/2","components":[{"type":"game:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}],"prefabs":{}},
    "objects":["object:menu","object:actor"],"components":[
      [{"object":"object:menu","component":"instance:state"},{"component_type":"game:counter","value":{"n":0}}],
      [{"object":"object:actor","component":"instance:state"},{"component_type":"game:counter","value":{"n":0}}]],
    "modules":[{"id":"game:module","source":"scripts/gameplay.ts","code":format!("exports.control={control};exports.game={game};")}],
    "systems":[{"id":"game:control","module":"game:module","export":"control","writable":[{"object":"object:menu","component":"instance:state"}]},
      {"id":"game:play","module":"game:module","export":"game","writable":[{"object":"object:actor","component":"instance:state"}]}],
    "game_pause":{"version":"native-game-pause/1","owner":"game:control","systems":{"game:control":"control","game:play":"gameplay"},
      "actions":{"input:menu":"control","input:move":"gameplay"},"events":{"game:event":"gameplay","game:menu":"control"}}})
}
fn open(raw:&Value,saved:Option<NativeCheckpoint>)->NativeExecution<ComponentSchemas>{
    let p:NativeProgram=serde_json::from_value(raw.clone()).unwrap();
    if let Some(saved)=saved{p.restore(saved,Duration::from_secs(2))}else{p.open(Duration::from_secs(2))}.unwrap()
}
fn input(action:&str,value:f64)->InputAction{InputAction{action:action.into(),phase:InputPhase::Value,value:json!(value)}}
const CONTROL:&str=r#"{onFixedUpdate(ctx){const n=ctx.readField('object:menu','instance:state','/n');ctx.writeField('object:menu','instance:state','/n',n+1);const action=ctx.readInput('input:menu');if(action===1)ctx.setGamePaused(true);if(action===2)ctx.setGamePaused(false);}}"#;
const GAME:&str=r#"{onFixedUpdate(ctx){ctx.setState({updates:(ctx.getState()?.updates??0)+1,gameplayTick:ctx.getGamePause().gameplayTick,globalTick:ctx.tick,input:ctx.readInput('input:move')});}}"#;
#[test]
fn game_pause_process_restore_validates_saved_control_components_without_source_world(){
    let raw=source(CONTROL,GAME);let mut e=open(&raw,None);
    e.step_with_input(0,vec![input("input:menu",1.)]).unwrap();
    let saved=e.checkpoint();
    let definition=||{let mut p:NativeProgram=serde_json::from_value(raw.clone()).unwrap();p.objects.clear();p.components.clear();p};
    let restored=definition().restore(saved.clone(),Duration::from_secs(2)).unwrap();
    assert!(restored.game_clock().unwrap().paused);assert_eq!(restored.game_clock(),e.game_clock());
    let mut forged=saved;forged.components.iter_mut().find(|(k,_)|k.object=="object:menu").unwrap().1.component_type=Some("core:transform2d".into());
    assert_eq!(definition().restore(forged,Duration::from_secs(2)).unwrap_err().code,"SDK_GAME_PAUSE_PERMISSION");
}
#[test]
fn game_pause_ui_control_stays_live_and_old_target_remains_rejected(){
    use crate::execution::WorldRuntime;
    let raw=source(CONTROL,GAME);
    let mut e=WorldRuntime::open(serde_json::from_value(raw).unwrap(),None,Duration::from_secs(2)).unwrap();
    e.bind_ui(Some(&json!({"documents":[{"id":"ui:menu","text":json!({"nodes":[{"id":"toggle","kind":"button","visible":true,"enabled":true}]}).to_string(),"bindings":[{"node":"toggle","action":"input:menu"}]}]}))).unwrap();
    for (value,stale,paused) in [(1.,false,true),(2.,true,true),(2.,false,false)] {
        let input=json!({"action":"input:menu","value":value,"gameRoute":{"session":e.id(),"revision":e.game_clock().unwrap().route_revision},"ui":{"session":if stale{"session:old"}else{e.id()},"document":"ui:menu","node":"toggle","view":1}});
        e.advance(&[input]).unwrap();assert_eq!(e.game_clock().unwrap().paused,paused);
        let rejected=e.take_input_rejections();if stale{assert_eq!(rejected[0].code,"NATIVE_INPUT_SESSION_STALE");}else{assert!(rejected.is_empty());}
    }
    assert_eq!(e.game_clock().unwrap().gameplay_tick,1);
}
#[test]
fn game_pause_dual_ticks_control_continues_and_held_input_requires_neutral(){
    let raw=source(CONTROL,GAME);let mut e=open(&raw,None);
    e.step_with_input(0,vec![input("input:move",1.)]).unwrap();
    e.step_with_input(1,vec![input("input:menu",1.)]).unwrap();
    assert_eq!(e.game_clock().unwrap(),Clock{paused:true,gameplay_tick:2,route_revision:2,..Default::default()});
    for tick in 2..5 {let r=e.step_with_input(tick,vec![input("input:move",1.)]).unwrap();assert_eq!(r.state.game_input[0].code.as_deref(),Some("NATIVE_GAME_PAUSED"));}
    assert_eq!(e.state_snapshot().systems["game:play"]["updates"],2);
    e.step_with_input(5,vec![input("input:menu",2.)]).unwrap();
    assert_eq!(e.game_clock().unwrap().gameplay_tick,2);
    let r=e.step_with_input(6,vec![input("input:move",1.)]).unwrap();
    assert_eq!(r.state.game_input[0].code.as_deref(),Some("NATIVE_GAME_INPUT_NEUTRAL_REQUIRED"));
    assert_eq!(e.state_snapshot().systems["game:play"]["input"],0);
    e.step_with_input(7,vec![input("input:move",0.),input("input:move",1.)]).unwrap();
    assert_eq!(e.state_snapshot().systems["game:play"]["input"],1);
    assert_eq!(e.game_clock().unwrap().gameplay_tick,4);
    assert_eq!(e.tick(),8);
    assert_eq!(e.snapshot().iter().find(|(k,_)|k.object=="object:menu").unwrap().1["n"],8);
}
#[test]
fn game_pause_paused_restore_neutral_and_pending_events_deliver_once(){
    let raw=source(CONTROL,r#"{onFixedUpdate(ctx){if(ctx.tick===0)ctx.emit('game:event',{n:7});},onEvent(e,ctx){ctx.setState({events:(ctx.getState()?.events??0)+1})}}"#);
    let mut e=open(&raw,None);e.step_with_input(0,vec![input("input:menu",1.),input("input:move",1.)]).unwrap();
    e.step(1).unwrap();assert_eq!(e.state_snapshot().pending_events.len(),1);
    let saved=e.checkpoint();let mut restored=open(&raw,Some(saved.clone()));
    assert!(restored.state_snapshot().inputs.is_empty());assert!(restored.game_clock().unwrap().paused);
    restored.step(2).unwrap();assert_eq!(restored.state_snapshot().pending_events.len(),1);
    restored.step_with_input(3,vec![input("input:menu",2.)]).unwrap();restored.step(4).unwrap();restored.step(5).unwrap();
    assert_eq!(restored.state_snapshot().systems["game:play"]["events"],1);
    assert!(restored.state_snapshot().pending_events.is_empty());
    let mut conflict=saved;conflict.state.game_pause.as_mut().unwrap().clock.gameplay_tick=10;
    assert!(serde_json::from_value::<NativeProgram>(raw).unwrap().restore(conflict,Duration::from_secs(2)).is_err());
}
#[test]
fn game_pause_permissions_structure_and_failed_tick_restore_original_state(){
    let control=r#"{onFixedUpdate(ctx){if(ctx.destroy!==undefined||ctx.writeObjectState!==undefined||ctx.instantiatePrefab!==undefined||ctx.scene!==undefined)throw Error('structural capability');let denied=0;for(const f of [()=>ctx.readInput('input:move'),()=>ctx.writeField('object:actor','instance:state','/n',9)]){try{f()}catch(e){denied++}}if(denied!==2)throw Error('cross domain');ctx.setGamePaused(true);throw Error('pause failure');}}"#;
    let mut e=open(&source(control,GAME),None);let before=e.checkpoint();
    assert!(e.step_with_input(0,vec![input("input:move",1.)]).unwrap_err().detail.contains("pause failure"));
    assert_eq!(e.checkpoint(),before);assert_eq!(e.step(0).unwrap_err().code,"SDK_SESSION_FAILED");
    let raw=source("{}",r#"{onFixedUpdate(ctx){ctx.setGamePaused(true)}}"#);
    assert!(open(&raw,None).step(0).unwrap_err().detail.contains("SDK_GAME_PAUSE_PERMISSION"));
}
#[test]
fn game_pause_source_exact_domains_and_disjoint_permissions_fail_closed(){
    let base=source(CONTROL,GAME);
    for index in 0..7 {let mut raw=base.clone();match index {
        0=>raw["game_pause"]["version"]=json!("native-game-pause/99"),
        1=>raw["game_pause"]=Value::Null,
        2=>{raw["game_pause"]["systems"].as_object_mut().unwrap().remove("game:play");},
        3=>raw["game_pause"]["actions"]["input:extra"]=json!("control"),
        4=>raw["systems"][0]["object_namespace"]=json!("object"),
        5=>raw["systems"][0]["writable"]=raw["systems"][1]["writable"].clone(),
        _=>raw["game_pause"]["owner"]=json!("game:play"),
    }let result=serde_json::from_value::<NativeProgram>(raw).map(|p|p.open(Duration::from_secs(2)));assert!(!matches!(result,Ok(Ok(_))),"case {index}");}
}
#[test]
fn game_pause_deferred_events_share_original_budget_and_reject_paused_emit(){
    let raw=source(r#"{onFixedUpdate(ctx){if(ctx.tick===0)ctx.setGamePaused(true);if(ctx.tick===1)ctx.emit('game:menu',{});}}"#,r#"{onFixedUpdate(ctx){for(let n=0;n<256;n++)ctx.emit('game:event',{n})}}"#);
    let mut e=open(&raw,None);e.step(0).unwrap();let before=e.checkpoint();assert_eq!(before.state.pending_events.len(),256);
    assert!(e.step(1).unwrap_err().detail.contains("SDK_EVENT_LIMIT"));assert_eq!(e.checkpoint(),before);
    let raw=source(r#"{onFixedUpdate(ctx){if(ctx.tick===0)ctx.setGamePaused(true);else ctx.emit('game:event',{});}}"#,"{}");
    let mut e=open(&raw,None);e.step(0).unwrap();assert!(e.step(1).unwrap_err().detail.contains("SDK_GAME_PAUSE_EVENT_BLOCKED"));
}

#[test]
fn game_pause_runtime_port_rejects_stale_routes_and_replays_committed_receipts(){
    use crate::execution::WorldRuntime;
    let raw=source(CONTROL,GAME);
    let open=||WorldRuntime::open(serde_json::from_value(raw.clone()).unwrap(),None,Duration::from_secs(2)).unwrap();
    let mut a=open();let mut b=open();
    for (action,value,stale) in [("input:move",1.,false),("input:menu",1.,false),("input:move",1.,true),("input:move",1.,false),("input:menu",2.,false),("input:move",1.,false),("input:move",0.,false),("input:move",1.,false)] {
        let advance=|e:&mut WorldRuntime|{
            let revision=e.game_clock().unwrap().route_revision;
            let input=json!({"action":action,"value":value,"gameRoute":{"session":e.id(),"revision":if stale {revision-1}else{revision}}});
            let receipt=e.advance(&[input]).unwrap();let rejected=e.take_input_rejections();
            if stale {assert_eq!(rejected[0].code,"NATIVE_GAME_INPUT_ROUTE");}
            (receipt,serde_json::to_value(rejected).unwrap())
        };
        assert_eq!(advance(&mut a),advance(&mut b));
    }
    let receipt=a.advance(&[json!({"action":"input:move","value":1})]).unwrap();
    assert!(receipt.state.game_input.is_empty());assert_eq!(a.take_input_rejections()[0].code,"NATIVE_GAME_INPUT_ROUTE");
}

#[test]
fn game_pause_behavior_restore_callbacks_wait_until_gameplay_resumes(){
    let mut raw=source(CONTROL,r#"{onInitialize(ctx){ctx.writeField(ctx.behavior.object,ctx.behavior.stateComponent,'/n',1)},onRestore(ctx){ctx.writeField(ctx.behavior.object,ctx.behavior.stateComponent,'/n',99)},onFixedUpdate(ctx){}}"#);
    raw["object_states"]=json!({"object:menu":{"name":"Menu","parent":null,"enabled":true,"visible":true,"order":0},"object:actor":{"name":"Actor","parent":null,"enabled":true,"visible":true,"order":1}});
    raw["behaviors"]=json!({"version":"native-object-behavior/2","bindings":[{"system":"game:play","object":"object:actor","state":"instance:state"}]});
    let mut e=open(&raw,None);e.step_with_input(0,vec![input("input:menu",1.)]).unwrap();
    let mut restored=open(&raw,Some(e.checkpoint()));restored.step(1).unwrap();
    let value=|e:&NativeExecution<ComponentSchemas>|e.snapshot().into_iter().find(|(k,_)|k.object=="object:actor").unwrap().1["n"].clone();
    assert_eq!(value(&restored),1);restored.step_with_input(2,vec![input("input:menu",2.)]).unwrap();assert_eq!(value(&restored),1);
    restored.step(3).unwrap();assert_eq!(value(&restored),99);
}

#[test]
fn game_pause_animation_audio_sdk_clocks_follow_gameplay_time(){
    for (fixture,read) in [
        (include_str!("../../../../../fixtures/engine/runtime/animation-clock-source.json"),"ctx.readAnimation('animation-instance:a').absoluteTick"),
        (include_str!("../../../../../fixtures/engine/runtime/audio-control-source.json"),"ctx.readAudio('voice:a').frame"),
    ] {
        let mut raw:Value=serde_json::from_str(fixture).unwrap();
        raw["modules"]=json!([{"id":"game:module","source":"scripts/game.ts","code":format!("exports.control={{onFixedUpdate(ctx){{if(ctx.tick===2)ctx.setGamePaused(true);if(ctx.tick===7)ctx.setGamePaused(false);}}}};exports.play={{onFixedUpdate(ctx){{ctx.setState({{sample:{read},time:ctx.getGamePause().gameplayTick}})}}}};")}]);
        raw["systems"]=json!([{"id":"game:control","module":"game:module","export":"control","writable":[]},{"id":"game:play","module":"game:module","export":"play","writable":[]}]);
        raw["game_pause"]=json!({"version":"native-game-pause/1","owner":"game:control","systems":{"game:control":"control","game:play":"gameplay"},"actions":{},"events":{}});
        let mut e=open(&raw,None);for tick in 0..3 {e.step(tick).unwrap();}
        let before=e.state_snapshot().systems["game:play"].clone();for tick in 3..8 {e.step(tick).unwrap();assert_eq!(e.state_snapshot().systems["game:play"],before);}
        e.step(8).unwrap();assert_eq!(e.state_snapshot().systems["game:play"]["time"],3);assert_eq!(e.game_clock().unwrap().gameplay_tick,4);
    }
}
