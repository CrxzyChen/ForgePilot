use super::*;

fn selected(physics: bool) -> Value {
    let mut v = source(true);
    if !physics {
        v.as_object_mut().unwrap().remove("physics");
        v.as_object_mut().unwrap().remove("engine_write_policy");
    }
    v["activity"] = json!({"version":"native-activity/1","focus":"fixture:body",
        "cells":[{"id":"cell:home","min":[-2,-3,-3],"max":[2,3,3]}],
        "systems":{"fixture:local":["cell:home"]}});
    v["modules"][0]["code"] = json!(
        r#"
exports.run={onFixedUpdate(ctx){ctx.setState(ctx.tick+1);ctx.emit('fixture:message',{tick:ctx.tick});}};
exports.local={onFixedUpdate(ctx){const s=ctx.getState()||{fixed:[],events:[]};s.fixed.push(ctx.tick);ctx.setState(s);},onEvent(e,ctx){if(e.type!=='fixture:message')return;const s=ctx.getState()||{fixed:[],events:[]};s.events.push(e.payload.tick);ctx.setState(s);}};
"#
    );
    let mut local = v["systems"][0].clone();
    local["id"] = json!("fixture:local");
    local["export"] = json!("local");
    local["writable"] = json!([]);
    local["object_namespace"] = Value::Null;
    v["systems"].as_array_mut().unwrap().push(local);
    v
}
#[test]
fn activity_committed_boundaries_global_economy_events_and_restore() {
    let mut v = selected(false);
    let code=v["modules"][0]["code"].as_str().unwrap().replace("ctx.setState(ctx.tick+1);", "ctx.setState(ctx.tick+1);if(ctx.tick<4)ctx.writeField('fixture:body','fixture:transform','/position/x',[20,-2,20,0][ctx.tick]);");
    v["modules"][0]["code"] = json!(code);
    let mut live = open(v.clone()).unwrap();
    for t in 0..4 {
        live.step(t).unwrap();
    }
    let snapshot = live.checkpoint();
    // Tick 3 finished inside; the cached activity from its start was outside.
    let mut restored = program(v.clone())
        .restore(snapshot, Duration::from_secs(1))
        .unwrap();
    for t in 4..7 {
        assert_eq!(live.step(t).unwrap(), restored.step(t).unwrap());
    }
    let state = live.checkpoint().state.systems;
    assert_eq!(state["fixture:run"], 7);
    assert_eq!(state["fixture:local"]["fixed"], json!([0, 2, 4, 5, 6]));
    assert_eq!(state["fixture:local"]["events"], json!([0, 1, 2, 3, 4, 5]));
    assert_eq!(live.work().activity_fixed_skips, 2);
    let saved = live.checkpoint();
    v["activity"]["cells"][0]["max"][0] = json!(3);
    assert_eq!(
        program(v)
            .restore(saved, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
}
#[test]
fn activity_parent_world_position_visibility_union_and_disabled_failure() {
    let mut v = selected(false);
    v["object_states"]["fixture:body"]["parent"] = json!("fixture:floor");
    v["components"][1][1]["value"]["position"]["x"] = json!(20);
    v["object_states"]["fixture:body"]["visible"] = json!(false);
    let mut outside = open(v.clone()).unwrap();
    outside.step(0).unwrap();
    assert_eq!(outside.work().activity_fixed_skips, 1);
    v["activity"]["cells"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"cell:away","min":[19,-3,-3],"max":[21,3,3]}));
    v["activity"]["systems"]["fixture:local"] = json!(["cell:home", "cell:away"]);
    let mut inside = open(v.clone()).unwrap();
    inside.step(0).unwrap();
    assert_eq!(inside.work().activity_fixed_skips, 0);
    v["object_states"]["fixture:floor"]["enabled"] = json!(false);
    assert_eq!(open(v).unwrap_err().code, "SDK_ACTIVITY_FOCUS_UNAVAILABLE");
}
#[test]
fn activity_invalid_source_is_not_silently_global() {
    for (path, bad) in [
        ("/activity/version", json!("native-activity/2")),
        ("/activity/cells", json!([])),
        (
            "/activity/systems",
            json!({"fixture:unknown":["cell:home"]}),
        ),
        ("/activity/systems/fixture:local", json!(["cell:missing"])),
        (
            "/activity/systems/fixture:local",
            json!(["cell:home", "cell:home"]),
        ),
        ("/activity/cells/0/min/0", json!(2)),
        ("/activity/cells/0/max/0", json!(100001)),
    ] {
        let mut v = selected(false);
        *v.pointer_mut(path).unwrap() = bad;
        assert_eq!(
            open(v).unwrap_err().code,
            "SDK_ACTIVITY_SOURCE_INVALID",
            "{path}"
        );
    }
    let mut v = selected(false);
    v["activity"]["focus"] = json!("fixture:missing");
    assert_eq!(open(v).unwrap_err().code, "SDK_ACTIVITY_FOCUS_UNAVAILABLE");
    let mut v = selected(false);
    v["activity"]["camera"] = json!(true);
    assert!(serde_json::from_value::<NativeProgram>(v).is_err());
    let mut v = selected(false);
    v["activity"]["cells"] = json!(vec![v["activity"]["cells"][0].clone(); 257]);
    assert_eq!(open(v).unwrap_err().code, "SDK_ACTIVITY_SOURCE_INVALID");
}
#[test]
fn activity_focus_lifecycle_failure_stops_session_without_partial_tick() {
    let mut v = selected(false);
    v["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){const o=ctx.readObject('fixture:body');ctx.writeObjectState('fixture:body',{...o.local,enabled:false});}};exports.local={onFixedUpdate(ctx){ctx.setState(1);}};"
    );
    let mut live = open(v).unwrap();
    live.step(0).unwrap();
    let before = live.checkpoint();
    assert_eq!(
        live.step(1).unwrap_err().code,
        "SDK_ACTIVITY_FOCUS_UNAVAILABLE"
    );
    assert_eq!(live.checkpoint(), before);
    assert_eq!(live.step(1).unwrap_err().code, "SDK_SESSION_FAILED");
}
#[test]
fn activity_physics_checkpoint_rebuilds_selection_without_catchup() {
    let mut v = selected(true);
    v["physics"]["world"]["gravity"] = json!([0, 0, 0]);
    v["physics"]["world"]["bodies"][0]["velocity"] = json!([6, 0, 0]);
    let mut live = open(v.clone()).unwrap();
    for t in 0..30 {
        live.step(t).unwrap();
    }
    let snapshot = live.capture_physics_checkpoint().unwrap();
    let mut restored = program(v)
        .restore_physics_checkpoint(&snapshot, Duration::from_secs(1))
        .unwrap();
    for t in 30..36 {
        assert_eq!(live.step(t).unwrap(), restored.step(t).unwrap());
    }
    assert!(restored.work().activity_fixed_skips >= 6);
    assert_eq!(live.checkpoint().state.systems["fixture:run"], 36);
}

