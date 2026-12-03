use super::*;
use serde_json::json;

#[test]
fn native_initial_objects_are_explicit_and_validated() {
    let loaded = ResidentComponents::open_objects(
        vec!["fixture:empty".into(), key(0).object],
        vec![(key(0), json!({"n":0,"nested":{"value":2}}))],
        CounterSchema,
    )
    .unwrap();
    assert_eq!(loaded.objects(), vec!["fixture:0", "fixture:empty"]);
    for (objects, expected) in [
        (vec!["fixture:empty".into(); 2], "SDK_DUPLICATE_OBJECT"),
        (vec!["invalid".into()], "SDK_ID_INVALID"),
        (vec!["fixture:empty".into()], "SDK_OBJECT_MISSING"),
    ] {
        assert_eq!(
            ResidentComponents::open_objects(
                objects,
                vec![(key(0), json!({"n":0,"nested":{"value":2}}))],
                CounterSchema,
            )
            .unwrap_err()
            .code,
            expected
        );
    }
}

#[test]
fn native_delta_contains_only_touched_records() {
    let mut world = world();
    start(&mut world);
    world.write_batch(vec![write(1, "/n", json!(3))]).unwrap();
    world.end_system().unwrap();
    let delta = world.commit_delta().unwrap();
    assert_eq!(delta.tick, 1);
    assert_eq!(
        delta.components,
        vec![(key(1), Some(json!({"n":3,"nested":{"value":2}})))]
    );
    assert!(delta.objects.is_empty());
    world.begin_tick(1).unwrap();
    let idle = world.commit_delta().unwrap();
    assert!(idle.components.is_empty());
    assert!(idle.objects.is_empty());
}

#[derive(Debug)]
struct CounterSchema;
impl ComponentValidator for CounterSchema {
    fn schema_revision(&self) -> &str {
        "counter-v1"
    }
    fn validate(&self, _key: &ComponentKey, value: &Value) -> Result<(), String> {
        if value
            .get("n")
            .and_then(Value::as_u64)
            .is_some_and(|n| n <= 100)
            && value
                .pointer("/nested/value")
                .and_then(Value::as_i64)
                .is_some()
            && value.as_object().is_some_and(|v| v.len() == 2)
        {
            Ok(())
        } else {
            Err("Expected n in 0..=100 and nested integer value".into())
        }
    }
}
fn key(index: usize) -> ComponentKey {
    ComponentKey {
        object: format!("fixture:{index}"),
        component: "fixture:counter".into(),
    }
}
fn world() -> ResidentComponents<CounterSchema> {
    ResidentComponents::open(
        (0..512)
            .map(|n| (key(n), json!({"n":0,"nested":{"value":2}})))
            .collect(),
        CounterSchema,
    )
    .unwrap()
}
fn start(world: &mut ResidentComponents<CounterSchema>) {
    world.begin_tick(world.tick()).unwrap();
    world.begin_system([key(0), key(1)].into()).unwrap();
}
fn write(index: usize, pointer: &str, value: Value) -> FieldWrite {
    FieldWrite {
        key: key(index),
        pointer: pointer.into(),
        value,
    }
}
fn read(world: &ResidentComponents<CounterSchema>, index: usize) -> Value {
    world.read(&world.view(&key(index)).unwrap(), "/n").unwrap()
}

#[test]
fn ordered_writes_are_visible_and_undo_copies_only_touched_records() {
    let mut world = world();
    start(&mut world);
    let previous = world.view(&key(0)).unwrap();
    let untouched = world.view(&key(511)).unwrap();
    world.write_batch(vec![write(0, "/n", json!(1))]).unwrap();
    assert_eq!(read(&world, 0), 1);
    assert_eq!(
        world.read(&previous, "/n").unwrap_err().code,
        "SDK_VIEW_EXPIRED"
    );
    assert_eq!(world.read(&untouched, "/n").unwrap(), 0);
    world.write_batch(vec![write(0, "/n", json!(2))]).unwrap();
    assert_eq!(world.undo_records(), 1);
    world.end_system().unwrap();
    assert_eq!(
        world.read(&untouched, "/n").unwrap_err().code,
        "SDK_VIEW_EXPIRED"
    );
    world.begin_system(BTreeSet::new()).unwrap();
    assert_eq!(read(&world, 0), 2);
    world.end_system().unwrap();
    assert_eq!(world.commit_tick().unwrap(), vec![key(0)]);
    assert_eq!(world.tick(), 1);
    assert_eq!(world.undo_records(), 0);
}

