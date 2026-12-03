use super::*;
use crate::tests::body;

fn init<const N: usize>(motion: Motion, orientation: Orientation) -> BodyInit<N> {
    let mut body = body("fixture:body", motion, [0.; N]);
    body.position[1] = 2.;
    let mut extents = [0.25; N];
    extents[1] = 0.5;
    body.shape = Shape::Box {
        half_extents: extents,
    };
    let mut offset = [0.; N];
    offset[0] = 0.3;
    let mut velocity = [0.; N];
    if motion != Motion::Fixed {
        velocity[0] = 0.4;
    }
    BodyInit {
        body,
        orientation,
        velocity,
        dynamics: (motion == Motion::Dynamic).then_some(DynamicsConfig {
            gravity_scale: 0.5,
            linear_damping: 0.2,
        }),
        collider: Some(ColliderConfig {
            offset,
            mass: (motion == Motion::Dynamic).then_some(2.),
        }),
    }
}
fn legacy<const N: usize>(init: &BodyInit<N>) -> Vec<Command<N>> {
    let id = &init.body.id;
    let mut commands = vec![
        Command::Insert(init.body.clone()),
        Command::Pose {
            id: id.clone(),
            position: init.body.position,
            orientation: init.orientation,
        },
    ];
    if let Some(c) = init.collider {
        commands.push(Command::ColliderConfig {
            id: id.clone(),
            offset: c.offset,
            mass: c.mass,
        });
    }
    if let Some(d) = init.dynamics {
        commands.push(Command::Dynamics {
            id: id.clone(),
            gravity_scale: d.gravity_scale,
            linear_damping: d.linear_damping,
        });
    }
    if init.body.motion != Motion::Fixed {
        commands.push(Command::Velocity {
            id: id.clone(),
            value: init.velocity,
        });
    }
    commands
}
fn close<const N: usize>(a: BodyState<N>, b: BodyState<N>) {
    for (a, b) in a
        .position
        .iter()
        .chain(&a.velocity)
        .zip(b.position.iter().chain(&b.velocity))
    {
        assert!((a - b).abs() <= 1e-5, "{a} != {b}");
    }
    let orientations = |o| match o {
        Orientation::Angle(a) => vec![a],
        Orientation::Quaternion(q) => q.to_vec(),
    };
    for (a, b) in orientations(a.orientation)
        .iter()
        .zip(orientations(b.orientation))
    {
        assert!((a - b).abs() <= 1e-5, "rotation {a} != {b}");
    }
}