#[test]
fn selected_activity_observation_preserves_receipts_and_reports_one_admission_stage() {
    let mut plain = open(selected(false)).unwrap();
    let mut observed = open(selected(false)).unwrap();
    for tick in 0..8 {
        let mut phases = Vec::new();
        let receipt = observed.step_with_persistence_input_observed(tick, vec![], vec![], |p| phases.push(p)).unwrap();
        assert_eq!(receipt, plain.step(tick).unwrap());
        assert_eq!(observed.checkpoint(), plain.checkpoint());
        assert_eq!(phases.iter().filter(|p| **p == "runtimeActivity").count(), 1);
        assert_eq!(&phases[..3], &["runtimeBegin", "runtimeActivity", "runtimeAdmission"]);
    }
    let before = observed.checkpoint();
    observed.cancellation_handle().cancel();
    let mut phases = Vec::new();
    assert_eq!(observed.step_with_persistence_input_observed(8, vec![], vec![], |p| phases.push(p)).unwrap_err().code, "SDK_EXECUTION_CANCELLED");
    assert_eq!(phases, vec!["runtimeBegin"]);
    assert_eq!(observed.checkpoint(), before);
    assert_eq!(observed.step(8).unwrap_err().code, "SDK_SESSION_FAILED");
}

#[test]
fn selected_activity_failed_refresh_is_not_reported_as_completed_or_committed() {
    let mut v = selected(false);
    v["modules"][0]["code"] = json!("exports.run={onFixedUpdate(ctx){const o=ctx.readObject('fixture:body');ctx.writeObjectState('fixture:body',{...o.local,enabled:false});}};exports.local={onFixedUpdate(ctx){}};");
    let mut live = open(v).unwrap(); live.step(0).unwrap();
    let before = live.checkpoint(); let mut phases = Vec::new();
    assert_eq!(live.step_with_persistence_input_observed(1, vec![], vec![], |p| phases.push(p)).unwrap_err().code, "SDK_ACTIVITY_FOCUS_UNAVAILABLE");
    assert_eq!(phases, vec!["runtimeBegin"]);
    assert_eq!(live.checkpoint(), before);
    assert_eq!(live.step(1).unwrap_err().code, "SDK_SESSION_FAILED");
}
