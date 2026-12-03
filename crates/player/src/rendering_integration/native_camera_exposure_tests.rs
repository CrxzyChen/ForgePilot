use ai_game_core::{Affine3D, ComponentData};
use ai_game_rendering::native_camera_exposure::*;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
fn defaults(text: &str) -> Value {
    let schema: Value = serde_json::from_str(text).unwrap();
    Value::Object(
        schema["fields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| (f["name"].as_str().unwrap().into(), f["default"].clone()))
            .collect(),
    )
}
fn auto() -> Value {
    defaults(include_str!(
        "../../../../schemas/native-camera-exposure-component.json"
    ))
}
fn component(kind: &str, v: Value) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value: v,
    }
}
fn camera() -> BTreeMap<String, ComponentData> {
    BTreeMap::from([
        (
            "instance:camera".into(),
            component(
                "render:camera3d",
                json!({"fieldOfView":60,"primary":true,"near":0.1,"far":100,"clearColor":"#08121f","projection":"perspective","orthographicHeight":30}),
            ),
        ),
        ("instance:exposure".into(), component(TYPE, auto())),
    ])
}
fn imaging() -> Value {
    let mut cameras = [json!({"id":"camera:test","space":"3d","primary":true})];
    apply(&camera(), &mut cameras).unwrap();
    cameras[0]["imaging"].clone()
}
fn zone_values() -> BTreeMap<String, ComponentData> {
    BTreeMap::from([
        (
            "instance:zone".into(),
            component(
                ZONE,
                defaults(include_str!(
                    "../../../../schemas/native-exposure-zone-component.json"
                )),
            ),
        ),
        (
            "instance:transform".into(),
            component("core:transform3d", json!({})),
        ),
    ])
}
const IDENTITY: Affine3D = [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.];
#[test]
fn explicit_selection_exact_settings_disabled_validation_and_owner_conflicts() {
    let mut source = json!({"version":"native-player/15","program":{"components":[[{}, {"component_type":TYPE,"enabled":false}]]}});
    assert_eq!(
        admit_source(&source).unwrap_err(),
        "NATIVE_CAMERA_EXPOSURE_SELECTION_REQUIRED"
    );
    source["rendering"] = json!({"cameraExposure":VERSION});
    admit_source(&source).unwrap();
    let mut zones = source.clone();
    zones["program"]["components"] = json!(vec![
        json!([{}, {"component_type":ZONE,"enabled":false}]);
        64
    ]);
    admit_source(&zones).unwrap();
    zones["program"]["components"]
        .as_array_mut()
        .unwrap()
        .push(json!([{}, {"component_type":ZONE,"enabled":false}]));
    assert_eq!(
        admit_source(&zones).unwrap_err(),
        "NATIVE_EXPOSURE_ZONE_BUDGET"
    );
    source["rendering"]["cameraExposure"] = json!("/2");
    assert!(admit_source(&source).is_err());
    let mut values = camera();
    values.get_mut("instance:exposure").unwrap().enabled = false;
    let mut cameras = [json!({})];
    apply(&values, &mut cameras).unwrap();
    assert!(cameras[0].get("imaging").is_none());
    values.get_mut("instance:exposure").unwrap().value["minEV"] = json!(5);
    assert_eq!(apply(&values, &mut cameras).unwrap_err(), INVALID);
    values = camera();
    values.insert(
        "instance:manual".into(),
        component(
            crate::native_camera_imaging::TYPE,
            json!({"exposureEV":0,"toneMapping":"linear"}),
        ),
    );
    values.get_mut("instance:manual").unwrap().enabled = false;
    assert_eq!(
        apply(&values, &mut cameras).unwrap_err(),
        "NATIVE_CAMERA_EXPOSURE_CONFLICT"
    );
    for (field, value) in [
        ("lowPercentile", json!(0.98)),
        ("keyValue", json!(0)),
        ("brightenHalfLifeSeconds", json!(0)),
        ("unknown", json!(0)),
    ] {
        let mut v = imaging();
        v["autoExposure"][field] = value;
        assert!(Imaging::parse(&v).is_err(), "{field}");
    }
    for file in [
        include_str!("../../../../schemas/native-camera-exposure-component.json"),
        include_str!("../../../../schemas/native-exposure-zone-component.json"),
    ] {
        descriptor(&serde_json::from_str(file).unwrap()).unwrap();
    }
}
#[test]
fn transformed_zones_blend_priority_continuously_without_changing_metering() {
    let mut values = zone_values();
    values.get_mut("instance:zone").unwrap().value["priority"] = json!(2.0);
    values.get_mut("instance:zone").unwrap().value["compensationEV"] = json!(2);
    let matrix: Affine3D = [0., 0., -2., 0., 1., 0., 3., 0., 0., 10., 0., 20.];
    let z = zone("zone:test", &values, Some(&matrix)).unwrap().unwrap();
    assert_eq!(z["id"], "zone:test");
    let mut v = imaging();
    v["zones"] = json!([z]);
    let parsed = Imaging::parse(&v).unwrap();
    assert_eq!(parsed.at([10., 0., 20.]).compensation_ev, 2.);
    assert_eq!(parsed.at([10., 0., 31.]).compensation_ev, 0.);
    let half = parsed.at([10., 0., 29.5]);
    assert!((half.compensation_ev - 1.).abs() < 1e-4);
    assert_eq!(half.key_value, parsed.auto_exposure.key_value);
    let mut high = v["zones"][0].clone();
    high["id"] = json!("zone:high");
    high["priority"] = json!(3);
    high["compensationEV"] = json!(-2);
    v["zones"].as_array_mut().unwrap().push(high);
    let overlap = Imaging::parse(&v).unwrap();
    let near_edge = overlap.at([10., 0., 29.999]);
    assert!(near_edge.compensation_ev.abs() < 0.001);
    assert_eq!(overlap.at([10., 0., 20.]).compensation_ev, -2.);
    values.get_mut("instance:zone").unwrap().enabled = false;
    values.get_mut("instance:zone").unwrap().value["halfExtents"]["x"] = json!(0);
    assert!(zone("zone:test", &values, Some(&matrix)).is_err());
    assert!(zone("zone:test", &zone_values(), Some(&[0.; 12])).is_err());
    let mut missing = zone_values();
    missing.remove("instance:transform");
    assert!(zone("zone:test", &missing, Some(&IDENTITY)).is_err());
}
#[test]
fn scene_zone_lifecycle_updates_camera_and_charges_bounded_owned_output() {
    use crate::projection::cache::{ObjectView, ProjectionCache as Scene};
    let mut scene = Scene::new(Default::default(), true, true, false, false);
    let metadata = json!({"enabled":true,"visible":true,"order":0});
    let apply_to = |scene: &mut Scene,
                    id: &str,
                    metadata: Option<&Value>,
                    values: &BTreeMap<String, ComponentData>| {
        scene.apply_borrowed(
            id,
            ObjectView {
                metadata,
                values,
                matrix2d: None,
                matrix3d: Some(&IDENTITY),
                animation: Ok(None),
            },
            &mut Default::default(),
        )
    };
    apply_to(&mut scene, "camera:test", Some(&metadata), &camera()).unwrap();
    apply_to(&mut scene, "zone:test", Some(&metadata), &zone_values()).unwrap();
    scene.finish().unwrap();
    assert_eq!(
        scene.parts["camera:test"].0[0]["imaging"]["zones"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        scene.exposure_cameras,
        BTreeSet::from(["camera:test".to_owned()])
    );
    let charged = scene.admit_seed().unwrap();
    assert!(charged > 0);
    apply_to(&mut scene, "zone:test", None, &BTreeMap::new()).unwrap();
    scene.finish().unwrap();
    assert!(scene.exposure_zones.is_empty());
    assert_eq!(
        scene.parts["camera:test"].0[0]["imaging"]["zones"],
        json!([])
    );
    assert!(scene.admit_seed().unwrap() < charged);
    for i in 0..64 {
        apply_to(
            &mut scene,
            &format!("zone:{i}"),
            Some(&metadata),
            &zone_values(),
        )
        .unwrap();
    }
    assert_eq!(
        apply_to(&mut scene, "zone:65", Some(&metadata), &zone_values()).unwrap_err(),
        "NATIVE_EXPOSURE_ZONE_BUDGET"
    );
    scene.clear();
    assert!(scene.exposure_zones.is_empty());
    assert!(scene.exposure_cameras.is_empty());
    let mut manual = camera();
    manual.remove("instance:exposure");
    apply_to(&mut scene, "camera:test", Some(&metadata), &manual).unwrap();
    scene.finish().unwrap();
    assert!(scene.exposure_cameras.is_empty());
    assert!(scene.parts["camera:test"].0[0].get("imaging").is_none());
    let mut disabled = zone_values();
    disabled.get_mut("instance:zone").unwrap().enabled = false;
    for i in 0..64 {
        apply_to(&mut scene, &format!("zone:{i}"), Some(&metadata), &disabled).unwrap();
    }
    assert!(scene.exposure_zones.is_empty());
    assert_eq!(scene.exposure_declarations.len(), 64);
    assert_eq!(
        apply_to(&mut scene, "zone:65", Some(&metadata), &disabled).unwrap_err(),
        "NATIVE_EXPOSURE_ZONE_BUDGET"
    );
    apply_to(&mut scene, "zone:0", None, &BTreeMap::new()).unwrap();
    apply_to(&mut scene, "zone:65", Some(&metadata), &disabled).unwrap();
    assert_eq!(scene.exposure_declarations.len(), 64);
    scene.clear();
    assert!(scene.exposure_declarations.is_empty());
}
#[test]
fn snapshot_identity_ignores_tick_but_resets_source_and_validates_unselected_cameras() {
    let mut s = json!({"sessionId":"source:a","generation":1,"tick":1,"payload":{"cameras":[{"id":"camera:a","space":"3d","primary":true,"imaging":imaging()}]}});
    let first = snapshot(Some(&s)).unwrap().unwrap();
    s["tick"] = json!(600);
    assert_eq!(snapshot(Some(&s)).unwrap().unwrap().0, first.0);
    s["generation"] = json!(2);
    assert_ne!(snapshot(Some(&s)).unwrap().unwrap().0, first.0);
    let mut second = s["payload"]["cameras"][0].clone();
    second["primary"] = json!(false);
    second["imaging"]["autoExposure"]["maxEV"] = json!(-8);
    s["payload"]["cameras"].as_array_mut().unwrap().push(second);
    assert!(snapshot(Some(&s)).is_err());
    assert!(snapshot(None).unwrap().is_none());
}