macro_rules! parity {
    ($name:ident,$dimension:ident,$n:literal,$rotation:expr) => {
        #[test]
        fn $name() {
            for motion in [Motion::Fixed, Motion::Dynamic, Motion::Kinematic] {
                let mut gravity = [0.; $n];
                gravity[1] = -3.;
                let mut new = $dimension::World::new(gravity, 2).unwrap();
                let mut old = $dimension::World::new(gravity, 2).unwrap();
                let mut replay = $dimension::World::new(gravity, 2).unwrap();
                let init = init(motion, $rotation);
                let configured = Command::InsertConfigured(init.clone());
                new.apply(std::slice::from_ref(&configured)).unwrap();
                replay.apply(std::slice::from_ref(&configured)).unwrap();
                old.apply(&legacy(&init)).unwrap();
                assert_eq!(new.work().configured_insertions, 1);
                assert_eq!(new.work().insertions, 1);
                assert_eq!(new.work().collider_updates, 0);
                assert_eq!(new.work().mass_recomputations, 0);
                assert_eq!(new.work().dynamics_updates, 0);
                assert_eq!(new.work().checkpoint_captures, 0);
                assert_eq!(new.query_work().insertion_leaf_updates, 1);
                assert_eq!(new.query_work().pose_leaf_updates, 0);
                assert!(old.query_work().pose_leaf_updates >= 1);
                close(
                    new.read("fixture:body").unwrap(),
                    old.read("fixture:body").unwrap(),
                );
                let mut origin = [0.; $n];
                origin[1] = 5.;
                let mut direction = [0.; $n];
                direction[1] = -1.;
                let a = new
                    .ray_cast(origin, direction, 10., &QueryFilter::default())
                    .unwrap();
                let b = old
                    .ray_cast(origin, direction, 10., &QueryFilter::default())
                    .unwrap();
                assert_eq!(a.len(), 1);
                assert_eq!(b.len(), 1);
                assert!((a[0].distance - b[0].distance).abs() <= 1e-5);
                if motion == Motion::Dynamic {
                    let mut value = [0.; $n];
                    value[0] = 2.;
                    let impulse = Command::Impulse {
                        id: "fixture:body".into(),
                        value,
                    };
                    let mut same_batch = $dimension::World::new(gravity, 2).unwrap();
                    same_batch
                        .apply(&[configured.clone(), impulse.clone()])
                        .unwrap();
                    assert!(
                        (same_batch.read("fixture:body").unwrap().velocity[0] - 1.4).abs() < 1e-5
                    );
                    for world in [&mut new, &mut old, &mut replay] {
                        world.apply(std::slice::from_ref(&impulse)).unwrap();
                    }
                    assert!((new.read("fixture:body").unwrap().velocity[0] - 1.4).abs() < 1e-5);
                }
                let mut ground = body("fixture:floor", Motion::Fixed, [0.; $n]);
                ground.position[1] = -1.;
                let mut extents = [20.; $n];
                extents[1] = 0.5;
                ground.shape = Shape::Box {
                    half_extents: extents,
                };
                for world in [&mut new, &mut old, &mut replay] {
                    world.apply(&[Command::Insert(ground.clone())]).unwrap();
                }
                for tick in 0..120 {
                    let events = new.step(tick).unwrap();
                    assert_eq!(events, old.step(tick).unwrap());
                    assert_eq!(events, replay.step(tick).unwrap());
                    close(
                        new.read("fixture:body").unwrap(),
                        old.read("fixture:body").unwrap(),
                    );
                    assert_eq!(new.read("fixture:body"), replay.read("fixture:body"));
                }
                let mut restored = $dimension::World::restore(&new.checkpoint().unwrap()).unwrap();
                for tick in 120..140 {
                    assert_eq!(new.step(tick).unwrap(), restored.step(tick).unwrap());
                    assert_eq!(new.read("fixture:body"), restored.read("fixture:body"));
                }
                new.apply(&[
                    Command::Remove {
                        id: "fixture:body".into(),
                    },
                    configured,
                ])
                .unwrap();
                close(
                    new.read("fixture:body").unwrap(),
                    BodyState {
                        position: init.body.position,
                        velocity: init.velocity,
                        orientation: $dimension::canonical_orientation(init.orientation).unwrap(),
                    },
                );
                new.step(140).unwrap();
            }
        }
    };
}
parity!(
    configured_birth_two_geometry_dynamics_replay_and_restore,
    two,
    2,
    Orientation::Angle(std::f32::consts::FRAC_PI_4)
);
parity!(
    configured_birth_three_geometry_dynamics_replay_and_restore,
    three,
    3,
    Orientation::Quaternion([
        0.,
        0.,
        (std::f32::consts::FRAC_PI_8).sin(),
        (std::f32::consts::FRAC_PI_8).cos()
    ])
);

