use super::*;
use ai_game_animation::{locomotion_controller::ControllerProgram, motion_controller::MotionState};
use serde_json::json;
const TIMEOUT: Duration = Duration::from_secs(1);
pub(super) fn source(actors: usize) -> Value {
    let mut source = super::animation_event_tests::source(actors);
    source["animation"]["version"] = json!("native-animation-clocks/4");
    let definition = json!({"version":"native-locomotion-controller/1","id":"controller:locomotion","entryState":"state:idle",
    "parameters":[{"id":"parameter:speed","default":0,"min":0,"max":1}],
    "states":[{"id":"state:idle","clipId":"clip:idle"},{"id":"state:walk","clipId":"clip:walk"}],
    "transitions":[
        {"id":"transition:walk","from":"state:idle","to":"state:walk","parameter":"parameter:speed","operator":"gt","value":0.5,"durationTicks":15},
        {"id":"transition:idle","from":"state:walk","to":"state:idle","parameter":"parameter:speed","operator":"lte","value":0.5,"durationTicks":15}
    ]});
    let hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&definition).unwrap())
    );
    let program = ControllerProgram::parse(
        &serde_json::to_vec(&definition).unwrap(),
        &hash,
        &["clip:idle".into(), "clip:walk".into(), "clip:attack".into()]
            .into_iter()
            .collect(),
    )
    .unwrap();
    source["animation"]["controllers"] =
        json!({"definition":definition,"aliases":{"parameter:speed":"speed"},"bindings":[]});
    // A neutral internal resource has walk markers to exercise controller clip
    // changes and pending mailboxes; this is not the parent attack-only fixture.
    source["animation"]["events"]["definition"]["clips"][2]["markers"] = json!([
        {"id":"animation-event:stride-start","tick":15},{"id":"animation-event:stride-end","tick":45}]);
    let event_hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&source["animation"]["events"]["definition"]).unwrap())
    );
    let mut default = Value::Null;
    for index in 0..actors {
        let instance = format!("animation-instance:actor-{index:02}");
        let object = format!("actor:actor-{index:02}");
        let state = MotionState::initial(&program, &instance).unwrap();
        let value = json!({"version":state.version,"definitionHash":hash,"instanceId":instance,"stateId":state.state_id,"tick":0,
            "timeAnchorTick":0,"timeAnchorPosition":0,"timePosition":0,"speedNumerator":1,"speedDenominator":1,"playing":true,
            "clipAnchorPosition":0,"transitionId":"","transitionFrom":"","transitionTo":"","transitionStartPosition":0,"transitionDurationTicks":0,"transitionFromClipAnchorPosition":0,"p_speed":0});
        default = value.clone();
        let key = json!({"object":object,"component":"instance:controller"});
        let parameters = json!({"object":object,"component":"instance:parameters"});
        source["animation"]["controllers"]["bindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({"instance":instance,"key":key,"parameters":parameters}));
        source["components"]
            .as_array_mut()
            .unwrap()
            .push(json!([key,{"component_type":"animation:controller","value":value}]));
        source["components"].as_array_mut().unwrap().push(
            json!([parameters,{"component_type":"animation:parameters","value":{"p_speed":0}}]),
        );
        source["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(parameters);
    }
    for pair in source["components"].as_array_mut().unwrap() {
        if pair[1]["component_type"] == "animation:clock" {
            pair[1]["value"]["clipId"] = json!("clip:idle");
        }
        if pair[1]["component_type"] == "animation:event-cursor" {
            pair[1]["value"]["clipId"] = json!("clip:idle");
            pair[1]["value"]["resourceHash"] = json!(event_hash);
        }
    }
    source["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"animation:controller","label":"Engine controller","fields":
        default.as_object().unwrap().iter().map(|(name,value)|json!({"name":name,"type":if value.is_boolean(){"boolean"}else if value.is_number(){"number"}else{"string"},"default":value})).collect::<Vec<_>>()}));
    source["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"animation:parameters","label":"Controller parameters","fields":[{"name":"p_speed","type":"number","default":0}]}));
    let code = r#"exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({events:0});for(let i=0;i<ACTORS;i++){const tail=String(i).padStart(2,'0'),id='animation-instance:actor-'+tail,obj='actor:actor-'+tail;
        if(ctx.tick===0&&i!==0){ctx.writeField(obj,'instance:parameters','/p_speed',1);if(ctx.readAnimation(id).clipId!=='clip:idle')throw Error('uncommitted graph visible');}
        if(ctx.tick===6){ctx.controlAnimation({instance:id,control:{op:'pause'}});if(!ctx.readAnimation(id).playing)throw Error('uncommitted pause visible');}
        if(ctx.tick===15){ctx.controlAnimation({instance:id,control:{op:'resume'}});ctx.controlAnimation({instance:id,control:{op:'speed',numerator:1,denominator:2}});}
    }},onEvent(e,ctx){if(e.type!=='core:animation-marker'||e.sourceSystem!=='engine:animation'||e.payload.epoch!==1||ctx.tick!==e.payload.simulationTick)throw Error('bad controller marker');const s=ctx.getState();s.events++;ctx.setState(s);}};"#;
    source["modules"][0]["code"] = json!(code.replace("ACTORS", &actors.to_string()));
    source
}
fn open(value: Value) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
    serde_json::from_value::<NativeProgram>(value)
        .unwrap()
        .open(TIMEOUT)
}
fn component<'a>(
    saved: &'a crate::native_execution::NativeCheckpoint,
    actor: usize,
    name: &str,
) -> &'a Value {
    &saved
        .components
        .iter()
        .find(|(k, _)| k.object == format!("actor:actor-{actor:02}") && k.component == name)
        .unwrap()
        .1
        .value
}

