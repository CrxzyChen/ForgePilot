use super::*;
use serde_json::json;
use std::collections::BTreeMap;
const TIMEOUT: Duration = Duration::from_secs(1);
pub(super) fn source(actors: usize) -> Value {
    let mut s = super::animation_root_tests::source(actors);
    let definition = json!({"version":"native-controller-actions/1","clipId":"clip:attack","layerId":"layer:upper-body","weight":0.5});
    let hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&definition).unwrap())
    );
    s["animation"]["version"] = json!("native-animation-clocks/6");
    s["animation"]["actions"] = json!({"definition":definition,"bindings":[]});
    s["animation"]["events"]["definition"]["clips"][2]["markers"] = json!([]);
    let event_hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&s["animation"]["events"]["definition"]).unwrap())
    );
    for pair in s["components"].as_array_mut().unwrap() {
        if pair[1]["component_type"] == "animation:event-cursor" {
            pair[1]["value"]["resourceHash"] = json!(event_hash);
        }
    }
    let default = json!({"version":"native-animation-action-state/1","sourceHash":hash,"instanceId":"animation-instance:actor-00","tick":0,"clipId":"","anchorPosition":0,"looping":false});
    s["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"animation:action-state","label":"Action layer","fields":default.as_object().unwrap().iter().map(|(name,v)|json!({"name":name,"type":if v.is_boolean(){"boolean"}else if v.is_number(){"number"}else{"string"},"default":v})).collect::<Vec<_>>()}));
    for i in 0..actors {
        let instance = format!("animation-instance:actor-{i:02}");
        let key = json!({"object":format!("actor:actor-{i:02}"),"component":"instance:action"});
        s["animation"]["actions"]["bindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({"instance":instance,"key":key}));
        let mut value = default.clone();
        value["instanceId"] = json!(instance);
        s["components"]
            .as_array_mut()
            .unwrap()
            .push(json!([key,{"component_type":"animation:action-state","value":value}]));
    }
    let code = r#"exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({events:0,actors:{}});for(let i=0;i<ACTORS;i++){const tail=String(i).padStart(2,'0'),id='animation-instance:actor-'+tail,obj='actor:actor-'+tail;
        if(ctx.tick===120&&i!==0)ctx.writeField(obj,'instance:parameters','/p_speed',1);
        if(ctx.tick===240&&i!==0){const before=ctx.readAnimation(id);ctx.controlAnimation({instance:id,control:{op:'play',clip:'clip:attack',looping:true}});if(ctx.readAnimation(id).clipId!==before.clipId)throw Error('uncommitted action visible');}
        if(ctx.tick===300)ctx.controlAnimation({instance:id,control:{op:'pause'}});
        if(ctx.tick===330)ctx.controlAnimation({instance:id,control:{op:'resume'}});
        if(ctx.tick===360)ctx.controlAnimation({instance:id,control:{op:'speed',numerator:1,denominator:2}});
        if(ctx.tick===420&&i!==0)ctx.controlAnimation({instance:id,control:{op:'seek',position_tick:0}});
    }},onEvent(e,ctx){if(e.sourceSystem==='engine:physics')return;const p=e.payload;if(e.type!=='core:animation-marker'||e.sourceSystem!=='engine:animation'||ctx.tick!==p.simulationTick||!['animation-event:windup','animation-event:hit'].includes(p.eventId)||![2,3].includes(p.epoch))throw Error('wrong action event');const s=ctx.getState();s.events++;s.actors[p.instanceId]=(s.actors[p.instanceId]||0)+1;ctx.setState(s);}};"#;
    s["modules"][0]["code"] = json!(code.replace("ACTORS", &actors.to_string()));
    s
}
fn open(s: Value) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
    serde_json::from_value::<NativeProgram>(s)
        .unwrap()
        .open(TIMEOUT)
}
fn component<'a>(
    s: &'a crate::native_execution::NativeCheckpoint,
    actor: usize,
    name: &str,
) -> &'a Value {
    &s.components
        .iter()
        .find(|(k, _)| k.object == format!("actor:actor-{actor:02}") && k.component == name)
        .unwrap()
        .1
        .value
}
fn absolute(s: &crate::native_execution::NativeCheckpoint, actor: usize) -> f64 {
    let c = component(s, actor, "instance:clock");
    c["positionTick"].as_f64().unwrap()
        + if c["playing"] == true {
            (s.tick - c["anchorTick"].as_u64().unwrap()) as f64
                * c["speedNumerator"].as_f64().unwrap()
                / c["speedDenominator"].as_f64().unwrap()
        } else {
            0.0
        }
}
#[test]
fn animation_actions_full_six_hundred_tick_schedule_independent_roots_events_and_complete_restore()
{
    let s = source(32);
    let mut live = open(s.clone()).unwrap();
    let mut counts = BTreeMap::new();
    for tick in 0..480 {
        let before = live.checkpoint();
        let receipt = live.step(tick).unwrap();
        for e in receipt
            .state
            .pending_events
            .iter()
            .filter(|e| e.source_system == "engine:animation")
        {
            *counts
                .entry(e.payload["instanceId"].as_str().unwrap().to_owned())
                .or_insert(0usize) += 1;
        }
        let saved = live.checkpoint();
        if tick == 120 {
            assert_eq!(
                component(&saved, 1, "instance:controller")["transitionId"],
                json!("transition:walk")
            );
        }
        if tick == 134 {
            assert_eq!(
                component(&saved, 1, "instance:controller")["transitionId"],
                json!("")
            );
        }
        if tick == 240 {
            assert_eq!(
                component(&saved, 1, "instance:clock")["clipId"],
                json!("clip:attack")
            );
            assert_eq!(absolute(&saved, 1), 1.0);
        }
        if tick == 300 {
            assert_eq!(absolute(&saved, 1), absolute(&before, 1));
        }
        if tick == 420 {
            assert_eq!(absolute(&saved, 1), 0.5);
            assert!(
                receipt
                    .state
                    .pending_events
                    .iter()
                    .all(|e| e.source_system != "engine:animation")
            );
            let x = |s: &crate::native_execution::NativeCheckpoint| {
                component(s, 3, "instance:transform")["position"]["x"]
                    .as_f64()
                    .unwrap()
            };
            assert!((x(&saved) - x(&before) - 0.5 / 60.0).abs() < 1e-5);
        }
    }
    let saved = live.capture_physics_checkpoint().unwrap();
    let mut memory = open(s.clone())
        .unwrap()
        .restore_physics_checkpoint(&saved)
        .unwrap();
    let mut wire = open(s)
        .unwrap()
        .restore_untrusted_physics(saved.to_transfer().unwrap().read().unwrap())
        .unwrap();
    for tick in 480..600 {
        let r = live.step(tick).unwrap();
        assert_eq!(r, memory.step(tick).unwrap());
        assert_eq!(r, wire.step(tick).unwrap());
        for e in r
            .state
            .pending_events
            .iter()
            .filter(|e| e.source_system == "engine:animation")
        {
            *counts
                .entry(e.payload["instanceId"].as_str().unwrap().to_owned())
                .or_insert(0usize) += 1;
        }
    }
    let final_state = live.checkpoint();
    assert_eq!(final_state, memory.checkpoint());
    assert_eq!(final_state, wire.checkpoint());
    assert_eq!(counts.len(), 31);
    assert!(counts.values().all(|n| *n == 7));
    assert_eq!(
        final_state.state.systems["fixture:run"]["events"],
        json!(217)
    );
    assert_eq!(
        component(&final_state, 0, "instance:clock")["clipId"],
        json!("clip:idle")
    );
    assert_eq!(
        component(&final_state, 1, "instance:controller")["stateId"],
        json!("state:walk")
    );
    assert_eq!(absolute(&final_state, 1), 90.0);
    assert_eq!(live.physics_work().unwrap().steps, 600);
    assert_eq!(live.physics_work().unwrap().commands_applied, 19200);
}
#[test]
fn animation_actions_callback_order_paused_play_seek_and_no_replay_preserve_global_time() {
    let mut s = source(2);
    s["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){const a='animation-instance:actor-00',b='animation-instance:actor-01';if(ctx.tick===0){ctx.controlAnimation({instance:a,control:{op:'pause'}});ctx.controlAnimation({instance:a,control:{op:'play',clip:'clip:attack',looping:false}});ctx.controlAnimation({instance:a,control:{op:'pause'}});ctx.controlAnimation({instance:b,control:{op:'play',clip:'clip:attack',looping:true}});ctx.controlAnimation({instance:b,control:{op:'speed',numerator:1,denominator:2}});ctx.controlAnimation({instance:b,control:{op:'seek',position_tick:10}});}if(ctx.tick===1){ctx.controlAnimation({instance:a,control:{op:'play',clip:'clip:attack',looping:false}});ctx.controlAnimation({instance:b,control:{op:'pause'}});ctx.controlAnimation({instance:b,control:{op:'seek',position_tick:45}});}}};"#
    );
    let mut live = open(s).unwrap();
    live.step(0).unwrap();
    let saved = live.checkpoint();
    assert_eq!(absolute(&saved, 0), 0.0);
    assert_eq!(absolute(&saved, 1), 10.5);
    assert_eq!(
        component(&saved, 1, "instance:controller")["timePosition"].as_f64(),
        Some(0.5)
    );
    live.step(1).unwrap();
    let saved = live.checkpoint();
    assert_eq!(absolute(&saved, 0), 1.0);
    assert_eq!(absolute(&saved, 1), 45.0);
    assert!(
        saved
            .state
            .pending_events
            .iter()
            .all(|e| e.source_system != "engine:animation")
    );
    assert_eq!(
        component(&saved, 1, "instance:controller")["timePosition"].as_f64(),
        Some(0.5)
    );
    for tick in 2..70 {
        live.step(tick).unwrap();
    }
    assert_eq!(absolute(&live.checkpoint(), 1), 45.0);
}
#[test]
fn animation_actions_unsupported_controls_ownership_command_budget_and_guest_failure_reject() {
    for (code, expected) in [
        (
            "ctx.controlAnimation({instance:id,control:{op:'seek',position_tick:0}});",
            "SDK_ANIMATION_CONTROLLER_CONTROL_UNAVAILABLE",
        ),
        (
            "ctx.controlAnimation({instance:id,control:{op:'play',clip:'clip:walk',looping:true}});",
            "SDK_ANIMATION_CONTROLLER_CONTROL_UNAVAILABLE",
        ),
        (
            "ctx.controlAnimation({instance:id,control:{op:'play',clip:'clip:unknown',looping:true}});",
            "SDK_ANIMATION_CLIP_UNKNOWN",
        ),
        (
            "ctx.writeField('actor:actor-00','instance:action','/clipId','clip:attack');",
            "SDK_ENGINE_WRITE_DENIED",
        ),
    ] {
        let mut s = source(1);
        s["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(json!({"object":"actor:actor-00","component":"instance:action"}));
        s["modules"][0]["code"] = json!(format!(
            "exports.run={{onFixedUpdate(ctx){{const id='animation-instance:actor-00';try{{{code}}}catch(e){{if(e.code==='{expected}')return;throw e;}}throw Error('unexpected control support');}}}};"
        ));
        open(s).unwrap().step(0).unwrap();
    }
    for overflow in [false, true] {
        let mut s = source(1);
        s["modules"][0]["code"] = json!(format!(
            "exports.run={{onFixedUpdate(ctx){{const r={{instance:'animation-instance:actor-00',control:{{op:'play',clip:'clip:attack',looping:true}}}};for(let i=0;i<256;i++)ctx.controlAnimation(r);{} }}}};",
            if overflow {
                "try{ctx.controlAnimation(r);}catch(e){if(e.code!=='SDK_ANIMATION_COMMAND_LIMIT')throw e;throw Error('injected limit rollback');}throw Error('limit bypass');"
            } else {
                ""
            }
        ));
        let mut live = open(s).unwrap();
        let before = live.checkpoint();
        if overflow {
            assert_eq!(live.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
            assert_eq!(live.checkpoint(), before);
            assert_eq!(live.physics_work().unwrap().steps, 0);
        } else {
            live.step(0).unwrap();
            assert_eq!(
                component(&live.checkpoint(), 0, "instance:events")["epoch"],
                json!(256)
            );
        }
    }
}
#[test]
fn animation_actions_source_definition_keys_hashes_state_and_missing_actor_negatives_reject() {
    for negative in 0..10 {
        let mut s = source(2);
        match negative {
            0 => {
                s["animation"]["actions"]["bindings"]
                    .as_array_mut()
                    .unwrap()
                    .pop();
            }
            1 => {
                s["animation"]["actions"]["bindings"][0]["key"] =
                    s["animation"]["bindings"][0]["key"].clone()
            }
            2 => s["animation"]["actions"]["definition"]["weight"] = json!(0.75),
            3 => s["animation"]["actions"]["definition"]["clipId"] = json!("clip:walk"),
            4 => s["animation"]["version"] = json!("native-animation-clocks/5"),
            5 => {
                s["components"]
                    .as_array_mut()
                    .unwrap()
                    .retain(|pair| pair[0]["component"] != "instance:action");
            }
            6 => {
                for pair in s["components"].as_array_mut().unwrap() {
                    if pair[0]["component"] == "instance:action" {
                        pair[1]["enabled"] = json!(false);
                    }
                }
            }
            7 => {
                for pair in s["components"].as_array_mut().unwrap() {
                    if pair[0]["component"] == "instance:action" {
                        pair[1]["value"]["sourceHash"] = json!("c".repeat(64));
                    }
                }
            }
            8 => {
                s["animation"]["actions"]["definition"]["version"] =
                    json!("native-controller-actions/2")
            }
            _ => {
                s["animation"]["actions"]["bindings"][1]["instance"] =
                    json!("animation-instance:foreign")
            }
        };
        assert!(open(s).is_err(), "negative {negative}");
    }
    let mut s = source(1);
    s["animation"]["actions"] = Value::Null;
    assert!(serde_json::from_value::<NativeProgram>(s).is_err());
}
fn forge_action(
    saved: &crate::native_execution::NativePhysicsCheckpoint,
    original: &Value,
    changed: &Value,
) -> crate::native_execution::UntrustedNativePhysicsCheckpoint {
    let bytes = saved.encode_untrusted().unwrap();
    let size = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let metadata = std::str::from_utf8(&bytes[48..48 + size]).unwrap();
    let before = serde_json::to_string(original).unwrap();
    assert_eq!(metadata.matches(&before).count(), 1);
    let metadata = metadata.replace(&before, &serde_json::to_string(changed).unwrap());
    let solver = &bytes[48 + size..];
    let mut hash = Sha256::new();
    hash.update(b"native-physics-execution-save/1");
    hash.update((metadata.len() as u32).to_le_bytes());
    hash.update((solver.len() as u32).to_le_bytes());
    hash.update(metadata.as_bytes());
    hash.update(solver);
    let mut forged = bytes[..16].to_vec();
    forged[8..12].copy_from_slice(&(metadata.len() as u32).to_le_bytes());
    forged.extend_from_slice(&hash.finalize());
    forged.extend_from_slice(metadata.as_bytes());
    forged.extend_from_slice(solver);
    crate::native_execution::UntrustedNativePhysicsCheckpoint::read(forged.as_slice()).unwrap()
}
#[test]
fn animation_actions_pending_markers_and_forged_state_restore_fail_closed_without_root_replay() {
    let s = source(2);
    let mut live = open(s.clone()).unwrap();
    for tick in 0..450 {
        live.step(tick).unwrap();
    }
    assert_eq!(
        live.checkpoint()
            .state
            .pending_events
            .iter()
            .filter(|e| e.source_system == "engine:animation")
            .count(),
        1
    );
    let saved = live.capture_physics_checkpoint().unwrap();
    let original = component(&live.checkpoint(), 1, "instance:action").clone();
    for (field, value) in [
        ("sourceHash", json!("c".repeat(64))),
        ("instanceId", json!("animation-instance:foreign")),
        ("tick", json!(449)),
        ("clipId", json!("clip:walk")),
        (
            "anchorPosition",
            json!(original["anchorPosition"].as_f64().unwrap() + 1.0),
        ),
        ("looping", json!(false)),
        ("extra", json!(true)),
    ] {
        let mut changed = original.clone();
        changed[field] = value;
        assert!(
            open(s.clone())
                .unwrap()
                .restore_untrusted_physics(forge_action(&saved, &original, &changed))
                .is_err(),
            "{field}"
        );
    }
    let mut memory = open(s.clone())
        .unwrap()
        .restore_physics_checkpoint(&saved)
        .unwrap();
    let mut wire = open(s)
        .unwrap()
        .restore_untrusted_physics(saved.to_transfer().unwrap().read().unwrap())
        .unwrap();
    let before = live.physics_work().unwrap().commands_applied;
    for tick in 450..600 {
        let receipt = live.step(tick).unwrap();
        assert_eq!(receipt, memory.step(tick).unwrap());
        assert_eq!(receipt, wire.step(tick).unwrap());
    }
    assert_eq!(live.checkpoint(), memory.checkpoint());
    assert_eq!(live.checkpoint(), wire.checkpoint());
    assert_eq!(live.physics_work().unwrap().commands_applied - before, 300);
}
#[test]
fn animation_actions_base_graph_changes_keep_attack_epoch_and_independent_root_fades() {
    let mut s = source(2);
    s["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){if(ctx.tick===0){ctx.setState({events:0});for(let i=0;i<2;i++)ctx.controlAnimation({instance:'animation-instance:actor-'+String(i).padStart(2,'0'),control:{op:'play',clip:'clip:attack',looping:true}});}if(ctx.tick===20)ctx.writeField('actor:actor-01','instance:parameters','/p_speed',1);if(ctx.tick===100)ctx.writeField('actor:actor-01','instance:parameters','/p_speed',0);},onEvent(e,ctx){if(e.sourceSystem==='engine:physics')return;if(e.payload.epoch!==1)throw Error('graph restarted attack epoch');const s=ctx.getState();s.events++;ctx.setState(s);}};"#
    );
    let mut live = open(s.clone()).unwrap();
    let mut requested = 0.0;
    for tick in 0..30 {
        live.step(tick).unwrap();
        requested += component(&live.checkpoint(), 1, "instance:root")["deltaX"]
            .as_f64()
            .unwrap();
    }
    let saved = live.capture_physics_checkpoint().unwrap();
    let mut restored = open(s)
        .unwrap()
        .restore_untrusted_physics(saved.to_transfer().unwrap().read().unwrap())
        .unwrap();
    for tick in 30..150 {
        let receipt = live.step(tick).unwrap();
        assert_eq!(receipt, restored.step(tick).unwrap());
        let state = live.checkpoint();
        requested += component(&state, 1, "instance:root")["deltaX"]
            .as_f64()
            .unwrap();
        assert_eq!(component(&state, 1, "instance:events")["epoch"], json!(1));
        assert_eq!(
            component(&state, 1, "instance:clock")["clipId"],
            json!("clip:attack")
        );
    }
    assert!(requested > 1.0);
    let state = live.checkpoint();
    assert_eq!(
        component(&state, 1, "instance:controller")["stateId"],
        json!("state:idle")
    );
    assert_eq!(
        component(&state, 1, "instance:root")["deltaX"].as_f64(),
        Some(0.0)
    );
    assert_eq!(state.state.systems["fixture:run"]["events"], json!(10));
    assert_eq!(state, restored.checkpoint());
}
#[test]
fn animation_actions_late_actor_phase_overflow_rolls_back_all_prepared_intents_before_solver() {
    let mut s = source(32);
    s["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){for(let i=0;i<32;i++)ctx.controlAnimation({instance:'animation-instance:actor-'+String(i).padStart(2,'0'),control:{op:'play',clip:'clip:attack',looping:true}});ctx.controlAnimation({instance:'animation-instance:actor-31',control:{op:'seek',position_tick:9007199254740991}});}};"#
    );
    let mut live = open(s).unwrap();
    let before = live.checkpoint();
    let error = live.step(0).unwrap_err();
    assert_eq!(error.code, "SDK_ANIMATION_ACTION_INVALID");
    assert!(error.detail.contains("animation-instance:actor-31"));
    assert_eq!(live.checkpoint(), before);
    assert_eq!(live.physics_work().unwrap().steps, 0);
    assert_eq!(live.physics_work().unwrap().commands_applied, 0);
    assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
}
