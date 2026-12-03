use super::*;
use serde_json::json;
use std::cell::Cell;

thread_local! { static CHARGES: Cell<usize> = const { Cell::new(0) }; }
pub(super) fn note_charge() {
    CHARGES.with(|n| n.set(n.get() + 1));
}
pub(super) fn reset() {
    CHARGES.with(|n| n.set(0));
}
pub(super) fn calls() -> usize {
    CHARGES.with(Cell::get)
}
#[derive(Debug)]
struct Allow;
impl ComponentValidator for Allow {
    fn schema_revision(&self) -> &str {
        "batch-charge-test/1"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
}
fn key() -> ComponentKey {
    ComponentKey {
        object: "fixture:0".into(),
        component: "instance:state".into(),
    }
}
fn world(value: Value) -> ResidentComponents<Allow> {
    let mut world = ResidentComponents::open(vec![(key(), value)], Allow).unwrap();
    world.begin_tick(0).unwrap();
    world.begin_system(BTreeSet::from([key()])).unwrap();
    world
}

#[test]
fn native_batch_charge_root_subfield_write_and_rollback() {
    let initial = json!({"n":0,"text":"short"});
    let initial_bytes = value_charge(&initial).unwrap();
    let mut world = world(initial.clone());
    reset();
    for _ in 0..2048 {
        let (value, bytes) = world.read_field_charged(&key(), "").unwrap();
        assert_eq!(value, &initial);
        assert_eq!(bytes, initial_bytes);
    }
    assert_eq!(calls(), 0);
    assert_eq!(
        world.read_field_charged(&key(), "/n").unwrap(),
        (&json!(0), 32)
    );
    assert_eq!(calls(), 1);
    world
        .write_batch(vec![FieldWrite {
            key: key(),
            pointer: "/text".into(),
            value: json!("x".repeat(200)),
        }])
        .unwrap();
    reset();
    assert_eq!(
        world.read_field_charged(&key(), "").unwrap().1,
        initial_bytes + (200 - 5) * 6
    );
    assert_eq!(calls(), 0);
    world.rollback_tick().unwrap();
    world.begin_tick(0).unwrap();
    world.begin_system(BTreeSet::new()).unwrap();
    reset();
    assert_eq!(
        world.read_field_charged(&key(), "").unwrap(),
        (&initial, initial_bytes)
    );
    assert_eq!(calls(), 0);
    let missing = ComponentKey {
        object: "fixture:missing".into(),
        ..key()
    };
    assert_eq!(
        world
            .read_field_charged(&missing, &"x".repeat(4097))
            .unwrap_err()
            .code,
        "SDK_COMPONENT_MISSING"
    );
    assert_eq!(
        world
            .read_field_charged(&key(), &"x".repeat(4097))
            .unwrap_err()
            .code,
        "SDK_VALUE_LIMIT"
    );
    world.end_system().unwrap();
    assert_eq!(
        world.read_field_charged(&key(), "").unwrap_err().code,
        "SDK_LIFECYCLE_INVALID"
    );
}
