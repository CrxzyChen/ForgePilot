use crate::tests::body;
use crate::*;
fn frame(n: usize, position: Vec<f32>) -> JointFrame {
    JointFrame {
        position,
        rotation: if n == 2 {
            vec![0.]
        } else {
            vec![0., 0., 0., 1.]
        },
    }
}
fn definition(n: usize, kind: JointKind) -> Joint {
    Joint {
        id: "joint:test".into(),
        body1: "body:a".into(),
        body2: "body:b".into(),
        frame1: frame(n, vec![0.; n]),
        frame2: frame(n, vec![0.; n]),
        kind,
        contacts_enabled: false,
    }
}
#[test]
fn compound_geometry_queries_bounds_and_invalid_parts_preserve_body_admission() {
    let mut w = three::World::new([0.; 3], 4).unwrap();
    let mut b = body("body:compound", Motion::Dynamic, [0.; 3]);
    let part = |id: &str, x| ShapePart {
        id: id.into(),
        position: [x, 0., 0.],
        orientation: Orientation::Quaternion([0., 0., 0., 1.]),
        shape: Shape::Ball { radius: 0.5 },
    };
    b.shape = Shape::Compound {
        parts: vec![part("shape:left", -1.), part("shape:right", 1.)],
    };
    w.apply(&[Command::Insert(b.clone())]).unwrap();
    assert_eq!(
        w.body_bounds(&b.id).unwrap(),
        ([-1.5, -0.5, -0.5], [1.5, 0.5, 0.5])
    );
    assert_eq!(
        w.ray_cast([-3., 0., 0.], [1., 0., 0.], 6., &QueryFilter::default())
            .unwrap()[0]
            .id,
        b.id
    );
    assert!(
        w.ray_cast([0., -2., 0.], [0., 1., 0.], 4., &QueryFilter::default())
            .unwrap()
            .is_empty()
    );
    for parts in [
        vec![],
        vec![part("shape:same", 0.), part("shape:same", 1.)],
        vec![part("shape:too-many", 0.); 17],
    ] {
        let mut invalid = b.clone();
        invalid.id = "body:invalid".into();
        invalid.shape = Shape::Compound { parts };
        assert_eq!(
            w.apply(&[Command::Insert(invalid)]).unwrap_err().code,
            "PHYSICS_BODY_INVALID"
        );
        assert_eq!(w.len(), 1);
    }
}
#[test]
fn common_joints_constrain_disconnect_reconnect_and_retire_in_both_dimensions() {
    macro_rules! check {
        ($module:ident,$n:literal) => {{
            for kind in [
                JointKind::Fixed,
                JointKind::Hinge {
                    limits: Some([-0.25, 0.25]),
                },
                JointKind::Distance { length: 1. },
            ] {
                let mut w = $module::World::new([0.; $n], 8).unwrap();
                let position = if matches!(kind, JointKind::Distance { .. }) {
                    std::array::from_fn(|i| if i == 0 { 1. } else { 0. })
                } else {
                    [0.; $n]
                };
                w.apply(&[
                    Command::Insert(body("body:a", Motion::Fixed, [0.; $n])),
                    Command::Insert(body("body:b", Motion::Dynamic, position)),
                ])
                .unwrap();
                let d = definition($n, kind);
                w.define_joints(&[d.clone()]).unwrap();
                w.apply(&[Command::Impulse {
                    id: "body:b".into(),
                    value: std::array::from_fn(|i| if i == 0 { 1. } else { 0. }),
                }])
                .unwrap();
                for t in 0..60 {
                    w.step(t).unwrap();
                }
                assert_eq!(w.define_joints(&[d.clone()]).unwrap_err().code, "PHYSICS_SOURCE_NOT_COLD");
                let p = w.read("body:b").unwrap().position;
                let length = p.iter().map(|x| x * x).sum::<f32>().sqrt();
                assert!(
                    (length
                        - if matches!(d.kind, JointKind::Distance { .. }) {
                            1.
                        } else {
                            0.
                        })
                    .abs()
                        < 0.03
                );
                w.apply(&[Command::JointConnected {
                    id: d.id.clone(),
                    connected: false,
                }])
                .unwrap();
                assert!(!w.joint(&d.id).unwrap().1);
                w.apply(&[Command::JointConnected {
                    id: d.id.clone(),
                    connected: true,
                }])
                .unwrap();
                assert!(w.joint(&d.id).unwrap().1);
                if std::env::var_os("AIGAME_PHYSICS_SCHEMA_DUMP").is_some()
                    && matches!(d.kind, JointKind::Fixed)
                {
                    w.step(60).unwrap();
                    let value = ciborium::Value::serialized(&w.backend).unwrap();
                    for key in ["impulse_joints", "islands"] {
                        println!(
                            "JOINT_SCHEMA_{}_{}={:?}",
                            $n,
                            key,
                            crate::checkpoint_storage::field(&value, key).unwrap()
                        );
                    }
                }
                w.apply(&[Command::Remove {
                    id: "body:b".into(),
                }])
                .unwrap();
                assert_eq!(w.joint_count(), 0);
                assert!(w.backend.impulse_joints.is_empty());
            }
        }};
    }
    check!(two, 2);
    check!(three, 3);
}
#[test]
fn joint_admission_is_atomic_and_rejects_foreign_endpoints_and_invalid_parameters() {
    let mut w = two::World::new([0.; 2], 4).unwrap();
    w.apply(&[
        Command::Insert(body("body:a", Motion::Fixed, [0.; 2])),
        Command::Insert(body("body:b", Motion::Dynamic, [0.; 2])),
    ])
    .unwrap();
    let d = definition(2, JointKind::Fixed);
    let mut bad = d.clone();
    bad.id = "joint:bad".into();
    bad.body2 = "other-world:body".into();
    assert_eq!(
        w.define_joints(&[d.clone(), bad]).unwrap_err().code,
        "PHYSICS_BODY_UNKNOWN"
    );
    assert_eq!(w.joint_count(), 0);
    let mut bad = d.clone();
    bad.kind = JointKind::Distance { length: f32::NAN };
    assert_eq!(
        w.define_joints(&[bad]).unwrap_err().code,
        "PHYSICS_JOINT_INVALID"
    );
    w.define_joints(&[d.clone()]).unwrap();
    assert_eq!(
        w.apply(&[
            Command::Remove {
                id: "body:b".into()
            },
            Command::JointConnected {
                id: d.id.clone(),
                connected: true
            }
        ])
        .unwrap_err()
        .code,
        "PHYSICS_JOINT_ENDPOINT_REMOVED"
    );
    assert_eq!(w.len(), 2);
    assert!(w.joint(&d.id).unwrap().1);
}
#[test]
fn compound_joint_checkpoint_restores_exact_continuation_and_separates_old_wire_policy() {
    macro_rules! check {
        ($module:ident,$n:literal,$orientation:expr) => {{
            for kind in [
                JointKind::Fixed,
                JointKind::Hinge {
                    limits: Some([-0.5, 0.5]),
                },
                JointKind::Distance { length: 1. },
            ] {
                let mut w =
                    $module::World::new(std::array::from_fn(|i| if i == 1 { -3. } else { 0. }), 8)
                        .unwrap();
                let mut b = body(
                    "body:b",
                    Motion::Dynamic,
                    std::array::from_fn(|i| if i == 0 { 1. } else { 0. }),
                );
                b.shape = Shape::Compound {
                    parts: vec![
                        ShapePart {
                            id: "shape:left".into(),
                            position: std::array::from_fn(|i| if i == 0 { -0.25 } else { 0. }),
                            orientation: $orientation,
                            shape: Shape::Ball { radius: 0.3 },
                        },
                        ShapePart {
                            id: "shape:right".into(),
                            position: std::array::from_fn(|i| if i == 0 { 0.25 } else { 0. }),
                            orientation: $orientation,
                            shape: Shape::Box {
                                half_extents: [0.3; $n],
                            },
                        },
                    ],
                };
                w.apply(&[
                    Command::Insert(body("body:a", Motion::Fixed, [0.; $n])),
                    Command::Insert(b),
                    Command::Insert(body(
                        "body:floor",
                        Motion::Fixed,
                        std::array::from_fn(|i| if i == 1 { -1. } else { 1. }),
                    )),
                ])
                .unwrap();
                let d = definition($n, kind);
                w.define_joints(&[d.clone()]).unwrap();
                assert_eq!(
                    w.checkpoint().unwrap_err().code,
                    "PHYSICS_CHECKPOINT_PENDING_JOINTS"
                );
                for t in 0..20 {
                    w.step(t).unwrap();
                }
                let saved = w.checkpoint().unwrap();
                let wire = saved.encode_untrusted().unwrap();
                assert_eq!(&wire[..8], b"AIGPHYS3");
                let external = UntrustedCheckpoint::read(wire.as_slice()).unwrap();
                external.validate_physical_state().unwrap();
                let mut a = $module::World::restore(&saved).unwrap();
                let mut b = $module::World::restore_untrusted(&external).unwrap();
                assert_eq!(a.checkpoint().unwrap().fingerprint(), saved.fingerprint());
                assert_eq!(b.checkpoint().unwrap().fingerprint(), saved.fingerprint());
                for t in 20..50 {
                    assert_eq!(w.step(t).unwrap(), a.step(t).unwrap());
                    b.step(t).unwrap();
                    assert_eq!(w.read("body:b").unwrap(), a.read("body:b").unwrap());
                    assert_eq!(w.read("body:b").unwrap(), b.read("body:b").unwrap());
                }
                w.apply(&[Command::JointConnected {
                    id: d.id.clone(),
                    connected: false,
                }])
                .unwrap();
                w.step(50).unwrap();
                let saved = w.checkpoint().unwrap();
                let r = $module::World::restore_untrusted(
                    &UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
                        .unwrap(),
                )
                .unwrap();
                assert!(!r.joint(&d.id).unwrap().1);
                let old = crate::checkpoint_wire::encode($n, saved.payload()).unwrap();
                assert!(
                    UntrustedCheckpoint::read(old.as_slice())
                        .unwrap()
                        .validate_physical_state()
                        .is_err()
                );
            }
        }};
    }
    check!(two, 2, Orientation::Angle(0.));
    check!(three, 3, Orientation::Quaternion([0., 0., 0., 1.]));
}

