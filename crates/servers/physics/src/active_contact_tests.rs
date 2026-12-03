use super::*;
use crate::tests::body;

macro_rules! contact_test {
    ($name:ident, $dimension:ident, $zero:expr, $inside:expr, $far:expr) => {
        #[test]
        fn $name() {
            let mut world = $dimension::World::new($zero, 3).unwrap();
            let fixed = body("fixture:solid", Motion::Fixed, $zero);
            let mut sensor = body("fixture:sensor", Motion::Fixed, $zero);
            sensor.sensor = true;
            let dynamic = body("fixture:dynamic", Motion::Dynamic, $inside);
            world
                .apply(&[
                    Command::Insert(fixed),
                    Command::Insert(sensor),
                    Command::Insert(dynamic),
                ])
                .unwrap();
            let cold = world.work();
            assert!(world.active_contacts().unwrap().is_empty());
            let changed = world.step(0).unwrap();
            assert_eq!(changed.len(), 2);
            let contacts = world.active_contacts().unwrap();
            assert_eq!(
                contacts,
                vec![
                    ActiveContact {
                        a: "fixture:dynamic".into(),
                        b: "fixture:sensor".into(),
                        sensor: true
                    },
                    ActiveContact {
                        a: "fixture:dynamic".into(),
                        b: "fixture:solid".into(),
                        sensor: false
                    },
                ]
            );
            assert_eq!(world.work().checkpoint_captures, cold.checkpoint_captures);
            let saved = world.checkpoint().unwrap();
            let mut restored = $dimension::World::restore(&saved).unwrap();
            assert_eq!(restored.active_contacts().unwrap(), contacts);
            for tick in 1..90 {
                assert_eq!(world.step(tick).unwrap(), restored.step(tick).unwrap());
                assert_eq!(
                    world.active_contacts().unwrap(),
                    restored.active_contacts().unwrap()
                );
                assert!(
                    world
                        .active_contacts()
                        .unwrap()
                        .iter()
                        .any(|pair| !pair.sensor)
                );
            }
            assert!(world.backend.bodies[world.ids["fixture:dynamic"].0].is_sleeping());
            let captures = world.work().checkpoint_captures;
            world
                .apply(&[Command::Pose {
                    id: "fixture:dynamic".into(),
                    position: $far,
                    orientation: world.read("fixture:dynamic").unwrap().orientation,
                }])
                .unwrap();
            let ends = world.step(90).unwrap();
            assert!(ends.iter().all(|event| !event.started));
            assert!(world.active_contacts().unwrap().is_empty());
            world
                .apply(&[Command::Remove {
                    id: "fixture:dynamic".into(),
                }])
                .unwrap();
            world.step(91).unwrap();
            assert!(world.active_contacts().unwrap().is_empty());
            assert_eq!(world.work().checkpoint_captures, captures);
        }
    };
}
contact_test!(
    resident_active_contacts_2d_restore_sleep_separation_and_removal,
    two,
    [0., 0.],
    [0., 0.99],
    [5., 5.]
);
contact_test!(
    resident_active_contacts_3d_restore_sleep_separation_and_removal,
    three,
    [0., 0., 0.],
    [0., 0.99, 0.],
    [5., 5., 5.]
);

#[test]
fn resident_active_contact_collection_rejects_overflow_without_truncation() {
    // Internal graph fixture isolates the read bound: ordinary step's separate
    // changed-event collector would reject this dense overlap first.
    let mut world = two::World::new([0., 0.], 100).unwrap();
    let commands = (0..100)
        .map(|index| {
            let mut sensor = body(
                &format!("fixture:sensor-{index:03}"),
                Motion::Dynamic,
                [0., 0.],
            );
            sensor.sensor = true;
            Command::Insert(sensor)
        })
        .collect::<Vec<_>>();
    world.apply(&commands).unwrap();
    world.backend.step();
    assert_eq!(
        world.active_contacts().unwrap_err().code,
        "PHYSICS_EVENT_LIMIT"
    );
    assert_eq!(world.work().checkpoint_captures, 0);
}
