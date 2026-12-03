use super::{open, program, source};
use crate::admission::NativeProgram;
use serde_json::{Value, json};
use std::time::Duration;

fn selected(three: bool) -> Value {
    let mut value = source(three);
    value["physics"]["version"] = json!("native-physics/3");
    for body in value["physics"]["world"]["bodies"].as_array_mut().unwrap() {
        body.as_object_mut().unwrap().remove("position");
        body.as_object_mut().unwrap().remove("orientation");
        if body["motion"] == "dynamic" {
            body["dynamics"] = json!({"gravity_scale":1,"linear_damping":0});
        }
    }
    value
}

fn matrix(rotation: &Value) -> [f64; 9] {
    let angles = if rotation.is_number() {
        [0., 0., rotation.as_f64().unwrap()]
    } else {
        [
            rotation["x"].as_f64().unwrap(),
            rotation["y"].as_f64().unwrap(),
            rotation["z"].as_f64().unwrap(),
        ]
    };
    let (sx, cx) = angles[0].to_radians().sin_cos();
    let (sy, cy) = angles[1].to_radians().sin_cos();
    let (sz, cz) = angles[2].to_radians().sin_cos();
    [
        cz * cy,
        sz * cy,
        -sy,
        cz * sy * sx - sz * cx,
        sz * sy * sx + cz * cx,
        cy * sx,
        cz * sy * cx + sz * sx,
        sz * sy * cx - cz * sx,
        cy * cx,
    ]
}

#[test]
fn physics_source_component_pose_precision_and_ordered_continuation() {
    for three in [false, true] {
        for angles in [
            [0.1, 25.3, 45.7],
            [35., 90., 72.],
            [-15., -89.99999, 100.],
            [721., -725., -360.1],
        ] {
            let mut value = selected(three);
            let pose = &mut value["components"][0][1]["value"];
            pose["position"]["x"] = json!(0.1);
            pose["position"]["y"] = json!(2.2);
            pose["scale"]["x"] = json!(2.3);
            if three {
                pose["position"]["z"] = json!(-0.3);
                pose["rotation"] = json!({"x":angles[0],"y":angles[1],"z":angles[2]});
            } else {
                pose["rotation"] = json!(angles[2]);
            }
            let original = pose.clone();
            let untouched = value.clone();
            let mut reversed = value.clone();
            reversed["physics"]["world"]["bodies"]
                .as_array_mut()
                .unwrap()
                .reverse();
            let mut a = open(value.clone()).unwrap();
            let mut b = open(reversed).unwrap();
            assert_eq!(value, untouched);
            assert_eq!(a.revision(), b.revision());
            assert_eq!(a.tick(), 0);
            let snapshot = a.checkpoint();
            assert_eq!(snapshot.tick, 0);
            let normalized = &snapshot
                .components
                .iter()
                .find(|(key, _)| key.object == "fixture:body")
                .unwrap()
                .1
                .value;
            for axis in ["x", "y", "z"].into_iter().take(if three { 3 } else { 2 }) {
                assert_eq!(
                    normalized["position"][axis].as_f64().unwrap(),
                    f64::from(original["position"][axis].as_f64().unwrap() as f32)
                );
            }
            assert_eq!(normalized["scale"], original["scale"]);
            for (a, b) in matrix(&normalized["rotation"])
                .into_iter()
                .zip(matrix(&original["rotation"]))
            {
                assert!((a - b).abs() <= 0.000002, "{three} {angles:?}: {a} != {b}");
            }
            assert_eq!(a.physics_work().unwrap().steps, 0);
            assert_eq!(a.physics_work().unwrap().cold_checkpoint_captures, 1);
            assert_eq!(a.physics_work().unwrap().insertions, 2);
            assert_eq!(a.work().module_compilations, 1);
            let mut changed = value.clone();
            changed["components"][0][1]["value"]["position"]["x"] = json!(0.2);
            assert_ne!(open(changed).unwrap().revision(), a.revision());
            for tick in 0..120 {
                assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
            }
            assert_eq!(a.physics_work().unwrap().cold_checkpoint_captures, 1);
            assert_eq!(a.work().module_compilations, 1);
            assert_eq!(
                a.try_checkpoint().unwrap_err().code,
                "SDK_PHYSICS_SAVE_UNAVAILABLE"
            );
            assert_eq!(
                program(value)
                    .restore(snapshot, Duration::from_secs(1))
                    .unwrap_err()
                    .code,
                "SDK_PHYSICS_SAVE_UNAVAILABLE"
            );
        }
    }
}

