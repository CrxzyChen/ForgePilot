use super::*;
#[path="graph_tests.rs"]
mod graph;
use crate::admission::NativeProgram;
use crate::native_schema::ComponentSchemas;
use std::time::Duration;
const TIMEOUT: Duration = Duration::from_secs(2);
fn source() -> Value {
    let mut s: Value = serde_json::from_str(include_str!(
        "../../../../../../fixtures/engine/runtime/audio-control-source.json"
    ))
    .unwrap();
    s["audio"] = json!({"version":"native-audio-controls/2", "clips":[{"id":"clip:tone","sha256":"a".repeat(64),"sample_rate":8000,"channels":2,"frames":1000,"decodedBytes":8000}],
        "buses":[{"id":"bus:master","key":key("master")},{"id":"bus:effects","key":key("effects")}],"listener":key("listener"),
        "voices":[{"id":"voice:a","key":{"object":"actor:a","component":"instance:audio"},"emitter":key("emitter")}]});
    for (name, kind, value) in [
        (
            "master",
            "audio:bus",
            json!({"schemaVersion":"native-audio-bus/1","busId":"bus:master","volume":1,"muted":false}),
        ),
        (
            "effects",
            "audio:bus",
            json!({"schemaVersion":"native-audio-bus/1","busId":"bus:effects","volume":1,"muted":false}),
        ),
        (
            "listener",
            "audio:listener",
            json!({"schemaVersion":"native-audio-listener/1","position":{"x":0,"y":0,"z":0}}),
        ),
        (
            "emitter",
            "audio:emitter",
            json!({"schemaVersion":"native-audio-emitter/1","position":{"x":1,"y":0,"z":0},"referenceDistance":1,"maximumDistance":10}),
        ),
    ] {
        s["objects"]
            .as_array_mut()
            .unwrap()
            .push(json!(format!("actor:{name}")));
        s["components"]
            .as_array_mut()
            .unwrap()
            .push(json!([key(name),{"component_type":kind,"enabled":true,"value":value}]));
        s["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(key(name));
        if name != "effects" {
            let fields: Vec<_> = value.as_object().unwrap().iter().map(|(name,value)|json!({"name":name,"type":if value.is_boolean(){"boolean"}else if value.is_number(){"number"}else if value.is_object(){"vec3"}else{"string"},"default":value})).collect();
            s["registry"]["components"]
                .as_array_mut()
                .unwrap()
                .push(json!({"type":kind,"label":kind,"fields":fields}));
        }
    }
    s
}
fn key(name: &str) -> Value {
    json!({"object":format!("actor:{name}"),"component":"instance:state"})
}
fn program(s: Value) -> NativeProgram {
    serde_json::from_value(s).unwrap()
}
fn code(s: &mut Value, body: &str) {
    s["modules"][0]["code"] = json!(format!("exports.run={{onFixedUpdate(ctx){{{body}}}}};"));
}
fn checkpoint(e: &NativeExecution<ComponentSchemas>) -> Value {
    serde_json::to_value(e.checkpoint()).unwrap()
}
fn validations(e: &NativeExecution<ComponentSchemas>) -> usize {
    e.systems.audio
        .as_ref()
        .unwrap()
        .borrow()
        .v2
        .as_ref()
        .unwrap()
        .validations
        .get()
}
fn rejects(s: Value) -> bool {
    serde_json::from_value::<NativeProgram>(s).map_or(true, |p| p.open(TIMEOUT).is_err())
}

#[test]
fn native_audio2_exact_independent_source_admission() {
    program(source()).open(TIMEOUT).unwrap();
    for (pointer, value) in [
        ("/audio/version", json!("native-audio-controls/1")),
        ("/audio/extra", json!(1)),
        ("/audio/clips/0/extra", json!(1)),
        ("/audio/clips/0/sha256", json!("A".repeat(64))),
        ("/audio/clips/0/channels", json!(3)),
        ("/audio/clips/0/frames", json!(0)),
        ("/audio/clips/0/decodedBytes", json!(7999)),
        ("/audio/clips/0/sample_rate", json!(7999)),
        ("/audio/listener", key("missing")),
        ("/audio/voices/0/emitter", key("missing")),
        ("/audio/buses/0/id", json!("bus:missing")),
        ("/audio/buses/1/id", json!("bus:master")),
        ("/audio/buses/1/key", key("master")),
        ("/audio/listener", key("master")),
        ("/audio/voices/0/emitter", key("listener")),
        ("/audio/voices/0/key", key("master")),
        ("/audio/voices/0/id", json!("voice:mismatch")),
    ] {
        let mut s = source();
        if pointer.ends_with("/extra") {
            let parent = pointer.strip_suffix("/extra").unwrap();
            s.pointer_mut(parent)
                .unwrap()
                .as_object_mut()
                .unwrap()
                .insert("extra".into(), value);
        } else {
            *s.pointer_mut(pointer).unwrap() = value;
        }
        assert!(rejects(s), "{pointer}");
    }
    let mut s = source();
    s["audio"]["voices"][0]
        .as_object_mut()
        .unwrap()
        .remove("emitter");
    assert!(rejects(s));
    let mut s = source();
    s["audio"]["voices"][0]["emitter"] = Value::Null;
    program(s).open(TIMEOUT).unwrap();
}

#[test]
fn native_audio2_unique_content_budgets_and_alias_consistency() {
    let mut s = source();
    let clip = json!({"id":"clip:tone","sha256":"a".repeat(64),"sample_rate":192000,"channels":2,"frames":8388608,"decodedBytes":67108864});
    s["audio"]["clips"] = json!(
        (0..4)
            .map(|i| {
                let mut c = clip.clone();
                c["id"] = json!(if i == 0 {
                    "clip:tone".to_owned()
                } else {
                    format!("clip:{i}")
                });
                c["sha256"] = json!(format!("{i:064x}"));
                c
            })
            .collect::<Vec<_>>()
    );
    program(s.clone()).open(TIMEOUT).unwrap();
    let mut alias = s["audio"]["clips"][0].clone();
    alias["id"] = json!("clip:alias");
    s["audio"]["clips"]
        .as_array_mut()
        .unwrap()
        .push(alias.clone());
    program(s.clone()).open(TIMEOUT).unwrap();
    s["audio"]["clips"][4]["frames"] = json!(8388607);
    s["audio"]["clips"][4]["decodedBytes"] = json!(67108856);
    assert!(rejects(s.clone()));
    s["audio"]["clips"][4] = alias;
    s["audio"]["clips"][4]["sha256"] = json!("f".repeat(64));
    assert!(rejects(s));
    for field in ["frames", "decodedBytes"] {
        let mut s = source();
        s["audio"]["clips"][0][field] = json!(u64::MAX);
        assert!(rejects(s));
    }
}

#[test]
fn native_audio2_initial_state_requires_exact_values_and_zero_clocks() {
    for (index, field, value) in [
        (0, "anchorTick", json!(1)),
        (0, "positionUnits", json!(1)),
        (0, "playSequence", json!(1)),
        (1, "volume", json!(-0.1)),
        (1, "busId", json!("bus:wrong")),
        (1, "muted", json!(0)),
        (3, "position", json!({"x":1e9+1.,"y":0,"z":0})),
        (4, "maximumDistance", json!(1)),
        (4, "referenceDistance", json!(0)),
        (4, "maximumDistance", json!(1e9 + 1.)),
        (4, "schemaVersion", json!("native-audio-emitter/2")),
    ] {
        let mut s = source();
        s["components"][index][1]["value"][field] = value;
        assert!(rejects(s), "{index}.{field}");
    }
    for i in 0..5 {
        let mut s = source();
        s["components"][i][1]["enabled"] = json!(false);
        assert!(rejects(s), "disabled {i}");
    }
}

#[test]
fn native_audio2_commit_versions_idle_work_and_original_voice_controls() {
    let mut s = source();
    code(
        &mut s,
        r#"if(ctx.tick===0){ctx.controlAudio({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});ctx.writeField('actor:effects','instance:state','/volume',0.5)}
        if(ctx.tick===300)ctx.writeField('actor:emitter','instance:state','/position',{x:5.5,y:0,z:0});
        ctx.setState(ctx.readAudio('voice:a'));"#,
    );
    let mut e = program(s).open(TIMEOUT).unwrap();
    let before = e.world_work();
    e.step(0).unwrap();
    assert_eq!(validations(&e), 5);
    for tick in 1..300 {
        e.step(tick).unwrap();
    }
    assert_eq!(validations(&e), 5);
    e.step(300).unwrap();
    assert_eq!(validations(&e), 6);
    for tick in 301..600 {
        e.step(tick).unwrap();
    }
    assert_eq!(validations(&e), 6);
    assert_eq!(
        e.world_work().full_world_snapshots,
        before.full_world_snapshots
    );
    let saved = e.checkpoint();
    assert_eq!(
        saved
            .components
            .iter()
            .find(|(k, _)| k.object == "actor:a")
            .unwrap()
            .1
            .value["playSequence"],
        1
    );
    assert_eq!(
        saved
            .components
            .iter()
            .find(|(k, _)| k.object == "actor:effects")
            .unwrap()
            .1
            .value["volume"],
        0.5
    );
}

#[test]
fn native_audio2_invalid_tick_rolls_back_bus_voice_and_script_state_then_fails_session() {
    for (object, field, value) in [
        ("emitter", "maximumDistance", "0.5"),
        ("effects", "volume", "1.01"),
        ("effects", "busId", "'bus:forged'"),
        ("listener", "position", "{x:1e10,y:0,z:0}"),
    ] {
        let mut s = source();
        code(
            &mut s,
            &format!(
                "if(ctx.tick===1){{ctx.controlAudio({{voice:'voice:a',control:{{op:'play',clip:'clip:tone',looping:true}}}});ctx.writeField('actor:master','instance:state','/volume',0.5);ctx.setState({{forged:true}});ctx.writeField('actor:{object}','instance:state','/{field}',{value});}}"
            ),
        );
        let mut e = program(s).open(TIMEOUT).unwrap();
        e.step(0).unwrap();
        let before = checkpoint(&e);
        let error = e.step(1).unwrap_err();
        assert_eq!(error.code, "SDK_AUDIO_STATE_INVALID");
        assert_eq!(error.system.as_deref(), Some("engine:audio-validation"));
        assert_eq!(checkpoint(&e), before);
        assert!(e.systems.audio.as_ref().unwrap().borrow().pending.is_empty());
        assert_eq!(e.step(1).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}

#[test]
fn native_audio2_component_writes_obey_permissions_and_no_engine_voice_forgery() {
    for body in [
        "ctx.writeField('actor:master','instance:state','/volume',0.5)",
        "ctx.writeField('actor:a','instance:audio','/volume',0.5)",
    ] {
        let mut s = source();
        s["systems"][0]["writable"] = json!([]);
        code(&mut s, body);
        let mut e = program(s).open(TIMEOUT).unwrap();
        let before = checkpoint(&e);
        assert!(e.step(0).is_err());
        assert_eq!(checkpoint(&e), before);
    }
    let mut s = source();
    code(
        &mut s,
        "ctx.writeField('actor:a','instance:audio','/volume',0.5)",
    );
    let mut e = program(s).open(TIMEOUT).unwrap();
    assert!(e.step(0).is_err());
}

#[test]
fn native_audio2_inactive_absent_restore_and_binding_revision() {
    let mut s = source();
    s["systems"][0]["object_namespace"] = json!("actor");
    code(
        &mut s,
        "if(ctx.tick===0){ctx.setComponentEnabled('actor:listener','instance:state',false);ctx.removeComponent('actor:emitter','instance:state')}ctx.setState({tick:ctx.tick})",
    );
    let mut e = program(s.clone()).open(TIMEOUT).unwrap();
    e.step(0).unwrap();
    let saved = e.checkpoint();
    assert!(
        !saved
            .components
            .iter()
            .any(|(k, _)| k.object == "actor:emitter")
    );
    let mut restored = program(s.clone()).restore(saved.clone(), TIMEOUT).unwrap();
    e.step(1).unwrap();
    restored.step(1).unwrap();
    assert_eq!(checkpoint(&e), checkpoint(&restored));
    let mut forged = saved.clone();
    forged
        .components
        .iter_mut()
        .find(|(k, _)| k.object == "actor:effects")
        .unwrap()
        .1
        .value["volume"] = json!(2);
    assert!(program(s.clone()).restore(forged, TIMEOUT).is_err());
    s["audio"]["voices"][0]["emitter"] = Value::Null;
    assert_eq!(
        program(s).restore(saved, TIMEOUT).unwrap_err().code,
        "SDK_REVISION_CONFLICT"
    );
}

#[test]
fn native_audio2_recreated_component_invalidates_cached_version_and_kind() {
    for kind in ["audio:emitter", "audio:listener"] {
        let mut s = source();
        s["systems"][0]["object_namespace"] = json!("actor");
        let value = if kind == "audio:emitter" {
            json!({"schemaVersion":"native-audio-emitter/1","position":{"x":1,"y":0,"z":0},"referenceDistance":10,"maximumDistance":1})
        } else {
            json!({"schemaVersion":"native-audio-listener/1","position":{"x":0,"y":0,"z":0}})
        };
        code(
            &mut s,
            "if(ctx.tick===1)ctx.removeComponent('actor:emitter','instance:state');",
        );
        let first = s["modules"][0]["code"].as_str().unwrap().to_owned();
        s["modules"][0]["code"] = json!(format!(
            "{first} exports.recreate={{onFixedUpdate(ctx){{if(ctx.tick===1)ctx.addTypedComponent('actor:emitter','instance:state','{kind}',{value});}}}};"
        ));
        let mut recreate = s["systems"][0].clone();
        recreate["id"] = json!("system:recreate");
        recreate["export"] = json!("recreate");
        s["systems"].as_array_mut().unwrap().push(recreate);
        let mut e = program(s).open(TIMEOUT).unwrap();
        e.step(0).unwrap();
        let before = checkpoint(&e);
        let error = e.step(1).unwrap_err();
        assert_eq!(error.code, "SDK_AUDIO_STATE_INVALID");
        assert_eq!(error.system.as_deref(), Some("engine:audio-validation"));
        assert_eq!(checkpoint(&e), before);
    }
}

#[test]
fn native_audio2_borrowed_world_inspection_is_scoped_and_read_only() {
    let e = program(source()).open(TIMEOUT).unwrap();
    let mut world = e.world.borrow_mut();
    let key: ComponentKey = serde_json::from_value(key("master")).unwrap();
    assert!(world.inspect_component(&key).is_err());
    world.begin_tick(0).unwrap();
    world.begin_system(BTreeSet::from([key.clone()])).unwrap();
    let version = world.inspect_component(&key).unwrap().unwrap().version;
    assert_eq!(
        world
            .inspect_component(&key)
            .unwrap()
            .unwrap()
            .component_type,
        Some("audio:bus")
    );
    world
        .write_batch(vec![FieldWrite {
            key: key.clone(),
            pointer: "/volume".into(),
            value: json!(0.5),
        }])
        .unwrap();
    assert!(world.inspect_component(&key).unwrap().unwrap().version > version);
    world.end_system().unwrap();
    assert!(world.inspect_component(&key).is_err());
    world.rollback_tick().unwrap();
    world.begin_tick(0).unwrap();
    world.begin_system(BTreeSet::new()).unwrap();
    assert_eq!(
        world.inspect_component(&key).unwrap().unwrap().version,
        version
    );
    assert_eq!(
        world.inspect_component(&key).unwrap().unwrap().value["volume"],
        1
    );
    assert!(
        world
            .inspect_component(&ComponentKey {
                object: "actor:missing".into(),
                component: "instance:state".into()
            })
            .unwrap()
            .is_none()
    );
    world.end_system().unwrap();
    world.rollback_tick().unwrap();
}
