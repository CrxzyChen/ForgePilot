use crate::{Command, Motion, Shape, tests::body};

// Frozen pre-C04 implementation: full backend conversion is a test oracle only.
fn reference_identity(dimension:u8,body:&impl serde::Serialize,collider:&impl serde::Serialize)->[u8;32]{
    use crate::checkpoint_storage::field;
    let body=ciborium::Value::serialized(body).unwrap();
    let collider=ciborium::Value::serialized(collider).unwrap();
    crate::definition_identity::fingerprint(&(
        "physics-body-definition/1",dimension,
        field(&body,"body_type").unwrap(),field(&body,"damping").unwrap(),field(field(&body,"forces").unwrap(),"gravity_scale").unwrap(),
        field(&collider,"shape").unwrap(),field(&collider,"material").unwrap(),field(&collider,"coll_type").unwrap(),field(&collider,"flags").unwrap(),
        field(&collider,"mprops").unwrap(),field(&collider,"contact_skin").unwrap(),field(field(&collider,"parent").unwrap(),"pos_wrt_parent").unwrap(),
    )).unwrap()
}

#[test]
fn selected_definition_fields_match_full_conversion_in_both_dimensions(){
    macro_rules! run {($module:ident,$n:literal)=>{{
        for case in 0..12 {
            let mut source=body("identity:projection",[Motion::Fixed,Motion::Dynamic,Motion::Kinematic][case%3],[0.3;$n]);
            source.shape=match case/3 {0=>Shape::Ball{radius:0.42},1=>Shape::Box{half_extents:[0.37;$n]},2 if $n==3=>Shape::Capsule{half_height:0.7,radius:0.2},_=>Shape::Ball{radius:0.63}};
            source.friction=0.13;source.restitution=0.27;source.density=1.7;source.sensor=case%2==0;source.memberships=17;source.filter=31;
            let mut world=crate::$module::World::new([0.;$n],2).unwrap();
            let dynamic=source.motion==Motion::Dynamic;
            let mut commands=vec![Command::Insert(source)];
            if dynamic {commands.push(Command::Dynamics{id:"identity:projection".into(),gravity_scale:0.4,linear_damping:0.17});}
            commands.push(Command::ColliderConfig{id:"identity:projection".into(),offset:[0.2;$n],mass:(dynamic&&case%2==0).then_some(2.3)});
            world.apply(&commands).unwrap();
            for tick in 0..3 {
                let rigid=&world.backend.bodies[world.ids["identity:projection"].0];
                let collider=&world.backend.colliders[rigid.colliders()[0]];
                assert_eq!(world.body_definition_fingerprint("identity:projection").unwrap(),reference_identity($n,rigid,collider),"dimension {} case {} tick {}",$n,case,tick);
                world.step(tick).unwrap();
            }
        }
    }}}
    run!(two,2);run!(three,3);
    let mut source=body("identity:mesh",Motion::Fixed,[0.;3]);
    source.shape=Shape::TriMesh{vertices:std::sync::Arc::new(vec![[0.,0.,0.],[1.,0.,0.],[0.,0.,1.]]),triangles:std::sync::Arc::new(vec![[0,1,2]])};
    let mut world=crate::three::World::new([0.;3],1).unwrap();world.apply(&[Command::Insert(source)]).unwrap();
    let rigid=&world.backend.bodies[world.ids["identity:mesh"].0];let collider=&world.backend.colliders[rigid.colliders()[0]];
    assert_eq!(world.body_definition_fingerprint("identity:mesh").unwrap(),reference_identity(3,rigid,collider));
}

#[test]
fn definition_identity_excludes_live_state_and_semantic_ids() {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let mut a = crate::$module::World::new([0.; $n], 2).unwrap();
            let mut b = crate::$module::World::new([0.; $n], 2).unwrap();
            a.apply(&[Command::Insert(body(
                "identity:a",
                Motion::Dynamic,
                [0.; $n],
            ))])
            .unwrap();
            b.apply(&[Command::Insert(body(
                "identity:b",
                Motion::Dynamic,
                [2.; $n],
            ))])
            .unwrap();
            let expected = a.body_definition_fingerprint("identity:a").unwrap();
            assert_eq!(
                expected,
                b.body_definition_fingerprint("identity:b").unwrap()
            );
            let world = a.world_definition_fingerprint().unwrap();
            a.apply(&[Command::Velocity {
                id: "identity:a".into(),
                value: [1.; $n],
            }])
            .unwrap();
            for tick in 0..64 {
                a.step(tick).unwrap();
                assert_eq!(
                    a.body_definition_fingerprint("identity:a").unwrap(),
                    expected
                );
                assert_eq!(a.world_definition_fingerprint().unwrap(), world);
            }
            assert_ne!(
                world,
                crate::$module::World::new([0.; $n], 3)
                    .unwrap()
                    .world_definition_fingerprint()
                    .unwrap()
            );
            assert_ne!(
                world,
                crate::$module::World::new([1.; $n], 2)
                    .unwrap()
                    .world_definition_fingerprint()
                    .unwrap()
            );
        }};
    }
    run!(two, 2);
    run!(three, 3);
}

#[test]
fn definition_identity_detects_authored_shape_material_and_configuration_changes() {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let original = body("identity:a", Motion::Dynamic, [0.; $n]);
            let fingerprint = |b| {
                let mut w = crate::$module::World::new([0.; $n], 1).unwrap();
                w.apply(&[Command::Insert(b)]).unwrap();
                w.body_definition_fingerprint("identity:a").unwrap()
            };
            let expected = fingerprint(original.clone());
            for case in 0..7 {
                let mut b = original.clone();
                match case {
                    0 => {
                        b.shape = Shape::Box {
                            half_extents: [0.4; $n],
                        }
                    }
                    1 => b.density += 1.,
                    2 => b.friction = 0.123,
                    3 => b.restitution = 0.456,
                    4 => b.sensor = !b.sensor,
                    5 => b.memberships ^= 1,
                    _ => b.filter ^= 1,
                }
                assert_ne!(fingerprint(b), expected, "case {case}");
            }
            for command in [
                Command::Dynamics {
                    id: "identity:a".into(),
                    gravity_scale: 2.,
                    linear_damping: 0.25,
                },
                Command::ColliderConfig {
                    id: "identity:a".into(),
                    offset: [0.2; $n],
                    mass: None,
                },
                Command::ColliderConfig {
                    id: "identity:a".into(),
                    offset: [0.; $n],
                    mass: Some(3.),
                },
            ] {
                let mut w = crate::$module::World::new([0.; $n], 1).unwrap();
                w.apply(&[Command::Insert(original.clone()), command])
                    .unwrap();
                assert_ne!(
                    w.body_definition_fingerprint("identity:a").unwrap(),
                    expected
                );
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}
