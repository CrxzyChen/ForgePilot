use super::*;
use crate::tests::body;

#[test]
fn capsule_three_geometry_rotation_and_restore() {
    let mut world = three::World::new([0.; 3], 1).unwrap();
    let mut capsule = body("fixture:capsule", Motion::Kinematic, [0.; 3]);
    capsule.shape = Shape::Capsule {
        half_height: 0.75,
        radius: 0.25,
    };
    world.apply(&[Command::Insert(capsule)]).unwrap();
    let filter = QueryFilter::default();
    let ray = world
        .ray_cast([0., 3., 0.], [0., -1., 0.], 4., &filter)
        .unwrap();
    assert_eq!(ray[0].id, "fixture:capsule");
    assert!((ray[0].distance - 2.).abs() < 0.00001);
    let horizontal = |w: &three::World| {
        w.ray_cast([-2., 0., 0.], [1., 0., 0.], 4., &filter)
            .unwrap()
    };
    assert!((horizontal(&world)[0].distance - 1.75).abs() < 0.00001);
    world
        .apply(&[Command::Pose {
            id: "fixture:capsule".into(),
            position: [0.; 3],
            orientation: Orientation::Quaternion([
                0.,
                0.,
                std::f32::consts::FRAC_1_SQRT_2,
                std::f32::consts::FRAC_1_SQRT_2,
            ]),
        }])
        .unwrap();
    assert!((horizontal(&world)[0].distance - 1.).abs() < 0.00001);
    let mut restored = three::World::restore(&world.checkpoint().unwrap()).unwrap();
    assert_eq!(horizontal(&world), horizontal(&restored));
    for tick in 0..8 {
        assert_eq!(world.step(tick).unwrap(), restored.step(tick).unwrap());
    }
    assert_eq!(world.checkpoint().unwrap(), restored.checkpoint().unwrap());
}

#[test]
fn capsule_invalid_shapes_and_dimension_are_atomic() {
    let mut world = three::World::new([0.; 3], 2).unwrap();
    for (half_height, radius) in [
        (0., 0.25),
        (0.75, 0.),
        (f32::NAN, 0.25),
        (0.75, f32::INFINITY),
        (1001., 0.25),
    ] {
        let mut capsule = body("fixture:invalid", Motion::Fixed, [0.; 3]);
        capsule.shape = Shape::Capsule {
            half_height,
            radius,
        };
        let work = world.work();
        assert_eq!(
            world
                .apply(&[
                    Command::Insert(body("fixture:valid", Motion::Fixed, [0.; 3])),
                    Command::Insert(capsule)
                ])
                .unwrap_err()
                .code,
            "PHYSICS_BODY_INVALID"
        );
        assert_eq!(world.len(), 0);
        assert_eq!(world.work(), work);
    }
    let mut world = two::World::new([0.; 2], 1).unwrap();
    let mut capsule = body("fixture:capsule", Motion::Fixed, [0.; 2]);
    capsule.shape = Shape::Capsule {
        half_height: 0.75,
        radius: 0.25,
    };
    assert_eq!(
        world.apply(&[Command::Insert(capsule)]).unwrap_err().code,
        "PHYSICS_BODY_INVALID"
    );
    assert_eq!(world.len(), 0);
}
