use super::*;
use ai_game_physics::{Body, Command, Motion, Orientation, Shape};
use serde_json::json;
mod component_pose;
mod activity;
mod persistent_actors;
mod residency;
mod partitions;
mod terrain;
mod navigation_save;
mod navigation_selected;
mod navigation_regions;
mod navigation_sdk;
mod navigation_sdk_obstacles;
mod physics_mailbox;
mod physics_sdk_character;
mod physics_sdk_lifecycle;
mod physics_sdk_motion;
mod physics_sdk_prefab;
mod physics_sdk_query;
mod detached_restore;
mod game_pause;

fn source(three: bool) -> Value {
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
        let schema = &mut value["registry"]["components"][0];
        schema["type"] = json!("core:transform3d");
        schema["fields"] = json!([
            {"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}
        ]);
        for row in value["components"].as_array_mut().unwrap() {
            row[1]["component_type"] = json!("core:transform3d");
            row[1]["value"]["position"]["z"] = json!(0);
            row[1]["value"]["rotation"] = json!({"x":0,"y":0,"z":0});
            row[1]["value"]["scale"]["z"] = json!(1);
        }
    }
    value
}
fn program(value: Value) -> NativeProgram {
    serde_json::from_value(value).unwrap()
}

#[test]
fn physics_source_v2_collider_admission_revision_and_continuation() {
    for three in [false, true] {
        let mut selected = source(three);
        let offset = if three {
            json!([0.3, 0, 0])
        } else {
            json!([0.3, 0])
        };
        selected["physics"]["version"] = json!("native-physics/2");
        selected["physics"]["world"]["bodies"][0]["dynamics"] =
            json!({"gravity_scale":1,"linear_damping":0});
        selected["physics"]["world"]["bodies"][0]["collider"] = json!({"offset":offset,"mass":2});
        let mut reversed = selected.clone();
        reversed["physics"]["world"]["bodies"]
            .as_array_mut()
            .unwrap()
            .reverse();
        let mut a = open(selected.clone()).unwrap();
        let mut b = open(reversed).unwrap();
        assert_eq!(a.revision(), b.revision());
        for tick in 0..120 {
            assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
        }
        // Source settings are installed before insertion, not reconfigured afterward.
        assert_eq!(a.physics_work().unwrap().collider_updates, 0);
        assert_eq!(a.physics_work().unwrap().mass_recomputations, 0);
        assert_eq!(a.physics_work().unwrap().configured_insertions, 2);
        assert_eq!(a.physics_work().unwrap().insertions, 2);
        assert_eq!(a.physics_work().unwrap().cold_checkpoint_captures, 1);
        for (pointer, value) in [
            ("/physics/world/bodies/0/collider/mass", json!(4)),
            ("/physics/world/bodies/0/collider/offset/0", json!(0.6)),
        ] {
            let mut changed = selected.clone();
            *changed.pointer_mut(pointer).unwrap() = value;
            assert_ne!(open(changed).unwrap().revision(), a.revision());
        }
        let mut plain = selected.clone();
        plain["physics"]["world"]["bodies"][0]
            .as_object_mut()
            .unwrap()
            .remove("collider");
        let mut absent = plain.clone();
        absent["physics"]["world"]["bodies"][0]["collider"] = Value::Null;
        assert_eq!(
            open(plain).unwrap().revision(),
            open(absent).unwrap().revision()
        );
        for (pointer, value, code) in [
            (
                "/physics/world/bodies/0/collider/mass",
                json!(0),
                "PHYSICS_COLLIDER_CONFIG_INVALID",
            ),
            (
                "/physics/world/bodies/0/collider/mass",
                json!(1001),
                "PHYSICS_COLLIDER_CONFIG_INVALID",
            ),
            (
                "/physics/world/bodies/0/collider/offset/0",
                json!(1001),
                "PHYSICS_COLLIDER_CONFIG_INVALID",
            ),
        ] {
            let mut bad = selected.clone();
            *bad.pointer_mut(pointer).unwrap() = value;
            assert_eq!(open(bad).unwrap_err().code, code);
        }
        let mut bad = selected.clone();
        bad["physics"]["world"]["bodies"][1]["collider"] = json!({"offset":offset,"mass":1});
        assert_eq!(open(bad).unwrap_err().code, "PHYSICS_MOTION_INVALID");
        let mut bad = selected.clone();
        bad["physics"]["version"] = json!("native-physics/1");
        bad["physics"]["world"]["bodies"][0]
            .as_object_mut()
            .unwrap()
            .remove("dynamics");
        assert_eq!(
            open(bad).unwrap_err().code,
            "SDK_PHYSICS_COLLIDER_SELECTION"
        );
        for malformed in [
            json!({"offset":[0]}),
            json!({"offset":offset,"unexpected":true}),
            json!({"mass":1}),
        ] {
            let mut bad = selected.clone();
            bad["physics"]["world"]["bodies"][0]["collider"] = malformed;
            assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
        }
    }
}

