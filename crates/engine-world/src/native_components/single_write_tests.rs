use super::*;
use serde_json::json;
use std::cell::Cell;

thread_local! { static STAGING: Cell<usize> = const { Cell::new(0) }; }
pub(super) fn note_staging() {
    STAGING.with(|n| n.set(n.get() + 1));
}

#[derive(Debug)]
struct Validate;
impl ComponentValidator for Validate {
    fn schema_revision(&self) -> &str {
        "single-write-test/1"
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value
            .get("n")
            .and_then(Value::as_i64)
            .is_some_and(|n| n >= 0)
        {
            Ok(())
        } else {
            Err("nonnegative n required".into())
        }
    }
}
fn key() -> ComponentKey {
    ComponentKey {
        object: "fixture:0".into(),
        component: "instance:state".into(),
    }
}
fn write(pointer: &str, value: Value) -> FieldWrite {
    FieldWrite {
        key: key(),
        pointer: pointer.into(),
        value,
    }
}
fn world() -> ResidentComponents<Validate> {
    let mut world =
        ResidentComponents::open(vec![(key(), json!({"n":0,"nested":{"x":1}}))], Validate).unwrap();
    world.begin_tick(0).unwrap();
    world.begin_system(BTreeSet::from([key()])).unwrap();
    world
}
fn equal(a: &ResidentComponents<Validate>, b: &ResidentComponents<Validate>) {
    assert_eq!(a.typed_snapshot(), b.typed_snapshot());
    assert_eq!(a.bytes, b.bytes);
    assert_eq!(a.undo_records(), b.undo_records());
    assert_eq!(
        a.records.get(&key()).map(|r| r.version),
        b.records.get(&key()).map(|r| r.version)
    );
}

#[test]
fn native_root_write_reuses_charge_and_preserves_repeated_write_rollback() {
    let mut fast = world();
    let mut reference = world();
    fast.records.get_mut(&key()).unwrap().enabled = false;
    reference.records.get_mut(&key()).unwrap().enabled = false;
    let initial = fast.typed_snapshot();
    let view = fast.view(&key()).unwrap();
    for n in 1..=64 {
        let replacement = json!({"n":n,"nested":{"array":[1,2,3],"text":"x".repeat(1024)}});
        charge_read_tests::reset();
        fast.write_single(write("", replacement.clone())).unwrap();
        assert_eq!(charge_read_tests::calls(), 1);
        charge_read_tests::reset();
        reference
            .write_batch_staged(vec![write("", replacement)])
            .unwrap();
        // The grouped path also reuses final root admission now.
        assert_eq!(charge_read_tests::calls(), 1);
        equal(&fast, &reference);
        assert_eq!(fast.undo_records(), 1);
    }
    assert_eq!(fast.read(&view, "/n").unwrap_err().code, "SDK_VIEW_EXPIRED");
    fast.rollback_tick().unwrap();
    reference.rollback_tick().unwrap();
    equal(&fast, &reference);
    assert_eq!(fast.typed_snapshot(), initial);
}

#[test]
fn native_root_write_rejections_match_staged_without_partial_changes() {
    for case in 0..5 {
        let mut fast = world();
        let mut reference = world();
        let mut replacement = json!({"n":1,"text":"x".repeat(100)});
        match case {
            0 => replacement = json!({"n":-1}),
            1 => replacement = json!({"n":1,"text":"x".repeat(20_000)}),
            2 => {
                fast.records.get_mut(&key()).unwrap().version = u64::MAX;
                reference.records.get_mut(&key()).unwrap().version = u64::MAX;
            }
            3 => {
                fast.bytes = MAX_WORLD_BYTES;
                reference.bytes = MAX_WORLD_BYTES;
            }
            _ => {
                fast.undo = None;
                reference.undo = None;
            }
        }
        let before = fast.typed_snapshot();
        let bytes = fast.bytes;
        let a = fast
            .write_single(write("", replacement.clone()))
            .unwrap_err();
        let b = reference
            .write_batch_staged(vec![write("", replacement)])
            .unwrap_err();
        assert_eq!(a, b, "case {case}");
        equal(&fast, &reference);
        assert_eq!(fast.typed_snapshot(), before);
        assert_eq!(fast.bytes, bytes);
    }
}

