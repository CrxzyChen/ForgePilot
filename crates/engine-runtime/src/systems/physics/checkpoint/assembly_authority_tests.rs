use super::*;
use ai_game_physics::{
    Assembly, AssemblyKind, AssemblyMode, Body, Command, Joint, JointFrame, JointKind, Shape,
};
fn key(id: &str) -> ComponentKey {
    ComponentKey {
        object: id.into(),
        component: "fixture:transform".into(),
    }
}
fn system(ids: &[&str]) -> NativeSystem {
    NativeSystem {
        id: "fixture:system".into(),
        module: "fixture:module".into(),
        export: "run".into(),
        writable: Rc::new(ids.iter().map(|id| key(id)).collect()),
        object_namespace: Some("body".into()),
    }
}
fn make() -> PhysicsSystem3 {
    let mut w = ai_game_physics::three::World::new([0.; 3], 4).unwrap();
    w.select_advanced_physics().unwrap();
    for id in ["body:a", "body:b"] {
        w.apply(&[Command::Insert(Body {
            id: id.into(),
            motion: Motion::Dynamic,
            position: [0.; 3],
            shape: Shape::Ball { radius: 0.5 },
            density: 1.,
            restitution: 0.,
            friction: 0.5,
            sensor: false,
            memberships: 1,
            filter: 1,
        })])
        .unwrap();
    }
    let f = JointFrame {
        position: vec![0.; 3],
        rotation: vec![0., 0., 0., 1.],
    };
    w.define_joints(&[Joint {
        id: "joint:main".into(),
        body1: "body:a".into(),
        body2: "body:b".into(),
        frame1: f.clone(),
        frame2: f,
        kind: JointKind::Spherical,
        contacts_enabled: false,
    }])
    .unwrap();
    w.define_assemblies(&[Assembly {
        id: "ragdoll:main".into(),
        kind: AssemblyKind::Ragdoll,
        bodies: vec!["body:a".into(), "body:b".into()],
        joints: vec!["joint:main".into()],
        initial_mode: AssemblyMode::Driven,
    }])
    .unwrap();
    PhysicsSystem3::new(
        w,
        vec![
            ("body:a".into(), key("body:a")),
            ("body:b".into(), key("body:b")),
        ],
    )
    .unwrap()
}
#[test]
fn assembly_restore_requires_one_system_and_immutable_topology() {
    let source = make();
    let definition = source.restore_definition().unwrap();
    let mut candidate = make();
    definition
        .validate_restore_authority(&candidate, &[])
        .unwrap();
    candidate
        .world
        .apply(&[Command::AssemblyMode {
            id: "ragdoll:main".into(),
            mode: AssemblyMode::Simulated,
        }])
        .unwrap();
    candidate.world.step(0).unwrap();
    assert!(
        definition
            .validate_restore_authority(&candidate, &[])
            .is_err()
    );
    assert!(
        definition
            .validate_restore_authority(&candidate, &[system(&["body:a"]), system(&["body:b"])])
            .is_err()
    );
    definition
        .validate_restore_authority(&candidate, &[system(&["body:a", "body:b"])])
        .unwrap();
    // A partial World binding cannot disguise full backend membership.
    candidate.bindings.remove("body:b");
    assert!(
        definition
            .validate_restore_authority(&candidate, &[system(&["body:a", "body:b"])])
            .is_err()
    );
    candidate.bindings.insert("body:b".into(), key("body:b"));
    candidate
        .world
        .apply(&[
            Command::Remove {
                id: "body:a".into(),
            },
            Command::Remove {
                id: "body:b".into(),
            },
        ])
        .unwrap();
    candidate.bindings.clear();
    assert!(
        definition
            .validate_restore_authority(&candidate, &[system(&["body:a"]), system(&["body:b"])])
            .is_err()
    );
    definition
        .validate_restore_authority(&candidate, &[system(&["body:a", "body:b"])])
        .unwrap();
}
