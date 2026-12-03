use super::*;

mod residency;

fn map(physical: bool) -> Value {
    let mut v = source(true);
    if !physical {
        v.as_object_mut().unwrap().remove("physics");
        v.as_object_mut().unwrap().remove("engine_write_policy");
    }
    let focus = "map:focus";
    v["registry"]["schemaVersion"] = json!("native-registry/2");
    let mut pose = v["components"][1][1].clone();
    pose["value"]["position"]["x"] = json!(-5000);
    v["registry"]["components"]
        .as_array_mut()
        .unwrap()
        .push(json!({
            "type":"map:stats","label":"Stats","fields":[
                {"name":"steps","type":"number","default":0},
                {"name":"births","type":"number","default":0}
            ]
        }));
    v["objects"].as_array_mut().unwrap().push(json!(focus));
    v["object_states"][focus] = v["object_states"]["fixture:body"].clone();
    v["components"].as_array_mut().unwrap().push(json!([
        {"object":focus,"component":"map:pose"}, pose
    ]));
    v["registry"]["prefabs"] = json!({"map:companion":{"root":"map:actor","objects":[{
        "id":"map:actor","state":v["object_states"][focus],"components":{
            "map:pose":pose, "map:stats":{"component_type":"map:stats","value":{"steps":0,"births":0}}
        }
    }]}});
    v["systems"] = json!([
        {"id":"map:manager","module":"fixture:module","export":"manager","object_namespace":"party",
         "writable":[{"object":focus,"component":"map:pose"}]},
        {"id":"map:companion","module":"fixture:module","export":"companion","writable":[]},
        {"id":"map:west","module":"fixture:module","export":"local","writable":[]},
        {"id":"map:east","module":"fixture:module","export":"local","writable":[]}
    ]);
    v["modules"][0]["code"] = json!(
        r#"
exports.manager={onFixedUpdate(c){
  if(c.tick===0)c.instantiatePrefab('map:companion','party:scout');
  if(c.tick===2||c.tick===5)c.writeField('map:focus','map:pose','/position/x',c.tick===2?5000:-5000);
}};
exports.companion={
  onInitialize(c){const b=c.behavior;c.writeField(b.object,b.stateComponent,'/births',c.readField(b.object,b.stateComponent,'/births')+1)},
  onFixedUpdate(c){
    const b=c.behavior;
    c.writeField(b.object,b.stateComponent,'/steps',c.readField(b.object,b.stateComponent,'/steps')+1);
    c.writeField(b.object,'map:pose','/position/x',c.readField('map:focus','map:pose','/position/x'));
  }
};
exports.local={onFixedUpdate(c){c.setState([...(c.getState()||[]),c.tick]);}};
"#
    );
    v["behaviors"] = json!({"version":"native-object-behavior/3","templates":[{
        "id":"map:follower","system":"map:companion","prefab":"map:companion","object":"map:actor",
        "state":"map:stats","writable":["map:stats","map:pose"]
    }]});
    v["activity"] = json!({"version":"native-activity/2","focus":focus,"cells":[
        {"id":"region:west","min":[-5100,-10,-10],"max":[-4900,10,10]},
        {"id":"region:east","min":[4900,-10,-10],"max":[5100,10,10]}
    ],"systems":{"map:west":["region:west"],"map:east":["region:east"]}});
    v["persistence"] = json!("native-persistence-mailbox/2");
    v
}

fn check_companion(saved: &crate::native_execution::NativeCheckpoint, x: i64, steps: u64) -> u64 {
    let component = |object: &str, id: &str| {
        &saved
            .components
            .iter()
            .find(|(key, _)| key.object == object && key.component == id)
            .unwrap()
            .1
            .value
    };
    assert_eq!(
        component("map:focus", "map:pose")["position"]["x"].as_f64(),
        Some(x as f64)
    );
    assert_eq!(
        component("party:scout", "map:pose")["position"]["x"].as_f64(),
        Some(x as f64)
    );
    assert_eq!(component("party:scout", "map:stats")["births"], 1);
    assert_eq!(component("party:scout", "map:stats")["steps"], steps);
    let life = &saved.state.behavior.as_ref().unwrap().facts.live["party:scout"];
    let origin = life.origin.as_ref().unwrap();
    assert_eq!(
        (&*origin.instance, &*origin.prefab, &*origin.object),
        ("party:scout", "map:companion", "map:actor")
    );
    life.generation
}

