use super::*;
use serde_json::{Value, json};
use std::sync::Arc;

fn fixture() -> Value {
    let mut s = super::super::tests::fixture();
    s["font"]["missingGlyph"] = json!("reject");
    s["nodes"][2]["text"] = json!("Timber depot near the northern shore");
    s["nodes"][2]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":2});
    s
}
fn open(s: &Value) -> RetainedLayout {
    RetainedLayout::new(
        &serde_json::to_vec(s).unwrap(),
        Rect::new(0., 0., 1280., 720.).unwrap(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap()
}

#[test]
fn injected_metrics_follow_retained_invalidation_without_warm_measurement() {
    use ai_game_core::text::{DisplayLayout, Flow, Metrics, MissingGlyph};
    use std::sync::atomic::{AtomicUsize, Ordering};
    static CALLS: AtomicUsize = AtomicUsize::new(0);
    fn measure(
        text: &str,
        flow: Flow,
        size: f32,
        width: f64,
        height: f64,
        policy: MissingGlyph,
    ) -> Result<DisplayLayout, String> {
        CALLS.fetch_add(1, Ordering::Relaxed);
        (ai_game_text::metrics().prepare)(text, flow, size, width, height, policy)
    }
    fn select(face: &str, reject: bool) -> Result<Metrics, String> {
        Ok(Metrics {
            prepare: measure,
            ..ai_game_text::select_metrics(face, reject)?
        })
    }
    let source = serde_json::to_vec(&fixture()).unwrap();
    let mut live = RetainedLayout::new(
        &source,
        Rect::new(0., 0., 1280., 720.).unwrap(),
        true,
        select,
    )
    .unwrap();
    let cold = CALLS.load(Ordering::Relaxed);
    assert!(cold > 0);
    let lease = live.layout.text_layouts[2].clone().unwrap();
    for _ in 0..120 {
        live.resize(Rect::new(0., 0., 1280., 720.).unwrap())
            .unwrap();
        live.patch_text("row:0", live.layout.document.source.nodes[2].text.clone())
            .unwrap();
    }
    assert_eq!(CALLS.load(Ordering::Relaxed), cold);
    assert!(Arc::ptr_eq(
        &lease,
        live.layout.text_layouts[2].as_ref().unwrap()
    ));
    live.patch_text("row:0", "Changed measurement input".into())
        .unwrap();
    assert_eq!(CALLS.load(Ordering::Relaxed), cold + 1);
    assert!(!Arc::ptr_eq(
        &lease,
        live.layout.text_layouts[2].as_ref().unwrap()
    ));
}
#[test]
fn injected_face_selection_owns_availability_and_preserves_deferred_layout_errors() {
    fn select(face: &str, reject: bool) -> Result<ai_game_core::text::Metrics, String> {
        assert_eq!(face, "font:injected");
        assert!(reject);
        Ok(ai_game_text::metrics())
    }
    fn unavailable(_: &str, _: bool) -> Result<ai_game_core::text::Metrics, String> {
        Err("provider-specific failure".into())
    }
    let viewport = Rect::new(0., 0., 1280., 720.).unwrap();
    let mut source = fixture();
    source["font"]["face"] = json!("font:injected");
    let injected = Document::parse(&serde_json::to_vec(&source).unwrap(), select).unwrap();
    assert_eq!(
        injected.prepare(viewport).unwrap().text_layouts,
        open(&fixture()).layout.text_layouts
    );
    let denied = Document::parse(&serde_json::to_vec(&fixture()).unwrap(), unavailable).unwrap();
    assert!(
        matches!(denied.prepare(viewport), Err(DocumentError::InvalidLayout(id)) if id == "row:0")
    );
    let legacy = Document::parse(
        &serde_json::to_vec(&super::super::tests::fixture()).unwrap(),
        unavailable,
    )
    .unwrap();
    assert!(legacy.prepare(viewport).is_ok());
}

#[test]
fn flow_is_opt_in_exact_and_preserves_legacy_wire() {
    let s = fixture();
    let legacy = open(&super::super::tests::fixture());
    let wire = serde_json::to_value(&legacy.nodes).unwrap();
    assert!(
        wire.as_array()
            .unwrap()
            .iter()
            .all(|n| n.get("text_layout").is_none())
    );
    assert_eq!(wire[2]["text_style"], json!({"size":16.,"align":"left"}));
    let flow = open(&s);
    assert!(flow.nodes[2].text_layout.is_some());
    for value in [
        Value::Null,
        json!({"version":"native-ui-text-flow/2","wrap":"word","overflow":"clip","max_lines":2}),
        json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"clip","max_lines":0}),
        json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"clip","max_lines":257}),
        json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"clip","max_lines":2,"extra":true}),
    ] {
        let mut bad = s.clone();
        bad["nodes"][2]["text_style"]["flow"] = value;
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err()
        );
    }
}

