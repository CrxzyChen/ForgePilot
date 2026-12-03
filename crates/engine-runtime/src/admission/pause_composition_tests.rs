//! N15-02 uses the original full deformation/controller fixture without changing its assertions.
use super::*;
use crate::native_execution::{InputAction,InputPhase};

fn composed()->Value {
    let mut s=source(2);
    let game=s["systems"][0]["id"].as_str().unwrap().to_owned();
    let module=s["systems"][0]["module"].clone();
    let mut clock=s["components"].as_array().unwrap().iter().find(|c|c[1]["component_type"]=="animation:clock").unwrap()[1].clone();
    clock["value"]["instanceId"]=json!("animation-instance:menu");
    let key=json!({"object":"menu:panel","component":"instance:clock"});
    s["objects"].as_array_mut().unwrap().push(json!("menu:panel"));
    s["animation"]["bindings"].as_array_mut().unwrap().push(json!({"id":"animation-instance:menu","key":key,"animation":clock["value"]["animationId"]}));
    s["components"].as_array_mut().unwrap().push(json!([key,clock]));
    let audio:Value=serde_json::from_str(include_str!("../../../../fixtures/engine/runtime/audio-control-source.json")).unwrap();
    s["registry"]["components"].as_array_mut().unwrap().extend(audio["registry"]["components"].as_array().unwrap().iter().cloned());
    s["audio"]=audio["audio"].clone();s["audio"]["voices"]=json!([]);
    for (id,object) in [("voice:game","actor:actor-00"),("voice:menu","menu:panel")] {
        let key=json!({"object":object,"component":"instance:audio"});
        let mut voice=audio["components"][0][1].clone();voice["value"]["voiceId"]=json!(id);
        s["audio"]["voices"].as_array_mut().unwrap().push(json!({"id":id,"key":key}));
        s["components"].as_array_mut().unwrap().push(json!([key,voice]));
        if id=="voice:game" {s["systems"][0]["writable"].as_array_mut().unwrap().push(key);}
    }
    s["systems"].as_array_mut().unwrap().push(json!({"id":"game:menu","module":module,"export":"menu","writable":[key,{"object":"menu:panel","component":"instance:audio"}]}));
    s["input_actions"]=json!({"input:pause":"number"});
    s["game_pause"]=json!({"version":"native-game-pause/2","owner":"game:menu","systems":{game:"gameplay","game:menu":"control"},"actions":{"input:pause":"control"},"events":{},"outputs":{"animations":{"animation-instance:actor-00":"gameplay","animation-instance:actor-01":"gameplay","animation-instance:menu":"control"},"audio":{"voice:game":"gameplay","voice:menu":"control"}}});
    s["modules"][0]["code"]=json!(r#"
exports.run={onFixedUpdate(ctx){const t=ctx.getGamePause().gameplayTick;
 if(t===0){ctx.writeField('actor:actor-01','instance:parameters','/p_speed',1);ctx.controlAudio({voice:'voice:game',control:{op:'play',clip:'clip:tone',looping:true}})}
 if(t===7)ctx.controlAnimation({instance:'animation-instance:actor-00',control:{op:'play',clip:'clip:attack',looping:true}});
 ctx.setState({...ctx.getState(),ticks:t,menu:ctx.readAnimation('animation-instance:menu').absoluteTick});
},onEvent(e,ctx){if(e.sourceSystem==='engine:animation'){if(e.payload.simulationTick!==ctx.getGamePause().gameplayTick)throw Error('marker domain tick');const s=ctx.getState()??{};ctx.setState({...s,events:(s.events??0)+1})}}};
exports.menu={onFixedUpdate(ctx){const a=ctx.readInput('input:pause');if(a===1)ctx.setGamePaused(true);if(a===2)ctx.setGamePaused(false);
 if(ctx.tick===0)ctx.controlAudio({voice:'voice:menu',control:{op:'play',clip:'clip:tone',looping:true}});
 if(ctx.tick===24)ctx.controlAnimation({instance:'animation-instance:menu',control:{op:'seek',position_tick:3}});
 ctx.setState({menu:ctx.readAnimation('animation-instance:menu').absoluteTick,game:ctx.readAnimation('animation-instance:actor-01').absoluteTick,menuFrame:ctx.readAudio('voice:menu').frame,gameFrame:ctx.readAudio('voice:game').frame});
}};
"#);
    s
}
fn input(value:f64)->Vec<InputAction>{vec![InputAction{action:"input:pause".into(),phase:InputPhase::Value,value:json!(value)}]}
fn world_game(e:&NativeExecution<ComponentSchemas>)->Vec<(ComponentKey,ComponentData)> {
    e.checkpoint().components.into_iter().filter(|(k,_)|k.object!="menu:panel").collect()
}
#[test]
fn pause_composition_advanced_freeze_control_media_and_all_restore_paths(){
    let s=composed();let mut live=open(s.clone()).unwrap();
    let requests=super::super::animation_pose_port_tests::requests(&s,2);
    for tick in 0..21 {live.step_with_input(tick,if tick==20{input(1.)}else{vec![]}).unwrap();}
    let frozen=world_game(&live);let pending=live.state_snapshot().pending_events.clone();
    let pose=live.prepare_animation_poses(&requests).unwrap();
    for tick in 21..31 {live.step(tick).unwrap();assert_eq!(world_game(&live),frozen);assert_eq!(live.state_snapshot().pending_events,pending);let mut actual=live.prepare_animation_poses(&requests).unwrap();for p in &mut actual {assert_eq!(p.committed_tick,tick+1);p.committed_tick=21;}assert_eq!(actual,pose);}
    assert_eq!(live.game_clock().unwrap().gameplay_tick,21);
    let menu=&live.state_snapshot().systems["game:menu"];assert_eq!(menu["menu"],9.);assert_ne!(menu["menuFrame"],menu["gameFrame"]);
    let saved=live.capture_physics_checkpoint().unwrap();
    let policy=open(s.clone()).unwrap();
    let mut memory=policy.restore_physics_checkpoint(&saved).unwrap();
    let mut wire=open(s.clone()).unwrap().restore_untrusted_physics(saved.to_transfer().unwrap().read().unwrap()).unwrap();
    let mut cold=serde_json::from_value::<NativeProgram>(s.clone()).unwrap().restore_untrusted_physics(saved.to_transfer().unwrap().read().unwrap(),TIMEOUT).unwrap();
    for tick in 31..110 {
        let actions=if [31,81].contains(&tick){input(2.)}else if tick==70{input(1.)}else{vec![]};
        let expected=live.step_with_input(tick,actions.clone()).unwrap();
        assert_eq!(memory.step_with_input(tick,actions.clone()).unwrap(),expected);
        assert_eq!(wire.step_with_input(tick,actions.clone()).unwrap(),expected);
        assert_eq!(cold.step_with_input(tick,actions).unwrap(),expected);
        assert_eq!(live.prepare_animation_poses(&requests).unwrap(),cold.prepare_animation_poses(&requests).unwrap());
    }
    assert_eq!(live.checkpoint(),memory.checkpoint());assert_eq!(live.checkpoint(),wire.checkpoint());assert_eq!(live.checkpoint(),cold.checkpoint());
    assert_eq!(live.game_clock().unwrap().gameplay_tick,88);assert_ne!(world_game(&live),frozen);
}
#[test]
fn pause_composition_version_domain_sets_and_writers_fail_closed(){
    for mutation in 0..10 {let mut s=composed();match mutation {
        0=>{s["game_pause"]["version"]=json!("native-game-pause/1");s["game_pause"].as_object_mut().unwrap().remove("outputs");},
        1=>{s["game_pause"]["outputs"]["animations"].as_object_mut().unwrap().remove("animation-instance:menu");},
        2=>s["game_pause"]["outputs"]["audio"]["voice:unknown"]=json!("control"),
        3=>s["systems"][1]["writable"].as_array_mut().unwrap().push(json!({"object":"actor:actor-00","component":"instance:clock"})),
        4=>s["systems"][0]["writable"].as_array_mut().unwrap().push(json!({"object":"menu:panel","component":"instance:audio"})),
        5=>s["animation"]["controllers"]["bindings"]=json!([]),
        6=>s["game_pause"]["outputs"]=Value::Null,
        7=>s["systems"][0]["object_namespace"]=json!("menu"),
        8=>{s["systems"][1]["writable"]=json!([]);s["systems"][0]["object_namespace"]=json!("menu");},
        _=>s["game_pause"]["outputs"]["animations"]["animation-instance:actor-00"]=json!("control"),
    };let result=serde_json::from_value::<NativeProgram>(s).map_err(|e|e.to_string()).and_then(|p|p.open(TIMEOUT).map_err(|e|e.code.into()));assert!(result.is_err(),"mutation {mutation}");}
}
#[test]
fn pause_composition_failed_control_batch_has_no_partial_pause_or_media(){
    let mut s=composed();let code=s["modules"][0]["code"].as_str().unwrap().replace("if(ctx.tick===0)ctx.controlAudio", "if(ctx.tick===1){ctx.setGamePaused(true);ctx.controlAudio({voice:'voice:menu',control:{op:'stop'}});throw Error('composition rollback')} if(ctx.tick===0)ctx.controlAudio");s["modules"][0]["code"]=json!(code);
    let mut live=open(s).unwrap();live.step(0).unwrap();let before=live.checkpoint();assert!(live.step(1).unwrap_err().detail.contains("composition rollback"));assert_eq!(live.checkpoint(),before);
}

#[test]
fn pause_composition_empty_advanced_selection_without_gameplay_actors_rejects(){
    let mut p:Value=serde_json::from_str(include_str!("../../../../fixtures/engine/runtime/animation-clock-source.json")).unwrap();
    let clips:Vec<_>=p["animation"]["catalog"][0]["clips"].as_array().unwrap().iter().map(|c|json!({"id":c["id"],"durationTicks":c["duration_ticks"],"markers":[]})).collect();
    p["animation"]["version"]=json!("native-animation-clocks/3");p["animation"]["events"]=json!({"definition":{"version":"native-animation-events/1","clips":clips},"bindings":[]});
    let system=p["systems"][0]["id"].as_str().unwrap().to_owned();let module=p["systems"][0]["module"].clone();
    p["modules"][0]["code"]=json!("exports.run={};exports.game={};");p["systems"][0]["export"]=json!("run");p["systems"].as_array_mut().unwrap().push(json!({"id":"game:inactive","module":module,"export":"game","writable":[]}));
    let domains:serde_json::Map<String,Value>=p["animation"]["bindings"].as_array().unwrap().iter().map(|b|(b["id"].as_str().unwrap().into(),json!("control"))).collect();
    p["game_pause"]=json!({"version":"native-game-pause/2","owner":system,"systems":{system:"control","game:inactive":"gameplay"},"actions":{},"events":{},"outputs":{"animations":domains,"audio":{}}});
    assert_eq!(open(p).unwrap_err().code,"SDK_GAME_PAUSE_COMBINATION_UNSUPPORTED");
}
