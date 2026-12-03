use super::*;
use crate::session::StatePatch;
use serde_json::{Value, json};
use std::sync::Arc;
fn fixture() -> Value {
    let mut s = super::container_tests::fixture();
    s["nodes"][0]["layout"]["direction"] = json!("column");
    s["nodes"][1]["layout_item"]["content_height"] =
        json!({"version":"native-ui-content-height/1"});
    s["nodes"][1]["layout_item"]["size"] = json!([100, 0]);
    s["nodes"][1]["layout_item"]["grow"] = json!(0);
    s["nodes"][1]["text"] = json!("One\nTwo\nThree");
    s["nodes"][1]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":4});
    s
}
fn open(s: &Value) -> RetainedLayout {
    RetainedLayout::new(
        &serde_json::to_vec(s).unwrap(),
        Rect::new(0., 0., 430., 300.).unwrap(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap()
}
fn text(value: &str) -> StatePatch {
    StatePatch {
        text: Some(value.into()),
        visible: None,
        enabled: None,
    }
}
fn equivalent(a: &RetainedLayout) {
    let cold = a
        .layout
        .document
        .clone()
        .prepare(a.layout.viewport)
        .unwrap();
    assert_eq!(a.layout.bounds, cold.bounds);
    assert_eq!(a.layout.clips, cold.clips);
    assert_eq!(a.layout.max_scroll, cold.max_scroll);
    assert_eq!(a.layout.intrinsic_heights, cold.intrinsic_heights);
    assert_eq!(a.layout.text_layouts, cold.text_layouts);
    assert_eq!(a.layout.display_bytes, cold.display_bytes);
    assert_eq!(a.nodes, cold.project(&a.scroll).unwrap().nodes);
}
#[test]
fn natural_height_precedes_main_axis_grow_for_all_cross_alignments() {
    for align in ["start", "center", "end", "stretch"] {
        let mut s = fixture();
        s["nodes"][0]["layout"]["align"] = json!(align);
        let mut a = open(&s);
        let height = a.layout.intrinsic_heights[1].unwrap();
        assert_eq!(a.nodes[1].bounds.height, height);
        assert_eq!(a.nodes[2].bounds.y, 20. + height);
        a.patch_text("a", "One".into()).unwrap();
        equivalent(&a);
        assert!(a.nodes[2].bounds.y < 20. + height);
        s["nodes"][1]["layout_item"]["grow"] = json!(1);
        let mut a = open(&s);
        let display = a.layout.text_layouts[1].clone().unwrap();
        assert!(a.nodes[1].bounds.height > a.layout.intrinsic_heights[1].unwrap());
        a.resize(Rect::new(0., 0., 430., 500.).unwrap()).unwrap();
        assert!(Arc::ptr_eq(
            &display,
            a.layout.text_layouts[1].as_ref().unwrap()
        ));
        equivalent(&a);
    }
}
#[test]
fn equal_intrinsic_height_reuses_siblings_and_batched_column_invalidation_is_coalesced() {
    let mut s = fixture();
    let mut c = s["nodes"][1].clone();
    c["id"] = json!("c");
    s["nodes"].as_array_mut().unwrap().push(c);
    let mut a = open(&s);
    let before = a.work.unwrap();
    let sibling = a.nodes[2].clone();
    a.patch_text("a", "New\nTwo\nThird".into()).unwrap();
    assert_eq!(a.work.unwrap().layout_nodes, before.layout_nodes);
    assert_eq!(a.nodes[2], sibling);
    let before = a.work.unwrap();
    a.patch_states([("c", text("C")), ("a", text("A"))])
        .unwrap();
    equivalent(&a);
    assert_eq!(a.work.unwrap().layout_nodes - before.layout_nodes, 4);
}
#[test]
fn nested_containers_reflow_once_and_skip_an_unrelated_large_subtree() {
    let mut s = fixture();
    let template = s["nodes"][2].clone();
    let mut nested = s["nodes"][0].clone();
    nested["id"] = json!("nested");
    nested["parent"] = json!("root");
    nested["anchors_max"] = json!([0, 0]);
    nested["layout_item"] = template["layout_item"].clone();
    nested["layout"]["padding"] = json!([2, 2, 2, 2]);
    s["nodes"][2] = nested;
    let mut c = s["nodes"][1].clone();
    c["id"] = json!("c");
    c["parent"] = json!("nested");
    s["nodes"].as_array_mut().unwrap().push(c);
    let mut d = template.clone();
    d["id"] = json!("d");
    d["parent"] = json!("nested");
    s["nodes"].as_array_mut().unwrap().push(d);
    let mut independent = s["nodes"][0].clone();
    independent["id"] = json!("independent");
    s["nodes"].as_array_mut().unwrap().push(independent);
    for i in 0..1000 {
        let mut n = template.clone();
        n["id"] = json!(format!("other:{i}"));
        n["parent"] = json!("independent");
        n["text"] = json!("");
        n["layout_item"]["size"] = json!([10, 1]);
        n["layout_item"]["grow"] = json!(0);
        s["nodes"].as_array_mut().unwrap().push(n);
    }
    let mut a = open(&s);
    let unrelated = a.layout.bounds[5..].to_vec();
    let before = a.work.unwrap();
    a.patch_states([("a", text("One")), ("c", text("Nested"))])
        .unwrap();
    equivalent(&a);
    assert_eq!(a.work.unwrap().layout_nodes - before.layout_nodes, 5);
    assert_eq!(&a.layout.bounds[5..], unrelated.as_slice());
}
fn list_fixture() -> Value {
    let mut s = fixture();
    let mut row = s["nodes"][2].clone();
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
    s
}
#[test]
fn adjacent_virtual_list_moves_clamps_scroll_and_updates_hit_and_tab() {
    let mut a = open(&list_fixture());
    let limit = a.layout.max_scroll[&2];
    a.scroll("b", limit).unwrap();
    let old_bottom = a.nodes.iter().find(|n| n.id == "row:11").unwrap().clipped;
    a.patch_text("a", "One".into()).unwrap();
    equivalent(&a);
    assert!(a.layout.max_scroll[&2] < limit);
    assert_eq!(a.scroll["b"], a.layout.max_scroll[&2]);
    let p = [old_bottom.x + 5., old_bottom.y + old_bottom.height - 2.];
    a.route(Input::PointerDown(p)).unwrap();
    assert_eq!(
        a.route(Input::PointerUp(p)).unwrap().0.activated.as_deref(),
        Some("row:11")
    );
    a.interaction.blur();
    a.route(Input::KeyDown {
        key: crate::interaction::Key::Tab,
        shift: true,
    })
    .unwrap();
    assert_eq!(a.focused(), Some("row:11"));
    a.patch_states([
        ("a", text("One\nTwo\nThree\nFour")),
        (
            "b",
            StatePatch {
                text: None,
                visible: Some(false),
                enabled: None,
            },
        ),
    ])
    .unwrap();
    equivalent(&a);
    assert!(!a.nodes.iter().any(|n| n.id == "row:11"));
}
#[test]
fn reflow_failure_restores_all_caches_offsets_source_and_capture() {
    let mut source = list_fixture();
    source["nodes"][14]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":1});
    let mut a = open(&source);
    a.scroll("b", a.layout.max_scroll[&2]).unwrap();
    let p = [15., 15.];
    a.route(Input::PointerDown(p)).unwrap();
    let nodes = a.nodes.clone();
    let bounds = a.layout.bounds.clone();
    let clips = a.layout.clips.clone();
    let heights = a.layout.intrinsic_heights.clone();
    let limits = a.layout.max_scroll.clone();
    let scroll = a.scroll.clone();
    let display = a.layout.text_layouts[1].clone().unwrap();
    let bytes = a.layout.display_bytes;
    let previous = a.work.unwrap();
    a.work.as_mut().unwrap().layout_nodes = SAFE_INTEGER;
    assert!(
        a.patch_states([("a", text("One")), ("row:11", text("Last"))])
            .is_err()
    );
    assert_eq!(a.nodes, nodes);
    assert_eq!(a.layout.bounds, bounds);
    assert_eq!(a.layout.clips, clips);
    assert_eq!(a.layout.intrinsic_heights, heights);
    assert_eq!(a.layout.max_scroll, limits);
    assert_eq!(a.scroll, scroll);
    assert_eq!(a.layout.display_bytes, bytes);
    assert!(Arc::ptr_eq(
        &display,
        a.layout.text_layouts[1].as_ref().unwrap()
    ));
    a.work = Some(previous);
    assert!(
        a.patch_states([("a", text("One")), ("row:11", text("\u{10ffff}"))])
            .is_err()
    );
    equivalent(&a);
    assert_eq!(
        a.route(Input::PointerUp(p)).unwrap().0.activated.as_deref(),
        Some("a")
    );
}
#[test]
fn reflow_clips_overflow_and_releases_moved_button_capture_at_old_position() {
    let mut s = fixture();
    s["nodes"][2]["layout_item"]["grow"] = json!(0);
    s["nodes"][0]["anchors_max"] = json!([0, 0]);
    s["nodes"][0]["offsets"] = json!([0, 0, 430, 100]);
    s["nodes"][1]["text"] = json!("One");
    let mut a = open(&s);
    let y = a.nodes[2].bounds.y + 5.;
    a.route(Input::PointerDown([15., y])).unwrap();
    a.patch_text("a", "One\nTwo\nThree\nFour".into()).unwrap();
    equivalent(&a);
    assert_eq!(
        a.route(Input::PointerUp([15., y])).unwrap().0.activated,
        None
    );
    assert!(a.nodes[2].clipped.height < a.nodes[2].bounds.height);
}
#[test]
fn incremental_coordinate_overflow_rejects_before_installing_source_or_geometry() {
    let mut s = fixture();
    s["nodes"][0]["anchors_max"] = json!([0, 0]);
    s["nodes"][0]["offsets"] = json!([0, 999999900, 430, 1000000000]);
    s["nodes"][1]["text"] = json!("");
    s["nodes"][2]["layout_item"]["grow"] = json!(0);
    let mut a = open(&s);
    let old = a.nodes.clone();
    let clips = a.layout.clips.clone();
    let count = a.work;
    assert!(a.patch_text("a", "One\nTwo\nThree\nFour".into()).is_err());
    assert_eq!(a.nodes, old);
    assert_eq!(a.layout.clips, clips);
    assert_eq!(a.work, count);
    equivalent(&a);
}