#[test]
fn flow_requires_the_selected_font_or_an_explicit_bundled_fallback() {
    let mut s = fixture();
    s["font"]["face"] = json!("font:unavailable");
    let document = Document::parse(
        &serde_json::to_vec(&s).unwrap(),
        ai_game_text::select_metrics,
    )
    .unwrap();
    assert!(
        document
            .prepare(Rect::new(0., 0., 1280., 720.).unwrap())
            .is_err()
    );
    s["font"]["missingFace"] = json!("bundled-default");
    let fallback = open(&s);
    let selected = open(&fixture());
    assert_eq!(fallback.layout.text_layouts, selected.layout.text_layouts);
}
#[test]
fn flow_cache_survives_state_scroll_translation_and_unchanged_text() {
    let mut live = open(&fixture());
    let original = live.layout.text_layouts[2].clone().unwrap();
    live.patch_states([(
        "row:0",
        crate::session::StatePatch {
            text: None,
            visible: None,
            enabled: Some(false),
        },
    )])
    .unwrap();
    live.scroll("list", 48.).unwrap();
    live.scroll("list", 0.).unwrap();
    live.resize(Rect::new(5., 5., 1300., 730.).unwrap())
        .unwrap(); // fixed-size list, moved parent only
    live.patch_text("row:0", live.layout.document.source.nodes[2].text.clone())
        .unwrap();
    assert!(Arc::ptr_eq(
        &original,
        live.layout.text_layouts[2].as_ref().unwrap()
    ));
    live.patch_text("row:0", "Updated shipment".into()).unwrap();
    assert!(!Arc::ptr_eq(
        &original,
        live.layout.text_layouts[2].as_ref().unwrap()
    ));
    assert_eq!(
        live.nodes
            .iter()
            .find(|n| n.id == "row:0")
            .unwrap()
            .text_layout,
        live.layout.text_layouts[2]
    );
}
#[test]
fn width_changes_reflow_but_parent_clipping_does_not() {
    let mut s = fixture();
    s["nodes"][1]["anchors_max"] = json!([1, 0]);
    s["nodes"][1]["offsets"] = json!([10, 30, -10, 510]);
    let mut live = open(&s);
    let original = live.layout.text_layouts[2].clone().unwrap();
    live.resize(Rect::new(0., 0., 240., 720.).unwrap()).unwrap();
    assert!(!Arc::ptr_eq(
        &original,
        live.layout.text_layouts[2].as_ref().unwrap()
    ));
    let changed = live.layout.text_layouts[2].clone().unwrap();
    live.resize(Rect::new(0., 0., 240., 150.).unwrap()).unwrap();
    assert!(Arc::ptr_eq(
        &changed,
        live.layout.text_layouts[2].as_ref().unwrap()
    ));
    assert!(changed.truncated);
}
#[test]
fn failed_flow_and_aggregate_budget_updates_leave_source_cache_and_view_atomic() {
    let mut live = open(&fixture());
    let original = live.layout.text_layouts[2].clone().unwrap();
    let nodes = live.nodes.clone();
    let work = live.work;
    assert!(
        live.patch_states([
            (
                "row:1",
                crate::session::StatePatch {
                    text: Some("provisional".into()),
                    visible: Some(false),
                    enabled: None
                }
            ),
            (
                "row:0",
                crate::session::StatePatch {
                    text: Some("\u{10ffff}".into()),
                    visible: None,
                    enabled: None
                }
            ),
        ])
        .is_err()
    );
    assert_eq!(live.nodes, nodes);
    assert_eq!(live.work, work);
    assert!(Arc::ptr_eq(
        &original,
        live.layout.text_layouts[2].as_ref().unwrap()
    ));
    assert!(live.patch_text("row:0", "a".repeat(65536)).is_err());
    assert_eq!(live.nodes, nodes);
    // Counter exhaustion fails after private source/cache staging; journal restores both.
    live.work.as_mut().unwrap().state_nodes = super::SAFE_INTEGER;
    assert!(live.patch_text("row:0", "Candidate".into()).is_err());
    assert_eq!(live.nodes, nodes);
    assert!(Arc::ptr_eq(
        &original,
        live.layout.text_layouts[2].as_ref().unwrap()
    ));
    assert_eq!(live.layout.document.source.nodes[2].text, nodes[2].text);
}

#[test]
fn derived_capacity_counts_replacements_and_soft_breaks_across_the_whole_source() {
    let mut s = fixture();
    s["font"]["missingGlyph"] = json!("replacement");
    let mut a = s["nodes"][2].clone();
    a["parent"] = Value::Null;
    a["anchors_max"] = json!([0, 0]);
    a["offsets"] = json!([0, 0, 1000000, 20000]);
    a["text"] = json!("\u{1}".repeat(32768));
    a["text_style"]["flow"] =
        json!({"version":"native-ui-text-flow/1","wrap":"none","overflow":"clip","max_lines":256});
    let mut b = a.clone();
    b["id"] = json!("other");
    s["nodes"] = json!([a, b]);
    let exact = open(&s);
    assert_eq!(exact.text_bytes, 65536);
    assert_eq!(exact.layout.display_bytes, crate::text::DISPLAY_BYTES_LIMIT);
    for n in s["nodes"].as_array_mut().unwrap() {
        n["offsets"] = json!([0, 0, 8192, 20000]);
        n["text_style"]["flow"]["wrap"] = json!("grapheme");
    }
    let admitted = Document::parse(
        &serde_json::to_vec(&s).unwrap(),
        ai_game_text::select_metrics,
    )
    .unwrap();
    assert!(
        admitted
            .prepare(Rect::new(0., 0., 1280., 720.).unwrap())
            .is_err(),
        "derived line breaks exceed separate aggregate capacity while source still fits"
    );
}
