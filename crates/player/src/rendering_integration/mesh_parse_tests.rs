use crate::projection_packet::Packet;
use ai_game_rendering::draw_source::{Part, Versions};
use ai_game_rendering::native_mesh_parse_cache::*;
use serde_json::Value;
use serde_json::json;
use std::collections::BTreeMap;
use std::sync::Arc;
fn row() -> Value {
    json!({"id":"mesh:one","primitive":"mesh3d","space":"3d","tint":"#aabbcc","asset":{"projectPath":"assets/cube.glb","sourceHash":"a".repeat(64)}})
}
fn expand(parts: Vec<Arc<Part>>, tick: u64) -> (Value, Versions) {
    Packet {
        prepared: None,
        display: None,
        parts,
        order: None,
        selected: true,
        attachments: None,
        observer: None,
    }
    .expand_versioned(json!({"tick":tick,"payload":{}}))
    .unwrap()
}
fn equal(snapshot: &Value, cache: &mut Cache) -> bool {
    match (
        crate::projection::snapshot::snapshot_render_items_inner(snapshot),
        crate::projection::snapshot::snapshot_render_items_cached(snapshot, cache),
    ) {
        (Ok(a), Ok(b)) => {
            assert_eq!(format!("{a:?}"), format!("{b:?}"));
            true
        }
        (Err(a), Err(b)) => {
            assert_eq!(a, b);
            false
        }
        _ => panic!("changed parser admission"),
    }
}
fn accept(cache: &mut Cache, parts: Vec<Arc<Part>>, tick: u64) -> bool {
    let (s, v) = expand(parts, tick);
    cache.install(Some(v));
    equal(&s, cache)
}
#[test]
fn cached_draw_sharing_detaches_mutation_and_retires_with_last_consumer() {
    let part = Part::new((vec![], vec![row()]));
    let (snapshot, versions) = expand(vec![part.clone()], 1);
    let mut cache = Cache::default();
    cache.install(Some(versions));
    cache.begin();
    let first = cache
        .parse(&snapshot["payload"]["drawables"][0], 1)
        .unwrap();
    cache.finish(true);
    cache.begin();
    let mut second = cache
        .parse(&snapshot["payload"]["drawables"][0], 2)
        .unwrap();
    cache.finish(true);
    assert!(Arc::ptr_eq(&first, &second));
    let original = first.gpu.color;
    Arc::make_mut(&mut second).gpu.color[0] = 0.125;
    assert_eq!(first.gpu.color, original);
    assert!(!Arc::ptr_eq(&first, &second));
    let weak = Arc::downgrade(&first);
    let mut changed = row();
    changed["tint"] = json!("#123456");
    assert!(accept(
        &mut cache,
        vec![Part::new((vec![], vec![changed]))],
        3
    ));
    assert_eq!(first.gpu.color, original);
    assert!(weak.upgrade().is_some()); // An old drawn frame remains valid.
    drop(first);
    assert!(weak.upgrade().is_none());
    let mut invalid = row();
    invalid["asset"]["sourceHash"] = json!("invalid");
    assert!(!accept(
        &mut cache,
        vec![Part::new((vec![], vec![invalid]))],
        4
    ));
    assert!(cache.inspect_len().eq(&0));
    assert_eq!(cache.inspect_bytes(), 0);
}
#[test]
fn immutable_mesh_versions_reuse_replace_delete_and_weak_retirement() {
    let mut cache = Cache::default();
    let part = Part::new((vec![], vec![row()]));
    let weak = Arc::downgrade(&part);
    assert!(accept(&mut cache, vec![part.clone()], 1));
    assert!(accept(&mut cache, vec![part.clone()], 2));
    assert_eq!(cache.inspect_reused(), 1);
    drop(part);
    assert!(weak.upgrade().is_none()); // Cached parse does not retain source rows.
    for (field, value) in [
        ("tint", json!("#123456")),
        (
            "worldMatrix",
            json!([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1]),
        ),
        (
            "asset",
            json!({"projectPath":"assets/other.glb","sourceHash":"b".repeat(64)}),
        ),
        (
            "materialBinding",
            json!({"mode":"toon","alpha":"opaque","cutoff":0.5,"metallic":0.1,"roughness":0.7,"doubleSided":true}),
        ),
        ("roughness", json!(0.5)),
        ("visible", json!(false)),
    ] {
        let mut changed = row();
        changed[field] = value;
        assert!(accept(
            &mut cache,
            vec![Part::new((vec![], vec![changed]))],
            3
        ));
        assert_eq!(cache.inspect_reused(), 1);
    }
    assert!(cache.inspect_len().eq(&0));
    assert!(accept(&mut cache, vec![], 4));
    assert_eq!(cache.inspect_bytes(), 0);
    assert!(accept(
        &mut cache,
        vec![Part::new((vec![], vec![row()]))],
        5
    ));
    assert_eq!(cache.inspect_reused(), 1);
    cache.install(None);
    assert!(cache.inspect_len().eq(&0));
}
#[test]
fn immutable_mesh_versions_keep_errors_animation_and_untrusted_fallback() {
    let mut cache = Cache::default();
    assert!(accept(
        &mut cache,
        vec![Part::new((vec![], vec![row()]))],
        1
    ));
    for (field, value) in [
        ("worldMatrix", json!([1, 2])),
        (
            "asset",
            json!({"projectPath":"assets/cube.glb","sourceHash":"bad"}),
        ),
        (
            "animation",
            json!({"schemaVersion":crate::native_controller_presentation::BINDING}),
        ),
    ] {
        let mut r = row();
        r[field] = value;
        assert!(!accept(&mut cache, vec![Part::new((vec![], vec![r]))], 2));
        assert_eq!(cache.inspect_bytes(), 0);
    }
    let mut r = row();
    r["animation"] = json!({"schemaVersion":"1.9.0"});
    let part = Part::new((vec![], vec![r]));
    assert!(accept(&mut cache, vec![part.clone()], 3));
    assert!(accept(&mut cache, vec![part], 4));
    assert_eq!(cache.inspect_reused(), 0);
    cache.install(None);
    let snapshot = json!({"tick":5,"payload":{"drawables":[row()],"privateVersion":"forged"}});
    assert!(equal(&snapshot, &mut cache));
    assert!(equal(&snapshot, &mut cache));
    assert_eq!(cache.inspect_reused(), 0);
    assert!(cache.inspect_len().eq(&0));
}
#[test]
fn immutable_mesh_versions_duplicate_and_capacity_fall_back_without_dropping_draws() {
    let mut cache = Cache::default();
    let duplicate = Part::new((vec![], vec![row(), row()]));
    assert!(accept(&mut cache, vec![duplicate.clone()], 1));
    assert!(accept(&mut cache, vec![duplicate], 2));
    assert!(cache.inspect_len().eq(&0));
    let rows = (0..=MAX_ENTRIES)
        .map(|i| {
            let mut r = row();
            r["id"] = format!("mesh:{i}").into();
            r
        })
        .collect();
    assert!(accept(&mut cache, vec![Part::new((vec![], rows))], 3));
    assert!(cache.inspect_len().eq(&0));
    let mut large = row();
    large["id"] = json!("x".repeat(ai_game_rendering::draw_source::VERSION_BYTES));
    assert!(accept(
        &mut cache,
        vec![Part::new((vec![], vec![large]))],
        4
    ));
    assert!(cache.inspect_len().eq(&0));
}
#[test]
fn immutable_mesh_versions_attachment_projection_stays_fresh() {
    let mut r = row();
    r["objectId"] = json!("attachment:mesh0");
    let part = Part::new((vec![], vec![r]));
    let mut cache = Cache::default();
    for tick in 1..=3 {
        let mut plan=crate::native_controller_attachments::Plan::new(&json!({"version":"native-controller-attachments/1","bindings":[{"instance":"animation-instance:actor0","object":"attachment:mesh0","component":"instance:mesh","socketId":"socket:hand","localMatrix":[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]})).unwrap();
        let mut matrix = glam::DMat4::IDENTITY.to_cols_array();
        matrix[12] = tick as f64;
        plan.accept(BTreeMap::from([("attachment:mesh0".into(), matrix)]));
        let (s, v) = Packet {
            prepared: None,
            display: None,
            parts: vec![part.clone()],
            order: None,
            selected: true,
            attachments: Some(plan),
            observer: None,
        }
        .expand_versioned(json!({"tick":tick,"payload":{}}))
        .unwrap();
        assert!(v.get("mesh:one").is_none());
        assert_eq!(
            s["payload"]["drawables"][0]["worldMatrix"][12],
            json!(tick as f64)
        );
        cache.install(Some(v));
        assert!(equal(&s, &mut cache));
        assert!(cache.inspect_len().eq(&0));
    }
}
#[test]
fn immutable_mesh_versions_parsed_memory_limit_keeps_every_draw() {
    let mesh_part = |path_chars| {
        let rows = (0..MAX_ENTRIES)
            .map(|i| {
                let mut r = row();
                r["id"] = format!("mesh:{i}").into();
                r["asset"]["projectPath"] = format!("assets/{}.glb", "x".repeat(path_chars)).into();
                r
            })
            .collect();
        Part::new((vec![], rows))
    };
    // The original long-path workload reaches the delivery limit before parsing.
    assert!(matches!(
        crate::projection_packet::Drawables::new(vec![mesh_part(700)], true),
        Err(code) if code == "NATIVE_DELIVERY_MESSAGE_BYTES"
    ));
    // The same draw count with shorter paths reaches the independent parse cache limit.
    let part = mesh_part(128);
    let mut cache = Cache::default();
    assert!(accept(&mut cache, vec![part.clone()], 1));
    assert!(cache.inspect_bytes() <= MAX_BYTES);
    assert!(!cache.inspect_len().eq(&0) && cache.inspect_len() < MAX_ENTRIES);
    assert!(accept(&mut cache, vec![part], 2));
    assert!(cache.inspect_reused() > 0 && cache.inspect_reused() < MAX_ENTRIES as u64);
}
