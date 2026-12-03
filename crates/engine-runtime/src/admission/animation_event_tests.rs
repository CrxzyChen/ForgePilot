use super::*;
use serde_json::json;
const TIMEOUT: Duration = Duration::from_secs(1);
pub(super) fn source(actors: usize) -> Value {
    let mut source: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/animation-clock-source.json"
    ))
    .unwrap();
    let definition = json!({"version":"native-animation-events/1","clips":[
        {"id":"clip:attack","durationTicks":60,"markers":[{"id":"animation-event:windup","tick":15},{"id":"animation-event:hit","tick":45}]},
        {"id":"clip:idle","durationTicks":60,"markers":[]},
        {"id":"clip:walk","durationTicks":60,"markers":[]}
    ]});
    let hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&definition).unwrap())
    );
    source["animation"] = json!({"version":"native-animation-clocks/3","catalog":[{"id":"animation:test","ticks_per_second":60,"clips":[
        {"id":"clip:attack","duration_ticks":60},{"id":"clip:idle","duration_ticks":60},{"id":"clip:walk","duration_ticks":60}
    ]}],"bindings":[],"events":{"definition":definition,"bindings":[]}});
    source["objects"] = json!([]);
    source["components"] = json!([]);
    source["systems"][0]["writable"] = json!([]);
    let cursor = json!({"version":"native-animation-event-cursor/1","resourceHash":hash,"instanceId":"animation-instance:actor-00","clipId":"clip:attack","epoch":0,"absoluteTick":0,"simulationTick":0});
    source["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"animation:event-cursor","label":"Engine event cursor","fields":cursor.as_object().unwrap().iter().map(|(name,value)| json!({"name":name,"type":if value.is_number(){"number"}else{"string"},"default":value})).collect::<Vec<_>>()}));
    for index in 0..actors {
        let id = format!("animation-instance:actor-{index:02}");
        let object = format!("actor:actor-{index:02}");
        let key = json!({"object":object,"component":"instance:clock"});
        source["objects"]
            .as_array_mut()
            .unwrap()
            .push(json!(object));
        source["animation"]["bindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":id,"key":key,"animation":"animation:test"}));
        source["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(key.clone());
        source["components"].as_array_mut().unwrap().push(json!([key,{"component_type":"animation:clock","value":{
            "schemaVersion":"1.0.0","instanceId":id,"animationId":"animation:test","clipId":"clip:attack","simulationTicksPerSecond":60,"anchorTick":0,"positionTick":0,
            "speedNumerator":1,"speedDenominator":1,"playing":true,"loop":true
        }}]));
        let key = json!({"object":object,"component":"instance:events"});
        source["animation"]["events"]["bindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({"instance":id,"key":key}));
        let mut value = cursor.clone();
        value["instanceId"] = json!(id);
        source["components"]
            .as_array_mut()
            .unwrap()
            .push(json!([key,{"component_type":"animation:event-cursor","value":value}]));
    }
    source["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({count:0,actors:{}});},onEvent(event,ctx){if(event.type!=='core:animation-marker'||event.sourceSystem!=='engine:animation')throw Error('bad engine event');if(ctx.tick!==event.payload.simulationTick)throw Error('not next callback');const state=ctx.getState(),e=event.payload,n=state.actors[e.instanceId]||0;if(e.epoch!==0||e.cycle!==Math.floor(n/2)||e.eventId!==(n%2?'animation-event:hit':'animation-event:windup'))throw Error('duplicate/missing/out-of-order marker');state.actors[e.instanceId]=n+1;state.count++;ctx.setState(state);}};"#
    );
    source
}
fn open(value: Value) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
    serde_json::from_value::<NativeProgram>(value)
        .unwrap()
        .open(TIMEOUT)
}
fn restore(
    value: Value,
    saved: crate::native_execution::NativeCheckpoint,
) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
    serde_json::from_value::<NativeProgram>(value)
        .unwrap()
        .restore(saved, TIMEOUT)
}
fn refresh_hash(value: &mut Value) {
    let hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&value["animation"]["events"]["definition"]).unwrap())
    );
    for pair in value["components"].as_array_mut().unwrap() {
        if pair[1]["component_type"] == "animation:event-cursor" {
            pair[1]["value"]["resourceHash"] = json!(hash);
        }
    }
}

