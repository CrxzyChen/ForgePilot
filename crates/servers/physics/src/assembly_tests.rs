use crate::*;
use std::collections::BTreeMap;

fn body(id: &str, motion: Motion, position: [f32; 3]) -> Body<3> {
    Body {
        id: id.into(),
        motion,
        position,
        shape: Shape::Ball { radius: 0.18 },
        density: 1.,
        restitution: 0.,
        friction: 0.5,
        sensor: false,
        memberships: 1,
        filter: 1,
    }
}
fn frame(y: f32) -> JointFrame {
    JointFrame {
        position: vec![0., y, 0.],
        rotation: vec![0., 0., 0., 1.],
    }
}
fn ragdoll(mode: AssemblyMode) -> three::World {
    let mut w = three::World::new([0., -9.81, 0.], 16).unwrap();
    w.select_advanced_physics().unwrap();
    let mut floor = body("body:floor", Motion::Fixed, [0., -0.5, 0.]);
    floor.shape = Shape::Box {
        half_extents: [8., 0.5, 8.],
    };
    w.apply(&[
        Command::Insert(floor),
        Command::Insert(body("bone:a", Motion::Dynamic, [0., 3., 0.])),
        Command::Insert(body("bone:b", Motion::Dynamic, [0., 2., 0.])),
    ])
    .unwrap();
    w.define_joints(&[Joint {
        id: "joint:neck".into(),
        body1: "bone:a".into(),
        body2: "bone:b".into(),
        frame1: frame(-0.5),
        frame2: frame(0.5),
        kind: JointKind::Spherical,
        contacts_enabled: false,
    }])
    .unwrap();
    w.define_assemblies(&[Assembly {
        id: "assembly:doll".into(),
        kind: AssemblyKind::Ragdoll,
        bodies: vec!["bone:a".into(), "bone:b".into()],
        joints: vec!["joint:neck".into()],
        initial_mode: mode,
    }])
    .unwrap();
    w
}
fn soft(pinned: bool) -> three::World {
    let points = [[0., 2., 0.], [1., 2., 0.], [0., 3., 0.], [0., 2., 1.]];
    let mut w = three::World::new(if pinned { [0.; 3] } else { [0., -9.81, 0.] }, 16).unwrap();
    w.select_advanced_physics().unwrap();
    let mut floor = body("body:floor", Motion::Fixed, [0., -0.5, 0.]);
    floor.shape = Shape::Box {
        half_extents: [8., 0.5, 8.],
    };
    w.apply(&[Command::Insert(floor)]).unwrap();
    for (i, p) in points.into_iter().enumerate() {
        w.apply(&[Command::Insert(body(
            &format!("node:{i}"),
            if i == 0 && pinned {
                Motion::Fixed
            } else {
                Motion::Dynamic
            },
            p,
        ))])
        .unwrap();
    }
    let mut joints = Vec::new();
    for a in 0..4 {
        for b in a + 1..4 {
            joints.push(Joint {
                id: format!("edge:{a}-{b}"),
                body1: format!("node:{a}"),
                body2: format!("node:{b}"),
                frame1: frame(0.),
                frame2: frame(0.),
                kind: JointKind::Spring {
                    length: points[a]
                        .iter()
                        .zip(points[b])
                        .map(|(a, b)| (a - b).powi(2))
                        .sum::<f32>()
                        .sqrt(),
                    stiffness: 30.,
                    damping: 2.,
                },
                contacts_enabled: false,
            });
        }
    }
    w.define_joints(&joints).unwrap();
    w.define_assemblies(&[Assembly {
        id: "assembly:soft".into(),
        kind: AssemblyKind::SoftLattice,
        bodies: (0..4).map(|i| format!("node:{i}")).collect(),
        joints: joints.iter().map(|j| j.id.clone()).collect(),
        initial_mode: AssemblyMode::Simulated,
    }])
    .unwrap();
    w
}
fn restored(w: &three::World) -> three::World {
    let bytes = w.checkpoint().unwrap().encode_untrusted().unwrap();
    assert_eq!(&bytes[..8], b"AIGPHYS4");
    let external = UntrustedCheckpoint::read(bytes.as_slice()).unwrap();
    external.validate_body_storage().unwrap();
    external.validate_physical_state().unwrap();
    three::World::restore_untrusted(&external).unwrap()
}

