use super::*;
use crate::native_components::{ComponentData, FieldWrite, StructuralChange};
use serde_json::{Value, json};
use std::rc::Rc;

#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "query-test/1"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
    fn validate_typed(&self, _: &ComponentKey, _: Option<&str>, _: &Value) -> Result<(), String> {
        Ok(())
    }
}
fn key(i: usize) -> ComponentKey {
    ComponentKey {
        object: format!("obj:o{i:04}"),
        component: "instance:n".into(),
    }
}
fn data(kind: &str) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value: json!({"n":0}),
    }
}
fn world() -> ResidentComponents<Schema> {
    ResidentComponents::open_typed(
        (0..2048).map(|i| key(i).object).collect(),
        (0..2048)
            .map(|i| {
                (
                    key(i),
                    data(if i % 400 == 0 && i < 2000 {
                        "type:rare"
                    } else {
                        "type:common"
                    }),
                )
            })
            .collect(),
        Schema,
    )
    .unwrap()
}
fn begin(w: &mut ResidentComponents<Schema>) {
    w.begin_system_access(Rc::new(BTreeSet::new()), Some("obj".into()))
        .unwrap();
}
fn compare(w: &ResidentComponents<Schema>) {
    for kind in ["type:rare", "type:common", "type:missing"] {
        let expected = w
            .typed_snapshot()
            .into_iter()
            .filter(|(_, r)| r.component_type.as_deref() == Some(kind))
            .map(|(k, _)| k)
            .collect::<Vec<_>>();
        let mut actual = Vec::new();
        let mut after = None;
        loop {
            let page = w.query_components(kind, after.as_ref(), 47).unwrap();
            actual.extend(page.keys);
            after = page.next;
            if after.is_none() {
                break;
            }
        }
        assert_eq!(actual, expected);
    }
}

#[test]
fn typed_query_is_bounded_indexed_and_returns_independent_pages() {
    let mut w = world();
    w.begin_tick(0).unwrap();
    begin(&mut w);
    let before = w.query_work();
    let mut page = w.query_components("type:rare", None, 256).unwrap();
    assert_eq!(page.keys, (0..5).map(|i| key(i * 400)).collect::<Vec<_>>());
    assert_eq!(page.next, None);
    let full_visits = w.query_work().candidates_visited - before.candidates_visited;
    assert_eq!(full_visits, 5);
    let before = w.query_work();
    let first = w.query_components("type:rare", None, 2).unwrap();
    let page_visits = w.query_work().candidates_visited - before.candidates_visited;
    assert_eq!(page_visits, 3);
    println!(
        "query work: {}",
        json!({"records":w.records.len(),"matching":page.keys.len(),"full_visits":full_visits,"page_limit":2,"page_visits":page_visits})
    );
    assert_eq!(first.next, Some(key(400)));
    assert_eq!(
        w.query_components("type:rare", first.next.as_ref(), 2)
            .unwrap()
            .keys,
        vec![key(800), key(1200)]
    );
    page.keys[0].object = "obj:mutated".into();
    assert_eq!(
        w.query_components("type:rare", None, 1).unwrap().keys,
        vec![key(0)]
    );
    let before = w.query_work();
    assert!(
        w.query_components("type:missing", None, 256)
            .unwrap()
            .keys
            .is_empty()
    );
    assert_eq!(w.query_work(), before);
    w.set_component_enabled(&key(0), false).unwrap();
    w.write_batch(vec![FieldWrite {
        key: key(0),
        pointer: "/n".into(),
        value: json!(1),
    }])
    .unwrap();
    assert_eq!(w.query_work().index_updates, before.index_updates);
    compare(&w);
    w.rollback_tick().unwrap();
    assert_eq!(w.query_work().index_updates, before.index_updates);
}

#[test]
fn typed_query_tracks_safe_points_rollback_restore_and_close() {
    let mut w = world();
    let initial = w.typed_snapshot();
    w.begin_tick(0).unwrap();
    begin(&mut w);
    let before = w.query_components("type:rare", None, 256).unwrap();
    let new_key = ComponentKey {
        object: key(1).object,
        component: "instance:extra".into(),
    };
    w.queue_structure(vec![
        StructuralChange::Remove { key: key(0) },
        StructuralChange::AddTyped {
            key: new_key.clone(),
            data: data("type:rare"),
        },
    ])
    .unwrap();
    assert_eq!(w.query_components("type:rare", None, 256).unwrap(), before);
    w.end_system().unwrap();
    begin(&mut w);
    compare(&w);
    assert!(
        w.query_components("type:rare", None, 256)
            .unwrap()
            .keys
            .contains(&new_key)
    );
    // Deleted cursor is still a lexical boundary, not a retained storage handle.
    assert_eq!(
        w.query_components("type:rare", Some(&key(0)), 1)
            .unwrap()
            .keys,
        vec![new_key]
    );
    w.queue_structure(vec![
        StructuralChange::Destroy {
            object: key(400).object,
        },
        StructuralChange::SpawnTyped {
            object: "obj:new".into(),
            components: vec![("instance:n".into(), data("type:rare"))],
        },
    ])
    .unwrap();
    w.end_system().unwrap();
    begin(&mut w);
    compare(&w);
    w.rollback_tick().unwrap();
    assert_eq!(w.typed_snapshot(), initial);
    w.begin_tick(0).unwrap();
    begin(&mut w);
    compare(&w);
    w.end_system().unwrap();
    w.commit_delta().unwrap();
    let mut restored =
        ResidentComponents::open_typed(w.objects(), w.typed_snapshot(), Schema).unwrap();
    restored.begin_tick(0).unwrap();
    begin(&mut restored);
    compare(&restored);
    restored.close();
    assert!(restored.type_index.members.is_empty());
    assert_eq!(
        restored
            .query_components("type:rare", None, 1)
            .unwrap_err()
            .code,
        "SDK_VIEW_EXPIRED"
    );
}