fn physical_source(three: bool) -> Value {
    let mut value: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    if three {
        value["spatial"] = json!("bounds3d-snapshot/1");
        value["physics"]["world"]["dimension"] = json!("3d");
        value["physics"]["world"]["gravity"] = json!([0, -9.81, 0]);
        for body in value["physics"]["world"]["bodies"].as_array_mut().unwrap() {
            body["position"].as_array_mut().unwrap().push(json!(0));
            body["velocity"] = json!([0, 0, 0]);
            body["orientation"] = json!({"kind":"quaternion","xyzw":[0,0,0,1]});
            if body["shape"]["kind"] == "box" {
                body["shape"]["half_extents"] = json!([5, 0.5, 5]);
            }
        }
        value["registry"]["components"][0]["type"] = json!("core:transform3d");
        value["registry"]["components"][0]["fields"] = json!([
            {"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}
        ]);
        for pair in value["components"].as_array_mut().unwrap() {
            pair[1]["component_type"] = json!("core:transform3d");
            pair[1]["value"]["position"]["z"] = json!(0);
            pair[1]["value"]["rotation"] = json!({"x":0,"y":0,"z":0});
            pair[1]["value"]["scale"]["z"] = json!(1);
        }
    }
    let events = source(32);
    value["animation"] = events["animation"].clone();
    value["modules"] = events["modules"].clone();
    // The same callback also receives legitimate solver contact events.
    let code=value["modules"][0]["code"].as_str().unwrap().replace("onEvent(event,ctx){", "onEvent(event,ctx){if(event.sourceSystem==='engine:physics'){if(event.type!=='core:physics-contact')throw Error('unexpected solver event');return;}");
    value["modules"][0]["code"] = json!(code);
    value["systems"] = events["systems"].clone();
    value["registry"]["components"]
        .as_array_mut()
        .unwrap()
        .extend(
            events["registry"]["components"]
                .as_array()
                .unwrap()
                .iter()
                .cloned(),
        );
    value["components"]
        .as_array_mut()
        .unwrap()
        .extend(events["components"].as_array().unwrap().iter().cloned());
    for (i, object) in events["objects"].as_array().unwrap().iter().enumerate() {
        let id = object.as_str().unwrap();
        value["objects"]
            .as_array_mut()
            .unwrap()
            .push(object.clone());
        value["object_states"][id] =
            json!({"name":id,"parent":null,"enabled":true,"visible":true,"order":i+2});
    }
    value
}

#[test]
fn animation_events_thirty_two_clocks_commit_next_callback_and_checkpoint_without_duplication() {
    let value = source(32);
    let mut execution = open(value.clone()).unwrap();
    for tick in 0..15 {
        execution.step(tick).unwrap();
    }
    let saved = execution.checkpoint();
    assert_eq!(saved.tick, 15);
    assert_eq!(saved.state.pending_events.len(), 32);
    assert_eq!(saved.state.systems["fixture:run"]["count"], 0);
    let mut events = saved.state.pending_events.clone();
    let mut reopened = restore(value, saved).unwrap();
    for tick in 15..120 {
        let receipt = execution.step(tick).unwrap();
        assert_eq!(receipt, reopened.step(tick).unwrap());
        events.extend(receipt.state.pending_events);
    }
    let final_state = execution.checkpoint();
    assert_eq!(final_state, reopened.checkpoint());
    assert_eq!(events.len(), 128);
    assert_eq!(final_state.state.systems["fixture:run"]["count"], 128);
    assert_eq!(
        final_state.state.systems["fixture:run"]["actors"]
            .as_object()
            .unwrap()
            .len(),
        32
    );
    assert!(
        final_state.state.systems["fixture:run"]["actors"]
            .as_object()
            .unwrap()
            .values()
            .all(|v| v == 4)
    );
    let mut identities = BTreeSet::new();
    for occurrence in &events {
        let event = &occurrence.payload;
        assert!(identities.insert((
            event["instanceId"].as_str().unwrap(),
            event["epoch"].as_u64().unwrap(),
            event["eventId"].as_str().unwrap(),
            event["cycle"].as_u64().unwrap()
        )));
    }
    assert_eq!(
        final_state
            .components
            .iter()
            .filter(|(_, c)| c.component_type.as_deref() == Some("animation:event-cursor"))
            .count(),
        32
    );
}

#[test]
fn animation_events_scalar_controls_pause_speed_seek_and_play_preserve_committed_visibility() {
    let mut value = source(1);
    value["modules"][0]["code"] = json!(
        r#"
exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({events:[]});
 const instance='animation-instance:actor-00';const before=ctx.readAnimation(instance);
 if(ctx.tick===15)ctx.controlAnimation({instance,control:{op:'pause'}});
 if(ctx.tick===20)ctx.controlAnimation({instance,control:{op:'resume'}});
 if(ctx.tick===25)ctx.controlAnimation({instance,control:{op:'speed',numerator:1,denominator:2}});
 if(ctx.tick===30)ctx.controlAnimation({instance,control:{op:'seek',position_tick:0}});
 if(ctx.tick===61)ctx.controlAnimation({instance,control:{op:'play',clip:'clip:idle',looping:true}});
 if(ctx.tick===65)ctx.controlAnimation({instance,control:{op:'play',clip:'clip:attack',looping:true}});
 if(JSON.stringify(ctx.readAnimation(instance))!==JSON.stringify(before))throw Error('premature staged control');
},onEvent(e,ctx){const s=ctx.getState();s.events.push(e.payload);ctx.setState(s);}};
"#
    );
    let mut execution = open(value.clone()).unwrap();
    for tick in 0..61 {
        execution.step(tick).unwrap();
    }
    let saved = execution.checkpoint();
    let mut reopened = restore(value, saved).unwrap();
    for tick in 61..110 {
        assert_eq!(execution.step(tick).unwrap(), reopened.step(tick).unwrap());
    }
    let snapshot = execution.checkpoint();
    let events = snapshot.state.systems["fixture:run"]["events"]
        .as_array()
        .unwrap();
    assert_eq!(
        events
            .iter()
            .map(|e| (
                e["eventId"].as_str().unwrap(),
                e["epoch"].as_u64().unwrap(),
                e["simulationTick"].as_u64().unwrap()
            ))
            .collect::<Vec<_>>(),
        vec![
            ("animation-event:windup", 0, 15),
            ("animation-event:windup", 1, 60),
            ("animation-event:windup", 3, 95)
        ]
    );
    let cursor = &snapshot
        .components
        .iter()
        .find(|(_, c)| c.component_type.as_deref() == Some("animation:event-cursor"))
        .unwrap()
        .1
        .value;
    assert_eq!(cursor["epoch"], 3);
    assert_eq!(cursor["absoluteTick"], 22.5);
}

