use super::*;
use crate::{admission::NativeProgram, native_schema::ComponentSchemas};
use serde_json::json;
use sha2::{Digest, Sha256};

const TIMEOUT: Duration = Duration::from_secs(1);
fn source() -> Value {
    let mut raw: Value = serde_json::from_str(include_str!(
        "../../../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    let mut animation: Value = serde_json::from_str(include_str!(
        "../../../../../fixtures/engine/runtime/animation-clock-source.json"
    ))
    .unwrap();
    let definition = json!({"version":"native-animation-events/1","clips":[
        {"id":"clip:move","durationTicks":60,"markers":[{"id":"animation-event:step","tick":3}]},
        {"id":"clip:other","durationTicks":20,"markers":[]}
    ]});
    let hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&definition).unwrap())
    );
    animation["animation"]["version"] = json!("native-animation-clocks/3");
    animation["animation"]["events"] = json!({"definition":definition,"bindings":[]});
    let cursor = json!({"version":"native-animation-event-cursor/1","resourceHash":hash,
        "instanceId":"animation-instance:a","clipId":"clip:move","epoch":0,"absoluteTick":0,"simulationTick":0});
    let bindings = animation["animation"]["bindings"]
        .as_array()
        .unwrap()
        .clone();
    for binding in bindings {
        let object = binding["key"]["object"].as_str().unwrap();
        let key = json!({"object":object,"component":"instance:events"});
        animation["animation"]["events"]["bindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({"instance":binding["id"],"key":key}));
        let mut value = cursor.clone();
        value["instanceId"] = binding["id"].clone();
        animation["components"]
            .as_array_mut()
            .unwrap()
            .push(json!([key,{"component_type":"animation:event-cursor","value":value}]));
        raw["object_states"][object] =
            json!({"name":object,"parent":null,"enabled":true,"visible":true,"order":2});
    }
    for pair in animation["components"].as_array_mut().unwrap() {
        if pair[1]["component_type"] == "animation:clock" {
            pair[1]["value"]["positionTick"] = json!(0);
        }
    }
    raw["animation"] = animation["animation"].clone();
    raw["objects"]
        .as_array_mut()
        .unwrap()
        .extend(animation["objects"].as_array().unwrap().iter().cloned());
    raw["components"]
        .as_array_mut()
        .unwrap()
        .extend(animation["components"].as_array().unwrap().iter().cloned());
    raw["registry"]["components"]
        .as_array_mut()
        .unwrap()
        .extend(
            animation["registry"]["components"]
                .as_array()
                .unwrap()
                .iter()
                .cloned(),
        );
    raw["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"animation:event-cursor","label":"Event cursor","fields":cursor.as_object().unwrap().iter().map(|(name,value)|json!({"name":name,"type":if value.is_number(){"number"}else{"string"},"default":value})).collect::<Vec<_>>()}));
    raw["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({seen:0});},onEvent(e,ctx){if(e.sourceSystem==='engine:animation'){const s=ctx.getState();s.seen++;ctx.setState(s);}}};"
    );
    raw
}
fn active() -> (
    NativeExecution<ComponentSchemas>,
    Definition<ComponentSchemas>,
) {
    let program: NativeProgram = serde_json::from_value(source()).unwrap();
    let mut execution = program.open(TIMEOUT).unwrap();
    let definition = Definition::capture(&execution).unwrap();
    for tick in 0..3 {
        execution.step(tick).unwrap();
    }
    assert_eq!(
        execution
            .checkpoint()
            .state
            .pending_events
            .iter()
            .filter(|e| e.source_system == "engine:animation")
            .count(),
        2
    );
    (execution, definition)
}
fn restore_owned(
    definition: &Definition<ComponentSchemas>,
    saved: NativePhysicsCheckpoint,
    observed: &mut dyn FnMut(&'static str),
) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
    let NativePhysicsCheckpoint {
        components,
        physics,
        navigation,
    } = saved;
    definition.restore_parts(
        Cow::Owned(components),
        PhysicsRestore::Checkpoint(&physics),
        navigation.as_ref(),
        VmAssembly::Independent(TIMEOUT),
        observed,
    )
}

#[test]
fn owned_restore_matches_borrowed_after_solver_rollback_and_keeps_independent_state() {
    let (mut original, definition) = active();
    let checkpoint = original.capture_physics_checkpoint().unwrap();
    let before = checkpoint.components.clone();
    let mut borrowed = definition
        .restore_checked(&checkpoint, VmAssembly::Independent(TIMEOUT), &mut |_| {})
        .unwrap();
    assert_eq!(
        checkpoint.components, before,
        "borrowed restore must leave the caller's complete checkpoint intact"
    );
    let moving = original.capture_physics_checkpoint().unwrap();
    let key = ComponentKey {
        object: "actor:a".into(),
        component: "instance:clock".into(),
    };
    let pointer = moving
        .components
        .components
        .iter()
        .find(|(k, _)| k == &key)
        .unwrap()
        .1
        .value["instanceId"]
        .as_str()
        .unwrap()
        .as_ptr();
    let mut stages = Vec::new();
    let mut owned = restore_owned(&definition, moving, &mut |s| stages.push(s)).unwrap();
    assert_eq!(
        owned
            .world
            .borrow()
            .inspect_committed_component(&key)
            .unwrap()
            .unwrap()
            .value["instanceId"]
            .as_str()
            .unwrap()
            .as_ptr(),
        pointer
    );
    assert!(!Rc::ptr_eq(&original.world, &owned.world));
    assert!(!Rc::ptr_eq(&original.state, &owned.state));
    assert!(!Rc::ptr_eq(&borrowed.world, &owned.world));
    assert!(!Rc::ptr_eq(&borrowed.state, &owned.state));
    let driver = owned.systems.animation.as_ref().unwrap().borrow();
    assert_eq!(
        driver.validate_event_mailbox(&before),
        driver.validate_committed_event_mailbox(&owned.world.borrow(), before.tick, &before.state)
    );
    drop(driver);
    let position = |stage| stages.iter().position(|s| *s == stage).unwrap();
    assert!(
        position("restore-solver-component-validation")
            < position("restore-animation-mailbox-validation")
    );
    assert!(
        position("restore-animation-state-validation")
            < position("restore-animation-mailbox-validation")
    );
    assert_eq!(owned.checkpoint(), before);
    assert_eq!(borrowed.checkpoint(), before);
    for tick in 3..8 {
        let expected = original.step(tick).unwrap();
        assert_eq!(borrowed.step(tick).unwrap(), expected);
        assert_eq!(owned.step(tick).unwrap(), expected);
    }
    assert_eq!(original.checkpoint(), owned.checkpoint());
    assert_eq!(checkpoint.components, before);
    owned.cancellation_handle().cancel();
    assert!(owned.step(8).is_err());
    assert!(borrowed.step(8).is_ok());
    assert!(original.step(8).is_ok());
}

#[test]
fn owned_restore_mailbox_and_component_failures_leave_active_source_unchanged() {
    let (mut original, definition) = active();
    let before = original.checkpoint();
    for mutation in [
        "mailbox-missing",
        "mailbox-reordered",
        "mailbox-duplicate",
        "cursor-before-state",
        "clock-before-mailbox",
        "mailbox-before-state",
        "metadata",
    ] {
        let mut saved = original.capture_physics_checkpoint().unwrap();
        let clock = saved
            .components
            .components
            .iter()
            .position(|(k, _)| k.object == "actor:a" && k.component == "instance:clock")
            .unwrap();
        let cursor = saved
            .components
            .components
            .iter()
            .position(|(k, _)| k.object == "actor:a" && k.component == "instance:events")
            .unwrap();
        let markers = saved
            .components
            .state
            .pending_events
            .iter()
            .enumerate()
            .filter(|(_, e)| e.source_system == "engine:animation")
            .map(|(i, _)| i)
            .collect::<Vec<_>>();
        match mutation {
            "mailbox-missing" => {
                saved.components.state.pending_events.remove(markers[0]);
            }
            "mailbox-reordered" => saved
                .components
                .state
                .pending_events
                .swap(markers[0], markers[1]),
            "mailbox-duplicate" => saved
                .components
                .state
                .pending_events
                .push(saved.components.state.pending_events[markers[0]].clone()),
            "cursor-before-state" => {
                saved.components.components[cursor].1.value["absoluteTick"] = json!(2);
                saved
                    .components
                    .state
                    .systems
                    .insert("fixture:unknown".into(), json!({}));
            }
            "clock-before-mailbox" => {
                saved.components.components[clock].1.value["speedDenominator"] = json!(0);
                saved.components.state.pending_events.clear();
            }
            "mailbox-before-state" => {
                saved.components.state.pending_events.remove(markers[0]);
                saved
                    .components
                    .state
                    .systems
                    .insert("fixture:unknown".into(), json!({}));
            }
            "metadata" => {
                saved
                    .components
                    .object_metadata
                    .as_mut()
                    .unwrap()
                    .get_mut("actor:a")
                    .unwrap()
                    .effective
                    .visible = false
            }
            _ => unreachable!(),
        }
        let unchanged = saved.components.clone();
        let expected = definition
            .restore_checked(&saved, VmAssembly::Independent(TIMEOUT), &mut |_| {})
            .unwrap_err();
        assert_eq!(saved.components, unchanged);
        let actual = restore_owned(&definition, saved, &mut |_| {}).unwrap_err();
        assert_eq!(actual, expected, "{mutation}");
        if mutation.starts_with("mailbox") || mutation == "cursor-before-state" {
            assert_eq!(actual.code, "SDK_ANIMATION_EVENT_INVALID");
        }
        if mutation == "clock-before-mailbox" {
            assert_eq!(actual.code, "SDK_ANIMATION_STATE_INVALID");
        }
        assert_eq!(
            original.checkpoint(),
            before,
            "failed candidate cannot touch the active source"
        );
    }
    original.step(3).unwrap();
}
