use super::*;
use serde_json::json;
use std::cell::Cell;

thread_local! { static CLONES: Cell<usize> = const { Cell::new(0) }; }
pub(super) fn note_clone() {
    CLONES.with(|n| n.set(n.get() + 1));
}
fn clones() -> usize {
    CLONES.with(Cell::get)
}
#[derive(Debug)]
struct Validate;
impl ComponentValidator for Validate {
    fn schema_revision(&self) -> &str {
        "batch-root/1"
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
fn key(name: &str) -> ComponentKey {
    ComponentKey {
        object: format!("fixture:{name}"),
        component: "instance:state".into(),
    }
}
fn write(name: &str, pointer: &str, value: Value) -> FieldWrite {
    FieldWrite {
        key: key(name),
        pointer: pointer.into(),
        value,
    }
}
fn world() -> ResidentComponents<Validate> {
    let mut w = ResidentComponents::open(
        vec![
            (
                key("a"),
                json!({"n":0,"nested":{"x":1},"payload":"x".repeat(4096)}),
            ),
            (key("b"), json!({"n":0,"nested":{"x":1}})),
        ],
        Validate,
    )
    .unwrap();
    w.begin_tick(0).unwrap();
    w.begin_system(BTreeSet::from([key("a"), key("b")]))
        .unwrap();
    CLONES.with(|n| n.set(0));
    w
}

#[test]
fn native_batch_root_replacement_avoids_old_value_clones_and_rolls_back() {
    let mut w = world();
    w.records.get_mut(&key("a")).unwrap().enabled = false;
    let original = w.typed_snapshot();
    let bytes = w.bytes;
    let view = w.view(&key("a")).unwrap();
    for n in 1..=32 {
        w.write_batch(vec![
            write("a", "", json!({"n":n,"nested":{"x":2}})),
            write("b", "", json!({"n":n})),
            write("a", "/nested/x", json!(3)),
        ])
        .unwrap();
        assert_eq!(clones(), 0);
        assert_eq!(w.records[&key("a")].value["nested"]["x"], json!(3));
        assert_eq!(w.records[&key("a")].version, n as u64);
        assert!(!w.records[&key("a")].enabled);
        assert_eq!(w.undo_records(), 2);
    }
    assert_eq!(w.read(&view, "/n").unwrap_err().code, "SDK_VIEW_EXPIRED");
    w.rollback_tick().unwrap();
    assert_eq!(w.typed_snapshot(), original);
    assert_eq!(w.bytes, bytes);
}

#[test]
fn native_batch_root_after_subfield_preserves_order_and_one_version() {
    let mut w = world();
    w.write_batch(vec![
        write("a", "/n", json!(1)),
        write("a", "", json!({"n":2})),
        write("a", "/n", json!(3)),
    ])
    .unwrap();
    assert_eq!(clones(), 1);
    assert_eq!(w.records[&key("a")].value, json!({"n":3}));
    assert_eq!(w.records[&key("a")].version, 1);
    assert_eq!(w.undo_records(), 1);
}

#[test]
fn native_batch_root_charge_reuses_only_final_root_admission() {
    let records: Vec<_> = (0..256)
        .map(|n| (key(&n.to_string()), json!({"n":0})))
        .collect();
    let keys = records.iter().map(|(key, _)| key.clone()).collect();
    let mut many = ResidentComponents::open(records, Validate).unwrap();
    many.begin_tick(0).unwrap();
    many.begin_system(keys).unwrap();
    charge_read_tests::reset();
    many.write_batch(
        (0..256)
            .map(|n| write(&n.to_string(), "", json!({"n":n})))
            .collect(),
    )
    .unwrap();
    assert_eq!(charge_read_tests::calls(), 256);
    for n in 0..256 {
        assert_eq!(many.records[&key(&n.to_string())].value, json!({"n":n}));
    }
    let mut w = world();
    let before = w.typed_snapshot();
    let bytes = w.bytes;
    charge_read_tests::reset();
    w.write_batch((0..256).map(|n| write("a", "", json!({"n":n}))).collect())
        .unwrap();
    assert_eq!(charge_read_tests::calls(), 256);
    assert_eq!(w.records[&key("a")].version, 1);
    assert_eq!(w.records[&key("a")].value, json!({"n":255}));
    w.rollback_tick().unwrap();
    assert_eq!(w.typed_snapshot(), before);
    assert_eq!(w.bytes, bytes);

    for final_root in [false, true] {
        let mut w = world();
        let before = w.typed_snapshot();
        let bytes = w.bytes;
        let mut writes = vec![
            write("a", "", json!({"n":1,"text":"x"})),
            write("a", "/text", json!("longer")),
        ];
        if final_root {
            writes.push(write("a", "", json!({"n":2})));
        }
        charge_read_tests::reset();
        w.write_batch(writes).unwrap();
        assert_eq!(charge_read_tests::calls(), 3);
        let record = &w.records[&key("a")];
        assert_eq!(record.bytes, value_charge(&record.value).unwrap());
        assert_eq!(
            record.value,
            if final_root {
                json!({"n":2})
            } else {
                json!({"n":1,"text":"longer"})
            }
        );
        assert_eq!(record.version, 1);
        w.rollback_tick().unwrap();
        assert_eq!(w.typed_snapshot(), before);
        assert_eq!(w.bytes, bytes);
    }
}

#[test]
fn native_batch_root_charge_rejection_keeps_atomicity() {
    for oversized in [false, true] {
        let mut w = world();
        let before = w.typed_snapshot();
        let bytes = w.bytes;
        let writes = if oversized {
            vec![
                write("a", "", json!({"n":1,"text":"x".repeat(MAX_VALUE_BYTES)})),
                write("a", "", json!({"n":2})),
            ]
        } else {
            vec![
                write("a", "", json!({"n":1})),
                write("b", "", json!({"n":-1})),
            ]
        };
        let rejected = w.write_batch(writes).unwrap_err();
        assert_eq!(
            rejected.code,
            if oversized {
                "SDK_VALUE_LIMIT"
            } else {
                "SDK_SCHEMA_INVALID"
            }
        );
        assert_eq!(rejected.operation, Some(if oversized { 0 } else { 1 }));
        assert_eq!(w.typed_snapshot(), before);
        assert_eq!(w.bytes, bytes);
        assert_eq!(w.undo_records(), 0);
    }
}

#[test]
fn native_batch_root_rejects_without_partial_writes() {
    for case in 0..5 {
        let mut w = world();
        let mut writes = vec![
            write("a", "", json!({"n":1})),
            write("b", "", json!({"n":2})),
        ];
        let expected = match case {
            0 => {
                writes[1] = write("b", "", json!({"n":-1}));
                "SDK_SCHEMA_INVALID"
            }
            1 => {
                w.records.get_mut(&key("b")).unwrap().version = u64::MAX;
                "SDK_GENERATION_EXHAUSTED"
            }
            2 => {
                writes.insert(0, write("a", "/missing", json!(1)));
                "SDK_FIELD_MISSING"
            }
            3 => {
                w.scope.as_mut().unwrap().writable = Rc::new(BTreeSet::from([key("b")]));
                "SDK_WRITE_DENIED"
            }
            _ => {
                writes[1] = write(
                    "b",
                    "",
                    json!({"n":2,"payload":"x".repeat(MAX_VALUE_BYTES+1)}),
                );
                "SDK_VALUE_LIMIT"
            }
        };
        let before = w.typed_snapshot();
        let bytes = w.bytes;
        let view = w.view(&key("a")).unwrap();
        let error = w.write_batch(writes).unwrap_err();
        assert_eq!(error.code, expected, "case {case}");
        assert_eq!(
            error.operation,
            Some(if case == 2 || case == 3 { 0 } else { 1 })
        );
        assert_eq!(w.typed_snapshot(), before);
        assert_eq!(w.bytes, bytes);
        assert_eq!(w.undo_records(), 0);
        assert_eq!(w.read(&view, "/n").unwrap(), json!(0));
    }
}

#[test]
fn native_batch_candidate_keeps_last_operation_and_sorted_failure_order() {
    for invalid_a in [false, true] {
        let mut w = world();
        let original = w.typed_snapshot();
        let original_bytes = w.bytes;
        let view = w.view(&key("a")).unwrap();
        let failure = w
            .write_batch(vec![
                write("b", "", json!({"n":-1})),
                write("a", "", json!({"n":if invalid_a {-7} else {2}})),
                write("b", "", json!({"n":3})),
                write("b", "/n", json!(-2)),
            ])
            .unwrap_err();
        assert_eq!(failure.code, "SDK_SCHEMA_INVALID");
        assert_eq!(failure.key, Some(key(if invalid_a { "a" } else { "b" })));
        assert_eq!(failure.operation, Some(if invalid_a { 1 } else { 3 }));
        assert_eq!(w.typed_snapshot(), original);
        assert_eq!(w.bytes, original_bytes);
        assert_eq!(w.undo_records(), 0);
        assert_eq!(w.read(&view, "/n").unwrap(), json!(0));
    }
}