#[test]
fn animation_events_guest_failure_and_shared_mailbox_overflow_roll_back_cursor_components_and_state()
 {
    for failure_mode in ["guest", "shared-mailbox", "event-budget"] {
        let mut value = source(32);
        if failure_mode == "guest" {
            value["modules"][0]["code"] = json!(
                "exports.run={onFixedUpdate(ctx){ctx.controlAnimation({instance:'animation-instance:actor-00',control:{op:'seek',position_tick:45}});ctx.setState({mutated:true});throw Error('injected');}};"
            );
        } else {
            value["animation"]["events"]["definition"]["clips"][0]["markers"] = json!(
                (1..=if failure_mode == "event-budget" { 9 } else { 8 })
                    .map(|i| json!({"id":format!("animation-event:hit-{i}"),"tick":i}))
                    .collect::<Vec<_>>()
            );
            refresh_hash(&mut value);
            value["modules"][0]["code"] = json!(format!(
                "exports.run={{onFixedUpdate(ctx){{for(let i=0;i<32;i++)ctx.controlAnimation({{instance:'animation-instance:actor-'+String(i).padStart(2,'0'),control:{{op:'speed',numerator:16,denominator:1}}}});{}ctx.setState({{changed:true}});}}}};",
                if failure_mode == "shared-mailbox" {
                    "ctx.emit('game:custom',{});"
                } else {
                    ""
                }
            ));
        }
        let mut execution = open(value).unwrap();
        let before = execution.checkpoint();
        let error = execution.step(0).unwrap_err();
        if failure_mode == "shared-mailbox" {
            assert_eq!(error.code, "SDK_EVENT_LIMIT");
        }
        if failure_mode == "event-budget" {
            assert_eq!(error.code, "SDK_ANIMATION_EVENT_INVALID");
        }
        assert_eq!(execution.checkpoint(), before, "{failure_mode}");
        assert_eq!(execution.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}

#[test]
fn animation_events_source_admission_and_cursor_write_permissions_fail_closed() {
    for mutation in [
        "count", "catalog", "key", "missing", "disabled", "hash", "time", "version",
    ] {
        let mut value = source(2);
        match mutation {
            "count" => {
                value["animation"]["events"]["bindings"]
                    .as_array_mut()
                    .unwrap()
                    .pop();
            }
            "catalog" => {
                value["animation"]["events"]["definition"]["clips"][0]["durationTicks"] = json!(61)
            }
            "key" => {
                value["animation"]["events"]["bindings"][0]["key"] =
                    value["animation"]["bindings"][0]["key"].clone()
            }
            "missing" => {
                value["components"].as_array_mut().unwrap().remove(1);
            }
            "disabled" => value["components"][1][1]["enabled"] = json!(false),
            "hash" => value["components"][1][1]["value"]["resourceHash"] = json!("b".repeat(64)),
            "time" => value["components"][1][1]["value"]["absoluteTick"] = json!(15),
            _ => value["animation"]["version"] = json!("native-animation-clocks/2"),
        }
        assert!(open(value).is_err(), "{mutation}");
    }
    assert!(open(source(33)).is_err());
    let mut oversized = source(1);
    oversized["animation"]["events"]["definition"]["unbounded"] = json!("x".repeat(1_048_577));
    assert_eq!(open(oversized).unwrap_err().code, "SDK_VALUE_LIMIT");
    for field in ["events", "skins"] {
        let mut null = source(1);
        null["animation"][field] = Value::Null;
        assert!(
            serde_json::from_value::<NativeProgram>(null).is_err(),
            "present null {field}"
        );
    }
    let mut value = source(1);
    value["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(json!({"object":"actor:actor-00","component":"instance:events"}));
    value["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){try{ctx.writeField('actor:actor-00','instance:events','/epoch',99);}catch(e){if(e.code==='SDK_ENGINE_WRITE_DENIED')return;throw e;}throw Error('cursor write bypass');}};"
    );
    let mut execution = open(value).unwrap();
    execution.step(0).unwrap();
    assert_eq!(
        execution
            .checkpoint()
            .components
            .iter()
            .find(|(_, c)| c.component_type.as_deref() == Some("animation:event-cursor"))
            .unwrap()
            .1
            .value["epoch"],
        0
    );
}

#[test]
fn animation_events_restore_rejects_forged_missing_duplicate_or_reordered_engine_markers() {
    let value = source(2);
    let mut execution = open(value.clone()).unwrap();
    for tick in 0..15 {
        execution.step(tick).unwrap();
    }
    let saved = execution.checkpoint();
    assert_eq!(saved.state.pending_events.len(), 2);
    for mutation in [
        "missing",
        "duplicate",
        "order",
        "epoch",
        "cycle",
        "kind",
        "marker",
        "tick",
        "cursor",
    ] {
        let mut invalid = saved.clone();
        match mutation {
            "missing" => {
                invalid.state.pending_events.pop();
            }
            "duplicate" => invalid
                .state
                .pending_events
                .push(invalid.state.pending_events[0].clone()),
            "order" => invalid.state.pending_events.reverse(),
            "epoch" => invalid.state.pending_events[0].payload["epoch"] = json!(99),
            "cycle" => invalid.state.pending_events[0].payload["cycle"] = json!(99),
            "kind" => invalid.state.pending_events[0].kind = "game:custom".into(),
            "marker" => {
                invalid.state.pending_events[0].payload["eventId"] =
                    json!("animation-event:missing")
            }
            "tick" => invalid.state.pending_events[0].payload["simulationTick"] = json!(14),
            _ => {
                invalid
                    .components
                    .iter_mut()
                    .find(|(_, c)| c.component_type.as_deref() == Some("animation:event-cursor"))
                    .unwrap()
                    .1
                    .value["absoluteTick"] = json!(14)
            }
        }
        assert!(restore(value.clone(), invalid).is_err(), "{mutation}");
    }
    let mut changed = value.clone();
    changed["animation"]["events"]["definition"]["clips"][0]["markers"][0]["tick"] = json!(16);
    assert!(restore(changed, saved).is_err());
    assert!(restore(value, execution.checkpoint()).is_ok());
}

#[test]
fn animation_events_complete_two_and_three_dimensional_solver_save_restores_pending_mailbox() {
    for three in [false, true] {
        let value = physical_source(three);
        let mut execution = open(value.clone()).unwrap();
        for tick in 0..15 {
            execution.step(tick).unwrap();
        }
        let saved = execution.capture_physics_checkpoint().unwrap();
        let mut in_memory = open(value.clone())
            .unwrap()
            .restore_physics_checkpoint(&saved)
            .unwrap();
        let mut external = open(value)
            .unwrap()
            .restore_untrusted_physics(saved.to_transfer().unwrap().read().unwrap())
            .unwrap();
        assert_eq!(execution.checkpoint().state.pending_events.len(), 32);
        for tick in 15..120 {
            let receipt = execution.step(tick).unwrap();
            assert_eq!(receipt, in_memory.step(tick).unwrap());
            assert_eq!(receipt, external.step(tick).unwrap());
        }
        assert_eq!(execution.checkpoint(), in_memory.checkpoint());
        assert_eq!(execution.checkpoint(), external.checkpoint());
        assert_eq!(
            execution.checkpoint().state.systems["fixture:run"]["count"],
            128
        );
    }
}