#[test]
fn assembly_drive_release_contact_reacquire_and_complete_solver_continuation() {
    let mut a = ragdoll(AssemblyMode::Driven);
    assert_eq!(
        a.checkpoint().unwrap_err().code,
        "PHYSICS_CHECKPOINT_PENDING_JOINTS"
    );
    a.step(0).unwrap();
    let definition = a.body_definition_fingerprint("bone:a").unwrap();
    let held = a.read("bone:a").unwrap();
    for t in 1..8 {
        a.step(t).unwrap();
        assert_eq!(a.read("bone:a").unwrap(), held);
    }
    let poses = vec![
        AssemblyPose {
            body: "bone:a".into(),
            position: [1., 3., 0.],
            rotation: [0., 0., 0., 1.],
        },
        AssemblyPose {
            body: "bone:b".into(),
            position: [1., 2., 0.],
            rotation: [0., 0., 0., 1.],
        },
    ];
    a.apply(&[Command::AssemblyDrive {
        id: "assembly:doll".into(),
        poses,
    }])
    .unwrap();
    a.step(8).unwrap();
    assert_eq!(a.read("bone:a").unwrap().position, [1., 3., 0.]);
    let mut b = restored(&a);
    assert_eq!(a.checkpoint().unwrap(), b.checkpoint().unwrap());
    let release = Command::AssemblyMode {
        id: "assembly:doll".into(),
        mode: AssemblyMode::Simulated,
    };
    a.apply(&[release.clone()]).unwrap();
    b.apply(&[release]).unwrap();
    assert_eq!(a.body_definition_fingerprint("bone:a").unwrap(), definition);
    assert_eq!(a.read("bone:a").unwrap().velocity, [0.; 3]);
    assert!(a.joint("joint:neck").unwrap().1);
    let mut contact = false;
    for t in 9..150 {
        let events = a.step(t).unwrap();
        assert_eq!(events, b.step(t).unwrap());
        contact |= events
            .iter()
            .any(|e| e.a == "body:floor" || e.b == "body:floor");
        assert_eq!(a.checkpoint().unwrap(), b.checkpoint().unwrap());
    }
    assert!(contact);
    assert!(a.read("bone:b").unwrap().position[1] < 1.);
    a.apply(&[Command::AssemblyMode {
        id: "assembly:doll".into(),
        mode: AssemblyMode::Driven,
    }])
    .unwrap();
    a.step(150).unwrap();
    let held = a.read("bone:a").unwrap();
    let mut b = restored(&a);
    for t in 151..160 {
        assert_eq!(a.step(t).unwrap(), b.step(t).unwrap());
        assert_eq!(a.read("bone:a").unwrap(), held);
        assert_eq!(a.checkpoint().unwrap(), b.checkpoint().unwrap());
    }
}

#[test]
fn soft_lattice_deforms_recovers_pin_contacts_and_roundtrips() {
    let mut a = soft(true);
    a.step(0).unwrap();
    let pinned = a.read("node:0").unwrap();
    a.apply(&[Command::Impulse {
        id: "node:1".into(),
        value: [0.05, 0., 0.],
    }])
    .unwrap();
    let mut maximum = 0f32;
    for t in 1..12 {
        a.step(t).unwrap();
        maximum = maximum.max((a.read("node:1").unwrap().position[0] - 1.).abs());
        assert_eq!(a.read("node:0").unwrap(), pinned);
    }
    assert!(maximum > 0.001);
    let mut b = restored(&a);
    for t in 12..100 {
        assert_eq!(a.step(t).unwrap(), b.step(t).unwrap());
        assert_eq!(a.checkpoint().unwrap(), b.checkpoint().unwrap());
    }
    assert!((a.read("node:1").unwrap().position[0] - 1.).abs() < maximum);
    let mut falling = soft(false);
    let mut contact = false;
    for t in 0..140 {
        contact |= falling
            .step(t)
            .unwrap()
            .iter()
            .any(|e| e.a == "body:floor" || e.b == "body:floor");
    }
    assert!(contact);
    assert!(falling.read("node:0").unwrap().position[1] > 0.);
    let restored = restored(&falling);
    assert_eq!(
        falling.checkpoint().unwrap(),
        restored.checkpoint().unwrap()
    );
}

