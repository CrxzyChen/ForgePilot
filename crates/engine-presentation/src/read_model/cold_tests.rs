use super::*;
fn record(name: &str) -> Value {
    json!({"local":{"name":name,"parent":null,"enabled":false,"visible":false,"order":7},
        "effective":{"enabled":false,"visible":false},"version":4})
}

fn observation(
    objects: &[&str],
) -> WorldObservation<BTreeMap<String, BTreeMap<String, ComponentData>>> {
    WorldObservation {
        objects: objects.iter().map(|id| (*id).into()).collect(),
        components: BTreeMap::new(),
        metadata: None,
        transforms2d: None,
        transforms3d: None,
    }
}

#[test]
fn cold_graph_metadata_and_owned_components_replace_source_without_aliasing() {
    let state = record("Runtime name");
    let value = json!({"payload":"Detached component payload"});
    let value_pointer = value["payload"].as_str().unwrap().as_ptr();
    let frozen = value.clone();
    let mut observed = observation(&["object:live"]);
    observed.metadata = Some(serde_json::from_value(json!({"object:live":state})).unwrap());
    let name_pointer = observed.metadata.as_ref().unwrap()["object:live"]
        .local
        .name
        .as_ptr();
    observed
        .components
        .entry("object:live".into())
        .or_default()
        .insert(
            "game:data".into(),
            ComponentData {
                enabled: false,
                component_type: Some("game:data".into()),
                value,
            },
        );
    let transform = [1.0, 0.0, 0.0, 1.0, 12.0, 8.0];
    observed.transforms2d = Some(BTreeMap::from([("object:live".into(), transform)]));
    let old = BTreeMap::from([
        ("object:removed".into(), json!({"id":"object:removed"})),
        (
            "object:live".into(),
            json!({"id":"object:live","name":"Source name","order":1,"extension":true}),
        ),
    ]);
    let mut model = ReadModel::from_observation(observed, old, false).unwrap();
    assert_eq!(model.metadata.len(), 1);
    assert_eq!(
        model.metadata["object:live"],
        json!({"id":"object:live","name":"Runtime name","order":7,"enabled":false,"visible":false})
    );
    assert_eq!(
        model.metadata["object:live"]["name"]
            .as_str()
            .unwrap()
            .as_ptr(),
        name_pointer
    );
    assert_eq!(model.transforms.as_ref().unwrap()["object:live"], transform);
    let component = &mut model
        .components
        .get_mut("object:live")
        .unwrap()
        .get_mut("game:data")
        .unwrap();
    assert!(!component.enabled);
    assert_eq!(component.component_type.as_deref(), Some("game:data"));
    assert_eq!(component.value, frozen);
    assert_eq!(
        component.value["payload"].as_str().unwrap().as_ptr(),
        value_pointer
    );
    component.value["payload"] = json!("Changed derived data");
    assert_eq!(frozen["payload"], "Detached component payload");
}

#[test]
fn cold_graphless_metadata_preserves_extensions_and_removes_dead_objects() {
    let preserved =
        json!({"id":"object:live","name":"Source","visible":false,"extension":{"custom":9}});
    let old = BTreeMap::from([
        ("object:live".into(), preserved.clone()),
        ("object:removed".into(), json!({"id":"object:removed"})),
    ]);
    let model =
        ReadModel::from_observation(observation(&["object:new", "object:live"]), old, false)
            .unwrap();
    assert_eq!(
        model.metadata,
        BTreeMap::from([
            ("object:live".into(), preserved),
            (
                "object:new".into(),
                json!({"id":"object:new","order":0,"visible":true})
            ),
        ])
    );
    let empty = ReadModel::from_observation(observation(&[]), model.metadata, false).unwrap();
    assert!(empty.metadata.is_empty());
    assert!(empty.components.is_empty());
}

#[test]
fn cold_spatial_requirement_keeps_exact_failure_and_explicit_empty_model() {
    assert_eq!(
        ReadModel::from_observation(observation(&[]), BTreeMap::new(), true)
            .err()
            .unwrap(),
        "NATIVE_PLAYER_UNSUPPORTED: 3D requires explicit spatial model"
    );
    let mut observed = observation(&[]);
    observed.transforms3d = Some(BTreeMap::new());
    let model = ReadModel::from_observation(observed, BTreeMap::new(), true).unwrap();
    assert_eq!(model.transforms3d, Some(BTreeMap::new()));
}

#[test]
fn cold_and_committed_metadata_match_and_removed_objects_are_reclaimed() {
    let state = record("Updated runtime name");
    let mut observed = observation(&["object:live"]);
    observed.metadata = Some(serde_json::from_value(json!({"object:live":state})).unwrap());
    let cold = ReadModel::from_observation(observed, BTreeMap::new(), false).unwrap();
    let mut incremental =
        ReadModel::from_observation(observation(&["object:removed"]), BTreeMap::new(), false)
            .unwrap();
    incremental.components.insert(
        "object:removed".into(),
        BTreeMap::from([(
            "game:data".into(),
            ComponentData {
                enabled: true,
                component_type: Some("game:data".into()),
                value: json!({"value":1}),
            },
        )]),
    );
    let receipt: TickReceipt = serde_json::from_value(json!({
        "world":{"tick":1,"objects":[["object:live",true],["object:removed",false]],
            "components":[],"types":[],"object_metadata":[["object:live",state],["object:removed",null]]},
        "state":{"inputs":{},"input_events":[],"random":42,"systems":{},"pending_events":[]}
    })).unwrap();
    incremental.apply(receipt).unwrap();
    assert_eq!(incremental.metadata, cold.metadata);
    assert_eq!(incremental.components, cold.components);
}