#[test]
fn physics_source_v2_dynamics_selection_and_trajectory() {
    for three in [false, true] {
        let mut selected = source(three);
        selected["physics"]["version"] = json!("native-physics/2");
        selected["physics"]["world"]["bodies"][0]["dynamics"] =
            json!({"gravity_scale":0,"linear_damping":2});
        selected["physics"]["world"]["bodies"][0]["velocity"][0] = json!(4);
        let mut reversed = selected.clone();
        reversed["physics"]["world"]["bodies"]
            .as_array_mut()
            .unwrap()
            .reverse();
        let mut a = open(selected.clone()).unwrap();
        let mut b = open(reversed).unwrap();
        assert_eq!(a.revision(), b.revision());
        for tick in 0..60 {
            assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
        }
        let snapshot = a.checkpoint();
        let position = &snapshot
            .components
            .iter()
            .find(|(key, _)| key.object == "fixture:body")
            .unwrap()
            .1
            .value["position"];
        assert_eq!(position["y"].as_f64().unwrap(), 2.);
        assert!(position["x"].as_f64().unwrap() > 0.);
        assert!(position["x"].as_f64().unwrap() < 2.);
        assert_eq!(a.physics_work().unwrap().dynamics_updates, 0);
        assert_eq!(a.physics_work().unwrap().insertions, 2);
        assert_eq!(a.physics_work().unwrap().cold_checkpoint_captures, 1);
        assert_eq!(
            a.try_checkpoint().unwrap_err().code,
            "SDK_PHYSICS_SAVE_UNAVAILABLE"
        );
        let mut changed = selected.clone();
        changed["physics"]["world"]["bodies"][0]["dynamics"]["gravity_scale"] = json!(2);
        assert_ne!(open(changed).unwrap().revision(), a.revision());
        let mut changed = selected.clone();
        changed["physics"]["world"]["bodies"][0]["dynamics"]["linear_damping"] = json!(1);
        assert_ne!(open(changed).unwrap().revision(), a.revision());
        for (pointer, value) in [
            ("/physics/version", json!("native-physics/1")),
            ("/physics/world/bodies/0/dynamics", Value::Null),
            (
                "/physics/world/bodies/1/dynamics",
                json!({"gravity_scale":1,"linear_damping":0}),
            ),
        ] {
            let mut bad = selected.clone();
            if pointer.ends_with("/1/dynamics") {
                bad["physics"]["world"]["bodies"][1]["dynamics"] = value;
            } else {
                *bad.pointer_mut(pointer).unwrap() = value;
            }
            assert_eq!(
                open(bad).unwrap_err().code,
                "SDK_PHYSICS_DYNAMICS_SELECTION"
            );
        }
        for field in ["gravity_scale", "linear_damping"] {
            let mut bad = selected.clone();
            bad["physics"]["world"]["bodies"][0]["dynamics"][field] = json!(1001);
            assert_eq!(open(bad).unwrap_err().code, "PHYSICS_DYNAMICS_INVALID");
        }
        let mut bad = selected.clone();
        bad["physics"]["world"]["bodies"][0]["dynamics"]["unknown"] = json!(1);
        assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
        let mut bad = selected;
        bad["physics"]["world"]["bodies"][0]["dynamics"]
            .as_object_mut()
            .unwrap()
            .remove("gravity_scale");
        assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
    }
}
fn open(value: Value) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
    program(value).open(Duration::from_secs(1))
}