#[test]
fn assembly_batches_reject_partial_authority_topology_and_retire_all_members() {
    let mut w = ragdoll(AssemblyMode::Driven);
    w.step(0).unwrap();
    let before = w.checkpoint().unwrap();
    for command in [
        Command::Remove {
            id: "bone:a".into(),
        },
        Command::Velocity {
            id: "bone:a".into(),
            value: [1., 0., 0.],
        },
        Command::JointConnected {
            id: "joint:neck".into(),
            connected: true,
        },
        Command::AssemblyDrive {
            id: "assembly:doll".into(),
            poses: vec![],
        },
    ] {
        assert!(w.apply(&[command]).is_err());
        assert_eq!(w.checkpoint().unwrap(), before);
    }
    assert!(
        w.apply(&[
            Command::AssemblyMode {
                id: "assembly:doll".into(),
                mode: AssemblyMode::Simulated
            },
            Command::Impulse {
                id: "bone:a".into(),
                value: [1., 0., 0.]
            }
        ])
        .is_err()
    );
    assert_eq!(w.checkpoint().unwrap(), before);
    assert!(
        w.move_character_body("bone:a", [0.; 3], CharacterSettings::default())
            .is_err()
    );
    w.apply(&[
        Command::Remove {
            id: "bone:a".into(),
        },
        Command::Remove {
            id: "bone:b".into(),
        },
    ])
    .unwrap();
    w.step(1).unwrap();
    assert_eq!(w.len(), 1);
    assert_eq!(w.joint_count(), 0);
    assert!(w.assembly_definitions().is_empty());
    assert_eq!(w.assembly_for_body("bone:a"), None);
    assert_eq!(w.checkpoint().unwrap(), restored(&w).checkpoint().unwrap());
    let mut two = two::World::new([0.; 2], 4).unwrap();
    assert!(two.select_advanced_physics().is_err());
    let mut old = three::World::new([0.; 3], 4).unwrap();
    old.select_compound_joints().unwrap();
    old.apply(&[
        Command::Insert(body("bone:a", Motion::Dynamic, [0.; 3])),
        Command::Insert(body("bone:b", Motion::Dynamic, [1., 0., 0.])),
    ])
    .unwrap();
    let mut d = ragdoll(AssemblyMode::Simulated)
        .joint_definitions()
        .remove("joint:neck")
        .unwrap();
    assert_eq!(
        old.define_joints(&[d.clone()]).unwrap_err().code,
        "PHYSICS_ADVANCED_SELECTION"
    );
    d.kind = JointKind::Spring {
        length: 1.,
        stiffness: f32::NAN,
        damping: 0.,
    };
    assert!(d.validate(3).is_err());
    let mut definitions = soft(true)
        .assembly_definitions()
        .into_values()
        .collect::<Vec<_>>();
    definitions[0].bodies.push("node:0".into());
    assert!(crate::assemblies::validate(&definitions, &BTreeMap::new(), &BTreeMap::new()).is_err());
}

#[test]
fn advanced_external_policy_rejects_forged_mode_spring_and_legacy_version() {
    let mut w = ragdoll(AssemblyMode::Driven);
    w.step(0).unwrap();
    let saved = w.checkpoint().unwrap();
    let mut value: ciborium::Value = ciborium::from_reader(saved.payload()).unwrap();
    let records = &mut value.as_array_mut().unwrap()[3];
    let record = &mut records.as_map_mut().unwrap()[0].1;
    record
        .as_map_mut()
        .unwrap()
        .iter_mut()
        .find(|(k, _)| k.as_text() == Some("mode"))
        .unwrap()
        .1 = ciborium::Value::Text("simulated".into());
    let forged = crate::checkpoint::capture_advanced(3, &value)
        .unwrap()
        .encode_untrusted()
        .unwrap();
    assert!(
        three::World::restore_untrusted(&UntrustedCheckpoint::read(forged.as_slice()).unwrap())
            .is_err()
    );
    let mut soft = soft(true);
    soft.step(0).unwrap();
    let saved = soft.checkpoint().unwrap();
    let value: ciborium::Value = ciborium::from_reader(saved.payload()).unwrap();
    let old = crate::checkpoint::capture_extended(3, &&value.as_array().unwrap()[..3])
        .unwrap()
        .encode_untrusted()
        .unwrap();
    assert!(
        three::World::restore_untrusted(&UntrustedCheckpoint::read(old.as_slice()).unwrap())
            .is_err()
    );
    let mut value = value;
    let joints = &mut value.as_array_mut().unwrap()[1];
    let joint = &mut joints.as_map_mut().unwrap()[0].1;
    let definition = &mut joint
        .as_map_mut()
        .unwrap()
        .iter_mut()
        .find(|(k, _)| k.as_text() == Some("definition"))
        .unwrap()
        .1;
    let kind = &mut definition
        .as_map_mut()
        .unwrap()
        .iter_mut()
        .find(|(k, _)| k.as_text() == Some("kind"))
        .unwrap()
        .1;
    kind.as_map_mut()
        .unwrap()
        .iter_mut()
        .find(|(k, _)| k.as_text() == Some("stiffness"))
        .unwrap()
        .1 = ciborium::Value::Float(31.);
    let forged = crate::checkpoint::capture_advanced(3, &value)
        .unwrap()
        .encode_untrusted()
        .unwrap();
    assert!(
        three::World::restore_untrusted(&UntrustedCheckpoint::read(forged.as_slice()).unwrap())
            .is_err()
    );
}
