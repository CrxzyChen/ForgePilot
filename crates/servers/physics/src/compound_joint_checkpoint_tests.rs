use crate::checkpoint_solver_bucket_tests::at;
use crate::tests::body;
use crate::*;
use ciborium::Value;
fn fixture() -> three::World {
    let mut w = three::World::new([0., -9.81, 0.], 16).unwrap();
    for i in 0..5 {
        let mut b = body(
            &format!("chain:{i}"),
            if i == 0 {
                Motion::Fixed
            } else {
                Motion::Dynamic
            },
            [i as f32 * 0.7, 0., 0.],
        );
        b.shape = Shape::Compound {
            parts: vec![
                ShapePart {
                    id: "shape:left".into(),
                    position: [-0.1, 0., 0.],
                    orientation: Orientation::Quaternion([0., 0., 0., 1.]),
                    shape: Shape::Ball { radius: 0.4 },
                },
                ShapePart {
                    id: "shape:right".into(),
                    position: [0.1, 0., 0.],
                    orientation: Orientation::Quaternion([0., 0., 0., 1.]),
                    shape: Shape::Box {
                        half_extents: [0.3; 3],
                    },
                },
            ],
        };
        w.apply(&[Command::Insert(b)]).unwrap();
    }
    for i in 1..5 {
        let f = JointFrame {
            position: vec![0.; 3],
            rotation: vec![0., 0., 0., 1.],
        };
        w.define_joints(&[Joint {
            id: format!("joint:{i}"),
            body1: format!("chain:{}", i - 1),
            body2: format!("chain:{i}"),
            frame1: f.clone(),
            frame2: f,
            kind: JointKind::Distance { length: 0.7 },
            contacts_enabled: true,
        }])
        .unwrap();
    }
    w
}
#[test]
fn compound_chain_contacts_sleep_delete_and_slot_reuse_restore() {
    let mut w = fixture();
    for t in 0..240 {
        w.step(t).unwrap();
        if [0, 30, 120, 239].contains(&t) {
            let saved = w.checkpoint().unwrap();
            let mut restored = three::World::restore_untrusted(
                &UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice()).unwrap(),
            )
            .unwrap();
            let mut trusted = three::World::restore(&saved).unwrap();
            for next in t + 1..t + 10 {
                assert_eq!(restored.step(next).unwrap(), trusted.step(next).unwrap());
                assert_eq!(
                    restored.read("chain:4").unwrap(),
                    trusted.read("chain:4").unwrap()
                );
            }
        }
    }
    w.apply(&[Command::Remove {
        id: "chain:2".into(),
    }])
    .unwrap();
    w.step(240).unwrap();
    assert_eq!(w.joint_count(), 2);
    let r = three::World::restore_untrusted(
        &UntrustedCheckpoint::read(
            w.checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap()
                .as_slice(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(r.joint_count(), 2);
    w.apply(&[Command::Insert(body("chain:2", Motion::Fixed, [0., 2., 0.]))]).unwrap();
    w.step(241).unwrap();
    let reused = three::World::restore_untrusted(&UntrustedCheckpoint::read(w.checkpoint().unwrap().encode_untrusted().unwrap().as_slice()).unwrap()).unwrap();
    assert_eq!(reused.joint_count(), 2);
    assert_eq!(reused.read("chain:2").unwrap().position, [0., 2., 0.]);
}
#[test]
fn extended_save_rejects_resealed_joint_graph_compound_and_cache_corruption() {
    let mut w = fixture();
    w.step(0).unwrap();
    let saved = w.checkpoint().unwrap();
    let value: Value = ciborium::from_reader(saved.payload()).unwrap();
    let check = |value: &Value| {
        let issued = crate::checkpoint::capture_extended(3, value).unwrap();
        let wire = issued.encode_untrusted().unwrap();
        three::World::restore_untrusted(&UntrustedCheckpoint::read(wire.as_slice()).unwrap())
    };
    check(&value).unwrap();
    for (path, replacement) in [
        ("1/joint:1/handle", Value::Null),
        ("1/joint:1/definition/body2", Value::from("foreign:body")),
        ("1/joint:1/definition/contacts_enabled", Value::Bool(false)),
        (
            "0/3/impulse_joints/joint_graph/graph/edges/0/weight/solver_color",
            Value::from(129),
        ),
        (
            "0/3/impulse_joints/joint_graph/graph/edges/0/weight/data/user_data",
            Value::from(1),
        ),
        ("2/chain:0/0", Value::from("invalid-id")),
    ] {
        let mut bad = value.clone();
        *at(&mut bad, path) = replacement;
        assert!(check(&bad).is_err(), "{path}");
    }
    let mut bad = value.clone();
    at(&mut bad, "1").as_map_mut().unwrap().remove(0);
    assert!(check(&bad).is_err());
    let mut bad = value.clone();
    at(&mut bad, "2").as_map_mut().unwrap().remove(0);
    assert!(check(&bad).is_err());
    // Serialized compound acceleration data is compared with a safe rebuild.
    fn corrupt_bvh(v: &mut Value) -> bool {
        if let Value::Map(m) = v {
            for (k, v) in m.iter_mut() {
                if k.as_text() == Some("Compound") {
                    *at(v, "bvh") = Value::Null;
                    return true;
                }
                if corrupt_bvh(v) {
                    return true;
                }
            }
        } else if let Value::Array(a) = v {
            for v in a {
                if corrupt_bvh(v) {
                    return true;
                }
            }
        }
        false
    }
    let mut bad = value.clone();
    assert!(corrupt_bvh(&mut bad));
    assert!(check(&bad).is_err());
    fn corrupt_detector(v: &mut Value) -> bool {
        if let Value::Map(m) = v {
            for (k, v) in m.iter_mut() {
                if k.as_text() == Some("manifold_id") {
                    *v = Value::from(1000000);
                    return true;
                }
                if corrupt_detector(v) {
                    return true;
                }
            }
        } else if let Value::Array(a) = v {
            for v in a {
                if corrupt_detector(v) {
                    return true;
                }
            }
        }
        false
    }
    let mut bad = value.clone();
    assert!(corrupt_detector(&mut bad));
    assert!(check(&bad).is_err());
}
