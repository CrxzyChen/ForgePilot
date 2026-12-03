use super::*;
use crate::native_components::{BTreeSet, FieldWrite, Rc};
use serde_json::json;
use std::cell::Cell;

thread_local! {
    static BUDGET: Cell<usize> = const { Cell::new(0) };
    static CONFLICT: Cell<usize> = const { Cell::new(0) };
    static LOOKUPS: Cell<usize> = const { Cell::new(0) };
}
pub(super) fn note_budget() {
    BUDGET.with(|n| n.set(n.get() + 1));
}
pub(super) fn note_conflict() {
    CONFLICT.with(|n| n.set(n.get() + 1));
}
pub(super) fn note_conflict_lookup() {
    LOOKUPS.with(|n| n.set(n.get() + 1));
}
fn reset() {
    BUDGET.set(0);
    CONFLICT.set(0);
    LOOKUPS.set(0);
}

#[derive(Debug)]
struct Validate;
impl ComponentValidator for Validate {
    fn schema_revision(&self) -> &str {
        "structure-budget/1"
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value.get("text").is_some_and(Value::is_string) {
            Ok(())
        } else {
            Err("text required".into())
        }
    }
}
fn key(object: usize, component: usize) -> ComponentKey {
    ComponentKey {
        object: format!("fixture:{object:04}"),
        component: format!("fixture:c{component}"),
    }
}
fn spawn(object: usize) -> StructuralChange {
    StructuralChange::Spawn {
        object: key(object, 0).object,
        components: (0..4)
            .map(|c| (key(object, c).component, json!({"text":"fixture"})))
            .collect(),
    }
}
fn begin(world: &mut ResidentComponents<Validate>) {
    world
        .begin_system_access(
            Rc::new(world.records.keys().cloned().collect::<BTreeSet<_>>()),
            Some("fixture".into()),
        )
        .unwrap();
}

// Independent full recomputation is an oracle only, never the measured hot path.
fn check_budget(world: &ResidentComponents<Validate>) {
    let pending = &world.scope.as_ref().unwrap().pending;
    let mut expected = Budget::default();
    for &exists in pending.objects.values() {
        if exists {
            expected.added_objects += 1;
        } else {
            expected.removed_objects += 1;
        }
    }
    for (key, record) in &pending.components {
        match record {
            Some(r) => {
                expected.added_components += 1;
                expected.added_bytes += value_charge(&r.value).unwrap();
            }
            None => {
                expected.removed_components += 1;
                expected.removed_bytes += value_charge(&world.records[key].value).unwrap();
            }
        }
    }
    assert_eq!(pending.budget, expected);
    assert_eq!(
        world.bytes,
        world
            .records
            .values()
            .map(|r| value_charge(&r.value).unwrap())
            .sum::<usize>()
    );
}

#[test]
fn structure_budget_separate_requests_work() {
    let mut world = ResidentComponents::open(vec![], Validate).unwrap();
    world.begin_tick(0).unwrap();
    begin(&mut world);
    reset();
    for i in 0..128 {
        world.queue_structure(vec![spawn(i)]).unwrap();
        check_budget(&world);
    }
    let spawn_before_commit = BUDGET.get();
    world.end_system().unwrap();
    let spawn_work = (BUDGET.get(), CONFLICT.get());
    assert_eq!(world.records.len(), 512);
    begin(&mut world);
    reset();
    for i in 0..128 {
        world
            .queue_structure(vec![StructuralChange::Destroy {
                object: key(i, 0).object,
            }])
            .unwrap();
        check_budget(&world);
    }
    let destroy_before_commit = BUDGET.get();
    world.end_system().unwrap();
    let destroy_work = (BUDGET.get(), CONFLICT.get());
    assert!(world.records.is_empty());
    println!(
        "STRUCTURE_WORK {}",
        json!({"spawnBudgetVisits":spawn_work.0,"spawnConflictVisits":spawn_work.1,"destroyBudgetVisits":destroy_work.0,"destroyConflictVisits":destroy_work.1,"destroyConflictLookups":LOOKUPS.get(),"commitBudgetVisits":spawn_work.0-spawn_before_commit+destroy_work.0-destroy_before_commit})
    );
    assert_eq!(spawn_work, (640, 0));
    assert_eq!(destroy_work, (640, 0));
    assert_eq!(LOOKUPS.get(), 256);
    assert_eq!(spawn_work.0, spawn_before_commit);
    assert_eq!(destroy_work.0, destroy_before_commit);
    world.rollback_tick().unwrap();
    assert!(world.records.is_empty());
}

