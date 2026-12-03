use super::*;
use crate::native_execution::{InputPhase, PersistenceInput, PersistenceOutcome};
use serde_json::json;
mod restore_definition;
mod network;

fn source(code: &str) -> Value {
    let scene: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/r10/native-render-2d/scenes/main.game.json"
    ))
    .unwrap();
    let registry: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/r10/native-render-2d/capabilities/native-components.json"
    ))
    .unwrap();
    let objects = scene["objects"].as_array().unwrap();
    let components = objects.iter().flat_map(|o| o["components"].as_array().unwrap().iter().map(move |c|
        json!([{"object":o["id"],"component":c["id"]},{"component_type":c["type"],"value":c["data"]}]))).collect::<Vec<_>>();
    json!({"op":"open","input_actions":{"input:move":"number","input:key":"boolean"},"project_revision":"a".repeat(64),
        "registry":registry,"objects":objects.iter().map(|o|o["id"].clone()).collect::<Vec<_>>(),"components":components,
        "modules":[{"id":"fixture:movement","source":"scripts/movement.ts","code":code}],
        "systems":[{"id":"fixture:movement","module":"fixture:movement","export":"movement","writable":[{"object":"fixture:actor","component":"instance:transform"}],"object_namespace":"fixture"}],"seed":7})
}
fn open(value: &Value) -> WorldRuntime {
    WorldRuntime::open(
        serde_json::from_value(value.clone()).unwrap(),
        None,
        Duration::from_secs(1),
    )
    .unwrap()
}

#[test]
fn real_scripts_commit_deterministically_and_keep_input_edges() {
    let source = source(
        "exports.movement={onFixedUpdate(ctx){const n=ctx.readInput('input:move')||0;ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+n);ctx.setState({random:ctx.randomU32(),tick:ctx.tick});}};",
    );
    let mut a = open(&source);
    let mut b = open(&source);
    assert_ne!(a.id(), b.id());
    for tick in 0..60 {
        let input = if tick % 2 == 0 {
            vec![
                json!({"action":"input:move","value":2}),
                json!({"action":"input:key","value":1}),
                json!({"action":"input:key","value":0}),
            ]
        } else {
            vec![]
        };
        let committed = a.advance(&input).unwrap();
        assert_eq!(committed, b.advance(&input).unwrap());
        if !input.is_empty() {
            assert_eq!(committed.state.input_events[1].phase, InputPhase::Pressed);
            assert_eq!(committed.state.input_events[2].phase, InputPhase::Released);
            assert_eq!(committed.state.inputs["input:key"], json!(false));
        }
    }
    assert_eq!(a.diagnostic_checkpoint(), b.diagnostic_checkpoint());
    assert_eq!(a.tick(), 60);
    assert_eq!(a.work().module_compilations, 1);
    let world = a.observe_world();
    let x = &world
        .components
        .iter()
        .find(|(k, _)| k.object == "fixture:actor" && k.component == "instance:transform")
        .unwrap()
        .1
        .value["position"]["x"];
    assert_eq!(x.as_f64(), Some(120.));
}

#[test]
fn rejected_input_does_not_enter_world_and_session_remains_usable() {
    let mut session = open(&source(
        "exports.movement={onFixedUpdate(ctx){ctx.setState(ctx.tick)}};",
    ));
    let before = session.diagnostic_checkpoint();
    for (inputs, code) in [
        (
            vec![json!({"action":"input:other","value":1})],
            "NATIVE_PLAYER_INPUT_UNDECLARED",
        ),
        (
            vec![json!({"action":"input:key","value":2})],
            "NATIVE_PLAYER_INPUT_INVALID",
        ),
        (
            vec![json!({"action":"input:move","value":[1,2]})],
            "SDK_INPUT_DECLARATION",
        ),
        (
            vec![json!({"action":"input:move","value":1}); 257],
            "SDK_INPUT_LIMIT",
        ),
    ] {
        assert_eq!(session.advance(&inputs).unwrap_err().code, code);
        assert_eq!(session.diagnostic_checkpoint(), before);
    }
    session.advance(&[]).unwrap();
    assert_eq!(session.tick(), 1);
}

