use super::*;
use crate::native_object_graph::ObjectState;
use serde_json::json;
mod lifecycle;
#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "fixture:engine-write/1"
    }
    fn validate_typed(
        &self,
        key: &ComponentKey,
        kind: Option<&str>,
        value: &Value,
    ) -> Result<(), String> {
        if kind.is_some_and(|kind| kind != "fixture:owned") {
            return Err("Unknown fixture component type".into());
        }
        self.validate(key, value)
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value["n"].as_u64().is_some_and(|n| n <= 10) {
            Ok(())
        } else {
            Err("bounded n required".into())
        }
    }
}
fn key(child: bool) -> ComponentKey {
    ComponentKey {
        object: if child {
            "fixture:child"
        } else {
            "fixture:root"
        }
        .into(),
        component: "fixture:value".into(),
    }
}
fn state(child: bool) -> ObjectState {
    ObjectState {
        name: "Body".into(),
        parent: child.then(|| key(false).object),
        enabled: true,
        visible: true,
        order: 0,
    }
}
fn world(owned: bool) -> ResidentComponents<Schema> {
    let world = ResidentComponents::open(
        vec![(key(false), json!({"n":0})), (key(true), json!({"n":0}))],
        Schema,
    )
    .unwrap()
    .with_object_states(
        [false, true]
            .into_iter()
            .map(|child| (key(child).object, state(child)))
            .collect(),
    )
    .unwrap();
    if owned {
        world.with_engine_owned([key(true)].into()).unwrap()
    } else {
        world
    }
}
fn write(child: bool, n: u64) -> FieldWrite {
    FieldWrite {
        key: key(child),
        pointer: "/n".into(),
        value: json!(n),
    }
}
fn guest(world: &mut ResidentComponents<Schema>) {
    world.begin_tick(0).unwrap();
    world
        .begin_system_access(
            Rc::new([key(false), key(true)].into()),
            Some("fixture".into()),
        )
        .unwrap();
}
#[test]
fn guest_cannot_bypass_engine_ownership_through_value_enable_or_structure() {
    let mut world = world(true);
    let before = world.typed_snapshot();
    guest(&mut world);
    let view = world.view(&key(true)).unwrap();
    assert_eq!(world.read(&view, "/n").unwrap(), 0);
    assert_eq!(
        world.write_batch(vec![write(true, 5)]).unwrap_err().code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    let error = world
        .write_batch(vec![write(false, 3), write(true, 5)])
        .unwrap_err();
    assert_eq!(error.code, "SDK_ENGINE_WRITE_DENIED");
    assert_eq!(error.operation, Some(1));
    assert_eq!(
        world
            .write_batch(vec![FieldWrite {
                key: key(true),
                pointer: String::new(),
                value: json!({"n":4})
            }])
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    assert_eq!(
        world
            .set_component_enabled(&key(true), false)
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    for change in [
        StructuralChange::Remove { key: key(true) },
        StructuralChange::Destroy {
            object: key(true).object,
        },
        StructuralChange::Destroy {
            object: key(false).object,
        },
    ] {
        assert_eq!(
            world.queue_structure(vec![change]).unwrap_err().code,
            "SDK_ENGINE_WRITE_DENIED"
        );
    }
    assert_eq!(world.typed_snapshot(), before);
    world.write_batch(vec![write(false, 3)]).unwrap();
    world.end_system().unwrap();
    let delta = world.commit_delta().unwrap();
    assert_eq!(delta.components.len(), 1);
    assert_eq!(delta.components[0].0, key(false));
}
#[test]
fn engine_scope_keeps_schema_limits_and_tick_rollback() {
    let mut world = world(true);
    let before = world.typed_snapshot();
    world.begin_tick(0).unwrap();
    assert_eq!(
        world
            .begin_engine_system(Rc::new([key(false)].into()))
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    world
        .begin_engine_system(Rc::new([key(true)].into()))
        .unwrap();
    assert_eq!(
        world.write_batch(vec![write(false, 3)]).unwrap_err().code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    assert!(world.write_batch(vec![write(true, 11)]).is_err());
    assert_eq!(world.typed_snapshot(), before);
    world.write_batch(vec![write(true, 4)]).unwrap();
    let view = world.view(&key(true)).unwrap();
    world.end_system().unwrap();
    world.begin_system(BTreeSet::new()).unwrap();
    assert!(world.read(&view, "/n").is_err());
    world.rollback_tick().unwrap();
    assert_eq!(world.typed_snapshot(), before);
    world.begin_tick(0).unwrap();
    world
        .begin_engine_system(Rc::new([key(true)].into()))
        .unwrap();
    world.write_batch(vec![write(true, 4)]).unwrap();
    world.end_system().unwrap();
    assert_eq!(world.commit_delta().unwrap().components[0].0, key(true));
}
#[test]
fn engine_ownership_is_cold_revision_bound_and_not_erased_by_graph_install() {
    let baseline = world(false).schema_revision().to_owned();
    let protected = world(true);
    let revision = protected.schema_revision().to_owned();
    assert_ne!(baseline, revision);
    assert_eq!(world(true).schema_revision(), revision);
    assert_ne!(
        world(false)
            .with_engine_owned([key(false)].into())
            .unwrap()
            .schema_revision(),
        revision
    );
    assert!(
        world(false)
            .with_engine_owned(
                [ComponentKey {
                    object: "fixture:missing".into(),
                    component: "fixture:value".into()
                }]
                .into()
            )
            .is_err()
    );
    assert!(protected.with_object_states(vec![]).is_err());
    assert!(world(true).with_transforms3d().is_err());
    assert!(world(true).with_spatial_index2d().is_err());
    assert!(world(true).with_spatial_index3d().is_err());
    let mut late = world(false);
    guest(&mut late);
    assert!(late.with_engine_owned([key(true)].into()).is_err());
    let empty = world(false).with_engine_owned(BTreeSet::new()).unwrap();
    assert_eq!(empty.schema_revision(), baseline);
}

#[test]
fn protected_descendants_block_physical_metadata_changes_but_allow_rename() {
    let mut world = world(true);
    guest(&mut world);
    let original = world.object_metadata().unwrap();
    let mut disabled = state(false);
    disabled.enabled = false;
    assert_eq!(
        world
            .queue_object_state(key(false).object, disabled)
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    let mut reparent = state(true);
    reparent.parent = None;
    assert_eq!(
        world
            .queue_object_state(key(true).object, reparent)
            .unwrap_err()
            .code,
        "SDK_ENGINE_WRITE_DENIED"
    );
    assert_eq!(world.object_metadata().unwrap(), original);
    let mut renamed = state(false);
    renamed.name = "Renamed".into();
    world
        .queue_object_state(key(false).object, renamed)
        .unwrap();
    world.end_system().unwrap();
    world.commit_delta().unwrap();
    assert_eq!(
        world.object_metadata().unwrap()[&key(false).object]
            .local
            .name,
        "Renamed"
    );
}
