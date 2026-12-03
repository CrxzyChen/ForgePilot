use super::*;

fn owned_key() -> ComponentKey {
    ComponentKey {
        object: "fixture:new".into(),
        component: "fixture:value".into(),
    }
}
fn spawn(value: u64) -> StructuralChange {
    StructuralChange::SpawnTyped {
        object: owned_key().object,
        components: vec![(
            owned_key().component,
            ComponentData {
                enabled: true,
                component_type: Some("fixture:owned".into()),
                value: json!({"n":value}),
            },
        )],
    }
}
fn store() -> ResidentComponents<Schema> {
    world(false)
        .with_engine_owned_types([key(true)].into(), ["fixture:owned".into()].into())
        .unwrap()
}
fn enqueue(world: &mut ResidentComponents<Schema>) {
    world
        .queue_engine_structure(
            vec![spawn(2)],
            vec![(owned_key().object, state(false))],
            [owned_key()].into(),
        )
        .unwrap();
}

#[test]
fn engine_structure_spawn_is_callback_atomic_protected_and_rollbackable() {
    let mut world = store();
    let before = world.typed_snapshot();
    let revision = world.schema_revision().to_owned();
    guest(&mut world);
    enqueue(&mut world);
    assert!(!world.records.contains_key(&owned_key()));
    assert!(!world.engine_owned.contains(&owned_key()));
    world.end_system().unwrap();
    assert!(world.engine_owned.contains(&owned_key()));
    assert_eq!(world.engine_owned_undo.len(), 1);
    world
        .begin_system_access(Rc::new([owned_key()].into()), Some("fixture".into()))
        .unwrap();
    let view = world.view(&owned_key()).unwrap();
    assert_eq!(world.read(&view, "/n").unwrap(), 2);
    assert_eq!(
        world
            .write_batch(vec![FieldWrite {
                key: owned_key(),
                pointer: "/n".into(),
                value: json!(3)
            }])
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    assert_eq!(
        world
            .queue_structure(vec![StructuralChange::Destroy {
                object: owned_key().object
            }])
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    world.end_system().unwrap();
    world
        .begin_engine_system(Rc::new([owned_key()].into()))
        .unwrap();
    world
        .write_batch(vec![FieldWrite {
            key: owned_key(),
            pointer: "/n".into(),
            value: json!(4),
        }])
        .unwrap();
    world.end_system().unwrap();
    world.rollback_tick().unwrap();
    assert_eq!(world.typed_snapshot(), before);
    assert!(!world.engine_owned.contains(&owned_key()));
    assert_eq!(world.engine_owned_undo.len(), 0);
    assert_eq!(world.schema_revision(), revision);
    guest(&mut world);
    enqueue(&mut world);
    world.end_system().unwrap();
    let delta = world.commit_delta().unwrap();
    assert_eq!(delta.objects, vec![(owned_key().object, true)]);
    assert!(world.engine_owned.contains(&owned_key()));
    assert_eq!(world.engine_owned_undo.len(), 0);
    assert_eq!(world.schema_revision(), revision);
}

#[test]
fn engine_structure_subtree_destruction_restores_authority_and_all_records() {
    let mut world = store();
    let before = world.typed_snapshot();
    guest(&mut world);
    world
        .queue_engine_structure(
            vec![StructuralChange::Destroy {
                object: key(false).object,
            }],
            vec![],
            BTreeSet::new(),
        )
        .unwrap();
    assert!(world.engine_owned.contains(&key(true)));
    world.end_system().unwrap();
    assert!(world.objects.is_empty());
    assert!(world.engine_owned.is_empty());
    assert_eq!(world.engine_owned_undo.len(), 1);
    world.rollback_tick().unwrap();
    assert_eq!(world.typed_snapshot(), before);
    assert!(world.engine_owned.contains(&key(true)));
    guest(&mut world);
    world
        .queue_engine_structure(
            vec![StructuralChange::Destroy {
                object: key(false).object,
            }],
            vec![],
            BTreeSet::new(),
        )
        .unwrap();
    world.end_system().unwrap();
    let delta = world.commit_delta().unwrap();
    assert_eq!(delta.components.len(), 2);
    assert_eq!(delta.objects.len(), 2);
    assert!(world.engine_owned.is_empty());
    assert!(world.engine_owned_undo.is_empty());
    world.begin_tick(1).unwrap();
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("fixture".into()))
        .unwrap();
    world
        .queue_structure(vec![StructuralChange::Spawn {
            object: key(true).object,
            components: vec![(key(true).component, json!({"n":1}))],
        }])
        .unwrap();
    world.end_system().unwrap();
    world.commit_delta().unwrap();
    assert!(
        !world.engine_owned.contains(&key(true)),
        "retired authority leaked into reused semantic ID"
    );
}

#[test]
fn engine_structure_rejects_incomplete_authority_schema_namespace_and_budget() {
    let mut world = store();
    guest(&mut world);
    for (changes, owned, code) in [
        (
            vec![spawn(2)],
            BTreeSet::new(),
            "SDK_ENGINE_OWNERSHIP_INVALID",
        ),
        (
            vec![spawn(2)],
            [key(true)].into(),
            "SDK_ENGINE_OWNERSHIP_INVALID",
        ),
        (vec![spawn(11)], [owned_key()].into(), "SDK_SCHEMA_INVALID"),
        (
            vec![StructuralChange::Remove { key: key(true) }],
            BTreeSet::new(),
            "SDK_ENGINE_OWNERSHIP_INVALID",
        ),
        (
            vec![StructuralChange::SpawnTyped {
                object: "other:new".into(),
                components: vec![],
            }],
            BTreeSet::new(),
            "SDK_STRUCTURE_DENIED",
        ),
    ] {
        let before = world.typed_snapshot();
        assert_eq!(
            world
                .queue_engine_structure(changes, vec![], owned)
                .unwrap_err()
                .code,
            code
        );
        assert_eq!(world.typed_snapshot(), before);
        assert_eq!(world.scope.as_ref().unwrap().pending.operations, 0);
        assert!(world.engine_owned_undo.is_empty());
    }
    let changes = (0..257)
        .map(|i| StructuralChange::SpawnTyped {
            object: format!("fixture:extra{i}"),
            components: vec![],
        })
        .collect();
    assert_eq!(
        world
            .queue_engine_structure(changes, vec![], BTreeSet::new())
            .unwrap_err()
            .code,
        "SDK_STRUCTURE_LIMIT"
    );
    assert_eq!(
        world.queue_structure(vec![spawn(2)]).unwrap_err().code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    enqueue(&mut world);
    assert_eq!(
        world
            .queue_engine_structure(vec![spawn(2)], vec![], [owned_key()].into())
            .unwrap_err()
            .code,
        "SDK_STRUCTURE_CONFLICT"
    );
    world.end_system().unwrap();
    world.commit_delta().unwrap();
    assert_eq!(world.records[&owned_key()].value, json!({"n":2}));
    world.close();
    assert!(world.engine_owned.is_empty());
    assert!(world.engine_owned_undo.is_empty());
}