#[test]
fn unauthorized_and_script_failures_keep_last_commit_and_require_rebuild() {
    for unauthorized in [false, true] {
        let mut value = source(
            "exports.movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',9);ctx.setState(42);throw Error('deliberate failure')}};",
        );
        if unauthorized {
            value["systems"][0]["writable"] = json!([]);
            value["systems"][0]["object_namespace"] = Value::Null;
        }
        let mut session = open(&value);
        let before = session.diagnostic_checkpoint();
        let error = session.advance(&[]).unwrap_err();
        assert_eq!(error.code, "SDK_SYSTEM_FAILED");
        if unauthorized {
            assert!(
                error.detail.contains("SDK_WRITE_DENIED"),
                "{}",
                error.detail
            );
        }
        assert_eq!(session.diagnostic_checkpoint(), before);
        assert_eq!(session.advance(&[]).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}

#[test]
fn cancellation_and_deadline_fail_without_committing() {
    let value = source("exports.movement={onFixedUpdate(){while(true){}}};");
    let mut session = WorldRuntime::open(
        serde_json::from_value(value.clone()).unwrap(),
        None,
        Duration::from_millis(30),
    )
    .unwrap();
    let before = session.diagnostic_checkpoint();
    assert_eq!(
        session.advance(&[]).unwrap_err().code,
        "SDK_EXECUTION_TIMEOUT"
    );
    assert_eq!(session.diagnostic_checkpoint(), before);
    assert_eq!(session.advance(&[]).unwrap_err().code, "SDK_SESSION_FAILED");
    let mut session = open(&value);
    session.cancellation_handle().cancel();
    assert_eq!(
        session.advance(&[]).unwrap_err().code,
        "SDK_EXECUTION_CANCELLED"
    );
    assert_eq!(session.tick(), 0);
    assert_eq!(session.advance(&[]).unwrap_err().code, "SDK_SESSION_FAILED");
}

#[test]
fn external_results_are_session_bound_and_consumed_only_at_commit() {
    let mut value = source(
        "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({id:ctx.requestSave('slot')});else{const s=ctx.getState();const r=ctx.takePersistenceResult(s.id);ctx.setState({id:s.id,result:r?.outcome.status||'absent'});}}};",
    );
    value["persistence"] = json!("native-persistence-mailbox/1");
    let mut session = open(&value);
    session.advance(&[]).unwrap();
    let input = PersistenceInput {
        id: session.pending_persistence_requests()[0].id.clone(),
        outcome: PersistenceOutcome::Saved { tick: 1 },
    };
    let before = session.diagnostic_checkpoint();
    assert_eq!(
        session
            .accept_persistence_input("session:stale", input.clone())
            .unwrap_err()
            .code,
        "NATIVE_SAVE_SESSION_CONFLICT"
    );
    let id = session.id().to_owned();
    session
        .accept_persistence_input(&id, input.clone())
        .unwrap();
    assert_eq!(
        session
            .accept_persistence_input(&id, input.clone())
            .unwrap_err()
            .code,
        "NATIVE_SAVE_DUPLICATE_COMPLETION"
    );
    assert!(session.pending_persistence_requests().is_empty());
    assert_eq!(session.diagnostic_checkpoint(), before);
    let SaveCapture::Components(saved) = session.capture_save(None).unwrap() else {
        panic!("plain fixture")
    };
    assert_eq!(
        saved.state.persistence.unwrap().requests[0].outcome,
        Some(input.outcome.clone())
    );
    assert_eq!(session.diagnostic_checkpoint(), before);
    assert!(
        session
            .advance(&[json!({"action":"input:unknown","value":1})])
            .is_err()
    );
    assert!(session.take_persistence_trace().is_empty());
    let committed = session.advance(&[]).unwrap();
    assert_eq!(committed.state.persistence_inputs, vec![input.clone()]);
    assert_eq!(session.take_persistence_trace(), vec![input]);
    assert!(session.take_persistence_trace().is_empty());
    assert_eq!(
        session.diagnostic_checkpoint().state.systems["fixture:movement"]["result"],
        "saved"
    );
    assert!(
        session
            .advance(&[])
            .unwrap()
            .state
            .persistence_inputs
            .is_empty()
    );
    assert_eq!(
        session.diagnostic_checkpoint().state.systems["fixture:movement"]["result"],
        "absent"
    );
}

#[test]
fn restore_builds_independent_candidate_and_failed_construction_preserves_live_session() {
    let value = source("exports.movement={onFixedUpdate(ctx){ctx.setState(ctx.randomU32())}};");
    let mut live = open(&value);
    live.advance(&[]).unwrap();
    let saved = live.diagnostic_checkpoint();
    let id = live.id().to_owned();
    let mut bad = saved.clone();
    bad.execution_revision = "bad".into();
    assert!(
        WorldRuntime::open(
            serde_json::from_value(value.clone()).unwrap(),
            Some(RestorePoint::Components(bad)),
            Duration::from_secs(1)
        )
        .is_err()
    );
    assert_eq!(live.id(), id);
    assert_eq!(live.diagnostic_checkpoint(), saved);
    let mut restored = WorldRuntime::open(
        serde_json::from_value(value).unwrap(),
        Some(RestorePoint::Components(saved.clone())),
        Duration::from_secs(1),
    )
    .unwrap();
    assert_ne!(live.id(), restored.id());
    assert_eq!(restored.diagnostic_checkpoint(), saved);
    assert_eq!(live.advance(&[]).unwrap(), restored.advance(&[]).unwrap());
}

#[test]
fn failed_script_keeps_uncommitted_outcome_and_restore_cancels_only_unfinished_io() {
    let mut value = source(
        "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({id:ctx.requestSave('slot'),other:ctx.requestSave('other')});else{ctx.takePersistenceResult(ctx.getState().id);throw Error('after consuming result');}}};",
    );
    value["persistence"] = json!("native-persistence-mailbox/1");
    let mut session = open(&value);
    session.advance(&[]).unwrap();
    let before = session.diagnostic_checkpoint();
    let input = PersistenceInput {
        id: session.pending_persistence_requests()[0].id.clone(),
        outcome: PersistenceOutcome::Saved { tick: 1 },
    };
    let id = session.id().to_owned();
    session
        .accept_persistence_input(&id, input.clone())
        .unwrap();
    assert_eq!(session.advance(&[]).unwrap_err().code, "SDK_SYSTEM_FAILED");
    assert_eq!(session.diagnostic_checkpoint(), before);
    assert!(session.take_persistence_trace().is_empty());
    let SaveCapture::Components(saved) = session.capture_save(None).unwrap() else {
        panic!("plain fixture")
    };
    assert_eq!(
        saved.state.persistence.as_ref().unwrap().requests[0].outcome,
        Some(input.outcome.clone())
    );
    assert_eq!(session.advance(&[]).unwrap_err().code, "SDK_SESSION_FAILED");
    let RestorePoint::Components(restored) =
        RestorePoint::Components(saved).cancel_pending_external_requests()
    else {
        panic!("plain fixture")
    };
    let requests = restored.state.persistence.unwrap().requests;
    assert_eq!(requests[0].outcome, Some(input.outcome));
    assert_eq!(
        requests[1].outcome,
        Some(PersistenceOutcome::Failed {
            code: "NATIVE_SAVE_RESTORE_CANCELLED".into()
        })
    );
    assert_eq!(session.diagnostic_checkpoint(), before);
}

#[test]
fn ui_and_keyboard_edges_commit_same_world_and_duplicate_sequence_is_rejected() {
    let program = source(
        "exports.movement={onFixedUpdate(ctx){const n=ctx.inputEvents().filter(e=>e.action==='input:key'&&e.phase==='pressed').length;ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+n);}};",
    );
    let mut keyboard = open(&program);
    let mut ui = open(&program);
    let source = json!({"documents":[{"id":"ui:menu","text":json!({"nodes":[{"id":"menu:go","kind":"button","visible":true,"enabled":true}]}).to_string(),"bindings":[{"node":"menu:go","action":"input:key"}]}]});
    ui.bind_ui(Some(&source)).unwrap();
    let plain = [
        json!({"action":"input:key","value":1,"auditSequence":1}),
        json!({"action":"input:key","value":0,"auditSequence":2}),
    ];
    let mut guarded = plain.clone();
    for input in &mut guarded {
        input["ui"] = json!({"session":ui.id(),"document":"ui:menu","node":"menu:go","view":1});
    }
    assert_eq!(
        keyboard.advance(&plain).unwrap(),
        ui.advance(&guarded).unwrap()
    );
    assert_eq!(
        ui.advance(&guarded).unwrap_err().code,
        "NATIVE_INPUT_SEQUENCE"
    );
    assert_eq!(ui.tick(), 1);
    assert_eq!(keyboard.diagnostic_checkpoint(), ui.diagnostic_checkpoint());
    ui.advance(&[]).unwrap();
    assert_eq!(ui.tick(), 2);
}
#[test]
fn stale_ui_session_target_and_live_disabled_state_reject_only_input_not_session() {
    let mut program = source(
        "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.writeField('fixture:actor','instance:ui','/enabled',false);}};",
    );
    program["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"fixture:ui","label":"UI","fields":[{"name":"visible","type":"boolean","default":true},{"name":"enabled","type":"boolean","default":true}]}));
    program["components"].as_array_mut().unwrap().push(json!([{"object":"fixture:actor","component":"instance:ui"},{"component_type":"fixture:ui","value":{"visible":true,"enabled":true}}]));
    let mut session = open(&program);
    let source = json!({"documents":[{"id":"ui:menu","text":json!({"nodes":[{"id":"menu:go","kind":"button","visible":true,"enabled":true}]}).to_string(),"bindings":[{"node":"menu:go","action":"input:key"}],"stateBindings":[{"node":"menu:go","key":{"object":"fixture:actor","component":"instance:ui"}}]}]});
    session.bind_ui(Some(&source)).unwrap();
    session.advance(&[]).unwrap();
    for (session_id, node, view, code) in [
        (
            session.id().to_owned(),
            "menu:go",
            1,
            "NATIVE_UI_TARGET_STALE",
        ),
        (
            "old-session".into(),
            "menu:go",
            1,
            "NATIVE_INPUT_SESSION_STALE",
        ),
        (
            session.id().to_owned(),
            "menu:missing",
            1,
            "NATIVE_UI_TARGET_UNDECLARED",
        ),
        (
            session.id().to_owned(),
            "menu:go",
            0,
            "NATIVE_UI_VIEW_UNPRESENTED",
        ),
    ] {
        let receipt=session.advance(&[json!({"action":"input:key","value":1,"ui":{"session":session_id,"document":"ui:menu","node":node,"view":view}}),json!({"action":"input:move","value":3})]).unwrap();
        assert_eq!(receipt.state.input_events.len(), 1);
        assert_eq!(receipt.state.input_events[0].action, "input:move");
        let rejected = session.take_input_rejections();
        assert_eq!(rejected.len(), 1);
        assert_eq!(rejected[0].index, 0);
        assert_eq!(rejected[0].code, code);
    }
    session.advance(&[]).unwrap();
    assert!(session.take_input_rejections().is_empty());
}


#[test]
fn grouped_output_observation_preserves_live_and_failed_session_exports_without_aliasing() {
    use ai_game_core::{ComponentData, ComponentKey};
    use std::collections::BTreeMap;
    fn equivalent(session: &WorldRuntime) -> WorldObservation<BTreeMap<String, BTreeMap<String, ComponentData>>> {
        let flat = session.observe_world();
        let grouped = session.observe_output_world();
        assert_eq!(grouped.objects, flat.objects);
        assert_eq!(grouped.metadata, flat.metadata);
        assert_eq!(grouped.transforms2d, flat.transforms2d);
        assert_eq!(grouped.transforms3d, flat.transforms3d);
        let flattened: Vec<_> = grouped.components.iter().flat_map(|(object, components)| {
            components.iter().map(move |(component, data)| (ComponentKey {
                object: object.clone(), component: component.clone(),
            }, data.clone()))
        }).collect();
        assert_eq!(flattened, flat.components);
        grouped
    }
    for graph in [false, true] {
        let mut definition = source("exports.movement={onFixedUpdate(ctx){const n=ctx.readInput('input:move')||0;ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+n);if(ctx.readInput('input:key'))throw Error('grouped-observation-failure');}};");
        definition["objects"].as_array_mut().unwrap().push(json!("fixture:empty"));
        if graph {
            let states: serde_json::Map<String, Value> = definition["objects"].as_array().unwrap()
                .iter().enumerate().map(|(order, id)| {
                    let id = id.as_str().unwrap();
                    (id.into(), json!({"name":id,"parent":null,"enabled":true,"visible":true,"order":order}))
                }).collect();
            definition["object_states"] = Value::Object(states);
            definition["spatial"] = json!("shape2d-snapshot/2");
        }
        let mut session = open(&definition);
        session.advance(&[json!({"action":"input:move","value":2})]).unwrap();
        let checkpoint = session.diagnostic_checkpoint();
        let mut detached = equivalent(&session);
        assert!(detached.objects.iter().any(|id| id == "fixture:empty"));
        assert!(!detached.components.contains_key("fixture:empty"));
        assert_eq!(detached.metadata.is_some(), graph);
        assert_eq!(detached.transforms2d.is_some(), graph);
        assert_eq!(detached.components["fixture:actor"]["instance:transform"].value["position"]["x"], 2.0);
        detached.components.get_mut("fixture:actor").unwrap().get_mut("instance:transform").unwrap().value["position"]["x"] = json!(999);
        if let Some(metadata) = &mut detached.metadata {
            metadata.get_mut("fixture:actor").unwrap().local.name = "Detached name".into();
        }
        if let Some(transforms) = &mut detached.transforms2d {
            transforms.get_mut("fixture:actor").unwrap()[4] = 999.;
        }
        assert_eq!(session.diagnostic_checkpoint(), checkpoint);
        session.advance(&[json!({"action":"input:move","value":3})]).unwrap();
        let live = equivalent(&session);
        assert_eq!(live.components["fixture:actor"]["instance:transform"].value["position"]["x"], 5.0);
        assert_eq!(detached.components["fixture:actor"]["instance:transform"].value["position"]["x"], 999);
        if graph {
            assert_eq!(live.metadata.as_ref().unwrap()["fixture:actor"].local.name, "fixture:actor");
            assert_eq!(live.transforms2d.as_ref().unwrap()["fixture:actor"][4], 5.);
        }
        let before_failure = session.diagnostic_checkpoint();
        assert_eq!(session.advance(&[json!({"action":"input:key","value":1})]).unwrap_err().code, "SDK_SYSTEM_FAILED");
        assert_eq!(session.diagnostic_checkpoint(), before_failure);
        let failed = equivalent(&session);
        assert_eq!(failed.components, live.components);
        assert_eq!(failed.metadata, live.metadata);
        assert_eq!(failed.transforms2d, live.transforms2d);
        assert_eq!(session.advance(&[]).unwrap_err().code, "SDK_SESSION_FAILED");
        drop(session);
        assert_eq!(failed.components["fixture:actor"]["instance:transform"].value["position"]["x"], 5.0);
    }
}