#[test]
fn failed_batch_is_atomic_and_preserves_views() {
    let mut world = world();
    start(&mut world);
    let view = world.view(&key(0)).unwrap();
    let failure = world
        .write_batch(vec![write(0, "/n", json!(1)), write(1, "/n", json!(-1))])
        .unwrap_err();
    assert_eq!(failure.code, "SDK_SCHEMA_INVALID");
    assert_eq!(failure.operation, Some(1));
    assert_eq!(failure.key, Some(key(1)));
    assert_eq!(world.read(&view, "/n").unwrap(), 0);
    assert_eq!(read(&world, 1), 0);
    assert_eq!(world.undo_records(), 0);
    assert_eq!(world.tick(), 0);
}

#[test]
fn denied_and_unknown_fields_do_not_partially_write() {
    let mut world = world();
    start(&mut world);
    for (invalid, expected) in [
        (write(2, "/n", json!(1)), "SDK_WRITE_DENIED"),
        (write(1, "/missing", json!(1)), "SDK_FIELD_MISSING"),
    ] {
        assert_eq!(
            world
                .write_batch(vec![write(0, "/n", json!(1)), invalid])
                .unwrap_err()
                .code,
            expected
        );
        assert_eq!(read(&world, 0), 0);
        assert_eq!(world.undo_records(), 0);
    }
}

#[test]
fn rollback_restores_tick_and_invalidates_views_without_revival() {
    let mut world = world();
    start(&mut world);
    let before = world.view(&key(0)).unwrap();
    world
        .write_batch(vec![
            write(0, "/n", json!(1)),
            write(1, "/nested/value", json!(3)),
        ])
        .unwrap();
    let after = world.view(&key(0)).unwrap();
    world.rollback_tick().unwrap();
    assert_eq!(world.tick(), 0);
    start(&mut world);
    assert_eq!(read(&world, 0), 0);
    assert_eq!(
        world
            .read(&world.view(&key(1)).unwrap(), "/nested/value")
            .unwrap(),
        2
    );
    for view in [before, after] {
        assert_eq!(
            world.read(&view, "/n").unwrap_err().code,
            "SDK_VIEW_EXPIRED"
        );
    }
}

#[test]
fn values_are_isolated_and_views_cannot_cross_worlds_or_close() {
    let mut a = world();
    let mut b = world();
    start(&mut a);
    start(&mut b);
    let view = a.view(&key(0)).unwrap();
    let mut copied = a.read(&view, "").unwrap();
    copied["n"] = json!(99);
    assert_eq!(read(&a, 0), 0);
    assert_eq!(b.read(&view, "/n").unwrap_err().code, "SDK_VIEW_EXPIRED");
    a.close();
    assert_eq!(a.read(&view, "/n").unwrap_err().code, "SDK_VIEW_EXPIRED");
    assert!(a.begin_tick(0).is_err());
    assert!(a.commit_tick().is_err());
    assert_eq!(read(&b, 0), 0);
}

#[test]
fn bounded_payloads_and_batches_reject_before_mutation() {
    let mut world = world();
    start(&mut world);
    assert_eq!(
        world
            .write_batch((0..257).map(|_| write(0, "/n", json!(1))).collect())
            .unwrap_err()
            .code,
        "SDK_BATCH_LIMIT"
    );
    assert_eq!(
        world
            .write_batch(vec![write(0, "/n", json!("x".repeat(65_536)))])
            .unwrap_err()
            .code,
        "SDK_VALUE_LIMIT"
    );
    let mut deep = json!(0);
    for _ in 0..34 {
        deep = json!([deep]);
    }
    assert_eq!(
        world
            .write_batch(vec![write(0, "/n", deep)])
            .unwrap_err()
            .code,
        "SDK_VALUE_LIMIT"
    );
    assert_eq!(read(&world, 0), 0);
    assert_eq!(world.undo_records(), 0);
}