fn write(object: usize, component: usize, len: usize) -> FieldWrite {
    FieldWrite {
        key: key(object, component),
        pointer: "/text".into(),
        value: json!("x".repeat(len)),
    }
}
fn populated() -> ResidentComponents<Validate> {
    ResidentComponents::open(
        (0..2)
            .flat_map(|o| (0..4).map(move |c| (key(o, c), json!({"text":"x".repeat(100)}))))
            .collect(),
        Validate,
    )
    .unwrap()
}

#[test]
fn structure_budget_writes_after_remove_or_destroy_and_rollback() {
    for destroy in [false, true] {
        let mut world = populated();
        let original = world.typed_snapshot();
        world.begin_tick(0).unwrap();
        begin(&mut world);
        let change = if destroy {
            StructuralChange::Destroy {
                object: key(0, 0).object,
            }
        } else {
            StructuralChange::Remove { key: key(0, 0) }
        };
        world.queue_structure(vec![change]).unwrap();
        check_budget(&world);
        for len in [500, 20, 100] {
            world.write_batch(vec![write(0, 0, len)]).unwrap();
            check_budget(&world);
        }
        let bytes = world.bytes;
        for (removed, survivor) in [(180, 20), (10, 190), (100, 100)] {
            world
                .write_batch(vec![write(0, 0, removed), write(1, 0, survivor)])
                .unwrap();
            assert_eq!(world.bytes, bytes);
            check_budget(&world);
        }
        // A staged valid replacement followed by an invalid pointer changes nothing.
        let budget = world.scope.as_ref().unwrap().pending.budget;
        let snapshot = world.typed_snapshot();
        let mut invalid = write(1, 0, 200);
        invalid.pointer = "/missing".into();
        assert_eq!(
            world
                .write_batch(vec![write(0, 0, 800), invalid])
                .unwrap_err()
                .code,
            "SDK_FIELD_MISSING"
        );
        assert_eq!(world.scope.as_ref().unwrap().pending.budget, budget);
        assert_eq!(world.typed_snapshot(), snapshot);
        check_budget(&world);
        let mut invalid = write(0, 0, 1);
        invalid.value = json!(false);
        assert_eq!(
            world.write_batch(vec![invalid]).unwrap_err().code,
            "SDK_SCHEMA_INVALID"
        );
        check_budget(&world);
        world.end_system().unwrap();
        assert!(!world.records.contains_key(&key(0, 0)));
        begin(&mut world);
        check_budget(&world);
        assert_eq!(
            world.scope.as_ref().unwrap().pending.budget,
            Budget::default()
        );
        world.rollback_tick().unwrap();
        assert_eq!(world.typed_snapshot(), original);
        world.begin_tick(0).unwrap();
        begin(&mut world);
        check_budget(&world);
        assert_eq!(
            world.scope.as_ref().unwrap().pending.budget,
            Budget::default()
        );
    }
}

#[test]
fn structure_budget_conflict_lookup_is_exact_and_invalid_plan_atomic() {
    let mut world = populated();
    world.begin_tick(0).unwrap();
    begin(&mut world);
    world
        .queue_structure(vec![StructuralChange::Remove { key: key(1, 0) }])
        .unwrap();
    let before = world.scope.as_ref().unwrap().pending.budget;
    let err = world
        .queue_structure(vec![
            spawn(2),
            StructuralChange::Destroy {
                object: key(1, 0).object,
            },
        ])
        .unwrap_err();
    assert_eq!(err.code, "SDK_STRUCTURE_CONFLICT");
    assert_eq!(err.operation, Some(1));
    assert_eq!(world.scope.as_ref().unwrap().pending.budget, before);
    check_budget(&world);
    // A later object's queued components are excluded from the earlier object's range.
    reset();
    world
        .queue_structure(vec![StructuralChange::Destroy {
            object: key(0, 0).object,
        }])
        .unwrap();
    assert_eq!(CONFLICT.get(), 0);
    assert_eq!(LOOKUPS.get(), 2);
    check_budget(&world);
    let mut queue = Queue::default();
    queue.components.insert(
        ComponentKey {
            object: "fixture:0000/child".into(),
            component: "fixture:c0".into(),
        },
        None,
    );
    assert!(!queue.has_components("fixture:0000"));
    assert!(queue.has_components("fixture:0000/child"));
    world.rollback_tick().unwrap();
}