#[test]
fn native_single_write_matches_staged_route_and_rollback() {
    let mut fast = world();
    let mut reference = world();
    let initial = fast.snapshot();
    let view = fast.view(&key()).unwrap();
    for (pointer, value) in [
        ("/n", json!(1)),
        ("/nested/x", json!(9)),
        ("", json!({"n":2,"nested":{"x":7},"text":"longer"})),
    ] {
        fast.write_batch(vec![write(pointer, value.clone())])
            .unwrap();
        reference
            .write_batch_staged(vec![write(pointer, value)])
            .unwrap();
        equal(&fast, &reference);
    }
    assert_eq!(fast.read(&view, "/n").unwrap_err().code, "SDK_VIEW_EXPIRED");
    fast.rollback_tick().unwrap();
    reference.rollback_tick().unwrap();
    equal(&fast, &reference);
    assert_eq!(fast.snapshot(), initial);
}

#[test]
fn native_single_write_rejections_preserve_order_details_and_state() {
    for case in 0..10 {
        let mut fast = world();
        let mut reference = world();
        let mut pointer = "/n".to_string();
        let mut value = json!(1);
        let expected = match case {
            0 => {
                fast.scope = None;
                reference.scope = None;
                "SDK_LIFECYCLE_INVALID"
            }
            1 => {
                fast.scope.as_mut().unwrap().writable = Rc::new(BTreeSet::new());
                reference.scope.as_mut().unwrap().writable = Rc::new(BTreeSet::new());
                value = json!("x".repeat(20_000));
                "SDK_WRITE_DENIED"
            }
            2 => {
                value = json!("x".repeat(20_000));
                pointer = "/missing".into();
                "SDK_VALUE_LIMIT"
            }
            3 => {
                pointer = "x".repeat(4097);
                fast.records.clear();
                reference.records.clear();
                "SDK_VALUE_LIMIT"
            }
            4 => {
                fast.records.clear();
                reference.records.clear();
                "SDK_COMPONENT_MISSING"
            }
            5 => {
                pointer = "/missing".into();
                "SDK_FIELD_MISSING"
            }
            6 => {
                value = json!(-1);
                "SDK_SCHEMA_INVALID"
            }
            7 => {
                fast.records.get_mut(&key()).unwrap().version = u64::MAX;
                reference.records.get_mut(&key()).unwrap().version = u64::MAX;
                "SDK_GENERATION_EXHAUSTED"
            }
            8 => {
                fast.bytes = MAX_WORLD_BYTES;
                reference.bytes = MAX_WORLD_BYTES;
                pointer = "".into();
                value = json!({"n":1,"text":"x".repeat(100)});
                "SDK_WORLD_LIMIT"
            }
            _ => {
                fast.undo = None;
                reference.undo = None;
                "SDK_LIFECYCLE_INVALID"
            }
        };
        let before = fast.snapshot();
        let bytes = fast.bytes;
        let a = fast
            .write_batch(vec![write(&pointer, value.clone())])
            .unwrap_err();
        let b = reference
            .write_batch_staged(vec![write(&pointer, value)])
            .unwrap_err();
        assert_eq!(a.code, expected, "case {case}");
        assert_eq!(a, b, "case {case}");
        equal(&fast, &reference);
        assert_eq!(fast.snapshot(), before);
        assert_eq!(fast.bytes, bytes);
    }
    let mut fast = world();
    let view = fast.view(&key()).unwrap();
    fast.write_batch(vec![write("/n", json!(-1))]).unwrap_err();
    assert_eq!(fast.read(&view, "/n").unwrap(), json!(0));
}

#[test]
fn native_single_write_avoids_grouping_maps_for_ordinary_writes() {
    let mut fast = world();
    let mut reference = world();
    STAGING.with(|n| n.set(0));
    for n in 0..2048 {
        fast.write_batch(vec![write("/n", json!(n))]).unwrap();
    }
    assert_eq!(STAGING.with(Cell::get), 0);
    for n in 0..2048 {
        reference
            .write_batch_staged(vec![write("/n", json!(n))])
            .unwrap();
    }
    assert_eq!(STAGING.with(Cell::get), 2048);
    equal(&fast, &reference);
    assert_eq!(fast.undo_records(), 1);
    fast.end_system().unwrap();
    reference.end_system().unwrap();
    assert_eq!(
        fast.commit_delta().unwrap(),
        reference.commit_delta().unwrap()
    );
}
