use super::*;
use rapier3d::{
    control::{CharacterLength, KinematicCharacterController},
    prelude::*,
};

pub fn run(requirements: &Value) -> Value {
    let dt = requirements["dt"].as_f64().unwrap() as f32;
    let mut world = PhysicsWorld::new();
    world.integration_parameters.dt = dt;
    world.insert_collider(
        ColliderBuilder::cuboid(10., 0.1, 10.).translation(Vector::new(0., -0.1, 0.)),
        None,
    );
    world.insert_collider(
        ColliderBuilder::cuboid(0.1, 2., 5.).translation(Vector::new(1., 1., 0.)),
        None,
    );
    world.step();
    let mut controller = KinematicCharacterController::default();
    controller.offset = CharacterLength::Absolute(0.01);
    controller.max_slope_climb_angle = 45_f32.to_radians();
    controller.min_slope_slide_angle = 45_f32.to_radians();
    let shape = Capsule::new_y(0.5, 0.25);
    let moved = controller.move_shape(
        dt,
        &world.query_pipeline(),
        &shape,
        &Pose::translation(0., 0.76, 0.),
        Vector::new(2., -0.1, 1.),
        |_| {},
    );
    let spec = &requirements["cases"]["3dWall"];
    assert!(
        moved.translation.x >= 0.
            && moved.translation.x <= spec["translationX"][1].as_f64().unwrap() as f32,
        "wall {:?}",
        moved.translation
    );
    assert!(
        moved.translation.z >= spec["translationZ"][0].as_f64().unwrap() as f32
            && moved.translation.z <= 1.01
    );
    assert!(moved.grounded);
    let wall = json!({"translation":[moved.translation.x,moved.translation.y,moved.translation.z],"grounded":moved.grounded});
    let mut slopes = Vec::new();
    for degrees in [20_f32, 60.] {
        let angle = degrees.to_radians();
        let mut slope = PhysicsWorld::new();
        slope.integration_parameters.dt = dt;
        slope.insert_collider(
            ColliderBuilder::cuboid(5., 0.1, 5.).rotation(Vector::new(0., 0., angle)),
            None,
        );
        slope.step();
        let y = -angle.tan() + 0.5 + (0.25 + 0.01 + 0.1) / angle.cos();
        let moved = controller.move_shape(
            dt,
            &slope.query_pipeline(),
            &shape,
            &Pose::translation(-1., y, 0.),
            Vector::new(1., -0.05, 0.),
            |_| {},
        );
        if degrees == 20. {
            assert!(
                moved.translation.x >= 0.5 && moved.translation.y >= 0.15,
                "shallow {:?}",
                moved.translation
            );
        } else {
            assert!(moved.translation.x <= 0.05, "steep {:?}", moved.translation);
        }
        slopes.push(json!({"degrees":degrees,"translation":[moved.translation.x,moved.translation.y,moved.translation.z],"grounded":moved.grounded}));
    }
    json!({"wall":wall,"slopes":slopes})
}