#[test]
fn structure_budget_graph_failure_keeps_prior_reservations() {
    use crate::native_object_graph::ObjectState;
    let mut world = ResidentComponents::open(vec![], Validate)
        .unwrap()
        .with_object_states(vec![])
        .unwrap();
    world.begin_tick(0).unwrap();
    begin(&mut world);
    world.queue_structure(vec![spawn(0)]).unwrap();
    let before = world.scope.as_ref().unwrap().pending.budget;
    let graph = world.object_metadata();
    let result = world.queue_structure_with_states(
        vec![spawn(1)],
        vec![(
            key(1, 0).object,
            ObjectState {
                name: "bad parent".into(),
                parent: Some("fixture:missing".into()),
                enabled: true,
                visible: true,
                order: 0,
            },
        )],
    );
    assert!(result.is_err());
    assert_eq!(world.object_metadata(), graph);
    assert_eq!(world.scope.as_ref().unwrap().pending.budget, before);
    check_budget(&world);
    world.queue_structure(vec![spawn(1)]).unwrap();
    check_budget(&world);
    world.end_system().unwrap();
    assert_eq!(world.records.len(), 8);
    world.rollback_tick().unwrap();
    assert!(world.records.is_empty());
    assert!(world.object_metadata().unwrap().is_empty());
}

#[test]
fn structure_budget_commit_rechecks_bytes_consumed_by_later_writes() {
    let value = json!({"text":"x".repeat(10000)});
    let charge = value_charge(&value).unwrap();
    let target = MAX_WORLD_BYTES - 1000;
    let count = target / charge;
    let mut records: Vec<_> = (0..count).map(|i| (key(i, 0), value.clone())).collect();
    let empty_charge = value_charge(&json!({"text":""})).unwrap();
    let tail = (target - count * charge - empty_charge) / 6;
    records.push((key(count, 0), json!({"text":"x".repeat(tail)})));
    let mut world = ResidentComponents::open(records, Validate).unwrap();
    let initial_bytes = world.bytes;
    world.begin_tick(0).unwrap();
    begin(&mut world);
    world.queue_structure(vec![spawn(count + 1)]).unwrap();
    check_budget(&world);
    let reserve = world.scope.as_ref().unwrap().pending.budget;
    assert_eq!(
        world
            .queue_structure(vec![StructuralChange::Add {
                key: key(0, 1),
                value: value.clone()
            }])
            .unwrap_err()
            .code,
        "SDK_WORLD_LIMIT"
    );
    assert_eq!(world.scope.as_ref().unwrap().pending.budget, reserve);
    let growth = (MAX_WORLD_BYTES - world.bytes - 100) / 6;
    world
        .write_batch(vec![write(0, 0, 10000 + growth)])
        .unwrap();
    check_budget(&world);
    assert_eq!(world.end_system().unwrap_err().code, "SDK_WORLD_LIMIT");
    assert_eq!(world.scope.as_ref().unwrap().pending.budget, reserve);
    world.rollback_tick().unwrap();
    assert_eq!(world.bytes, initial_bytes);
    assert_eq!(world.records[&key(0, 0)].value, value);
}

#[test]
fn structure_budget_object_and_component_capacity_keep_removal_credit() {
    for component_limit in [false, true] {
        let (objects, records) = if component_limit {
            (
                vec![key(0, 0).object],
                (0..MAX_COMPONENTS)
                    .map(|c| (key(0, c), json!({"text":""})))
                    .collect(),
            )
        } else {
            (
                (0..MAX_COMPONENTS).map(|o| key(o, 0).object).collect(),
                vec![],
            )
        };
        let mut world = ResidentComponents::open_objects(objects, records, Validate).unwrap();
        world.begin_tick(0).unwrap();
        begin(&mut world);
        let addition = || {
            if component_limit {
                StructuralChange::Add {
                    key: key(0, MAX_COMPONENTS),
                    value: json!({"text":""}),
                }
            } else {
                StructuralChange::Spawn {
                    object: key(MAX_COMPONENTS, 0).object,
                    components: vec![],
                }
            }
        };
        assert_eq!(
            world.queue_structure(vec![addition()]).unwrap_err().code,
            "SDK_WORLD_LIMIT"
        );
        check_budget(&world);
        let removal = if component_limit {
            StructuralChange::Remove { key: key(0, 0) }
        } else {
            StructuralChange::Destroy {
                object: key(0, 0).object,
            }
        };
        world.queue_structure(vec![removal]).unwrap();
        check_budget(&world);
        world.queue_structure(vec![addition()]).unwrap();
        check_budget(&world);
        world.end_system().unwrap();
        world.rollback_tick().unwrap();
        assert!(world.objects.contains(&key(0, 0).object));
        if component_limit {
            assert!(world.records.contains_key(&key(0, 0)));
        }
    }
}
