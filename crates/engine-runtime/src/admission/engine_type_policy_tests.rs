use super::*;
use crate::native_components::StructuralChange;
use serde_json::json;

fn source() -> Value {
    let mut source: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/engine-policy-source.json"
    ))
    .unwrap();
    source["engine_write_policy"]["version"] = json!("native-engine-write-policy/2");
    source["engine_write_policy"]["component_types"] = json!(["fixture:physics", "fixture:future"]);
    source["registry"]["schemaVersion"] = json!("native-registry/1");
    let mut descriptor = source["registry"]["components"][0].clone();
    descriptor["type"] = json!("fixture:physics");
    source["registry"]["components"]
        .as_array_mut()
        .unwrap()
        .push(descriptor);
    for i in [0, 1] {
        source["components"][i][1]["component_type"] = json!("fixture:physics");
    }
    source["registry"]["prefabs"] = json!({"asset:mixed":{"root":"source:root","objects":[
        {"id":"source:root","components":{"instance:value":{"component_type":"fixture:data","value":{"n":1}}}},
        {"id":"source:child","components":{"instance:value":{"component_type":"fixture:physics","value":{"n":1}}}}
    ]}});
    source["modules"][0]["code"] = json!(
        r#"
function deny(run){try{run()}catch(e){if(e.code==='SDK_ENGINE_WRITE_DENIED')return;throw e;}throw Error('type authority bypass');}
exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0){
  deny(()=>ctx.addTypedComponent('fixture:free','instance:bad','fixture:physics',{n:0}));
  deny(()=>ctx.spawnTyped('fixture:bad',{'instance:a':{component_type:'fixture:data',value:{n:1}},'instance:b':{component_type:'fixture:physics',value:{n:1}}}));
  deny(()=>ctx.instantiatePrefab('asset:mixed','fixture:badprefab'));
  ctx.spawnTyped('fixture:ordinary',{'instance:ok':{component_type:'fixture:data',value:{n:1}}});
 }
 deny(()=>ctx.writeField('fixture:body','fixture:value','/n',99));
 ctx.writeField('fixture:free','fixture:value','/n',ctx.tick+1);
 ctx.setState({tick:ctx.tick,random:ctx.randomU32()});
}};
"#
    );
    source
}
fn program(value: Value) -> NativeProgram {
    serde_json::from_value(value).unwrap()
}
const TIMEOUT: Duration = Duration::from_secs(1);

#[test]
fn source_type_policy_guest_prefab_isolation_and_restore() {
    for model in [
        None,
        Some("objects"),
        Some("shape2d-snapshot/2"),
        Some("bounds3d-snapshot/1"),
    ] {
        let mut source = source();
        if let Some(model) = model {
            source["object_states"] = json!({});
            for id in ["fixture:body", "fixture:guard", "fixture:free"] {
                source["object_states"][id] =
                    json!({"name":id,"parent":null,"enabled":true,"visible":true,"order":0});
            }
            if model != "objects" {
                source["spatial"] = json!(model);
            }
        }
        let mut live = program(source.clone()).open(TIMEOUT).unwrap();
        live.step(0).unwrap();
        assert_eq!(
            live.objects_snapshot(),
            [
                "fixture:body",
                "fixture:free",
                "fixture:guard",
                "fixture:ordinary"
            ]
        );
        assert!(
            !live
                .typed_snapshot()
                .iter()
                .any(|(key, _)| key.component == "instance:bad")
        );
        let saved = live.try_checkpoint().unwrap();
        let mut reordered = source.clone();
        reordered["engine_write_policy"]["component_types"]
            .as_array_mut()
            .unwrap()
            .reverse();
        assert_eq!(
            live.revision(),
            program(reordered.clone()).open(TIMEOUT).unwrap().revision()
        );
        let mut restored = program(reordered).restore(saved.clone(), TIMEOUT).unwrap();
        assert_eq!(restored.checkpoint(), saved);
        for tick in 1..10 {
            assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
        }
        for types in [json!(["fixture:physics"]), json!([])] {
            let mut bad = source.clone();
            bad["engine_write_policy"]["component_types"] = types;
            assert_eq!(
                program(bad)
                    .restore(saved.clone(), TIMEOUT)
                    .unwrap_err()
                    .code,
                "SDK_REVISION_CONFLICT"
            );
        }
    }
}