#[test]
fn physics_source_two_and_three_match_direct_engine_and_sorted_identity() {
    macro_rules! verify {
        ($three:expr, $dimension:ident, $n:expr, $rotation:expr) => {{
            let source = source($three);
            let mut reversed = source.clone();
            reversed["physics"]["world"]["bodies"]
                .as_array_mut()
                .unwrap()
                .reverse();
            let mut a = open(source).unwrap();
            let mut b = open(reversed).unwrap();
            assert_eq!(a.revision(), b.revision());
            let mut gravity = [0.; $n];
            gravity[1] = -9.81;
            let mut reference = ai_game_physics::$dimension::World::new(gravity, 2).unwrap();
            for (id, motion, y) in [
                ("fixture:body", Motion::Dynamic, 2.),
                ("fixture:floor", Motion::Fixed, 0.),
            ] {
                let mut position = [0.; $n];
                position[1] = y;
                let mut half_extents = [5.; $n];
                half_extents[1] = 0.5;
                let body = Body {
                    id: id.into(),
                    motion,
                    position,
                    shape: if motion == Motion::Dynamic {
                        Shape::Ball { radius: 0.5 }
                    } else {
                        Shape::Box { half_extents }
                    },
                    density: 1.,
                    restitution: 0.,
                    friction: 0.5,
                    sensor: false,
                    memberships: u32::MAX,
                    filter: u32::MAX,
                };
                let mut commands = vec![
                    Command::Insert(body),
                    Command::Pose {
                        id: id.into(),
                        position,
                        orientation: $rotation,
                    },
                ];
                if motion == Motion::Dynamic {
                    commands.push(Command::Velocity {
                        id: id.into(),
                        value: [0.; $n],
                    });
                }
                reference.apply(&commands).unwrap();
            }
            for tick in 0..120 {
                reference.step(tick).unwrap();
                assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
                let snapshot = a.checkpoint();
                for id in ["fixture:body", "fixture:floor"] {
                    let value = &snapshot
                        .components
                        .iter()
                        .find(|(k, _)| k.object == id)
                        .unwrap()
                        .1
                        .value;
                    let pose = reference.read(id).unwrap();
                    for (axis, expected) in ["x", "y", "z"].iter().zip(pose.position) {
                        assert_eq!(
                            value["position"][axis].as_f64().unwrap(),
                            f64::from(expected)
                        );
                        assert_eq!(value["scale"][axis].as_f64().unwrap(), 1.);
                    }
                    // This centered vertical sphere/plane fixture has no torque.
                    assert_eq!(pose.orientation, $rotation);
                    if $three {
                        for axis in ["x", "y", "z"] {
                            assert_eq!(value["rotation"][axis].as_f64().unwrap(), 0.);
                        }
                    } else {
                        assert_eq!(value["rotation"].as_f64().unwrap(), 0.);
                    }
                }
                assert_eq!(snapshot.state.systems["fixture:run"], json!(tick + 1));
            }
            let work = a.physics_work().unwrap();
            assert_eq!(work.steps, 120);
            assert_eq!(work.insertions, 2);
            assert_eq!(work.pose_reads, 120);
            assert_eq!(work.cold_checkpoint_captures, 1);
            assert_eq!(a.work().module_compilations, 1);
        }};
    }
    verify!(false, two, 2, Orientation::Angle(0.));
    verify!(true, three, 3, Orientation::Quaternion([0., 0., 0., 1.]));
}

