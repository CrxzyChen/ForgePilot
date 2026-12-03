use super::*;
use serde_json::{Value, json};
use std::sync::Arc;
fn rule(width: f64, direction: &str, align: &str) -> Value {
    json!({"min_width":width,"direction":direction,"gap":12,"padding":[8,8,8,8],"align":align})
}
fn fixture() -> Value {
    let mut s = super::container_tests::fixture();
    s["nodes"][0]["layout"]["responsive"] = json!({"version":"native-ui-responsive/1","rules":[rule(600.,"column","stretch"),rule(1000.,"row","center")]});
    s
}
fn open(s: &Value, width: f64) -> RetainedLayout {
    RetainedLayout::new(
        &serde_json::to_vec(s).unwrap(),
        Rect::new(0., 0., width, 300.).unwrap(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap()
}
fn equivalent(a: &RetainedLayout) {
    let cold = a
        .layout
        .document
        .clone()
        .prepare(a.layout.viewport)
        .unwrap();
    assert_eq!(a.layout.containers, cold.containers);
    assert_eq!(a.layout.bounds, cold.bounds);
    assert_eq!(a.layout.clips, cold.clips);
    assert_eq!(a.layout.text_layouts, cold.text_layouts);
    assert_eq!(a.nodes, cold.project(&a.scroll).unwrap().nodes);
}
#[test]
fn inclusive_ordered_breakpoints_use_logical_viewport_not_container_width_or_origin() {
    let mut s = fixture();
    s["nodes"][0]["anchors_max"] = json!([0, 0]);
    s["nodes"][0]["offsets"] = json!([0, 0, 220, 300]);
    let mut a = open(&s, 599.);
    assert!(a.nodes[2].bounds.x > a.nodes[1].bounds.x);
    let original = a.layout.bounds.clone();
    for width in [600., 999.] {
        a.resize(Rect::new(0., 0., width, 300.).unwrap()).unwrap();
        assert_eq!(a.nodes[2].bounds.x, a.nodes[1].bounds.x);
        assert!(a.nodes[2].bounds.y > a.nodes[1].bounds.y);
        equivalent(&a);
    }
    a.resize(Rect::new(0., 0., 1000., 300.).unwrap()).unwrap();
    assert!(a.nodes[2].bounds.x > a.nodes[1].bounds.x);
    assert_eq!(a.nodes[1].bounds.height, 40.);
    a.resize(Rect::new(0., 0., 599., 300.).unwrap()).unwrap();
    assert_eq!(a.layout.bounds, original);
    let selection = a.layout.containers.clone();
    a.resize(Rect::new(200., 0., 599., 300.).unwrap()).unwrap();
    assert_eq!(a.layout.containers, selection);
    equivalent(&a);
}
#[test]
fn independent_nested_container_rules_and_content_updates_use_selected_allocation() {
    let mut s = fixture();
    s["nodes"][0]["layout"]["align"] = json!("start");
    let mut panel = s["nodes"][0].clone();
    panel["id"] = json!("panel");
    panel["parent"] = json!("root");
    panel["anchors_max"] = json!([0, 0]);
    panel["layout_item"] = s["nodes"][2]["layout_item"].clone();
    panel["layout"]["responsive"]["rules"] = json!([rule(800., "column", "end")]);
    s["nodes"][2] = panel;
    let mut leaf = s["nodes"][1].clone();
    leaf["id"] = json!("inner");
    leaf["parent"] = json!("panel");
    s["nodes"].as_array_mut().unwrap().push(leaf);
    s["nodes"][1]["layout_item"]["content_height"] =
        json!({"version":"native-ui-content-height/1"});
    s["nodes"][1]["layout_item"]["size"][1] = json!(0);
    s["nodes"][1]["layout_item"]["grow"] = json!(0);
    s["nodes"][1]["text"] = json!("First\nSecond\nThird");
    s["nodes"][1]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":4});
    let mut a = open(&s, 700.);
    assert!(a.layout.containers[0].unwrap().is_column());
    assert!(!a.layout.containers[2].unwrap().is_column());
    let before = a.work.unwrap();
    let parent_y = a.nodes[2].bounds.y;
    a.patch_text("a", "One".into()).unwrap();
    assert!(a.nodes[2].bounds.y < parent_y);
    assert!(a.work.unwrap().layout_nodes > before.layout_nodes);
    equivalent(&a);
    a.resize(Rect::new(0., 0., 900., 300.).unwrap()).unwrap();
    assert!(a.layout.containers[2].unwrap().is_column());
    equivalent(&a);
    a.resize(Rect::new(0., 0., 1100., 300.).unwrap()).unwrap();
    assert!(!a.layout.containers[0].unwrap().is_column());
    let siblings = a.layout.bounds[2..].to_vec();
    a.patch_text("a", "One\nTwo".into()).unwrap();
    assert_eq!(&a.layout.bounds[2..], siblings.as_slice());
    equivalent(&a);
}
#[test]
fn equal_text_dimensions_reuse_prepared_lines_across_selected_settings_and_translation() {
    let mut s = fixture();
    s["nodes"][0]["anchors_max"] = json!([0, 0]);
    s["nodes"][0]["offsets"] = json!([0, 0, 220, 100]);
    s["nodes"][0]["layout"]["responsive"]["rules"] = json!([{"min_width":600,"direction":"row","gap":10,"padding":[10,10,10,10],"align":"stretch"}]);
    s["nodes"][1]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":2});
    let mut a = open(&s, 500.);
    let old = a.layout.text_layouts[1].clone().unwrap();
    a.resize(Rect::new(10., 20., 700., 300.).unwrap()).unwrap();
    assert!(Arc::ptr_eq(
        &old,
        a.layout.text_layouts[1].as_ref().unwrap()
    ));
    equivalent(&a);
}
#[test]
fn every_branch_is_validated_even_if_unselected_with_exact_version_and_capacity() {
    let s = fixture();
    for value in [
        Value::Null,
        json!({"version":"native-ui-responsive/2","rules":[rule(600.,"column","start")]}),
        json!({"version":"native-ui-responsive/1","rules":[]}),
    ] {
        let mut bad = s.clone();
        bad["nodes"][0]["layout"]["responsive"] = value;
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err()
        );
    }
    for rules in [
        vec![rule(0., "row", "start")],
        vec![rule(1000001., "row", "start")],
        vec![rule(800., "row", "start"), rule(600., "column", "end")],
        vec![rule(600., "row", "start"), rule(600., "column", "end")],
        (1..10)
            .map(|i| rule(f64::from(i), "row", "start"))
            .collect(),
    ] {
        let mut bad = s.clone();
        bad["nodes"][0]["layout"]["responsive"]["rules"] = json!(rules);
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err()
        );
    }
    for (field, value) in [
        ("extra", json!(true)),
        ("direction", json!("grid")),
        ("gap", json!(4097)),
        ("padding", json!([0, 0, 0, -1])),
    ] {
        let mut bad = s.clone();
        bad["nodes"][0]["layout"]["responsive"]["rules"][1][field] = value;
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err()
        );
    }
    let mut bad = s;
    bad["nodes"][0]["layout"]["align"] = json!("start");
    bad["nodes"][1]["layout_item"]["content_height"] =
        json!({"version":"native-ui-content-height/1"});
    bad["nodes"][1]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":2});
    bad["nodes"][0]["layout"]["responsive"]["rules"][1]["align"] = json!("stretch");
    assert!(
        Document::parse(
            &serde_json::to_vec(&bad).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
}
#[test]
fn failed_resize_keeps_previous_selection_geometry_and_capture() {
    let mut a = open(&fixture(), 500.);
    let nodes = a.nodes.clone();
    let selected = a.layout.containers.clone();
    let viewport = a.layout.viewport;
    a.route(Input::PointerDown([20., 20.])).unwrap();
    a.work.as_mut().unwrap().layout_nodes = SAFE_INTEGER;
    assert!(a.resize(Rect::new(0., 0., 800., 300.).unwrap()).is_err());
    assert_eq!(a.nodes, nodes);
    assert_eq!(a.layout.containers, selected);
    assert_eq!(a.layout.viewport, viewport);
    assert_eq!(
        a.route(Input::PointerUp([20., 20.]))
            .unwrap()
            .0
            .activated
            .as_deref(),
        Some("a")
    );
}
#[test]
fn breakpoint_list_resize_clamps_scroll_and_keeps_semantic_navigation() {
    let mut s = fixture();
    let mut row = s["nodes"][1].clone();
    row["parent"] = json!("b");
    row["anchors_max"] = json!([1, 0]);
    row.as_object_mut().unwrap().remove("layout_item");
    s["nodes"][2]["kind"] = json!("panel");
    s["nodes"][2]["text"] = json!("");
    s["nodes"][2]["text_style"] = Value::Null;
    s["nodes"][2]["clip_children"] = json!(true);
    s["nodes"][2]["fixed_list"] = json!({"row_height":40});
    for i in 0..12 {
        row["id"] = json!(format!("row:{i}"));
        s["nodes"].as_array_mut().unwrap().push(row.clone());
    }
    let mut a = open(&s, 700.);
    let old = a.layout.max_scroll[&2];
    a.scroll("b", old).unwrap();
    a.resize(Rect::new(0., 0., 500., 300.).unwrap()).unwrap();
    assert!(a.layout.max_scroll[&2] < old);
    assert_eq!(a.scroll["b"], a.layout.max_scroll[&2]);
    equivalent(&a);
    a.route(Input::KeyDown {
        key: crate::interaction::Key::Tab,
        shift: true,
    })
    .unwrap();
    assert_eq!(a.focused(), Some("row:11"));
    let last = a.nodes.iter().find(|n| n.id == "row:11").unwrap().clipped;
    let p = [last.x + 2., last.y + 2.];
    a.route(Input::PointerDown(p)).unwrap();
    assert_eq!(
        a.route(Input::PointerUp(p)).unwrap().0.activated.as_deref(),
        Some("row:11")
    );
}
