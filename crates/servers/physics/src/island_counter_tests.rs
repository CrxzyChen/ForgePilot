use crate::Command;
use crate::checkpoint_solver_bucket_tests::{at, check, fixture};
use ciborium::Value;

#[test]
fn island_sleep_clock_rebase_preserves_existing_deadlines() {
    macro_rules! run {
        ($module:ident, $dim:literal) => {{
            for stamp in [u32::MAX - 16, u32::MAX - 7, u32::MAX] {
                for offset in [-4_i64, 0, 4] {
                    if i64::from(stamp) + offset > i64::from(u32::MAX) {
                        continue;
                    }
                    let mut value = fixture($dim, false);
                    *at(&mut value, "3/islands/persistent/sleep_scan_stamp") = Value::from(stamp);
                    for island in at(&mut value, "3/islands/persistent/islands/v")
                        .as_array_mut()
                        .unwrap()
                    {
                        if !island.is_null() {
                            *at(island, "split_denied_until") =
                                Value::from((i64::from(stamp) + offset) as u32);
                        }
                    }
                    check(&value, $dim).unwrap();
                    let saved = crate::checkpoint::capture($dim, &value).unwrap();
                    let mut world = crate::$module::World::restore(&saved).unwrap();
                    world.step(1).unwrap();
                    let mut after: Value =
                        ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap();
                    assert_eq!(
                        at(&mut after, "3/islands/persistent/sleep_scan_stamp"),
                        &Value::from(1)
                    );
                    for island in at(&mut after, "3/islands/persistent/islands/v")
                        .as_array_mut()
                        .unwrap()
                    {
                        if !island.is_null() {
                            assert_eq!(
                                at(island, "split_denied_until"),
                                &Value::from(offset.max(0) as u32)
                            );
                        }
                    }
                    check(&after, $dim).unwrap();
                }
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}

#[test]
fn island_sleep_clock_boundary_preserves_split_cooldown() {
    macro_rules! run {
        ($module:ident, $dim:literal) => {{
            let original = fixture($dim, false);
            let mut worlds = Vec::new();
            for stamp in [u32::MAX - 7, 100] {
                let mut value = original.clone();
                *at(&mut value, "3/islands/persistent/sleep_scan_stamp") = Value::from(stamp);
                let id = at(&mut value, "3/islands/persistent/islands/v")
                    .as_array_mut()
                    .unwrap()
                    .iter()
                    .position(|v| !v.is_null())
                    .unwrap();
                *at(&mut value, "3/islands/persistent/split_island") = Value::from(id as u32);
                check(&value, $dim).unwrap();
                worlds.push(
                    crate::$module::World::restore(
                        &crate::checkpoint::capture($dim, &value).unwrap(),
                    )
                    .unwrap(),
                );
            }
            for tick in 1..33 {
                let a = worlds[0].step(tick).unwrap();
                let b = worlds[1].step(tick).unwrap();
                assert_eq!(a, b);
                for id in ["bucket:a", "bucket:b"] {
                    assert_eq!(worlds[0].read(id).unwrap(), worlds[1].read(id).unwrap());
                }
                for world in &worlds {
                    let mut value: Value =
                        ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap();
                    check(&value, $dim).unwrap();
                    if tick == 1 {
                        let now = at(&mut value, "3/islands/persistent/sleep_scan_stamp")
                            .as_integer()
                            .unwrap();
                        let now: u32 = now.try_into().unwrap();
                        let island = at(&mut value, "3/islands/persistent/islands/v")
                            .as_array_mut()
                            .unwrap()
                            .iter_mut()
                            .find(|v| !v.is_null())
                            .unwrap();
                        let until: u32 = at(island, "split_denied_until")
                            .as_integer()
                            .unwrap()
                            .try_into()
                            .unwrap();
                        assert_eq!(until - now, 15);
                    }
                }
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}

#[test]
fn pending_island_removal_count_survives_u32_boundary() {
    macro_rules! run {
        ($module:ident, $dim:literal) => {{
            let original = fixture($dim, false);
            let normal = crate::checkpoint::capture($dim, &original).unwrap();
            let mut boundary = original.clone();
            let mut occupied = 0;
            for island in at(&mut boundary, "3/islands/persistent/islands/v")
                .as_array_mut()
                .unwrap()
            {
                if !island.is_null() {
                    *at(island, "constraint_remove_count") = Value::from(u32::MAX);
                    occupied += 1;
                }
            }
            assert_eq!(occupied, 1);
            check(&boundary, $dim).unwrap();
            let saved = crate::checkpoint::capture($dim, &boundary).unwrap();
            let mut actual = crate::$module::World::restore(&saved).unwrap();
            let mut reference = crate::$module::World::restore(&normal).unwrap();
            let remove = [Command::Remove {
                id: "bucket:a".into(),
            }];
            actual.apply(&remove).unwrap();
            reference.apply(&remove).unwrap();
            let mut after: Value =
                ciborium::from_reader(actual.checkpoint().unwrap().payload()).unwrap();
            let island = at(&mut after, "3/islands/persistent/islands/v")
                .as_array_mut()
                .unwrap()
                .iter_mut()
                .find(|v| !v.is_null())
                .unwrap();
            assert_eq!(
                at(island, "constraint_remove_count"),
                &Value::from(u32::MAX)
            );
            check(&after, $dim).unwrap();
            for tick in 1..33 {
                assert_eq!(actual.step(tick).unwrap(), reference.step(tick).unwrap());
                assert_eq!(
                    actual.read("bucket:b").unwrap(),
                    reference.read("bucket:b").unwrap()
                );
                check(
                    &ciborium::from_reader(actual.checkpoint().unwrap().payload()).unwrap(),
                    $dim,
                )
                .unwrap();
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}