#[test]
fn physics_source_strict_admission_and_revision_binding() {
    let source = source(false);
    for (pointer, value) in [
        ("/physics/version", json!("native-physics/999")),
        ("/physics/world/dimension", json!("4d")),
        ("/physics/world/bodies/0/motion", json!("teleport")),
    ] {
        let mut bad = source.clone();
        *bad.pointer_mut(pointer).unwrap() = value;
        assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
    }
    for pointer in [
        "/physics",
        "/physics/world",
        "/physics/world/bodies/0",
        "/physics/world/bodies/0/shape",
        "/physics/world/bodies/0/orientation",
    ] {
        let mut bad = source.clone();
        bad.pointer_mut(pointer).unwrap()["unknown"] = json!(1);
        assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
    }
    for (pointer, value) in [
        ("/physics/world/capacity", json!(0)),
        ("/physics/world/capacity", json!(8193)),
        ("/physics/world/capacity", json!(1)),
        ("/physics/world/gravity/0", json!(1001)),
        ("/physics/world/bodies/0/shape/radius", json!(-1)),
        ("/physics/world/bodies/0/position/1", json!(3)),
        ("/physics/world/bodies/1/velocity/0", json!(1)),
        ("/physics/world/bodies/1/id", json!("fixture:body")),
        (
            "/physics/world/bodies/1/transform",
            source["physics"]["world"]["bodies"][0]["transform"].clone(),
        ),
        ("/engine_write_policy", Value::Null),
        (
            "/physics/world/bodies/0/orientation",
            json!({"kind":"quaternion","xyzw":[0,0,0,1]}),
        ),
    ] {
        let mut bad = source.clone();
        if pointer == "/persistence" {
            bad["persistence"] = value;
        } else {
            *bad.pointer_mut(pointer).unwrap() = value;
        }
        assert!(open(bad).is_err(), "{pointer}");
    }
    let expected = open(source.clone()).unwrap().revision().to_owned();
    for (pointer, value) in [
        ("/physics/world/gravity/1", json!(-5)),
        ("/physics/world/capacity", json!(3)),
        ("/physics/world/bodies/0/shape/radius", json!(0.25)),
        ("/physics/world/bodies/0/velocity/0", json!(1)),
    ] {
        let mut changed = source.clone();
        *changed.pointer_mut(pointer).unwrap() = value;
        assert_ne!(open(changed).unwrap().revision(), expected);
    }
}

#[test]
fn physics_source_preserves_plain_program_and_rejects_partial_restore() {
    let selected = source(false);
    let mut plain = selected.clone();
    plain.as_object_mut().unwrap().remove("physics");
    let plain_saved = open(plain.clone()).unwrap().try_checkpoint().unwrap();
    let mut absent = plain.clone();
    absent["physics"] = Value::Null;
    assert_eq!(open(absent.clone()).unwrap().checkpoint(), plain_saved);
    assert_eq!(
        program(absent)
            .restore(plain_saved.clone(), Duration::from_secs(1))
            .unwrap()
            .checkpoint(),
        plain_saved
    );
    let mut physical = open(selected.clone()).unwrap();
    physical.step(0).unwrap();
    assert_eq!(
        physical.try_checkpoint().unwrap_err().code,
        "SDK_PHYSICS_SAVE_UNAVAILABLE"
    );
    assert_eq!(
        program(selected.clone())
            .restore(plain_saved, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_PHYSICS_SAVE_UNAVAILABLE"
    );
    let diagnostic = physical.checkpoint();
    assert_eq!(
        program(selected)
            .restore(diagnostic.clone(), Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_PHYSICS_SAVE_UNAVAILABLE"
    );
    assert_eq!(
        program(plain)
            .restore(diagnostic, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
}

mod compound_joints;
mod assemblies;
mod navigation_graph;