#[test]
fn physics_source_component_pose_rejects_ambiguous_or_unauthorized_sources() {
    let selected = selected(false);
    for field in ["position", "orientation", "unknown"] {
        let mut bad = selected.clone();
        bad["physics"]["world"]["bodies"][0][field] = json!(0);
        assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
    }
    for (path, value, code) in [
        (
            "/components/0/1/value/position/x",
            json!(10000.0000001),
            "SDK_PHYSICS_COMPONENT_POSE_INVALID",
        ),
        (
            "/components/0/1/value/rotation",
            json!(1_000_001),
            "SDK_PHYSICS_COMPONENT_POSE_INVALID",
        ),
        (
            "/components/0/1/value/rotation",
            json!("bad"),
            "SDK_SCHEMA_INVALID",
        ),
        (
            "/engine_write_policy/components",
            json!([]),
            "SDK_ENGINE_WRITE_DENIED",
        ),
        (
            "/physics/world/bodies/0/transform/component",
            json!("fixture:missing"),
            "SDK_COMPONENT_MISSING",
        ),
        (
            "/object_states/fixture:body/parent",
            json!("fixture:floor"),
            "SDK_PHYSICS_TARGET_UNSUPPORTED",
        ),
        (
            "/object_states/fixture:body/enabled",
            json!(false),
            "SDK_PHYSICS_TARGET_UNSUPPORTED",
        ),
        (
            "/physics/world/bodies/0/density",
            json!(-1),
            "PHYSICS_BODY_INVALID",
        ),
    ] {
        let mut bad = selected.clone();
        *bad.pointer_mut(path).unwrap() = value;
        assert_eq!(open(bad).unwrap_err().code, code, "{path}");
    }
    let mut bad = selected.clone();
    bad["components"][0][1]["enabled"] = json!(false);
    assert_eq!(
        open(bad).unwrap_err().code,
        "SDK_PHYSICS_TARGET_UNSUPPORTED"
    );
    let mut bad = selected.clone();
    bad["physics"]["world"]["bodies"][1]["transform"] =
        bad["physics"]["world"]["bodies"][0]["transform"].clone();
    assert_eq!(open(bad).unwrap_err().code, "SDK_PHYSICS_DUPLICATE");
    let mut bad = selected.clone();
    bad["registry"]["components"][0]["type"] = json!("fixture:custom");
    for row in bad["components"].as_array_mut().unwrap() {
        row[1]["component_type"] = json!("fixture:custom");
    }
    assert_eq!(
        open(bad).unwrap_err().code,
        "SDK_PHYSICS_TARGET_UNSUPPORTED"
    );
    // Old wire contracts retain exact-pose admission even for ordinary decimals.
    for version in ["native-physics/1", "native-physics/2"] {
        let mut old = source(false);
        old["physics"]["version"] = json!(version);
        if version.ends_with("/2") {
            old["physics"]["world"]["bodies"][0]["dynamics"] =
                json!({"gravity_scale":1,"linear_damping":0});
        }
        old["components"][0][1]["value"]["position"]["x"] = json!(0.1);
        old["physics"]["world"]["bodies"][0]["position"][0] = json!(0.1);
        assert_eq!(open(old).unwrap_err().code, "SDK_PHYSICS_SOURCE_CONFLICT");
    }
}
