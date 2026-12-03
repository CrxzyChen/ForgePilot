use super::*;
use crate::tests::body;

macro_rules! work_test {
    ($name:ident, $module:ident, $zero:expr, $inside:expr) => {
        #[test]
        fn $name() {
            let mut world = $module::World::new($zero, 3).unwrap();
            let mut sensor = body("fixture:sensor", Motion::Fixed, $zero);
            sensor.sensor = true;
            world
                .apply(&[
                    Command::Insert(body("fixture:solid", Motion::Fixed, $zero)),
                    Command::Insert(sensor),
                    Command::Insert(body("fixture:dynamic", Motion::Dynamic, $inside)),
                ])
                .unwrap();
            assert_eq!(world.contact_work(), ContactWork::default());
            world.active_contacts().unwrap();
            assert_eq!(world.contact_work().active_contact_scans, 1);
            assert_eq!(world.step(0).unwrap().len(), 2);
            assert_eq!(world.active_contacts().unwrap().len(), 2);
            let first = world.contact_work();
            assert_eq!(first.contact_pair_candidates, 1);
            assert_eq!(first.intersection_pair_candidates, 1);
            assert_eq!(first.active_contacts_returned, 2);
            assert_eq!(first.changed_events_returned, 2);
            for tick in 1..90 {
                world.step(tick).unwrap();
            }
            assert!(world.backend.bodies[world.ids["fixture:dynamic"].0].is_sleeping());
            let candidates = (
                world.backend.contact_pairs().count() as u64,
                world.backend.intersection_pairs().count() as u64,
            );
            let before = world.checkpoint().unwrap();
            let captures = world.work().checkpoint_captures;
            assert_eq!(world.active_contacts().unwrap().len(), 2);
            let after = world.contact_work();
            assert_eq!(after.active_contact_scans, first.active_contact_scans + 1);
            assert_eq!(
                after.contact_pair_candidates - first.contact_pair_candidates,
                candidates.0
            );
            assert_eq!(
                after.intersection_pair_candidates - first.intersection_pair_candidates,
                candidates.1
            );
            assert_eq!(after.active_contacts_returned, 4);
            assert_eq!(world.work().checkpoint_captures, captures);
            assert_eq!(before, world.checkpoint().unwrap());
            let restored = $module::World::restore(&before).unwrap();
            assert_eq!(restored.contact_work(), ContactWork::default());
            assert_eq!(restored.active_contacts().unwrap().len(), 2);
            assert_eq!(restored.contact_work().active_contacts_returned, 2);
        }
    };
}
work_test!(
    contact_work_two_counts_resident_sleeping_pairs_and_resets,
    two,
    [0., 0.],
    [0., 0.99]
);
work_test!(
    contact_work_three_counts_resident_sleeping_pairs_and_resets,
    three,
    [0., 0., 0.],
    [0., 0.99, 0.]
);

#[test]
fn contact_work_counts_overflow_attempt_without_returned_output() {
    let mut world = two::World::new([0.; 2], 100).unwrap();
    let commands = (0..100)
        .map(|i| {
            let mut sensor = body(&format!("fixture:sensor-{i:03}"), Motion::Dynamic, [0.; 2]);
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
    let work = world.contact_work();
    assert_eq!(work.active_contact_scans, 1);
    assert_eq!(work.contact_pair_candidates, 0);
    assert_eq!(work.intersection_pair_candidates, MAX_EVENTS as u64 + 1);
    assert_eq!(work.active_contacts_returned, 0);
    assert_eq!(work.changed_events_returned, 0);
    assert_eq!(world.work().checkpoint_captures, 0);
}