#[test]
fn animation_controller_admitted_field_schema_rejects_every_missing_or_replaced_field_and_rebinds_aliases() {
    let original = source(2);
    let controller = original["components"]
        .as_array()
        .unwrap()
        .iter()
        .find(|pair| pair[1]["component_type"] == "animation:controller")
        .unwrap();
    let names: Vec<_> = controller[1]["value"].as_object().unwrap().keys().cloned().collect();
    assert_eq!(names.len(), 19);
    for name in names {
        for replace in [false, true] {
            let mut invalid = original.clone();
            for pair in invalid["components"].as_array_mut().unwrap() {
                if pair[1]["component_type"] == "animation:controller" {
                    let fields = pair[1]["value"].as_object_mut().unwrap();
                    let value = fields.remove(&name).unwrap();
                    if replace {
                        fields.insert("unexpectedField".into(), value);
                    }
                }
            }
            // Admit the mutated public scalar shape so rejection must come from
            // the controller's own source schema, not the shared component gate.
            let registry = invalid["registry"]["components"]
                .as_array_mut().unwrap().iter_mut()
                .find(|entry| entry["type"] == "animation:controller").unwrap();
            let fields = registry["fields"].as_array_mut().unwrap();
            if replace {
                fields.iter_mut().find(|field| field["name"] == name).unwrap()["name"] = json!("unexpectedField");
            } else {
                fields.retain(|field| field["name"] != name);
            }
            assert_eq!(open(invalid).err().unwrap().code, "SDK_ANIMATION_CONTROLLER_INVALID", "{name}, replace={replace}");
        }
    }
    let mut renamed = original.clone();
    renamed["animation"]["controllers"]["aliases"]["parameter:speed"] = json!("velocity");
    for pair in renamed["components"].as_array_mut().unwrap() {
        if pair[1]["component_type"] == "animation:controller"
            || pair[1]["component_type"] == "animation:parameters"
        {
            let fields = pair[1]["value"].as_object_mut().unwrap();
            let speed = fields.remove("p_speed").unwrap();
            fields.insert("p_velocity".into(), speed);
        }
    }
    for entry in renamed["registry"]["components"].as_array_mut().unwrap() {
        if entry["type"] == "animation:controller" || entry["type"] == "animation:parameters" {
            for field in entry["fields"].as_array_mut().unwrap() {
                if field["name"] == "p_speed" {
                    field["name"] = json!("p_velocity");
                }
            }
        }
    }
    assert!(open(renamed).is_ok());
    assert!(open(original).is_ok());
}