#[test]
fn lifecycle_and_load_validation_fail_closed() {
    let mut world = world();
    assert_eq!(world.begin_tick(1).unwrap_err().code, "SDK_TICK_CONFLICT");
    assert!(world.begin_system(BTreeSet::new()).is_err());
    start(&mut world);
    assert!(world.commit_tick().is_err());
    assert!(world.begin_tick(0).is_err());
    world.end_system().unwrap();
    assert!(world.commit_tick().unwrap().is_empty());
    assert!(world.commit_tick().is_err());
    assert_eq!(world.tick(), 1);
    let data = json!({"n":0,"nested":{"value":2}});
    assert_eq!(
        ResidentComponents::open(vec![(key(0), data.clone()), (key(0), data)], CounterSchema)
            .unwrap_err()
            .code,
        "SDK_DUPLICATE_COMPONENT"
    );
    assert_eq!(
        ResidentComponents::open(vec![(key(0), json!({"n":-1}))], CounterSchema)
            .unwrap_err()
            .code,
        "SDK_SCHEMA_INVALID"
    );
}

#[test]
fn native_structure_safe_points_and_rollback_touch_only_changed_records() {
    let mut world = world();
    let original = world.snapshot();
    let objects = world.objects();
    world.begin_tick(0).unwrap();
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("fixture".into()))
        .unwrap();
    let old = world.view(&key(1)).unwrap();
    let new = ComponentKey {
        object: "fixture:new".into(),
        component: "fixture:counter".into(),
    };
    world
        .queue_structure(vec![
            StructuralChange::Spawn {
                object: new.object.clone(),
                components: vec![(new.component.clone(), json!({"n":1,"nested":{"value":2}}))],
            },
            StructuralChange::Destroy {
                object: key(1).object,
            },
        ])
        .unwrap();
    assert_eq!(world.objects(), objects);
    assert_eq!(world.read(&old, "/n").unwrap(), 0);
    assert!(world.view(&new).is_err());
    world.end_system().unwrap();
    assert_eq!(world.undo_records(), 2);
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("fixture".into()))
        .unwrap();
    assert_eq!(world.read(&old, "/n").unwrap_err().code, "SDK_VIEW_EXPIRED");
    let first = world.view(&new).unwrap();
    world
        .queue_structure(vec![StructuralChange::Remove { key: new.clone() }])
        .unwrap();
    world.end_system().unwrap();
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("fixture".into()))
        .unwrap();
    assert!(world.objects().contains(&new.object));
    world
        .queue_structure(vec![StructuralChange::Add {
            key: new.clone(),
            value: json!({"n":2,"nested":{"value":2}}),
        }])
        .unwrap();
    world.end_system().unwrap();
    world.begin_system_shared(Rc::new(BTreeSet::new())).unwrap();
    assert_eq!(
        world.read(&first, "/n").unwrap_err().code,
        "SDK_VIEW_EXPIRED"
    );
    assert_eq!(world.read(&world.view(&new).unwrap(), "/n").unwrap(), 2);
    assert_eq!(world.undo_records(), 2);
    world.rollback_tick().unwrap();
    assert_eq!(world.snapshot(), original);
    assert_eq!(world.objects(), objects);
}

