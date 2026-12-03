use crate::checkpoint_solver_bucket_tests::{at, check, fixture};
use crate::{Command, Motion, tests::body};
use ciborium::Value;
const BODY: &str = "3/bodies/bodies/items/0/Occupied/value";
const COLLIDER: &str = "3/colliders/colliders/items/0/Occupied/value";

#[test]
fn island_policy_rejects_unbounded_cooldown_and_topology_rebootstrap() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        for until in [117, u32::MAX] {
            let mut v = original.clone();
            *at(&mut v, "3/islands/persistent/sleep_scan_stamp") = Value::from(100);
            for island in at(&mut v, "3/islands/persistent/islands/v")
                .as_array_mut()
                .unwrap()
            {
                if !island.is_null() {
                    *at(island, "split_denied_until") = Value::from(until);
                }
            }
            assert!(check(&v, dim).is_err(), "{dim}: excessive deadline {until}");
        }
        let mut v = original.clone();
        *at(&mut v, "3/islands/persistent/bootstrapped") = Value::Bool(false);
        assert!(check(&v, dim).is_err(), "{dim}: topology rebootstrap");
        *at(&mut v, "0") = Value::from(0);
        assert!(
            check(&v, dim).is_err(),
            "{dim}: forged initial tick still has topology"
        );
    }
}

#[test]
fn island_policy_accepts_expired_and_bounded_cooldowns() {
    for dim in [2, 3] {
        for (stamp, until) in [
            (100, 0),
            (100, 99),
            (100, 100),
            (100, 101),
            (100, 116),
            (u32::MAX - 7, u32::MAX),
        ] {
            let mut v = fixture(dim, false);
            *at(&mut v, "3/islands/persistent/sleep_scan_stamp") = Value::from(stamp);
            for island in at(&mut v, "3/islands/persistent/islands/v")
                .as_array_mut()
                .unwrap()
            {
                if !island.is_null() {
                    *at(island, "split_denied_until") = Value::from(until);
                }
            }
            check(&v, dim).unwrap();
        }
    }
}

#[test]
fn state_schema_rejects_force_dimensions_and_unexposed_collider_policy() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        check(&original, dim).unwrap();
        for (path, value) in [
            (
                format!("{BODY}/forces/force"),
                Value::Array(vec![Value::Float(0.)]),
            ),
            (format!("{BODY}/forces/torque"), Value::Bool(false)),
            (format!("{BODY}/forces/user_force/0"), Value::Float(1.)),
            (format!("{BODY}/changes"), Value::from(0x8000_0001u32)),
            (format!("{COLLIDER}/changes"), Value::from(0x8000_0001u32)),
            (format!("{COLLIDER}/flags/active_hooks"), Value::from(1)),
            (format!("{COLLIDER}/flags/active_events"), Value::from(3)),
            (
                format!("{COLLIDER}/flags/active_collision_types"),
                Value::from(0),
            ),
            (
                format!("{COLLIDER}/flags/solver_groups/memberships"),
                Value::from(0),
            ),
            (
                format!("{COLLIDER}/flags/enabled"),
                Value::Text("Disabled".into()),
            ),
            (
                format!("{COLLIDER}/flags/collision_groups/test_mode"),
                Value::Text("Or".into()),
            ),
            (
                format!("{COLLIDER}/flags/collision_groups/filter"),
                Value::from(u64::MAX),
            ),
            (format!("{COLLIDER}/user_data"), Value::from(1)),
            (
                format!("{COLLIDER}/contact_force_event_threshold"),
                Value::Float(1.),
            ),
            ("3/islands/persistent/bootstrapped".into(), Value::from(1)),
            (
                "3/islands/persistent/sleep_scan_stamp".into(),
                Value::from(u64::MAX),
            ),
            ("3/islands/active_set_epoch".into(), Value::from(u64::MAX)),
            (
                "3/narrow_phase/solver_graph_epoch".into(),
                Value::from(u64::MAX),
            ),
        ] {
            let mut v = original.clone();
            *at(&mut v, &path) = value;
            assert!(check(&v, dim).is_err(), "{dim}: {path}");
        }
        if dim == 3 {
            for (suffix, value) in [
                ("forces/gyroscopic_forces_enabled", Value::Bool(false)),
                ("pos/position/padding", Value::from(1)),
            ] {
                let mut v = original.clone();
                *at(&mut v, &format!("{BODY}/{suffix}")) = value;
                assert!(check(&v, dim).is_err());
            }
        }
    }
}

#[test]
fn state_schema_rejects_missing_duplicate_and_injected_nested_fields() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        for path in [
            BODY,
            COLLIDER,
            "3/bodies",
            "3/colliders",
            "3/islands",
            "3/islands/persistent",
            "3/narrow_phase",
            "3/narrow_phase/solver_contact_graph",
        ] {
            for mutation in 0..3 {
                let mut v = original.clone();
                let map = at(&mut v, path).as_map_mut().unwrap();
                match mutation {
                    0 => {
                        map.pop();
                    }
                    1 => {
                        map.push(map[0].clone());
                    }
                    _ => {
                        map.push((Value::Text("injected_workspace".into()), Value::Null));
                    }
                }
                assert!(check(&v, dim).is_err(), "{dim}: {path} mutation {mutation}");
            }
        }
        let mut v = original.clone();
        let islands = at(&mut v, "3/islands/persistent/islands/v")
            .as_array_mut()
            .unwrap();
        let island = islands.iter_mut().find(|v| !v.is_null()).unwrap();
        *at(island, "constraint_remove_count") = Value::from(u64::MAX);
        assert!(check(&v, dim).is_err());
    }
}

#[test]
fn state_schema_accepts_public_collision_groups_and_sensor_contract() {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            for groups in [0u32, 0x8000_0000, u32::MAX] {
                for sensor in [false, true] {
                    let mut world = crate::$module::World::new([0.; $n], 2).unwrap();
                    let mut a = body("schema:a", Motion::Dynamic, [0.; $n]);
                    a.memberships = groups;
                    a.filter = groups;
                    a.sensor = sensor;
                    let b = body("schema:b", Motion::Fixed, [0.; $n]);
                    world
                        .apply(&[Command::Insert(a), Command::Insert(b)])
                        .unwrap();
                    for tick in 0..4 {
                        world.step(tick).unwrap();
                        let saved = world.checkpoint().unwrap();
                        check(&ciborium::from_reader(saved.payload()).unwrap(), $n).unwrap();
                        assert_eq!(saved.payload(), world.checkpoint().unwrap().payload());
                    }
                }
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}