#[test]
fn cross_region_companion_keeps_identity_and_state_through_complete_restore_and_return() {
    for physical in [false, true] {
        let source = map(physical);
        let mut live = open(source.clone()).unwrap();
        for tick in 0..2 {
            live.step(tick).unwrap();
        }
        let generation = check_companion(&live.checkpoint(), -5000, 1);
        for tick in 2..5 {
            live.step(tick).unwrap();
        }
        let east = live.checkpoint();
        assert_eq!(check_companion(&east, 5000, 4), generation);
        let mut other_map = source.clone();
        other_map["activity"]["cells"][0]["min"][0] = json!(-5101);
        let mut restored = if physical {
            let transfer = live
                .capture_physics_checkpoint()
                .unwrap()
                .to_transfer()
                .unwrap();
            let bytes = serde_json::to_vec(&transfer).unwrap();
            let decode = || {
                serde_json::from_slice::<crate::native_execution::NativePhysicsTransfer>(&bytes)
                    .unwrap()
                    .read()
                    .unwrap()
            };
            assert_eq!(
                program(other_map)
                    .restore_untrusted_physics(decode(), Duration::from_secs(2))
                    .unwrap_err()
                    .code,
                "SDK_REVISION_CONFLICT"
            );
            program(source.clone())
                .restore_untrusted_physics(decode(), Duration::from_secs(2))
                .unwrap()
        } else {
            assert_eq!(
                program(other_map)
                    .restore(east.clone(), Duration::from_secs(2))
                    .unwrap_err()
                    .code,
                "SDK_REVISION_CONFLICT"
            );
            let decoded = serde_json::from_slice(&serde_json::to_vec(&east).unwrap()).unwrap();
            program(source.clone())
                .restore(decoded, Duration::from_secs(2))
                .unwrap()
        };
        assert_eq!(east, restored.checkpoint());
        for tick in 5..8 {
            let expected = live.step(tick).unwrap();
            let mut resumed = restored.step(tick).unwrap();
            // The first restored Tick republishes the complete lifecycle baseline.
            if tick == 5 {
                assert!(expected.state.behavior.is_none());
                assert_eq!(resumed.state.behavior.take(), east.state.behavior);
            }
            assert_eq!(expected, resumed);
            assert_eq!(live.checkpoint(), restored.checkpoint());
        }
        let west = restored.checkpoint();
        assert_eq!(check_companion(&west, -5000, 7), generation);
        assert_eq!(west.state.systems["map:west"], json!([0, 1, 2, 6, 7]));
        assert_eq!(west.state.systems["map:east"], json!([3, 4, 5]));
    }
}

#[test]
fn cross_region_companion_rejects_local_templates_and_unsupported_selections() {
    let source = map(false);
    let saved = open(source.clone()).unwrap().checkpoint();
    for (field, bad) in [
        ("activity", {
            let mut activity = source["activity"].clone();
            activity["version"] = json!("native-activity/1");
            activity
        }),
        ("activity", {
            let mut activity = source["activity"].clone();
            activity["systems"]["map:companion"] = json!(["region:east"]);
            activity
        }),
        (
            "persistence_regions",
            json!({"version":"native-persistence-regions/1","regions":[]}),
        ),
        (
            "physics_residency",
            json!({"version":"native-physics-residency/1","focus":"map:focus",
            "radius":1, "max_resident_bodies":1, "cells":[], "pinned":[]}),
        ),
    ] {
        let mut changed = source.clone();
        changed[field] = bad;
        assert_eq!(
            open(changed.clone()).unwrap_err().code,
            "SDK_BEHAVIOR_COMBINATION_UNSUPPORTED"
        );
        if field == "activity" {
            assert_eq!(
                program(changed)
                    .restore(saved.clone(), Duration::from_secs(2))
                    .unwrap_err()
                    .code,
                "SDK_BEHAVIOR_COMBINATION_UNSUPPORTED"
            );
        }
    }
    let mut no_templates = source.clone();
    no_templates.as_object_mut().unwrap().remove("behaviors");
    assert_eq!(
        open(no_templates).unwrap_err().code,
        "SDK_ACTIVITY_SOURCE_INVALID"
    );
    let mut world =
        crate::execution::WorldRuntime::open(program(source.clone()), None, Duration::from_secs(2))
            .unwrap();
    let network_definition = serde_json::from_value(json!({
        "version":"network-session/1","authority_system":"map:manager","client_system":"map:east",
        "fields":[{"id":"net:steps","kind":"number","initial":0}],
        "intents":[{"id":"net:go","kind":"boolean","initial":false}]
    }))
    .unwrap();
    assert_eq!(
        world
            .bind_network(network_definition, ai_game_core::network::Role::Authority)
            .unwrap_err(),
        "NETWORK_BEHAVIOR_LIFECYCLE_UNSUPPORTED"
    );
    let mut network = source;
    network["network"] = json!({});
    assert!(serde_json::from_value::<NativeProgram>(network).is_err());
}