#[test]
fn animation_controller_thirty_two_guest_parameters_pause_half_speed_and_complete_checkpoint() {
    let source = source(32);
    let mut live = open(source.clone()).unwrap();
    for tick in 0..33 {
        live.step(tick).unwrap();
        let saved = live.checkpoint();
        let position = if tick < 6 {
            (tick + 1) as f64
        } else if tick < 15 {
            6.0
        } else {
            6.0 + (tick - 14) as f64 / 2.0
        };
        for actor in 0..32 {
            let state = component(&saved, actor, "instance:controller");
            assert_eq!(state["timePosition"].as_f64(), Some(position));
            assert_eq!(
                state["stateId"],
                if actor == 0 {
                    json!("state:idle")
                } else {
                    json!("state:walk")
                }
            );
            if actor > 0 {
                assert_eq!(
                    state["transitionId"],
                    if position < 15.0 {
                        json!("transition:walk")
                    } else {
                        json!("")
                    }
                );
            }
            assert_eq!(state["tick"], json!(tick + 1));
        }
    }
    let saved = live.checkpoint();
    assert_eq!(saved.state.pending_events.len(), 31);
    let serialized = serde_json::to_vec(&saved).unwrap();
    let saved =
        crate::native_execution::NativeCheckpoint::read_json(serialized.as_slice()).unwrap();
    let mut restored = serde_json::from_value::<NativeProgram>(source)
        .unwrap()
        .restore(saved.clone(), TIMEOUT)
        .unwrap();
    assert_eq!(restored.checkpoint(), saved);
    for tick in 33..120 {
        assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
        assert_eq!(live.checkpoint(), restored.checkpoint());
    }
}

#[test]
fn animation_controller_state_ownership_parameters_permissions_and_unsupported_controls() {
    let mut value = source(1);
    let key = value["animation"]["controllers"]["bindings"][0]["key"].clone();
    value["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(key);
    value["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){let count=0;try{ctx.writeField('actor:actor-00','instance:controller','/stateId','state:walk');}catch(e){if(e.code!=='SDK_ENGINE_WRITE_DENIED')throw e;count++;}
        for(const control of [{op:'play',clip:'clip:attack',looping:true},{op:'seek',position_tick:0}]){try{ctx.controlAnimation({instance:'animation-instance:actor-00',control});}catch(e){if(e.code!=='SDK_ANIMATION_CONTROLLER_CONTROL_UNAVAILABLE')throw e;count++;}}
        if(count!==3)throw Error('controller authority bypass');}};"#
    );
    let mut live = open(value).unwrap();
    live.step(0).unwrap();
    assert_eq!(
        component(&live.checkpoint(), 0, "instance:controller")["stateId"],
        json!("state:idle")
    );
    let mut value = source(2);
    value["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .retain(|key| key["component"] != "instance:parameters");
    assert!(open(value).unwrap().step(0).is_err());
    let mut value = source(1);
    value["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){for(let i=0;i<256;i++)ctx.controlAnimation({instance:'animation-instance:actor-00',control:{op:'pause'}});if(!ctx.readAnimation('animation-instance:actor-00').playing)throw Error('uncommitted pause');}};"#
    );
    let mut live = open(value).unwrap();
    live.step(0).unwrap();
    assert_eq!(
        component(&live.checkpoint(), 0, "instance:controller")["timePosition"],
        json!(0.0)
    );
    let mut value = source(1);
    value["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){for(let i=0;i<256;i++)ctx.controlAnimation({instance:'animation-instance:actor-00',control:{op:'pause'}});let rejected=false;try{ctx.controlAnimation({instance:'animation-instance:actor-00',control:{op:'pause'}});}catch(e){if(e.code!=='SDK_ANIMATION_COMMAND_LIMIT')throw e;rejected=true;}if(!rejected)throw Error('missing command limit');throw Error('injected after checked command limit');}};"#
    );
    let mut live = open(value).unwrap();
    let before = live.snapshot();
    let failure = live.step(0).unwrap_err();
    assert_eq!(failure.code, "SDK_SYSTEM_FAILED");
    assert!(failure
        .detail
        .contains("injected after checked command limit"));
    assert_eq!(live.snapshot(), before);
}