macro_rules! admission {
    ($name:ident,$dimension:ident,$n:literal,$rotation:expr,$wrong:expr) => {
        #[test]
        fn $name() {
            let good = init::<$n>(Motion::Dynamic, $rotation);
            let mut world = $dimension::World::new([0.; $n], 256).unwrap();
            let before = world.checkpoint().unwrap();
            let query = world.query_work();
            let mut invalid = Vec::new();
            let mut bad = good.clone();
            bad.orientation = $wrong;
            invalid.push(bad);
            for value in [f32::NAN, f32::INFINITY, 1001., -1001.] {
                let mut bad = good.clone();
                bad.velocity[0] = value;
                invalid.push(bad);
                let mut bad = good.clone();
                bad.collider.as_mut().unwrap().offset[0] = value;
                invalid.push(bad);
                let mut bad = good.clone();
                bad.collider.as_mut().unwrap().mass = Some(value);
                invalid.push(bad);
                let mut bad = good.clone();
                bad.dynamics.as_mut().unwrap().linear_damping = value;
                invalid.push(bad);
                let mut bad = good.clone();
                bad.dynamics.as_mut().unwrap().gravity_scale = value;
                invalid.push(bad);
            }
            for motion in [Motion::Fixed, Motion::Kinematic] {
                let mut bad = good.clone();
                bad.body.motion = motion;
                if motion == Motion::Fixed {
                    bad.velocity = [0.; $n];
                }
                invalid.push(bad);
                let mut bad = good.clone();
                bad.body.motion = motion;
                if motion == Motion::Fixed {
                    bad.velocity = [0.; $n];
                }
                bad.dynamics = None;
                invalid.push(bad);
            }
            for value in [0., -1.] {
                let mut bad = good.clone();
                bad.collider.as_mut().unwrap().mass = Some(value);
                invalid.push(bad);
            }
            let mut bad = good.clone();
            bad.orientation = match bad.orientation {
                Orientation::Angle(_) => Orientation::Angle(f32::NAN),
                Orientation::Quaternion(_) => Orientation::Quaternion([0.; 4]),
            };
            invalid.push(bad);
            let mut bad = good.clone();
            bad.body.position[0] = 10001.;
            invalid.push(bad);
            let mut bad = good.clone();
            bad.body.shape = Shape::Ball { radius: 0. };
            invalid.push(bad);
            let mut bad = good.clone();
            bad.dynamics.as_mut().unwrap().linear_damping = -1.;
            invalid.push(bad);
            let mut bad = good.clone();
            bad.body.motion = Motion::Fixed;
            bad.dynamics = None;
            bad.collider = None;
            invalid.push(bad);
            let mut prefix = good.clone();
            prefix.body.id = "fixture:prefix".into();
            for bad in invalid {
                let work = world.work();
                let batch = [
                    Command::InsertConfigured(prefix.clone()),
                    Command::InsertConfigured(bad),
                ];
                assert!(world.validate_commands(&batch).is_err());
                assert!(world.apply(&batch).is_err());
                assert_eq!(world.work(), work);
                assert_eq!(world.query_work(), query);
                assert_eq!(world.checkpoint().unwrap(), before);
            }
            let batch: Vec<_> = (0..256)
                .map(|i| {
                    let mut value = good.clone();
                    value.body.id = format!("fixture:body{i}");
                    value.body.position[0] = i as f32 * 2.;
                    Command::InsertConfigured(value)
                })
                .collect();
            let work = world.work();
            world.validate_commands(&batch).unwrap();
            assert_eq!(world.work(), work);
            world.apply(&batch).unwrap();
            assert_eq!(world.len(), 256);
            assert_eq!(world.work().configured_insertions, 256);
            assert_eq!(world.query_work().insertion_leaf_updates, 256);
            assert_eq!(world.query_work().pose_leaf_updates, 0);
            assert_eq!(
                world
                    .apply(&[Command::InsertConfigured(good.clone())])
                    .unwrap_err()
                    .code,
                "PHYSICS_BODY_LIMIT"
            );
            let mut overflow = batch.clone();
            overflow.push(Command::InsertConfigured(good));
            assert_eq!(
                world.apply(&overflow).unwrap_err().code,
                "PHYSICS_COMMAND_LIMIT"
            );
            assert_eq!(
                world.apply(&batch[..1]).unwrap_err().code,
                "PHYSICS_BODY_EXISTS"
            );
        }
    };
}
admission!(
    configured_birth_two_atomicity_budget_and_permissions,
    two,
    2,
    Orientation::Angle(0.3),
    Orientation::Quaternion([0., 0., 0., 1.])
);
admission!(
    configured_birth_three_atomicity_budget_and_permissions,
    three,
    3,
    Orientation::Quaternion([0., 0., 0., 1.]),
    Orientation::Angle(0.3)
);