#[test]
fn source_type_policy_strict_admission_and_empty_compatibility() {
    let source = source();
    for types in [
        json!(["fixture:physics", "fixture:physics"]),
        json!(["invalid"]),
        json!(
            (0..257)
                .map(|i| format!("fixture:type{i}"))
                .collect::<Vec<_>>()
        ),
    ] {
        let mut bad = source.clone();
        bad["engine_write_policy"]["component_types"] = types;
        assert_eq!(
            program(bad).open(TIMEOUT).unwrap_err().code,
            "SDK_ENGINE_OWNERSHIP_INVALID"
        );
    }
    for disabled in [false, true] {
        let mut bad = source.clone();
        bad["engine_write_policy"]["components"]
            .as_array_mut()
            .unwrap()
            .pop();
        bad["components"][1][1]["enabled"] = json!(!disabled);
        assert_eq!(
            program(bad).open(TIMEOUT).unwrap_err().code,
            "SDK_ENGINE_OWNERSHIP_INVALID"
        );
    }
    let mut bad = source.clone();
    bad["engine_write_policy"]["unknown"] = json!(true);
    assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
    assert_eq!(
        engine_owned_keys(program(source.clone()).engine_write_policy)
            .unwrap_err()
            .code,
        "SDK_ENGINE_OWNERSHIP_INVALID"
    );
    let mut empty = source.clone();
    empty["engine_write_policy"]["component_types"] = json!([]);
    let mut old = empty.clone();
    old["engine_write_policy"]["version"] = json!("native-engine-write-policy/1");
    old["engine_write_policy"]
        .as_object_mut()
        .unwrap()
        .remove("component_types");
    assert_eq!(
        program(empty).open(TIMEOUT).unwrap().checkpoint(),
        program(old).open(TIMEOUT).unwrap().checkpoint()
    );
}

#[test]
fn source_type_policy_atomic_batches_and_model_ordering() {
    let source = program(source());
    let policy = engine_policy(source.engine_write_policy).unwrap();
    let mut world = ResidentComponents::open_typed(
        source.objects,
        source.components,
        registry(
            &source.registry,
            &source.project_revision,
            &source.input_actions,
        )
        .unwrap(),
    )
    .unwrap()
    .with_engine_owned_types(policy.components, policy.component_types)
    .unwrap();
    let before = world.typed_snapshot();
    world.begin_tick(0).unwrap();
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("fixture".into()))
        .unwrap();
    let spawn = |id: &str, kind: &str| StructuralChange::SpawnTyped {
        object: id.into(),
        components: vec![(
            "instance:value".into(),
            ComponentData {
                enabled: true,
                component_type: Some(kind.into()),
                value: json!({"n":1}),
            },
        )],
    };
    assert_eq!(
        world
            .queue_structure(vec![
                spawn("fixture:new", "fixture:data"),
                spawn("fixture:bad", "fixture:physics")
            ])
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    world.end_system().unwrap();
    world.commit_tick().unwrap();
    assert_eq!(world.typed_snapshot(), before);
    assert_eq!(world.objects().len(), 3);
    // Type-only ownership must not disappear when a model is installed later.
    for mode in 0..4 {
        let source = program(super::engine_type_policy_tests::source());
        let world = ResidentComponents::open_typed(
            source.objects,
            source.components,
            registry(
                &source.registry,
                &source.project_revision,
                &source.input_actions,
            )
            .unwrap(),
        )
        .unwrap()
        .with_engine_owned_types(BTreeSet::new(), ["fixture:future".into()].into())
        .unwrap();
        let result = match mode {
            0 => world.with_object_states(Vec::new()),
            1 => world.with_spatial_index2d(),
            2 => world.with_transforms3d(),
            _ => world.with_spatial_index3d(),
        };
        assert_eq!(result.unwrap_err().code, "SDK_LIFECYCLE_INVALID");
    }
}
