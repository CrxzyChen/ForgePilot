#![allow(clippy::float_cmp)] // These integer/half-pixel reference values must agree exactly.
use super::*;
use serde_json::{Value, json};

#[test]
fn shared_styles_admit_bound_references_and_reject_invalid_versions_and_budgets() {
    let mut s = fixture();
    let colors =
        json!({"background":[0.1,0.2,0.3,1],"text":[1,0.8,0.6,1],"border":[0.4,0.3,0.2,1]});
    s["styles"] = json!({"version":"native-ui-styles/1","rules":{"ui:primary":{"normal":colors,"border_width":1,"padding":[2,8,2,8]}}});
    s["nodes"][0]["style"] = json!("ui:primary");
    let doc = Document::parse(
        &serde_json::to_vec(&s).unwrap(),
        ai_game_text::select_metrics,
    )
    .unwrap();
    let nodes = doc
        .prepare(Rect::new(0., 0., 1280., 720.).unwrap())
        .unwrap()
        .project(&BTreeMap::new())
        .unwrap()
        .nodes;
    assert_eq!(nodes[0].style.unwrap().padding, [2., 8., 2., 8.]);
    for (path, value) in [
        ("/styles/version", json!("native-ui-styles/2")),
        ("/nodes/0/style", json!("ui:missing")),
        ("/styles/rules/ui:primary/border_width", json!(9)),
        ("/styles/rules/ui:primary/padding", json!([0, -1, 0, 0])),
        ("/styles/rules/ui:primary/normal/text", json!([0, 0, 0, 2])),
    ] {
        let mut bad = s.clone();
        *bad.pointer_mut(path).unwrap() = value;
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err(),
            "{path}"
        );
    }
    let mut bad = s.clone();
    bad["styles"]["rules"]["ui:primary"]["opacity"] = json!(0.5);
    assert!(
        Document::parse(
            &serde_json::to_vec(&bad).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
    let rule = s["styles"]["rules"]["ui:primary"].clone();
    for i in 0..128 {
        s["styles"]["rules"][format!("ui:extra-{i}")] = rule.clone();
    }
    assert!(
        Document::parse(
            &serde_json::to_vec(&s).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
}

#[test]
fn document_theme_is_versioned_bounded_and_does_not_change_layout() {
    let source = fixture();
    let plain = Document::parse(
        &serde_json::to_vec(&source).unwrap(),
        ai_game_text::select_metrics,
    )
    .unwrap();
    let mut themed = source.clone();
    themed["theme"] = json!({"version":"native-ui-theme/1","panel":[0.02,0.03,0.01,0.95],"button":[0.1,0.08,0.03,1],"focused":[0.3,0.2,0.1,1],"text":[1,0.9,0.7,1]});
    let parsed = Document::parse(
        &serde_json::to_vec(&themed).unwrap(),
        ai_game_text::select_metrics,
    )
    .unwrap();
    assert_eq!(parsed.source_nodes().len(), plain.source_nodes().len());
    assert_eq!(parsed.theme().text, [1., 0.9, 0.7, 1.]);
    for (field, value) in [
        ("version", json!("native-ui-theme/2")),
        ("panel", json!([0, 0, 0, 2])),
        ("button", json!([1, 1, 1])),
        ("focused", json!([-1, 0, 0, 1])),
    ] {
        let mut bad = themed.clone();
        bad["theme"][field] = value;
        assert!(
            Document::parse(
                &serde_json::to_vec(&bad).unwrap(),
                ai_game_text::select_metrics
            )
            .is_err(),
            "{field}"
        );
    }
    themed["theme"]["extra"] = json!(0);
    assert!(
        Document::parse(
            &serde_json::to_vec(&themed).unwrap(),
            ai_game_text::select_metrics
        )
        .is_err()
    );
}

fn panel(id: &str, parent: Option<&str>) -> Value {
    json!({"id":id,"parent":parent,"kind":"panel","anchors_min":[0,0],"anchors_max":[1,1],
        "offsets":[0,0,0,0],"visible":true,"enabled":true,"clip_children":true,"text":"",
        "text_style":null,"image":null,"fixed_list":null})
}

pub(super) fn fixture() -> Value {
    let mut root = panel("root", None);
    root["offsets"] = json!([20, 20, -20, -20]);
    let mut list = panel("list", Some("root"));
    list["anchors_max"] = json!([0, 0]);
    list["offsets"] = json!([10, 30, 410, 510]);
    list["fixed_list"] = json!({"row_height":24});
    let mut nodes = vec![root, list];
    for i in 0..200 {
        let mut row = panel(&format!("row:{i}"), Some("list"));
        row["kind"] = json!("button");
        row["anchors_max"] = json!([1, 0]);
        row["text"] = json!(format!("菜单项目 {i}"));
        row["text_style"] = json!({"size":16,"align":"left"});
        nodes.push(row);
    }
    let mut image = panel("picture", Some("root"));
    image["kind"] = json!("image");
    image["anchors_max"] = json!([0, 0]);
    image["offsets"] = json!([500, 0, 516, 16]);
    image["image"] = json!({"resource":"image:neutral","fit":"contain"});
    nodes.push(image);
    json!({"version":"native-ui-document/2","font":{"face":"font:noto-sans-sc",
        "missingFace":"reject","missingGlyph":"replacement"},"nodes":nodes})
}

fn parse(value: &Value) -> Result<Document, DocumentError> {
    Document::parse(
        &serde_json::to_vec(value).unwrap(),
        ai_game_text::select_metrics,
    )
}
fn viewport() -> Rect {
    Rect::new(0.0, 0.0, 1280.0, 720.0).unwrap()
}
fn offsets(value: f64) -> BTreeMap<String, f64> {
    BTreeMap::from([("list".into(), value)])
}

#[test]
fn exact_v2_shapes_require_nullable_fields_and_reject_wrong_kinds() {
    let source = fixture();
    assert!(parse(&source).is_ok());
    for key in source["nodes"][0].as_object().unwrap().keys() {
        let mut bad = source.clone();
        bad["nodes"][0].as_object_mut().unwrap().remove(key);
        assert!(parse(&bad).is_err(), "omitted {key}");
    }
    for key in ["version", "font", "nodes"] {
        let mut bad = source.clone();
        bad.as_object_mut().unwrap().remove(key);
        assert!(parse(&bad).is_err(), "omitted {key}");
    }
    for (pointer, value) in [
        ("/version", json!("native-ui-document/1")),
        ("/nodes/0/text", json!("panel text")),
        ("/nodes/2/text_style", Value::Null),
        ("/nodes/2/text_style/size", json!(7.99)),
        ("/nodes/2/text_style/align", json!("justify")),
        (
            "/nodes/2/image",
            json!({"resource":"image:a","fit":"contain"}),
        ),
        ("/nodes/202/image/resource", json!("C:/image.png")),
        ("/nodes/202/image/fit", json!("cover")),
        ("/font/missingFace", json!("system")),
        ("/font/missingGlyph", json!("ignore")),
    ] {
        let mut bad = source.clone();
        *bad.pointer_mut(pointer).unwrap() = value;
        assert!(parse(&bad).is_err(), "accepted {pointer}");
    }
    for pointer in [
        "",
        "/font",
        "/nodes/0",
        "/nodes/1/fixed_list",
        "/nodes/2/text_style",
        "/nodes/202/image",
    ] {
        let mut bad = source.clone();
        bad.pointer_mut(pointer).unwrap()["extra"] = json!(true);
        assert!(parse(&bad).is_err(), "unknown field {pointer}");
    }
}

#[test]
fn v2_topology_utf8_and_list_extent_are_cold_admission_rules() {
    let source = fixture();
    for (pointer, value) in [
        ("/nodes/2/id", json!("root")),
        ("/nodes/0/parent", json!("row:0")),
        ("/nodes/2/id", json!("界".repeat(86))),
        ("/nodes/2/id", json!("bad\n")),
        ("/nodes/2/text", json!("界".repeat(21846))),
        ("/nodes/2/anchors_max", json!([1, 1])),
        ("/nodes/2/offsets", json!([0, 0, 0, 1])),
        ("/nodes/1/clip_children", json!(false)),
        ("/nodes/1/fixed_list/row_height", json!(0)),
        ("/nodes/1/fixed_list/row_height", json!(10_000_000)),
    ] {
        let mut bad = source.clone();
        *bad.pointer_mut(pointer).unwrap() = value;
        assert!(parse(&bad).is_err(), "accepted {pointer}");
    }
    let mut bad = source.clone();
    let mut nested = panel("nested", Some("row:199"));
    nested["fixed_list"] = json!({"row_height":24});
    bad["nodes"].as_array_mut().unwrap().push(nested);
    assert!(parse(&bad).is_err());
    assert!(
        Document::parse(
            &vec![b' '; 4 * 1024 * 1024 + 1],
            ai_game_text::select_metrics
        )
        .is_err()
    );
}

#[test]
fn two_hundred_rows_select_twenty_or_twenty_one_and_clamp_without_scan() {
    let layout = parse(&fixture()).unwrap().prepare(viewport()).unwrap();
    for (offset, first, last, count) in [
        (0.0, 0, 19, 20),
        (12.0, 0, 20, 21),
        (24.0, 1, 20, 20),
        (1_000_000.0, 180, 199, 20),
    ] {
        let view = layout.project(&offsets(offset)).unwrap();
        let rows: Vec<_> = view
            .nodes
            .iter()
            .filter(|node| node.kind == Kind::Button)
            .collect();
        assert_eq!(rows.len(), count);
        assert_eq!(rows[0].id, format!("row:{first}"));
        assert_eq!(rows[count - 1].id, format!("row:{last}"));
        assert_eq!(view.work.layout_nodes, count as u64 + 3);
        assert_eq!(view.work.range_selections, 1);
        assert_eq!(view.nodes.len(), count + 3);
        assert_eq!(
            view.scroll.get("list").copied().unwrap_or(0.0),
            offset.min(4320.0)
        );
        assert_eq!(
            view.nodes.last().unwrap().image.as_ref().unwrap().resource,
            "image:neutral"
        );
    }
    let view = layout.project(&offsets(12.0)).unwrap();
    let first = view.nodes.iter().find(|n| n.id == "row:0").unwrap();
    assert_eq!(first.clipped, Rect::new(30.0, 50.0, 400.0, 12.0).unwrap());
    assert!(!first.control().unwrap().bounds.contains([30.0, 49.0]));
    assert!(first.control().unwrap().bounds.contains([30.0, 50.0]));
    assert!(!first.control().unwrap().bounds.contains([30.0, 62.0]));
}

#[test]
fn fractional_clipped_rows_match_independent_full_geometry_reference() {
    let mut source = fixture();
    // A viewport edge cuts through a row. The reference enumerates *all* rows,
    // independently of list_range and the indexed selection implementation.
    source["nodes"][1]["offsets"] = json!([10, -13, 410, 467]);
    let layout = parse(&source).unwrap().prepare(viewport()).unwrap();
    for offset in [
        0.0, 0.25, 11.5, 12.0, 23.999, 24.0, 97.25, 4300.5, 4320.0, 99999.0,
    ] {
        let view = layout.project(&offsets(offset)).unwrap();
        let actual = offset.min(4320.0);
        let expected: Vec<_> = (0..200)
            .filter_map(|i| {
                let bounds =
                    Rect::new(30.0, 7.0 + f64::from(i) * 24.0 - actual, 400.0, 24.0).unwrap();
                let clip = bounds
                    .intersect(Rect::new(30.0, 20.0, 400.0, 467.0).unwrap())
                    .unwrap();
                (clip.width > 0.0 && clip.height > 0.0).then(|| (format!("row:{i}"), bounds, clip))
            })
            .collect();
        let observed: Vec<_> = view
            .nodes
            .iter()
            .filter(|n| n.kind == Kind::Button)
            .map(|n| (n.id.clone(), n.bounds, n.clipped))
            .collect();
        assert_eq!(observed, expected, "offset {offset}");
    }
}

#[test]
fn ancestor_clip_beyond_short_content_does_not_reintroduce_rows() {
    let mut source = fixture();
    source["nodes"].as_array_mut().unwrap().truncate(3);
    source["nodes"][1]["offsets"] = json!([10, -100, 410, 380]);
    let view = parse(&source)
        .unwrap()
        .prepare(viewport())
        .unwrap()
        .project(&BTreeMap::new())
        .unwrap();
    assert_eq!(view.nodes.len(), 2);
    assert_eq!(view.work.layout_nodes, 2);
    assert_eq!(view.work.range_selections, 1);
}

#[test]
fn invisible_slots_do_not_collapse_and_descendants_keep_authored_paint_order() {
    let mut source = fixture();
    source["nodes"][2]["visible"] = json!(false);
    let mut descendant = panel("row-child", Some("row:1"));
    descendant["offsets"] = json!([2, 2, -2, -2]);
    source["nodes"].as_array_mut().unwrap().push(descendant);
    let layout = parse(&source).unwrap().prepare(viewport()).unwrap();
    let view = layout.project(&offsets(12.0)).unwrap();
    let hidden = view.nodes.iter().find(|n| n.id == "row:0").unwrap();
    assert!(!hidden.visible);
    let next = view.nodes.iter().find(|n| n.id == "row:1").unwrap();
    assert_eq!(next.bounds.y, 62.0);
    assert_eq!(view.nodes.last().unwrap().id, "row-child");
    assert_eq!(
        view.nodes.last().unwrap().bounds,
        Rect::new(32.0, 64.0, 396.0, 20.0).unwrap()
    );
    assert!(
        !layout
            .project(&offsets(48.0))
            .unwrap()
            .nodes
            .iter()
            .any(|n| n.id == "row-child")
    );
}

#[test]
fn hidden_rows_are_geometry_validated_before_any_projection() {
    let mut source = fixture();
    let mut child = panel("invalid-hidden", Some("row:199"));
    child["visible"] = json!(false);
    child["offsets"] = json!([0, 0, -1000, 0]);
    source["nodes"].as_array_mut().unwrap().push(child);
    assert!(
        matches!(parse(&source).unwrap().prepare(viewport()),Err(DocumentError::InvalidLayout(id)) if id=="invalid-hidden")
    );
    let mut source = fixture();
    source["nodes"][1]["offsets"] = json!([10, 30, 410, 1_000_000_000]);
    assert!(parse(&source).unwrap().prepare(viewport()).is_err());
}

#[test]
fn rejected_offsets_do_not_mutate_source_or_previous_view() {
    let layout = parse(&fixture()).unwrap().prepare(viewport()).unwrap();
    let original = layout.project(&offsets(12.0)).unwrap();
    for offset in [-1.0, f64::NAN, f64::INFINITY, 1_000_000_001.0] {
        assert!(layout.project(&offsets(offset)).is_err());
    }
    for id in ["unknown", "root", "row:0"] {
        assert!(layout.project(&BTreeMap::from([(id.into(), 1.0)])).is_err());
    }
    assert_eq!(
        layout.project(&offsets(12.0)).unwrap().nodes,
        original.nodes
    );
    assert_eq!(layout.font().face, "font:noto-sans-sc");
}

#[test]
fn deep_non_recursive_tree_and_source_capacity_remain_bounded() {
    let mut source = fixture();
    source["nodes"] = json!(
        (0..4096)
            .map(|i| {
                let parent = (i > 0).then(|| format!("node:{}", i - 1));
                panel(&format!("node:{i}"), parent.as_deref())
            })
            .collect::<Vec<_>>()
    );
    let layout = parse(&source).unwrap().prepare(viewport()).unwrap();
    let view = layout.project(&BTreeMap::new()).unwrap();
    assert_eq!(view.nodes.len(), 4096);
    source["nodes"]
        .as_array_mut()
        .unwrap()
        .push(panel("extra", None));
    assert!(parse(&source).is_err());
}

#[test]
fn retained_scroll_delta_and_text_leaf_reuse_preserve_capture_ownership() {
    use super::retained::RetainedLayout;
    use crate::interaction::Input;
    let bytes = serde_json::to_vec(&fixture()).unwrap();
    let mut retained =
        RetainedLayout::new(&bytes, viewport(), true, ai_game_text::select_metrics).unwrap();
    assert!(
        retained
            .route_visible(Input::PointerDown([35.0, 55.0]))
            .consumed
    );
    let work = retained.work().unwrap();
    let storage = retained.nodes().as_ptr();
    let change = retained.patch_text("row:0", "更新文本".into()).unwrap();
    assert_eq!(change.updates.len(), 1);
    assert_eq!(change.updates[0].id, "row:0");
    assert!(change.removed.is_empty() && change.order.is_none());
    assert_eq!(retained.nodes().as_ptr(), storage);
    assert_eq!(retained.work().unwrap().layout_nodes, work.layout_nodes);
    assert_eq!(retained.work().unwrap().state_nodes, 1);
    assert_eq!(retained.focused(), Some("row:0"));
    let change = retained.scroll("list", 24.0).unwrap();
    assert_eq!(change.removed, vec!["row:0"]);
    assert_eq!(change.updates.len(), 20);
    assert_eq!(change.order.as_ref().unwrap().len(), 23);
    assert_eq!(change.updates.last().unwrap().id, "row:20");
    assert_eq!(retained.focused(), None);
    let release = retained.route_visible(Input::PointerUp([35.0, 55.0]));
    assert!(release.consumed);
    assert!(release.activated.is_none());
    let before = retained.work();
    for _ in 0..100 {
        assert_eq!(
            retained.scroll("list", 24.0).unwrap(),
            retained::Delta::default()
        );
    }
    assert_eq!(retained.work(), before);
    assert!(
        retained
            .patch_text("row:199", "尾部新文本".into())
            .unwrap()
            .updates
            .is_empty()
    );
    retained.scroll("list", 1_000_000.0).unwrap();
    assert_eq!(
        retained
            .nodes()
            .iter()
            .find(|n| n.id == "row:199")
            .unwrap()
            .text,
        "尾部新文本"
    );
    let before = retained.work();
    retained.scroll("list", 1_000_000.0).unwrap();
    assert_eq!(retained.work(), before);
}

#[test]
fn retained_measurement_toggle_and_rejected_text_are_state_equivalent() {
    use super::retained::RetainedLayout;
    use crate::interaction::Input;
    let bytes = serde_json::to_vec(&fixture()).unwrap();
    let mut observed =
        RetainedLayout::new(&bytes, viewport(), true, ai_game_text::select_metrics).unwrap();
    let mut plain =
        RetainedLayout::new(&bytes, viewport(), false, ai_game_text::select_metrics).unwrap();
    for retained in [&mut observed, &mut plain] {
        retained.route_visible(Input::PointerDown([35.0, 55.0]));
        let old = retained.nodes().to_vec();
        let work = retained.work();
        for (id, text) in [
            ("unknown", "bad".into()),
            ("root", "bad".into()),
            ("row:0", "界".repeat(21846)),
        ] {
            assert!(retained.patch_text(id, text).is_err());
            assert_eq!(retained.nodes(), old);
            assert_eq!(retained.work(), work);
            assert_eq!(retained.focused(), Some("row:0"));
        }
        assert_eq!(
            retained
                .route_visible(Input::PointerUp([35.0, 55.0]))
                .activated
                .as_deref(),
            Some("row:0")
        );
        retained.patch_text("row:0", "中文菜单".into()).unwrap();
        for offset in [12.0, 24.0, 800.0, 4320.0, 0.0] {
            retained.scroll("list", offset).unwrap();
        }
    }
    assert_eq!(observed.nodes(), plain.nodes());
    assert_eq!(observed.focused(), plain.focused());
    assert!(plain.work().is_none());
    assert_eq!(observed.work().unwrap().max_visible_nodes, 24);
}

#[test]
fn semantic_tab_visits_all_two_hundred_rows_reverse_wraps_and_repeats_do_not_scroll() {
    use crate::interaction::{Input, Key};
    use retained::RetainedLayout;
    let mut ui = RetainedLayout::new(
        &serde_json::to_vec(&fixture()).unwrap(),
        viewport(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap();
    for i in 0..200 {
        let before = ui.work().unwrap();
        let (routed, _) = ui
            .route(Input::KeyDown {
                key: Key::Tab,
                shift: false,
            })
            .unwrap();
        assert!(routed.consumed);
        assert_eq!(ui.focused(), Some(format!("row:{i}").as_str()));
        let node = ui
            .nodes()
            .iter()
            .find(|n| Some(n.id.as_str()) == ui.focused())
            .unwrap();
        assert!(node.clipped.height > 0.0 && node.clipped.width > 0.0);
        assert!(ui.work().unwrap().layout_nodes - before.layout_nodes <= 24);
        let work = ui.work();
        assert!(
            ui.route(Input::KeyDown {
                key: Key::Tab,
                shift: false
            })
            .unwrap()
            .0
            .consumed
        );
        assert_eq!(ui.work(), work);
        assert_eq!(ui.focused(), Some(format!("row:{i}").as_str()));
        assert!(ui.route(Input::KeyUp(Key::Tab)).unwrap().0.consumed);
    }
    ui.route(Input::KeyDown {
        key: Key::Tab,
        shift: false,
    })
    .unwrap();
    assert_eq!(ui.focused(), Some("row:0"));
    ui.route(Input::KeyUp(Key::Tab)).unwrap();
    for i in (0..200).rev() {
        ui.route(Input::KeyDown {
            key: Key::Tab,
            shift: true,
        })
        .unwrap();
        assert_eq!(ui.focused(), Some(format!("row:{i}").as_str()));
        ui.route(Input::KeyUp(Key::Tab)).unwrap();
    }
    for key in [Key::Enter, Key::Space] {
        assert!(
            ui.route(Input::KeyDown { key, shift: false })
                .unwrap()
                .0
                .consumed
        );
        assert!(
            ui.route(Input::KeyDown { key, shift: false })
                .unwrap()
                .0
                .activated
                .is_none()
        );
        assert_eq!(
            ui.route(Input::KeyUp(key)).unwrap().0.activated.as_deref(),
            Some("row:0")
        );
        assert!(ui.route(Input::KeyUp(key)).unwrap().0.activated.is_none());
    }
}

#[test]
#[allow(clippy::too_many_lines)] // One ordered capture/state/membership transaction journey.
fn atomic_state_subtrees_match_full_rebuild_and_release_hidden_list_focus() {
    use crate::{
        interaction::{Input, Key},
        session::StatePatch,
    };
    use retained::RetainedLayout;
    let mut source = fixture();
    let mut ui = RetainedLayout::new(
        &serde_json::to_vec(&source).unwrap(),
        viewport(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap();
    ui.route(Input::KeyDown {
        key: Key::Tab,
        shift: false,
    })
    .unwrap();
    ui.route(Input::KeyUp(Key::Tab)).unwrap();
    ui.route(Input::KeyDown {
        key: Key::Enter,
        shift: false,
    })
    .unwrap();
    let work = ui.work().unwrap();
    let delta = ui
        .patch_states([
            (
                "root",
                StatePatch {
                    enabled: Some(false),
                    ..StatePatch::default()
                },
            ),
            (
                "row:0",
                StatePatch {
                    text: Some("原子修改".into()),
                    enabled: Some(true),
                    ..StatePatch::default()
                },
            ),
        ])
        .unwrap();
    assert_eq!(delta.order, None);
    assert_eq!(ui.work().unwrap().layout_nodes, work.layout_nodes);
    assert_eq!(ui.work().unwrap().state_nodes - work.state_nodes, 203);
    assert_eq!(ui.focused(), None);
    let up = ui.route(Input::KeyUp(Key::Enter)).unwrap().0;
    assert!(up.consumed);
    assert!(up.activated.is_none());
    source["nodes"][0]["enabled"] = json!(false);
    source["nodes"][2]["text"] = json!("原子修改");
    assert_eq!(
        ui.nodes(),
        parse(&source)
            .unwrap()
            .prepare(viewport())
            .unwrap()
            .project(&BTreeMap::new())
            .unwrap()
            .nodes
    );
    ui.patch_states([(
        "root",
        StatePatch {
            enabled: Some(true),
            ..StatePatch::default()
        },
    )])
    .unwrap();
    ui.route(Input::KeyDown {
        key: Key::Tab,
        shift: false,
    })
    .unwrap();
    ui.route(Input::KeyUp(Key::Tab)).unwrap();
    assert_eq!(ui.focused(), Some("row:0"));
    let before = ui.work().unwrap();
    let hide = ui
        .patch_states([(
            "list",
            StatePatch {
                visible: Some(false),
                ..StatePatch::default()
            },
        )])
        .unwrap();
    assert_eq!(hide.removed.len(), 20);
    assert_eq!(ui.nodes().len(), 3);
    assert!(hide.order.is_some());
    assert_eq!(ui.work().unwrap().layout_nodes - before.layout_nodes, 1);
    assert_eq!(ui.focused(), None);
    assert!(
        !ui.route(Input::KeyDown {
            key: Key::Tab,
            shift: false
        })
        .unwrap()
        .0
        .consumed
    );
    ui.route(Input::KeyUp(Key::Tab)).unwrap();
    let before = ui.work().unwrap();
    ui.patch_states([
        (
            "row:0",
            StatePatch {
                visible: Some(false),
                ..StatePatch::default()
            },
        ),
        (
            "list",
            StatePatch {
                visible: Some(true),
                ..StatePatch::default()
            },
        ),
    ])
    .unwrap();
    assert_eq!(ui.work().unwrap().layout_nodes - before.layout_nodes, 21);
    ui.route(Input::KeyDown {
        key: Key::Tab,
        shift: false,
    })
    .unwrap();
    assert_eq!(ui.focused(), Some("row:1"));
}

#[test]
#[allow(clippy::too_many_lines)] // Keep all rejection and final-state budget assertions together.
fn batch_invalid_late_fields_preserve_source_capture_counters_and_text_reservations() {
    use crate::{interaction::Input, session::StatePatch};
    use retained::RetainedLayout;
    let bytes = serde_json::to_vec(&fixture()).unwrap();
    let mut ui =
        RetainedLayout::new(&bytes, viewport(), true, ai_game_text::select_metrics).unwrap();
    ui.route(Input::PointerDown([35.0, 55.0])).unwrap();
    let before = ui.nodes().to_vec();
    let work = ui.work();
    for (id, patch) in [
        (
            "missing",
            StatePatch {
                visible: Some(false),
                ..StatePatch::default()
            },
        ),
        (
            "row:0",
            StatePatch {
                visible: Some(false),
                ..StatePatch::default()
            },
        ),
        (
            "picture",
            StatePatch {
                text: Some("invalid".into()),
                ..StatePatch::default()
            },
        ),
        (
            "row:1",
            StatePatch {
                text: Some("x".repeat(65536)),
                ..StatePatch::default()
            },
        ),
    ] {
        assert!(
            ui.patch_states([
                (
                    "row:0",
                    StatePatch {
                        text: Some("must rollback".into()),
                        ..StatePatch::default()
                    }
                ),
                (id, patch)
            ])
            .is_err()
        );
        assert_eq!(ui.nodes(), before);
        assert_eq!(ui.work(), work);
        assert_eq!(ui.focused(), Some("row:0"));
    }
    assert_eq!(
        ui.route(Input::PointerUp([35.0, 55.0]))
            .unwrap()
            .0
            .activated
            .as_deref(),
        Some("row:0")
    );
    // Final-state capacity is independent of input ordering/transient sum.
    ui.patch_text("row:0", "x".repeat(60000)).unwrap();
    ui.patch_states([
        (
            "row:1",
            StatePatch {
                text: Some("y".repeat(60000)),
                ..StatePatch::default()
            },
        ),
        (
            "row:0",
            StatePatch {
                text: Some(String::new()),
                ..StatePatch::default()
            },
        ),
    ])
    .unwrap();
    assert_eq!(
        ui.nodes()
            .iter()
            .find(|n| n.id == "row:1")
            .unwrap()
            .text
            .len(),
        60000
    );
    let before = ui.work().unwrap();
    let storage = ui.nodes().as_ptr();
    ui.patch_states([(
        "row:1",
        StatePatch {
            text: Some("短文本".into()),
            ..StatePatch::default()
        },
    )])
    .unwrap();
    assert_eq!(ui.work().unwrap().state_nodes - before.state_nodes, 1);
    assert_eq!(ui.work().unwrap().layout_nodes, before.layout_nodes);
    assert_eq!(ui.nodes().as_ptr(), storage);
}

#[test]
fn resize_and_wheel_preserve_patched_state_and_reject_bad_viewports_atomically() {
    use crate::interaction::Input;
    use retained::RetainedLayout;
    let mut source = fixture();
    let mut ui = RetainedLayout::new(
        &serde_json::to_vec(&source).unwrap(),
        viewport(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap();
    assert_eq!(ui.work().unwrap().layout_nodes, 429); //203 cold bounds +203 focus +23 retained.
    ui.patch_text("row:0", "跨视口文本".into()).unwrap();
    source["nodes"][2]["text"] = json!("跨视口文本");
    let storage = ui.nodes().as_ptr();
    let work = ui.work();
    assert_eq!(ui.resize(viewport()).unwrap(), retained::Delta::default());
    assert_eq!(ui.work(), work);
    assert_eq!(ui.nodes().as_ptr(), storage);
    ui.route(Input::PointerDown([35.0, 55.0])).unwrap();
    assert!(
        ui.resize(Rect {
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 720.0
        })
        .is_err()
    );
    assert_eq!(ui.focused(), Some("row:0"));
    assert_eq!(ui.nodes().as_ptr(), storage);
    assert_eq!(ui.work(), work);
    let larger = Rect::new(0.0, 0.0, 1920.0, 1080.0).unwrap();
    ui.resize(larger).unwrap();
    assert_eq!(
        ui.nodes(),
        parse(&source)
            .unwrap()
            .prepare(larger)
            .unwrap()
            .project(&BTreeMap::new())
            .unwrap()
            .nodes
    );
    assert_eq!(
        ui.route(Input::PointerUp([35.0, 55.0]))
            .unwrap()
            .0
            .activated
            .as_deref(),
        Some("row:0")
    );
    let old = ui.nodes().to_vec();
    let work = ui.work();
    for (point, delta, unit) in [
        ([f64::NAN, 0.0], 1.0, 0),
        ([35.0, 55.0], f64::INFINITY, 0),
        ([35.0, 55.0], 1.0, 3),
    ] {
        assert!(ui.wheel(point, delta, unit).is_err());
        assert_eq!(ui.nodes(), old);
        assert_eq!(ui.work(), work);
    }
    assert!(!ui.wheel([1000.0, 650.0], 1.0, 1).unwrap().0);
    assert!(ui.wheel([35.0, 55.0], 1.0, 1).unwrap().0);
    assert_eq!(
        ui.nodes(),
        parse(&source)
            .unwrap()
            .prepare(larger)
            .unwrap()
            .project(&offsets(40.0))
            .unwrap()
            .nodes
    );
    assert!(ui.wheel([35.0, 55.0], 1.0, 2).unwrap().0);
    assert_eq!(
        ui.nodes(),
        parse(&source)
            .unwrap()
            .prepare(larger)
            .unwrap()
            .project(&offsets(520.0))
            .unwrap()
            .nodes
    );
    ui.scroll("list", 4320.0).unwrap();
    let work = ui.work();
    let boundary = ui.wheel([35.0, 55.0], 1.0, 1).unwrap();
    assert!(boundary.0);
    assert_eq!(boundary.1, retained::Delta::default());
    assert_eq!(ui.work(), work);
}

#[test]
fn state_batch_and_document_capacity_are_distinct_and_rejections_are_atomic() {
    use crate::session::StatePatch;
    use retained::RetainedLayout;
    let mut source = fixture();
    let template = source["nodes"][2].clone();
    source["nodes"].as_array_mut().unwrap().truncate(2);
    for i in 0..4094 {
        let mut node = template.clone();
        node["id"] = json!(format!("row:{i}"));
        node["text"] = json!("");
        source["nodes"].as_array_mut().unwrap().push(node);
    }
    let ids: Vec<_> = source["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["id"].as_str().unwrap().to_owned())
        .collect();
    let mut ui = RetainedLayout::new(
        &serde_json::to_vec(&source).unwrap(),
        viewport(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap();
    let patches = |count: usize| {
        ids.iter().take(count).map(|id| {
            (
                id.as_str(),
                StatePatch {
                    enabled: Some(false),
                    ..StatePatch::default()
                },
            )
        })
    };
    let before = ui.nodes().to_vec();
    let work = ui.work();
    assert!(ui.patch_states(patches(257)).is_err());
    assert_eq!(ui.nodes(), before);
    assert_eq!(ui.work(), work);
    ui.patch_states(patches(256)).unwrap();
    assert!(ui.nodes().iter().all(|n| !n.enabled));
    ui.patch_document_states(ids.iter().map(|id| {
        (
            id.as_str(),
            StatePatch {
                enabled: Some(true),
                ..StatePatch::default()
            },
        )
    }))
    .unwrap();
    assert!(ui.nodes().iter().all(|n| n.enabled));
    let before = ui.nodes().to_vec();
    let work = ui.work();
    assert!(
        ui.patch_document_states(
            patches(4096).chain(std::iter::once(("overflow", StatePatch::default())))
        )
        .is_err()
    );
    assert_eq!(ui.nodes(), before);
    assert_eq!(ui.work(), work);
}

#[test]
fn measured_and_unmeasured_focus_state_resize_journeys_are_equivalent() {
    use crate::{
        interaction::{Input, Key},
        session::StatePatch,
    };
    use retained::RetainedLayout;
    let bytes = serde_json::to_vec(&fixture()).unwrap();
    let mut observed =
        RetainedLayout::new(&bytes, viewport(), true, ai_game_text::select_metrics).unwrap();
    let mut plain =
        RetainedLayout::new(&bytes, viewport(), false, ai_game_text::select_metrics).unwrap();
    for step in 0..240 {
        let input = Input::KeyDown {
            key: Key::Tab,
            shift: step >= 200,
        };
        assert_eq!(observed.route(input).unwrap(), plain.route(input).unwrap());
        assert_eq!(
            observed.route(Input::KeyUp(Key::Tab)).unwrap(),
            plain.route(Input::KeyUp(Key::Tab)).unwrap()
        );
        if step % 17 == 0 {
            let id = format!("row:{}", step % 200);
            let patch = || StatePatch {
                text: Some(format!("批次 {step}")),
                enabled: Some(step % 34 == 0),
                ..StatePatch::default()
            };
            assert_eq!(
                observed.patch_states([(id.as_str(), patch())]).unwrap(),
                plain.patch_states([(id.as_str(), patch())]).unwrap()
            );
        }
        if step == 100 {
            let viewport = Rect::new(0.0, 0.0, 1920.0, 1080.0).unwrap();
            assert_eq!(
                observed.resize(viewport).unwrap(),
                plain.resize(viewport).unwrap()
            );
        }
        assert_eq!(observed.nodes(), plain.nodes());
        assert_eq!(observed.focused(), plain.focused());
        assert!(plain.work().is_none());
    }
}

#[test]
fn source_order_focus_ignores_disabled_hidden_and_unreachable_overflow_buttons() {
    use crate::interaction::{Input, Key};
    use retained::RetainedLayout;
    let mut source = fixture();
    source["nodes"][2]["enabled"] = json!(false);
    source["nodes"][3]["visible"] = json!(false);
    let mut child = panel("unreachable", Some("row:199"));
    child["kind"] = json!("button");
    child["text_style"] = json!({"size":16,"align":"left"});
    child["anchors_max"] = json!([0, 0]);
    child["offsets"] = json!([0, 800, 100, 824]);
    source["nodes"].as_array_mut().unwrap().push(child);
    let mut ui = RetainedLayout::new(
        &serde_json::to_vec(&source).unwrap(),
        viewport(),
        true,
        ai_game_text::select_metrics,
    )
    .unwrap();
    ui.route(Input::KeyDown {
        key: Key::Tab,
        shift: false,
    })
    .unwrap();
    ui.route(Input::KeyUp(Key::Tab)).unwrap();
    assert_eq!(ui.focused(), Some("row:2"));
    ui.route(Input::KeyDown {
        key: Key::Tab,
        shift: true,
    })
    .unwrap();
    ui.route(Input::KeyUp(Key::Tab)).unwrap();
    assert_eq!(ui.focused(), Some("row:199"));
    ui.route(Input::KeyDown {
        key: Key::Tab,
        shift: false,
    })
    .unwrap();
    assert_eq!(ui.focused(), Some("row:2"));
}
