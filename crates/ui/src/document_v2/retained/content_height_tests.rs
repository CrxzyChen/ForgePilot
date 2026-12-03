use super::*;
use serde_json::{Value, json};
use std::sync::Arc;
fn fixture() -> Value {
    let mut s = super::container_tests::fixture();
    s["nodes"][0]["layout"]["align"] = json!("start");
    s["nodes"][1]["text"] = json!("First\nSecond\nThird");
    s["nodes"][1]["layout_item"]["content_height"] =
        json!({"version":"native-ui-content-height/1"});
    s["nodes"][1]["layout_item"]["size"] = json!([100, 0]);
    s["nodes"][1]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":4});
    s
}
fn open(s: &Value, w: f64, h: f64) -> RetainedLayout {
    RetainedLayout::new(
        &serde_json::to_vec(s).unwrap(),
        Rect::new(0., 0., w, h).unwrap(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap()
}
#[test]
fn actual_content_lines_empty_minimum_and_padding_determine_height() {
    let s = fixture();
    let mut a = open(&s, 430., 200.);
    assert_eq!(a.nodes[1].text_layout.as_ref().unwrap().lines, 3);
    let three = a.nodes[1].bounds.height;
    assert!(three > 40.);
    a.patch_text("a", "One".into()).unwrap();
    assert!((a.nodes[1].bounds.height * 3. - three).abs() < 0.0001);
    a.patch_text("a", "".into()).unwrap();
    assert_eq!(a.nodes[1].bounds.height, 0.);
    let mut padded = s;
    padded["nodes"][1]["text"] = json!("");
    padded["nodes"][1]["style"] = json!("ui:padded");
    padded["styles"] = json!({"version":"native-ui-styles/1","rules":{"ui:padded":{"normal":{"background":[0,0,0,1],"text":[1,1,1,1],"border":[0,0,0,0]},"border_width":0,"padding":[6,5,7,5]}}});
    assert_eq!(open(&padded, 430., 200.).nodes[1].bounds.height, 13.);
    padded["nodes"][1]["layout_item"]["size"][1] = json!(40);
    assert_eq!(open(&padded, 430., 200.).nodes[1].bounds.height, 40.);
}
#[test]
fn cross_alignment_and_viewport_reuse_measured_lines_without_reflow() {
    let mut s = fixture();
    s["nodes"][0]["layout"]["align"] = json!("center");
    let mut a = open(&s, 430., 200.);
    let display = a.layout.text_layouts[1].clone().unwrap();
    let height = a.nodes[1].bounds.height;
    assert_eq!(a.nodes[1].bounds.y, 10. + (180. - height) / 2.);
    a.resize(Rect::new(20., 30., 430., 300.).unwrap()).unwrap();
    assert!(Arc::ptr_eq(
        &display,
        a.layout.text_layouts[1].as_ref().unwrap()
    ));
    assert_eq!(a.nodes[1].bounds.y, 40. + (280. - height) / 2.);
    s["nodes"][0]["layout"]["align"] = json!("end");
    let b = open(&s, 430., 200.);
    assert_eq!(b.nodes[1].bounds.y, 190. - height);
}
#[test]
fn narrow_width_increases_height_and_source_stays_unmodified() {
    let mut s = fixture();
    s["nodes"][1]["text"] = json!("Timber depot delivering shipments through the northern forest");
    let original = s["nodes"][1]["text"].as_str().unwrap();
    let mut a = open(&s, 900., 300.);
    let old = a.nodes[1].bounds.height;
    a.resize(Rect::new(0., 0., 260., 300.).unwrap()).unwrap();
    assert!(a.nodes[1].bounds.height > old);
    assert_eq!(a.nodes[1].text, original);
    assert!(a.nodes[1].text_layout.as_ref().unwrap().truncated);
    assert_eq!(a.nodes[1].text_layout.as_ref().unwrap().lines, 4);
}
#[test]
fn text_update_touches_one_geometry_and_refreshes_hit_and_navigation() {
    let mut a = open(&fixture(), 430., 200.);
    let b = a.nodes[2].clone();
    let before = a.work.unwrap();
    a.patch_text("a", "One".into()).unwrap();
    assert_eq!(a.nodes[2], b);
    assert_eq!(a.work.unwrap().layout_nodes, before.layout_nodes + 1);
    assert_eq!(a.work.unwrap().state_nodes, before.state_nodes + 1);
    a.route(Input::PointerDown([20., 55.])).unwrap();
    assert_eq!(
        a.route(Input::PointerUp([20., 55.])).unwrap().0.activated,
        None
    );
    a.patch_text("a", "One\nTwo\nThree".into()).unwrap();
    a.route(Input::PointerDown([20., 55.])).unwrap();
    assert_eq!(
        a.route(Input::PointerUp([20., 55.]))
            .unwrap()
            .0
            .activated
            .as_deref(),
        Some("a")
    );
    a.patch_text("a", "".into()).unwrap();
    assert!(!a.navigation.contains(&1));
    assert!(a.navigation.contains(&2));
    let before = a.work.unwrap();
    a.patch_text("a", "".into()).unwrap();
    assert_eq!(a.work.unwrap().layout_nodes, before.layout_nodes);
}
#[test]
fn failed_text_counter_or_glyph_preserves_geometry_cache_capture_and_budgets() {
    let mut a = open(&fixture(), 430., 200.);
    a.route(Input::PointerDown([20., 55.])).unwrap();
    let bounds = a.layout.bounds.clone();
    let old = a.nodes.clone();
    let display = a.layout.text_layouts[1].clone().unwrap();
    let bytes = a.layout.display_bytes;
    assert!(a.patch_text("a", "\u{10ffff}".into()).is_err());
    a.work.as_mut().unwrap().layout_nodes = SAFE_INTEGER;
    assert!(
        a.patch_states([(
            "a",
            crate::session::StatePatch {
                text: Some("One".into()),
                visible: Some(false),
                enabled: None
            }
        )])
        .is_err()
    );
    assert_eq!(a.layout.bounds, bounds);
    assert_eq!(a.nodes, old);
    assert_eq!(a.layout.display_bytes, bytes);
    assert!(Arc::ptr_eq(
        &display,
        a.layout.text_layouts[1].as_ref().unwrap()
    ));
    assert_eq!(
        a.route(Input::PointerUp([20., 55.]))
            .unwrap()
            .0
            .activated
            .as_deref(),
        Some("a")
    );
}
#[test]
fn content_selection_rejects_ambiguous_height_owners_and_unsupported_dependencies() {
    let s = fixture();
    for value in [
        Value::Null,
        json!({"version":"native-ui-content-height/2"}),
        json!({"version":"native-ui-content-height/1","extra":1}),
    ] {
        let mut bad = s.clone();
        bad["nodes"][1]["layout_item"]["content_height"] = value;
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err()
        );
    }
    // A5.2.1 rejected columns; its source-bound executable remains the compatibility baseline.
    let mut bad = s.clone();
    bad["nodes"][0]["layout"]["align"] = json!("stretch");
    assert!(
        Document::parse(
            &serde_json::to_vec(&bad).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
    let mut bad = s.clone();
    bad["nodes"][1]["text_style"]
        .as_object_mut()
        .unwrap()
        .remove("flow");
    assert!(
        Document::parse(
            &serde_json::to_vec(&bad).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
    let mut bad = s;
    let mut child = bad["nodes"][2].clone();
    child["id"] = json!("child");
    child["parent"] = json!("a");
    child.as_object_mut().unwrap().remove("layout_item");
    bad["nodes"].as_array_mut().unwrap().push(child);
    assert!(
        Document::parse(
            &serde_json::to_vec(&bad).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
}
#[test]
fn content_geometry_and_unrelated_list_membership_share_one_atomic_commit() {
    let mut s = fixture();
    let mut list = s["nodes"][0].clone();
    list["id"] = json!("list");
    list["anchors_max"] = json!([0, 0]);
    list["offsets"] = json!([500, 0, 700, 100]);
    list.as_object_mut().unwrap().remove("layout");
    list["fixed_list"] = json!({"row_height":20});
    let mut row = s["nodes"][2].clone();
    row["id"] = json!("row");
    row["parent"] = json!("list");
    row["anchors_max"] = json!([1, 0]);
    row.as_object_mut().unwrap().remove("layout_item");
    s["nodes"].as_array_mut().unwrap().extend([list, row]);
    let mut a = open(&s, 800., 200.);
    let old = a.nodes.clone();
    let bounds = a.layout.bounds.clone();
    let patches = || {
        [
            (
                "a",
                crate::session::StatePatch {
                    text: Some("One".into()),
                    visible: None,
                    enabled: None,
                },
            ),
            (
                "list",
                crate::session::StatePatch {
                    text: None,
                    visible: Some(false),
                    enabled: None,
                },
            ),
        ]
    };
    let original = a.work.unwrap().state_nodes;
    a.work.as_mut().unwrap().state_nodes = SAFE_INTEGER;
    assert!(a.patch_states(patches()).is_err());
    assert_eq!(a.nodes, old);
    assert_eq!(a.layout.bounds, bounds);
    a.work.as_mut().unwrap().state_nodes = original;
    a.patch_states(patches()).unwrap();
    assert!(a.nodes[1].bounds.height < old[1].bounds.height);
    assert!(!a.nodes.iter().any(|n| n.id == "row"));
    assert!(!a.layout.document.source.nodes[3].visible);
}