#[test]
fn hinge_limits_and_fixed_orientation_constrain_the_selected_axis() {
    macro_rules! check {
        ($m:ident,$n:literal,$orientation:expr) => {{
            for kind in [
                JointKind::Fixed,
                JointKind::Hinge {
                    limits: Some([-0.2, 0.2]),
                },
            ] {
                let mut w = $m::World::new([0.; $n], 4).unwrap();
                w.apply(&[
                    Command::Insert(body("body:a", Motion::Fixed, [0.; $n])),
                    Command::Insert(body("body:b", Motion::Dynamic, [0.; $n])),
                    Command::Pose {
                        id: "body:b".into(),
                        position: [0.; $n],
                        orientation: $orientation,
                    },
                ])
                .unwrap();
                w.define_joints(&[definition($n, kind.clone())]).unwrap();
                for t in 0..120 {
                    w.step(t).unwrap();
                }
                let angle = match w.read("body:b").unwrap().orientation {
                    Orientation::Angle(a) => a,
                    Orientation::Quaternion([x, _, _, w]) => 2. * x.atan2(w),
                };
                assert!(
                    angle.abs()
                        <= if matches!(kind, JointKind::Fixed) {
                            0.03
                        } else {
                            0.23
                        },
                    "{kind:?}: {angle}"
                );
            }
        }};
    }
    check!(two, 2, Orientation::Angle(0.8));
    check!(
        three,
        3,
        Orientation::Quaternion([0.4f32.sin(), 0., 0., 0.4f32.cos()])
    );
}