#[test]
fn animation_controller_late_parameter_and_mailbox_failure_roll_back_all_actor_state() {
    let mut value = source(2);
    value["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){ctx.writeField('actor:actor-01','instance:parameters','/p_speed',1);ctx.controlAnimation({instance:'animation-instance:actor-01',control:{op:'speed',numerator:1,denominator:2}});throw Error('guest failure after controller intent');}};"#
    );
    let mut live = open(value).unwrap();
    let before = live.snapshot();
    assert!(live.step(0).is_err());
    assert_eq!(live.snapshot(), before);
    assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    let mut value = source(32);
    value["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){for(let i=0;i<32;i++)ctx.writeField('actor:actor-'+String(i).padStart(2,'0'),'instance:parameters','/p_speed',i===31?2:1);}};"#
    );
    let mut live = open(value).unwrap();
    let before = live.snapshot();
    assert_eq!(
        live.step(0).unwrap_err().code,
        "SDK_ANIMATION_CONTROLLER_INVALID"
    );
    assert_eq!(live.snapshot(), before);
    assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    let mut value = source(32);
    value["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){if(ctx.tick===0)for(let i=1;i<32;i++)ctx.writeField('actor:actor-'+String(i).padStart(2,'0'),'instance:parameters','/p_speed',1);if(ctx.tick===14)for(let i=0;i<256;i++)ctx.emit('event:extra',{i});}};"#
    );
    let mut live = open(value).unwrap();
    for tick in 0..14 {
        live.step(tick).unwrap();
    }
    let before = live.snapshot();
    assert_eq!(live.step(14).unwrap_err().code, "SDK_EVENT_LIMIT");
    assert_eq!(live.snapshot(), before);
    assert_eq!(live.step(14).unwrap_err().code, "SDK_SESSION_FAILED");
}

#[test]
fn animation_controller_source_admission_budgets_alias_catalog_and_state_sets_fail_closed() {
    for mutation in [
        "version",
        "missing",
        "null",
        "rate",
        "alias",
        "unknown",
        "duplicate",
        "oversize",
        "clock",
        "enabled",
        "field",
        "input",
    ] {
        let mut value = source(2);
        match mutation {
            "version" => value["animation"]["version"] = json!("native-animation-clocks/3"),
            "missing" => {
                value["animation"]
                    .as_object_mut()
                    .unwrap()
                    .remove("controllers");
            }
            "null" => {
                value["animation"]["controllers"] = Value::Null;
                assert!(serde_json::from_value::<NativeProgram>(value).is_err());
                continue;
            }
            "rate" => value["animation"]["catalog"][0]["ticks_per_second"] = json!(30),
            "alias" => {
                value["animation"]["controllers"]["aliases"]["parameter:speed"] = json!("bad-field")
            }
            "unknown" => {
                value["animation"]["controllers"]["bindings"][0]["instance"] =
                    json!("animation-instance:unknown")
            }
            "duplicate" => {
                value["animation"]["controllers"]["bindings"][0]["parameters"] =
                    value["animation"]["bindings"][0]["key"].clone()
            }
            "oversize" => {
                value["animation"]["controllers"]["definition"]["tooLarge"] =
                    json!("x".repeat(1024 * 1024 + 1))
            }
            "clock" => value["components"][0][1]["value"]["clipId"] = json!("clip:attack"),
            other => {
                let name = if other == "input" {
                    "instance:parameters"
                } else {
                    "instance:controller"
                };
                let pair = value["components"]
                    .as_array_mut()
                    .unwrap()
                    .iter_mut()
                    .find(|p| p[0]["component"] == name)
                    .unwrap();
                if other == "enabled" {
                    pair[1]["enabled"] = json!(false);
                } else if other == "field" {
                    pair[1]["value"]
                        .as_object_mut()
                        .unwrap()
                        .remove("transitionId");
                } else {
                    pair[1]["value"]["p_speed"] = json!(2);
                }
            }
        }
        assert!(open(value).is_err(), "{mutation}");
    }
    assert!(open(source(33)).is_err());
}

