use super::*;
fn program() -> ControllerProgram {
    program_with_hash(&"a".repeat(64))
}
fn program_with_hash(definition_hash: &str) -> ControllerProgram {
    ControllerProgram::parse(&serde_json::to_vec(&json!({"version":"native-locomotion-controller/1","id":"controller:locomotion","entryState":"state:idle","parameters":[
        {"id":"parameter:speed","default":0,"min":0,"max":1},{"id":"parameter:weight","default":0.5,"min":0,"max":1}],
        "states":[{"id":"state:idle","clipId":"clip:idle"},{"id":"state:walk","clipId":"clip:walk"}],"transitions":[
            {"id":"transition:walk","from":"state:idle","to":"state:walk","parameter":"parameter:speed","operator":"gt","value":0.5,"durationTicks":15},
            {"id":"transition:idle","from":"state:walk","to":"state:idle","parameter":"parameter:speed","operator":"lte","value":0.5,"durationTicks":15}
        ]})).unwrap(),definition_hash,&["clip:idle".into(),"clip:walk".into()].into_iter().collect()).unwrap()
}
fn aliases() -> BTreeMap<String, String> {
    [
        ("parameter:speed".into(), "speed".into()),
        ("parameter:weight".into(), "upperWeight".into()),
    ]
    .into_iter()
    .collect()
}
fn codec(p: &ControllerProgram) -> ControllerComponentCodec {
    ControllerComponentCodec::new(p, aliases()).unwrap()
}
#[test]
fn thirty_two_controller_components_round_trip_without_nested_json_or_pose_fields() {
    let p = program();
    let codec = codec(&p);
    for index in 0..32 {
        let state = p
            .initial_state(&format!("animation-instance:actor-{index}"))
            .unwrap();
        let value = codec.encode(&p, &state).unwrap();
        assert_eq!(value.as_object().unwrap().len(), 12);
        assert!(
            value
                .as_object()
                .unwrap()
                .values()
                .all(|v| v.is_string() || v.is_number())
        );
        assert_eq!(codec.decode(&p, &value).unwrap(), state);
        assert_eq!(value["p_upperWeight"], 0.5);
        assert_eq!(value["transitionId"], "");
    }
}
#[test]
fn active_fade_deferred_parameters_and_completed_sentinel_restore_exactly() {
    let p = program();
    let codec = codec(&p);
    let mut state = p
        .step(
            &p.initial_state("animation-instance:a").unwrap(),
            &[("parameter:speed".into(), 1.0)].into_iter().collect(),
            1,
        )
        .unwrap()
        .state;
    for tick in 2..=16 {
        let encoded = codec.encode(&p, &state).unwrap();
        let saved = codec.decode(&p, &encoded).unwrap();
        let updates = if tick == 2 {
            [("parameter:weight".into(), 0.25)].into_iter().collect()
        } else {
            BTreeMap::new()
        };
        assert_eq!(
            p.step(&state, &updates, tick).unwrap(),
            p.step(&saved, &updates, tick).unwrap()
        );
        state = p.step(&state, &updates, tick).unwrap().state;
    }
    let value = codec.encode(&p, &state).unwrap();
    assert_eq!(value["transitionId"], "");
    assert_eq!(value["transitionStartTick"], 0);
    assert_eq!(value["p_upperWeight"], 0.25);
}
#[test]
fn missing_unknown_wrong_types_and_noncanonical_transition_fields_reject() {
    let p = program();
    let codec = codec(&p);
    let state = p.initial_state("animation-instance:a").unwrap();
    let original = codec.encode(&p, &state).unwrap();
    for field in METADATA.iter().copied().chain(["p_speed", "p_upperWeight"]) {
        let mut missing = original.clone();
        missing.as_object_mut().unwrap().remove(field);
        assert!(codec.decode(&p, &missing).is_err(), "{field}");
    }
    for (field, value) in [
        ("extra", json!(true)),
        ("tick", json!(0.5)),
        ("tick", json!(-1)),
        ("tick", json!(9_007_199_254_740_992u64)),
        ("stateId", json!(0)),
        ("p_speed", json!("1")),
        ("p_upperWeight", json!(2)),
        ("definitionHash", json!("b".repeat(64))),
        ("transitionFrom", json!("state:idle")),
        ("transitionTo", json!("state:walk")),
        ("transitionStartTick", json!(1)),
        ("transitionDurationTicks", json!(15)),
    ] {
        let mut invalid = original.clone();
        invalid[field] = value;
        assert!(codec.decode(&p, &invalid).is_err(), "{field}");
    }
    assert_eq!(codec.decode(&p, &original).unwrap(), state);
}
#[test]
fn alias_mapping_must_be_complete_unique_bounded_and_semantic() {
    let p = program();
    for mapping in [
        BTreeMap::new(),
        [("parameter:unknown".into(), "speed".into())]
            .into_iter()
            .collect(),
        [
            ("parameter:speed".into(), "same".into()),
            ("parameter:weight".into(), "same".into()),
        ]
        .into_iter()
        .collect(),
    ] {
        assert!(ControllerComponentCodec::new(&p, mapping).is_err());
    }
    for alias in ["0", "array/0", "", "Upper", "x y", "speed.weight"] {
        let mut mapping = aliases();
        mapping.insert("parameter:speed".into(), alias.into());
        assert!(
            ControllerComponentCodec::new(&p, mapping).is_err(),
            "{alias}"
        );
    }
    let mut mapping = aliases();
    mapping.insert("parameter:speed".into(), "a".repeat(49));
    assert!(ControllerComponentCodec::new(&p, mapping).is_err());
    let original_codec = codec(&p);
    let changed = program_with_hash(&"b".repeat(64));
    let changed_state = changed.initial_state("animation-instance:a").unwrap();
    let changed_value = codec(&changed).encode(&changed, &changed_state).unwrap();
    assert!(original_codec.encode(&changed, &changed_state).is_err());
    assert!(original_codec.decode(&changed, &changed_value).is_err());
}
#[test]
fn codec_output_fits_real_registry_and_engine_ownership_rejects_guest_writes() {
    use crate::native_components::{ComponentData, ComponentKey, FieldWrite, ResidentComponents};
    use crate::native_schema::ComponentSchemas;
    let p = program();
    let codec = codec(&p);
    let state = p.initial_state("animation-instance:a").unwrap();
    let value = codec.encode(&p, &state).unwrap();
    let registry = json!({"schemaVersion":"2.0.0-alpha.1","components":[{"type":"animation:controller","label":"Controller state","fields":value.as_object().unwrap().iter().map(|(name,value)|json!({"name":name,"type":if value.is_string(){"string"}else{"number"},"default":value})).collect::<Vec<_>>()}]});
    let schemas = ComponentSchemas::from_json(&serde_json::to_vec(&registry).unwrap()).unwrap();
    let key = ComponentKey {
        object: "actor:a".into(),
        component: "instance:controller".into(),
    };
    let data: ComponentData =
        serde_json::from_value(json!({"component_type":"animation:controller","value":value}))
            .unwrap();
    let keys: BTreeSet<_> = [key.clone()].into_iter().collect();
    let mut world =
        ResidentComponents::open_typed(vec!["actor:a".into()], vec![(key.clone(), data)], schemas)
            .unwrap()
            .with_engine_owned_types(
                keys.clone(),
                ["animation:controller".into()].into_iter().collect(),
            )
            .unwrap();
    let before = world.typed_snapshot();
    world.begin_tick(0).unwrap();
    world.begin_system(keys).unwrap();
    assert_eq!(
        world
            .write_batch(vec![FieldWrite {
                key,
                pointer: "/stateId".into(),
                value: json!("state:walk")
            }])
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    world.rollback_tick().unwrap();
    assert_eq!(world.typed_snapshot(), before);
}
