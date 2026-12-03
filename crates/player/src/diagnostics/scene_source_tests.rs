use super::*;

fn project(bytes: &[u8], owner: Option<&str>) -> Result<Projection, String> {
    super::project(bytes, owner, Path::new("."))
}

fn envelope(native: Value, scene: Value) -> Value {
    json!({"version":"scene-preview-source/1","owner":"editor_source_1","native":native,"scene":scene})
}
fn bytes(value: &Value) -> Vec<u8> {
    serde_json::to_vec(value).unwrap()
}

#[test]
fn native_editor_source_detaches_zero_tick_payload_without_running_module_body() {
    let (mut native, scene) = crate::audio::admission_tests::tests::fixture();
    native["program"]["modules"][0]["code"] =
        json!("throw Error('editor must not execute module body');");
    let source = envelope(native.clone(), scene.clone());
    let before = source.clone();
    let expected = ExecutionOwner::open(&native, &scene).unwrap();
    assert_eq!(expected.tick(), 0);
    assert_eq!(crate::worker_cost_profile::presentation_work(expected.runtime(), &expected.visual)["systemCalls"], 0);
    let projected = project(&bytes(&source), None).unwrap();
    assert_eq!(
        projected.snapshot["payload"],
        expected.visual.snapshot(expected.source())["payload"]
    );
    assert_eq!(projected.snapshot.as_object().unwrap().len(), 4);
    assert_eq!(projected.snapshot["version"], "scene-editor-projection/1");
    assert_eq!(projected.snapshot["owner"], "editor_source_1");
    assert_eq!(projected.snapshot["tick"], 0);
    assert_eq!(observer_camera(&projected.snapshot).unwrap(), Value::Null);
    assert!(projected.snapshot.get("session").is_none());
    assert!(projected.snapshot.get("execution").is_none());
    assert_eq!(
        project(&bytes(&source), Some("editor_source_1"))
            .unwrap()
            .snapshot,
        projected.snapshot
    );
    assert_eq!(source, before);
}