#[test]
fn animation_controller_restore_rejects_foreign_hash_time_parameters_fades_and_clock() {
    let value = source(2);
    let mut live = open(value.clone()).unwrap();
    for tick in 0..5 {
        live.step(tick).unwrap();
    }
    let saved = live.checkpoint();
    for mutation in [
        "hash",
        "instance",
        "tick",
        "time",
        "state",
        "parameter",
        "transition",
        "sentinel",
        "disabled",
        "clock",
        "input",
    ] {
        let mut invalid = saved.clone();
        let pair = invalid
            .components
            .iter_mut()
            .find(|(k, _)| k.object == "actor:actor-01" && k.component == "instance:controller")
            .unwrap();
        match mutation {
            "hash" => pair.1.value["definitionHash"] = json!("b".repeat(64)),
            "instance" => pair.1.value["instanceId"] = json!("animation-instance:actor-00"),
            "tick" => pair.1.value["tick"] = json!(4),
            "time" => pair.1.value["timePosition"] = json!(4),
            "state" => pair.1.value["stateId"] = json!("state:idle"),
            "parameter" => pair.1.value["p_speed"] = json!(0),
            "transition" => pair.1.value["transitionDurationTicks"] = json!(14),
            "sentinel" => pair.1.value["transitionId"] = json!(""),
            "disabled" => pair.1.enabled = false,
            "clock" => {
                invalid
                    .components
                    .iter_mut()
                    .find(|(k, _)| k.object == "actor:actor-01" && k.component == "instance:clock")
                    .unwrap()
                    .1
                    .value["positionTick"] = json!(2)
            }
            "input" => {
                invalid
                    .components
                    .iter_mut()
                    .find(|(k, _)| {
                        k.object == "actor:actor-01" && k.component == "instance:parameters"
                    })
                    .unwrap()
                    .1
                    .value["p_speed"] = json!(0)
            }
            _ => unreachable!(),
        }
        assert!(
            serde_json::from_value::<NativeProgram>(value.clone())
                .unwrap()
                .restore(invalid, TIMEOUT)
                .is_err(),
            "{mutation}"
        );
    }
}

#[test]
fn animation_controller_fractional_speed_clip_changes_and_controls_restore_without_time_drift() {
    let mut value = source(2);
    value["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){for(let i=0;i<2;i++){const tail=String(i).padStart(2,'0'),instance='animation-instance:actor-'+tail;
        if(ctx.tick===0)ctx.controlAnimation({instance,control:{op:'speed',numerator:1,denominator:3}});
        if(ctx.tick===120||ctx.tick===450)ctx.writeField('actor:actor-'+tail,'instance:parameters','/p_speed',ctx.tick===120?1:0);
        if(ctx.tick===240)ctx.controlAnimation({instance,control:{op:'speed',numerator:7,denominator:13}});
        if(ctx.tick===360)ctx.controlAnimation({instance,control:{op:'pause'}});
        if(ctx.tick===420){ctx.controlAnimation({instance,control:{op:'resume'}});ctx.controlAnimation({instance,control:{op:'speed',numerator:1,denominator:7}});}
    }},onEvent(e,ctx){if(e.sourceSystem!=='engine:animation'||ctx.tick!==e.payload.simulationTick)throw Error('event commit');}};"#
    );
    let mut live = open(value.clone()).unwrap();
    let mut restored = None;
    for tick in 0..720 {
        let receipt = live.step(tick).unwrap();
        if let Some(restored) = restored.as_mut() as Option<&mut NativeExecution<ComponentSchemas>>
        {
            assert_eq!(receipt, restored.step(tick).unwrap());
            assert_eq!(live.checkpoint(), restored.checkpoint());
        }
        let committed = tick + 1;
        let expected = if committed <= 240 {
            committed as f64 / 3.0
        } else if committed <= 360 {
            80.0 + (committed - 240) as f64 * 7.0 / 13.0
        } else if committed <= 420 {
            80.0 + 120.0 * 7.0 / 13.0
        } else {
            80.0 + 120.0 * 7.0 / 13.0 + (committed - 420) as f64 / 7.0
        };
        assert_eq!(
            component(&live.checkpoint(), 0, "instance:controller")["timePosition"].as_f64(),
            Some(expected)
        );
        if [121, 240, 241, 360, 420, 451, 720].contains(&committed) {
            let bytes = serde_json::to_vec(&live.checkpoint()).unwrap();
            let saved =
                crate::native_execution::NativeCheckpoint::read_json(bytes.as_slice()).unwrap();
            restored = Some(
                serde_json::from_value::<NativeProgram>(value.clone())
                    .unwrap()
                    .restore(saved, TIMEOUT)
                    .unwrap(),
            );
        }
    }
}
