use super::*;
use serde_json::{Value, json};
pub(super) fn fixture() -> Value {
    let node = |id: &str, parent: Value, kind: &str| {
        json!({"id":id,"parent":parent,"kind":kind,
        "anchors_min":[0,0],"anchors_max":[0,0],"offsets":[0,0,0,0],"visible":true,"enabled":true,"clip_children":false,
        "text":if kind=="panel" {""} else {"North shore depot"},"text_style":if kind=="panel" {Value::Null}else{json!({"size":20,"align":"left"})},"image":null,"fixed_list":null})
    };
    let mut root = node("root", Value::Null, "panel");
    root["anchors_max"] = json!([1, 1]);
    root["clip_children"] = json!(true);
    root["layout"] = json!({"version":"native-ui-container/1","direction":"row","gap":10,"padding":[10,10,10,10],"align":"stretch"});
    let mut a = node("a", json!("root"), "button");
    a["layout_item"] = json!({"version":"native-ui-layout-item/1","size":[100,40],"grow":1});
    let mut b = a.clone();
    b["id"] = json!("b");
    b["layout_item"]["grow"] = json!(3);
    json!({"version":"native-ui-document/2","font":{"face":"font:noto-sans-sc","missingFace":"reject","missingGlyph":"reject"},"nodes":[root,a,b]})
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
fn row_and_column_share_source_order_weighted_space_and_cross_alignment() {
    let mut s = fixture();
    let a = open(&s, 430., 100.);
    assert_eq!(a.nodes[1].bounds, Rect::new(10., 10., 150., 80.).unwrap());
    assert_eq!(a.nodes[2].bounds, Rect::new(170., 10., 250., 80.).unwrap());
    s["nodes"][0]["layout"]["direction"] = json!("column");
    s["nodes"][0]["layout"]["align"] = json!("center");
    let b = open(&s, 220., 310.);
    assert_eq!(b.nodes[1].bounds, Rect::new(60., 10., 100., 90.).unwrap());
    assert_eq!(b.nodes[2].bounds, Rect::new(60., 110., 100., 190.).unwrap());
    s["nodes"][0]["layout"]["align"] = json!("end");
    assert_eq!(open(&s, 220., 310.).nodes[1].bounds.x, 110.);
}
#[test]
fn undersized_and_zero_containers_clip_without_negative_geometry_or_invisible_hit() {
    let s = fixture();
    let mut a = open(&s, 150., 100.);
    assert_eq!(a.nodes[2].bounds, Rect::new(120., 10., 100., 80.).unwrap());
    assert_eq!(a.nodes[2].clipped, Rect::new(120., 10., 30., 80.).unwrap());
    a.route(Input::PointerDown([160., 20.])).unwrap();
    assert_eq!(
        a.route(Input::PointerUp([160., 20.])).unwrap().0.activated,
        None
    );
    a.route(Input::PointerDown([140., 20.])).unwrap();
    assert_eq!(
        a.route(Input::PointerUp([140., 20.]))
            .unwrap()
            .0
            .activated
            .as_deref(),
        Some("b")
    );
    a.resize(Rect::new(0., 0., 0., 0.).unwrap()).unwrap();
    assert!(
        a.nodes
            .iter()
            .all(|n| n.clipped.width == 0. || n.clipped.height == 0.)
    );
}
#[test]
fn nested_containers_reflow_text_only_for_changed_available_dimensions() {
    let mut s = fixture();
    let mut child = s["nodes"][1].clone();
    child["id"] = json!("nested");
    child["parent"] = json!("a");
    child["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":3});
    child["text"] =
        json!("North shore depot delivering shipments through the forest every morning");
    s["nodes"][1]["kind"] = json!("panel");
    s["nodes"][1]["text"] = json!("");
    s["nodes"][1]["text_style"] = Value::Null;
    s["nodes"][1]["clip_children"] = json!(true);
    s["nodes"][1]["layout"] = s["nodes"][0]["layout"].clone();
    s["nodes"].as_array_mut().unwrap().push(child);
    let mut a = open(&s, 430., 120.);
    let old = a.layout.text_layouts[3].clone().unwrap();
    assert_eq!(a.nodes[3].bounds.width, 130.); // nested padding removed once
    a.resize(Rect::new(5., 5., 430., 120.).unwrap()).unwrap();
    assert!(std::sync::Arc::ptr_eq(
        &old,
        a.layout.text_layouts[3].as_ref().unwrap()
    ));
    a.resize(Rect::new(0., 0., 830., 120.).unwrap()).unwrap();
    assert_eq!(a.nodes[3].bounds.width, 230.);
    assert!(!std::sync::Arc::ptr_eq(
        &old,
        a.layout.text_layouts[3].as_ref().unwrap()
    ));
}
#[test]
fn state_changes_keep_slots_and_no_geometry_work_and_resize_failure_is_atomic() {
    let mut a = open(&fixture(), 430., 100.);
    let before = a.layout.bounds.clone();
    let work = a.work.unwrap().layout_nodes;
    a.patch_states([(
        "a",
        crate::session::StatePatch {
            visible: Some(false),
            enabled: Some(false),
            text: None,
        },
    )])
    .unwrap();
    assert_eq!(a.layout.bounds, before);
    assert_eq!(a.work.unwrap().layout_nodes, work);
    let nodes = a.nodes.clone();
    let viewport = a.layout.viewport;
    a.work.as_mut().unwrap().layout_nodes = SAFE_INTEGER;
    assert!(a.resize(Rect::new(0., 0., 500., 100.).unwrap()).is_err());
    assert_eq!(a.nodes, nodes);
    assert_eq!(a.layout.viewport, viewport);
    assert_eq!(a.layout.bounds, before);
    assert!(a.resize(viewport).unwrap().updates.is_empty());
}
#[test]
fn exact_source_grammar_rejects_unknown_null_invalid_ownership_and_ambiguous_positions() {
    let s = fixture();
    for (idx, key, value) in [
        (0, "layout", Value::Null),
        (1, "layout_item", Value::Null),
        (0, "clip_children", json!(false)),
        (1, "offsets", json!([1, 0, 0, 0])),
        (1, "anchors_max", json!([1, 0])),
        (1, "parent", Value::Null),
        (0, "fixed_list", json!({"row_height":20})),
    ] {
        let mut bad = s.clone();
        bad["nodes"][idx][key] = value;
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err(),
            "{key}"
        );
    }
    for (idx, field, key, value) in [
        (0, "layout", "version", json!("native-ui-container/2")),
        (0, "layout", "gap", json!(-1)),
        (0, "layout", "padding", json!([0, 0, 4097, 0])),
        (0, "layout", "extra", json!(true)),
        (0, "layout", "direction", json!("grid")),
        (1, "layout_item", "grow", json!(101)),
        (1, "layout_item", "size", json!([1000001, 1])),
        (1, "layout_item", "extra", json!(true)),
    ] {
        let mut bad = s.clone();
        bad["nodes"][idx][field][key] = value;
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err(),
            "{field}.{key}"
        );
    }
    let mut bad = s.clone();
    bad["nodes"][1]
        .as_object_mut()
        .unwrap()
        .remove("layout_item");
    assert!(
        Document::parse(
            &serde_json::to_vec(&bad).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
    let mut bad = s;
    bad["nodes"][0].as_object_mut().unwrap().remove("layout");
    assert!(
        Document::parse(
            &serde_json::to_vec(&bad).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
}
#[test]
fn fixed_list_allocation_preserves_its_own_row_grammar_and_scroll() {
    let mut s = fixture();
    s["nodes"][1]["kind"] = json!("panel");
    s["nodes"][1]["text"] = json!("");
    s["nodes"][1]["text_style"] = Value::Null;
    s["nodes"][1]["clip_children"] = json!(true);
    s["nodes"][1]["fixed_list"] = json!({"row_height":40});
    for i in 0..5 {
        let mut row = s["nodes"][2].clone();
        row["id"] = json!(format!("row:{i}"));
        row["parent"] = json!("a");
        row["anchors_max"] = json!([1, 0]);
        row.as_object_mut().unwrap().remove("layout_item");
        s["nodes"].as_array_mut().unwrap().push(row);
    }
    let mut a = open(&s, 430., 100.);
    assert_eq!(
        a.nodes
            .iter()
            .find(|n| n.id == "row:0")
            .unwrap()
            .bounds
            .width,
        150.
    );
    a.scroll("a", 80.).unwrap();
    assert!(a.nodes.iter().any(|n| n.id == "row:2"));
    s["nodes"][3]["layout"] = s["nodes"][0]["layout"].clone();
    assert!(
        Document::parse(
            &serde_json::to_vec(&s).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
}
#[test]
fn derived_geometry_capacity_still_rejects_the_whole_layout() {
    let mut s = fixture();
    let base = s["nodes"][1].clone();
    s["nodes"].as_array_mut().unwrap().truncate(1);
    for i in 0..1100 {
        let mut n = base.clone();
        n["id"] = json!(format!("n:{i}"));
        n["layout_item"]["size"] = json!([1000000, 20]);
        s["nodes"].as_array_mut().unwrap().push(n);
    }
    let doc = Document::parse(
        &serde_json::to_vec(&s).unwrap(),
        ai_game_text::select_metrics,
    )
    .unwrap();
    assert!(doc.prepare(Rect::new(0., 0., 100., 100.).unwrap()).is_err());
}