fn selected_three_dimensional_source() -> Value {
    // Reuse the actual admitted Player15/audio2 fixture, preserving its source
    // contracts and modules, then add ordinary selected 3D components.
    let (mut native, mut scene) = crate::audio::admission_tests::tests::fixture();
    native["program"]["spatial"] = json!("bounds3d-snapshot/1");
    let states: serde_json::Map<String, Value> = scene["objects"].as_array().unwrap().iter().map(|o| {
        (o["id"].as_str().unwrap().to_owned(), json!({"name":o["name"],"parent":o["parentId"],"order":o["order"],"enabled":o["enabled"],"visible":o["visible"]}))
    }).collect();
    native["program"]["object_states"] = Value::Object(states);
    scene["space"] = json!("3d");
    let descriptors = [
        include_str!("../../../../schemas/native-camera3d-component.json"),
        include_str!("../../../../schemas/native-directional-light-component.json"),
        include_str!("../../../../schemas/native-point-light-component.json"),
        include_str!("../../../../schemas/native-material-component.json"),
        r#"{"type":"render:mesh3d","label":"Mesh","fields":[{"name":"primitive","type":"string","default":"cube"},{"name":"mesh","type":"resource","default":""},{"name":"material","type":"resource","default":""}]}"#,
        r#"{"type":"core:transform3d","label":"Transform","fields":[{"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},{"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},{"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}]}"#,
    ];
    let images: Vec<Value> = native["resources"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|resource| resource["kind"] == "image")
        .map(|resource| resource["id"].clone())
        .collect();
    native["program"]["components"]
        .as_array_mut()
        .unwrap()
        .retain(|row| row[1]["component_type"] != "render:camera2d");
    let object = scene["objects"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|o| o["id"] == "actor:camera")
        .unwrap();
    object["components"].as_array_mut().unwrap().clear();
    for (index, raw) in descriptors.into_iter().enumerate() {
        let mut descriptor: Value = serde_json::from_str(raw).unwrap();
        if descriptor["type"] == "render:material" {
            for field in descriptor["fields"].as_array_mut().unwrap() {
                if matches!(
                    field["name"].as_str(),
                    Some("texture" | "normalTexture" | "metallicRoughnessTexture")
                ) {
                    field["constraints"] = json!({"resourceCatalog": images});
                }
            }
        }
        let mut value: Value = Value::Object(
            descriptor["fields"]
                .as_array()
                .unwrap()
                .iter()
                .map(|f| (f["name"].as_str().unwrap().to_owned(), f["default"].clone()))
                .collect(),
        );
        if descriptor["type"] == "render:directional-light" {
            value["shadowEnabled"] = json!(true);
            value["direction"] = json!({"x":-0.45,"y":-1,"z":-0.35});
        }
        if descriptor["type"] == "core:transform3d" {
            value["position"] = json!({"x":2,"y":3,"z":8});
            value["scale"] = json!({"x":2,"y":1,"z":3});
        }
        let key = format!("instance:editor-{index}");
        native["program"]["registry"]["components"]
            .as_array_mut()
            .unwrap()
            .push(descriptor.clone());
        native["program"]["components"].as_array_mut().unwrap().push(json!([{"object":"actor:camera","component":key},{"component_type":descriptor["type"],"enabled":true,"value":value}]));
        object["components"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":key,"type":descriptor["type"],"enabled":true,"data":value}));
    }
    envelope(native, scene)
}

#[test]
fn native_editor_source_matches_selected_lights_material_affine_and_camera() {
    let source = selected_three_dimensional_source();
    let original = source.clone();
    let expected_owner = ExecutionOwner::open(&source["native"], &source["scene"]).unwrap();
    let expected = expected_owner.visual.snapshot(expected_owner.source());
    let projected = project(&bytes(&source), None).unwrap().snapshot;
    assert_eq!(projected["payload"], expected["payload"]);
    let lights = projected["payload"]["lights"].as_array().unwrap();
    assert_eq!(lights.len(), 2);
    assert_eq!(lights.iter().filter(|l| l["kind"] == "point").count(), 1);
    assert!(lights.iter().find(|l| l["kind"] == "directional").unwrap()["shadow"].is_object());
    let draw = &projected["payload"]["drawables"][0];
    assert!(draw["id"].as_str().unwrap().starts_with("render:"));
    assert_eq!(draw["worldMatrix"][12], 2.0);
    assert_eq!(draw["worldMatrix"][0], 2.0);
    assert!(draw["materialBinding"].is_object());
    let camera = observer_camera(&projected).unwrap();
    assert_eq!(camera["id"], projected["payload"]["cameras"][0]["id"]);
    assert_eq!(
        camera["worldMatrix"],
        projected["payload"]["cameras"][0]["worldMatrix"]
    );
    assert!(camera.get("clearColor").is_none());
    assert!(camera.get("imaging").is_none());
    assert!(camera.get("verticalFovRadians").is_some());
    assert_eq!(source, original);

    let mut moved = source.clone();
    moved["native"]["program"]["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|row| row[1]["component_type"] == "core:transform3d")
        .unwrap()[1]["value"]["position"]["x"] = json!(4);
    moved["scene"]["objects"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|o| o["id"] == "actor:camera")
        .unwrap()["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["type"] == "core:transform3d")
        .unwrap()["data"]["position"]["x"] = json!(4);
    let next = project(&bytes(&moved), Some("editor_source_1"))
        .unwrap()
        .snapshot;
    assert_eq!(next["payload"]["drawables"][0]["id"], draw["id"]);
    assert_eq!(next["payload"]["drawables"][0]["worldMatrix"][12], 4.0);
    assert_eq!(projected["payload"]["drawables"][0]["worldMatrix"][12], 2.0);
}

#[test]
fn native_editor_source_keeps_owner_budgets_and_normal_admission_failures() {
    let (native, scene) = crate::audio::admission_tests::tests::fixture();
    let source = envelope(native, scene);
    for (field, value) in [
        ("version", json!("scene-preview-source/2")),
        ("owner", json!("invalid owner")),
        ("owner", json!("")),
        ("extra", json!(true)),
        ("native", json!({})),
    ] {
        let mut invalid = source.clone();
        invalid[field] = value;
        assert!(project(&bytes(&invalid), None).is_err(), "{field}");
    }
    assert_eq!(
        project(&bytes(&source), Some("different_owner"))
            .err()
            .unwrap(),
        "SCENE_PREVIEW_SOURCE_IDENTITY"
    );
    assert_eq!(
        project(&vec![b' '; MAX_SOURCE as usize + 1], None)
            .err()
            .unwrap(),
        "SCENE_PREVIEW_SOURCE_BUDGET"
    );
    assert!(project(b"{}", None).is_err());
    let mut mismatch = source.clone();
    mismatch["scene"]["objects"][0]["components"][0]["data"] = Value::Null;
    assert!(
        project(&bytes(&mismatch), None)
            .err()
            .unwrap()
            .contains("SCENE_PROGRAM_CONFLICT")
    );
    let mut invalid_resource = source.clone();
    invalid_resource["native"]["resources"][0]["sourceHash"] = json!("wrong");
    assert!(project(&bytes(&invalid_resource), None).is_err());
    assert!(
        bounded(
            &json!("x".repeat(MAX_SNAPSHOT as usize)),
            MAX_SNAPSHOT,
            "bounded"
        )
        .is_err()
    );
    let giant_camera =
        json!({"payload":{"cameras":[{"space":"3d","id":"x".repeat(MAX_CAMERA as usize)}]}});
    assert_eq!(
        observer_camera(&giant_camera).unwrap_err(),
        "SCENE_PREVIEW_CAMERA_BUDGET"
    );
}