#[test]
fn native_structure_invalid_batch_and_authority_preserve_pending_state() {
    let mut world = world();
    let before = world.snapshot();
    let objects = world.objects();
    start(&mut world);
    assert_eq!(
        world
            .queue_structure(vec![StructuralChange::Destroy {
                object: key(0).object
            }])
            .unwrap_err()
            .code,
        "SDK_STRUCTURE_DENIED"
    );
    world.end_system().unwrap();
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("fixture".into()))
        .unwrap();
    let invalid = world
        .queue_structure(vec![
            StructuralChange::Spawn {
                object: "fixture:new".into(),
                components: vec![],
            },
            StructuralChange::Add {
                key: ComponentKey {
                    object: "fixture:new".into(),
                    component: "fixture:counter".into(),
                },
                value: json!({"n":-1}),
            },
        ])
        .unwrap_err();
    assert_eq!(invalid.operation, Some(1));
    assert_eq!(invalid.code, "SDK_SCHEMA_INVALID");
    assert_eq!(
        world
            .queue_structure(vec![StructuralChange::Spawn {
                object: "foreign:new".into(),
                components: vec![]
            }])
            .unwrap_err()
            .code,
        "SDK_STRUCTURE_DENIED"
    );
    assert_eq!(
        world
            .queue_structure(vec![StructuralChange::Spawn {
                object: key(0).object,
                components: vec![]
            }])
            .unwrap_err()
            .code,
        "SDK_STRUCTURE_CONFLICT"
    );
    world.end_system().unwrap();
    assert!(world.commit_tick().unwrap().is_empty());
    assert_eq!(world.snapshot(), before);
    assert_eq!(world.objects(), objects);
}

#[test]
fn native_structure_queue_capacity_rejects_without_dropping_accepted_commands() {
    let mut world = world();
    let before = world.objects();
    world.begin_tick(0).unwrap();
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("fixture".into()))
        .unwrap();
    let changes = (0..256)
        .map(|i| StructuralChange::Spawn {
            object: format!("fixture:new-{i}"),
            components: vec![],
        })
        .collect();
    world.queue_structure(changes).unwrap();
    assert_eq!(
        world
            .queue_structure(vec![StructuralChange::Spawn {
                object: "fixture:excess".into(),
                components: vec![]
            }])
            .unwrap_err()
            .code,
        "SDK_STRUCTURE_LIMIT"
    );
    assert_eq!(world.objects(), before);
    world.end_system().unwrap();
    assert_eq!(world.objects().len(), 768);
    assert!(!world.objects().contains(&"fixture:excess".into()));
    assert_eq!(world.undo_records(), 0);
    world.rollback_tick().unwrap();
    assert_eq!(world.objects(), before);
}

#[test]
fn component_enabled_is_transactional_authorized_and_incremental() {
    let mut store = world();
    let k = key(0);
    start(&mut store);
    let view = store.view(&k).unwrap();
    assert!(store.component_enabled(&k).unwrap());
    store.set_component_enabled(&k, true).unwrap();
    assert_eq!(store.undo_records(), 0);
    assert!(store.read(&view, "/n").is_ok());
    store.set_component_enabled(&k, false).unwrap();
    assert!(!store.component_enabled(&k).unwrap());
    assert_eq!(
        store.read(&view, "/n").unwrap_err().code,
        "SDK_VIEW_EXPIRED"
    );
    assert_eq!(store.undo_records(), 1);
    assert_eq!(
        store
            .set_component_enabled(&key(2), false)
            .unwrap_err()
            .code,
        "SDK_WRITE_DENIED"
    );
    store.end_system().unwrap();
    let delta = store.commit_delta().unwrap();
    assert_eq!(delta.enabled, vec![(k.clone(), Some(false))]);
    assert_eq!(delta.components.len(), 1);
    let snapshot = store.typed_snapshot();
    let serialized = serde_json::to_value(&snapshot).unwrap();
    assert_eq!(serialized[0][1]["enabled"], false);
    let restored: Vec<(ComponentKey, ComponentData)> = serde_json::from_value(serialized).unwrap();
    assert_eq!(restored, snapshot);
    store.begin_tick(1).unwrap();
    store.begin_system([k.clone()].into()).unwrap();
    store.set_component_enabled(&k, true).unwrap();
    store.rollback_tick().unwrap();
    assert_eq!(store.typed_snapshot(), snapshot);
    store.begin_tick(1).unwrap();
    store.begin_system([k.clone()].into()).unwrap();
    store.set_component_enabled(&k, false).unwrap();
    store.end_system().unwrap();
    assert!(store.commit_delta().unwrap().enabled.is_empty());
}
