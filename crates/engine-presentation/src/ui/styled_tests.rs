use crate::ui::test_files::TestFiles;
use crate::projection::draw::RenderItem;

use super::*;
use ai_game_ui::interaction::Key;
use image::{ExtendedColorType, ImageEncoder};
use sha2::{Digest, Sha256};
#[path = "styled_project_tests.rs"]
mod project_fonts;
#[test]
fn analog_thumb_moves_one_retained_image_and_returns_to_its_authored_center() {
    let (mut program, root) = fixture();
    let source = &mut program["ui"]["documents"][0];
    let mut document: Value = serde_json::from_str(source["text"].as_str().unwrap()).unwrap();
    let nodes = document["nodes"].as_array_mut().unwrap();
    let mut knob = nodes.pop().unwrap();
    knob["parent"] = json!("movement");
    knob["offsets"] = json!([30,30,70,70]);
    knob["image"]["fit"] = json!("stretch");
    nodes.push(json!({"id":"movement","parent":"root","kind":"button","anchors_min":[0,0],"anchors_max":[0,0],"offsets":[500,100,600,200],"visible":true,"enabled":true,"clip_children":true,"text":"","text_style":{"size":16,"align":"center"},"image":null,"fixed_list":null}));
    nodes.push(knob);
    let text = document.to_string();
    source["bytes"] = json!(text.len());
    source["sha256"] = json!(format!("{:x}", Sha256::digest(text.as_bytes())));
    source["text"] = json!(text);
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    let original = ui.paint_input().unwrap();
    let mut position = |ui: &mut Ui| {
        ui.append(&mut Vec::new()).unwrap();
        let RenderItem::Sprite(sprite) = &ui.paint_owner.paint["image"].items[0] else { panic!() };
        sprite.gpu.position
    };
    let center = position(&mut ui);
    let initial_count = ui.paint_owner.built;
    assert!(ui.set_stick_visual(Some(("movement", [0.6, 0.8]))));
    assert!(!original.same(&ui.paint_input().unwrap()));
    assert_eq!(position(&mut ui), [center[0] + 18., center[1] + 24.]);
    assert!(!ui.set_stick_visual(Some(("movement", [0.6, 0.8]))));
    position(&mut ui);
    assert_eq!(ui.paint_owner.built, initial_count + 1);
    assert!(ui.set_stick_visual(None));
    assert_eq!(position(&mut ui), center);
    assert!(original.same(&ui.paint_input().unwrap()));
    assert_eq!(ui.paint_owner.built, initial_count + 2);
}
#[test]
fn source_selected_flow_draws_native_derived_text_and_preserves_state_and_retirement() {
    let (mut program, root) = fixture();
    let original = program.clone();
    let source = &mut program["ui"]["documents"][0];
    let mut document: Value = serde_json::from_str(source["text"].as_str().unwrap()).unwrap();
    document["nodes"][2]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"none","overflow":"ellipsis","max_lines":1});
    let text = document.to_string();
    source["bytes"] = json!(text.len());
    source["sha256"] = json!(format!("{:x}", Sha256::digest(text.as_bytes())));
    source["text"] = json!(text);
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    let original_text = "W".repeat(60);
    ui.commit(&update("row-000", &original_text)).unwrap();
    let input = ui.paint_input().unwrap();
    let node = input.nodes.iter().find(|n| n.id == "row-000").unwrap();
    let layout = node.text_layout.as_ref().unwrap();
    assert_eq!(node.text, original_text);
    assert!(layout.truncated && layout.text.ends_with('…'));
    let display = layout.text.clone();
    drop(input);
    let mut expected = Ui::open::<TestFiles>(&original, &root, true).unwrap();
    expected.commit(&update("row-000", &display)).unwrap();
    let mut a = vec![];
    let mut b = vec![];
    ui.append(&mut a).unwrap();
    expected.append(&mut b).unwrap();
    assert_eq!(
        format!("{a:?}"),
        format!("{b:?}"),
        "derived display must draw exactly as the same explicit native lines"
    );
    drop(a);
    drop(b);
    ui.close().unwrap();
    expected.close().unwrap();
    assert_eq!(ui.paint_owner.text.residency().payload_bytes, 0);
    assert_eq!(expected.paint_owner.text.residency().payload_bytes, 0);
}
#[test]
fn shared_style_states_reuse_glyphs_and_keep_capture_and_retirement() {
    let (mut program, root) = fixture();
    let source = &mut program["ui"]["documents"][0];
    let mut document: Value = serde_json::from_str(source["text"].as_str().unwrap()).unwrap();
    let colors =
        |v| json!({"background":[v,0.1,0.05,1],"text":[0.9,0.8,0.6,1],"border":[0.5,0.3,0.1,1]});
    document["styles"] = json!({"version":"native-ui-styles/1","rules":{"ui:button":{"normal":colors(0.1),"focused":colors(0.2),"pressed":colors(0.3),"disabled":colors(0.05),"border_width":1,"padding":[2,8,2,8]}}});
    document["nodes"][2]["style"] = json!("ui:button");
    let text = document.to_string();
    source["bytes"] = json!(text.len());
    source["sha256"] = json!(format!("{:x}", Sha256::digest(text.as_bytes())));
    source["text"] = json!(text);
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    ui.append(&mut vec![]).unwrap();
    let built = ui.paint_owner.built;
    let raster = ui.paint_owner.text.work().unwrap().rasterizations;
    let before = ui.paint_input().unwrap();
    ui.input(Input::PointerDown([30., 80.])).unwrap();
    assert_eq!(ui.model.input.pressed(), Some("row-000"));
    assert!(!before.same(&ui.paint_input().unwrap()));
    ui.append(&mut vec![]).unwrap();
    let p = &ui.paint_owner.paint["row-000"];
    assert_eq!(p.borders.len(), 4);
    let RenderItem::UiPrimitive(fill) = &p.items[0] else {
        panic!()
    };
    assert_eq!(fill.color, [0.3, 0.1, 0.05, 1.]);
    assert_eq!(ui.paint_owner.built, built);
    assert_eq!(ui.paint_owner.text.work().unwrap().rasterizations, raster);
    assert_eq!(
        ui.input(Input::PointerUp([30., 80.])).unwrap().1.as_deref(),
        Some("input:activate")
    );
    let mut patch = update("row-000", "中文");
    patch.values_mut().next().unwrap().enabled = false;
    ui.commit(&patch).unwrap();
    ui.append(&mut vec![]).unwrap();
    assert_eq!(ui.model.input.pressed(), None);
    // A prepared disabled node does not replace hit-test authority before its
    // actual presented view is admitted. Preserve that lifecycle boundary.
    assert_eq!(ui.model.input.focused(), Some("row-000"));
    let shown = ui.paint_input().unwrap();
    ui.presented(&shown.view).unwrap();
    assert_eq!(ui.model.input.focused(), None);
    let RenderItem::UiPrimitive(fill) = &ui.paint_owner.paint["row-000"].items[0] else {
        panic!()
    };
    assert_eq!(fill.color, [0.05, 0.1, 0.05, 1.]);
    ui.close().unwrap();
    assert_eq!(ui.paint_owner.text.residency().payload_bytes, 0);
}
#[test]
fn repeated_ui_values_validate_without_republishing_visual_context() {
    let (program, root) = fixture();
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    assert!(ui.commit(&update("row-005", "changed")).unwrap());
    let before = ui.paint_input().unwrap();
    for _ in 0..16 {
        assert!(!ui.commit(&update("row-005", "changed")).unwrap());
    }
    let after = ui.paint_input().unwrap();
    assert!(Arc::ptr_eq(&before.nodes, &after.nodes));
    let mut invalid = update("row-005", "changed");
    invalid.values_mut().next().unwrap().text = "x".repeat(65536);
    assert!(ui.commit(&invalid).is_err());
    ui.close().unwrap();
}
#[test]
fn detached_painter_reuses_versioned_inputs_and_keeps_interaction_independent() {
    let (program, root) = fixture();
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    let first = ui.paint_input().unwrap();
    let same = ui.paint_input().unwrap();
    assert!(Arc::ptr_eq(&first.nodes, &same.nodes));
    let mut painter = ui.detach_painter().unwrap().unwrap();
    let (release, blocked) = std::sync::mpsc::channel();
    let task = std::thread::spawn(move || {
        blocked
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        let mut items = vec![];
        painter.append(first, &mut items).unwrap();
        (painter, items)
    });
    ui.input(Input::PointerDown([30., 80.])).unwrap();
    assert_eq!(
        ui.input(Input::PointerUp([30., 80.])).unwrap().1.as_deref(),
        Some("input:activate")
    );
    ui.commit(&update("row-005", "改变")).unwrap();
    let latest = ui.paint_input().unwrap();
    assert!(!Arc::ptr_eq(&same.nodes, &latest.nodes));
    assert!(
        same.nodes
            .iter()
            .any(|n| n.id == "row-005" && n.text == "中文")
    );
    assert_eq!(
        ui.close().unwrap_err(),
        "NATIVE_UI_PAINT_RETIREMENT_REQUIRED"
    );
    release.send(()).unwrap();
    let (mut painter, items) = task.join().unwrap();
    assert_eq!(
        painter.close().unwrap_err(),
        "NATIVE_UI_GLYPH_LEASES_ACTIVE"
    );
    drop(items);
    // Use another live owner for equivalence and successful retirement; a failed close is terminal.
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    ui.commit(&update("row-005", "改变")).unwrap();
    ui.input(Input::PointerDown([30., 80.])).unwrap();
    ui.input(Input::PointerUp([30., 80.])).unwrap();
    let mut expected = vec![];
    ui.append(&mut expected).unwrap();
    let mut other = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    let mut painter = other.detach_painter().unwrap().unwrap();
    let mut actual = vec![];
    painter.append(latest, &mut actual).unwrap();
    assert_eq!(format!("{actual:?}"), format!("{expected:?}"));
    drop(actual);
    drop(expected);
    painter.close().unwrap();
    other.painted(painter.report());
    other.close().unwrap();
    assert_eq!(other.report()["glyphResidency"]["entries"], 0);
}
fn fixture() -> (Value, std::path::PathBuf) {
    static SERIAL: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let base =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/r16-ui-window-v2-native-tests");
    std::fs::create_dir_all(&base).unwrap();
    let root = (0..)
        .find_map(|_| {
            let path = base.join(format!(
                "run-{}-{}",
                std::process::id(),
                SERIAL.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
            ));
            match std::fs::create_dir(&path) {
                Ok(()) => Some(path),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => None,
                Err(e) => panic!("{e}"),
            }
        })
        .unwrap();
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(
            &[255, 0, 0, 255, 0, 255, 0, 255],
            2,
            1,
            ExtendedColorType::Rgba8,
        )
        .unwrap();
    std::fs::write(root.join("image.png"), &png).unwrap();
    let image_hash = format!("{:x}", Sha256::digest(&png));
    let node = |id: &str, parent: Value, kind: &str, offsets: [f64; 4], text: &str| json!({"id":id,"parent":parent,"kind":kind,"anchors_min":[0,0],"anchors_max":[0,0],"offsets":offsets,"visible":true,"enabled":true,"clip_children":kind=="panel","text":text,"text_style":if kind=="button"{json!({"size":16,"align":"left"})}else{Value::Null},"image":null,"fixed_list":null});
    let mut nodes = vec![
        node("root", Value::Null, "panel", [0., 0., 1280., 720.], ""),
        node("list", json!("root"), "panel", [16., 64., 416., 544.], ""),
    ];
    nodes[1]["fixed_list"] = json!({"row_height":24});
    let mut state = Vec::new();
    let mut bindings = Vec::new();
    let mut actions = Vec::new();
    for i in 0..200 {
        let id = format!("row-{i:03}");
        let mut row = node(&id, json!("list"), "button", [0.; 4], "中文");
        row["anchors_max"] = json!([1, 0]);
        nodes.push(row);
        bindings.push(json!({"node":id,"key":{"object":format!("fixture:{i}"),"component":"instance:ui"},"maxTextBytes":64}));
        actions.push(json!({"node":id,"action":"input:activate"}));
        state.push(json!([["ui:main",id],{"text":"中文","visible":true,"enabled":true}]));
    }
    let mut image = node(
        "image",
        json!("root"),
        "image",
        [500., 100., 600., 200.],
        "",
    );
    image["image"] = json!({"resource":"image:test","fit":"contain"});
    nodes.push(image);
    let text=json!({"version":"native-ui-document/2","font":{"face":"font:noto-sans-sc","missingFace":"reject","missingGlyph":"replacement"},"nodes":nodes}).to_string();
    let source = json!({"id":"ui:main","bytes":text.len(),"sha256":format!("{:x}",Sha256::digest(text.as_bytes())),"text":text,"bindings":actions,"stateBindings":bindings});
    let resources = json!([{"id":"image:test","kind":"image","projectPath":"image.png","sourceHash":image_hash}]);
    let registry = json!({"schemaVersion":"native-registry/3","uiBindings":[{"id":"ui:main","staticTextBytes":0,"bindings":bindings}]});
    (
        json!({"ui":{"version":"native-ui-bundle/3","entry":"ui:main","documents":[source],"font":{"id":"font:noto-sans-sc","sha256":ai_game_text::font::FONT_SHA256,"bytes":ai_game_text::font::FONT_BYTES,"weight":400},"images":[{"id":"image:test","sha256":image_hash,"width":2,"height":1,"encodedBytes":png.len(),"decodedBytes":8}]},"program":{"input_actions":{"input:activate":"number"},"registry":registry},"resources":resources,"state":state}),
        root,
    )
}
fn update(node: &str, text: &str) -> BTreeMap<(String, String), Fields> {
    [(
        ("ui:main".into(), node.into()),
        Fields {
            text: text.into(),
            visible: true,
            enabled: true,
        },
    )]
    .into()
}
#[test]
fn retained_window_paint_reuses_warm_frames_and_invalidates_only_changed_member() {
    let (program, root) = fixture();
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    ui.append(&mut vec![]).unwrap();
    assert_eq!(ui.paint_owner.paint.len(), 23);
    let built = ui.paint_owner.built;
    let raster = ui.paint_owner.text.work().unwrap().rasterizations;
    for _ in 0..120 {
        ui.append(&mut vec![]).unwrap();
    }
    assert_eq!(ui.paint_owner.built, built);
    assert_eq!(ui.paint_owner.text.work().unwrap().rasterizations, raster);
    let work = ui.model.layout().unwrap().work().unwrap();
    ui.commit(&update("row-005", "改变")).unwrap();
    ui.append(&mut vec![]).unwrap();
    assert_eq!(ui.paint_owner.built, built + 1);
    assert_eq!(
        ui.model.layout().unwrap().work().unwrap().layout_nodes,
        work.layout_nodes
    );
    let built = ui.paint_owner.built;
    ui.commit(&update("row-199", "远方")).unwrap();
    ui.append(&mut vec![]).unwrap();
    assert_eq!(ui.paint_owner.built, built);
    assert!(ui.wheel([30., 80.], 100000., 0).unwrap());
    ui.append(&mut vec![]).unwrap();
    assert!(ui.paint_owner.paint.len() <= 24);
    assert_eq!(
        ui.model
            .layout()
            .unwrap()
            .observe(&["row-199".into()])
            .unwrap()[0]
            .text,
        "远方"
    );
    ui.close().unwrap();
    assert_eq!(ui.paint_owner.text.residency().payload_bytes, 0);
    assert!(ui.model.layout().is_none());
    assert!(ui.paint_owner.images.is_empty());
}
#[test]
fn window_input_uses_semantic_focus_activation_and_reveals_last_row() {
    let (program, root) = fixture();
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    ui.append(&mut vec![]).unwrap();
    let built = ui.paint_owner.built;
    ui.input(Input::PointerDown([30., 80.])).unwrap();
    let (routed, action) = ui.input(Input::PointerUp([30., 80.])).unwrap();
    assert!(routed.consumed);
    assert_eq!(action.as_deref(), Some("input:activate"));
    ui.append(&mut vec![]).unwrap();
    assert_eq!(ui.paint_owner.built, built);
    ui.input(Input::Blur).unwrap();
    for _ in 0..200 {
        ui.input(Input::KeyDown {
            key: Key::Tab,
            shift: false,
        })
        .unwrap();
        ui.input(Input::KeyUp(Key::Tab)).unwrap();
    }
    assert_eq!(ui.model.input.focused(), Some("row-199"));
    assert_eq!(ui.report()["focus"], "row-199");
    ui.append(&mut vec![]).unwrap();
    assert!(ui.paint_owner.paint.contains_key("row-199"));
    assert!(ui.paint_owner.paint.len() <= 24);
    ui.input(Input::KeyDown {
        key: Key::Tab,
        shift: true,
    })
    .unwrap();
    ui.input(Input::KeyUp(Key::Tab)).unwrap();
    assert_eq!(ui.model.input.focused(), Some("row-198"));
    assert_eq!(ui.report()["focus"], "row-198");
}
#[test]
fn missing_glyph_and_invalid_state_batch_leave_window_unchanged() {
    let (mut program, root) = fixture();
    let source = &mut program["ui"]["documents"][0];
    let mut document: Value = serde_json::from_str(source["text"].as_str().unwrap()).unwrap();
    document["font"]["missingGlyph"] = json!("reject");
    let text = document.to_string();
    source["bytes"] = json!(text.len());
    source["sha256"] = json!(format!("{:x}", Sha256::digest(text.as_bytes())));
    source["text"] = json!(text);
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    ui.append(&mut vec![]).unwrap();
    let before = ui.report();
    let mut rows = update("row-000", "更新");
    rows.extend(update("row-001", "\u{10ffff}"));
    assert_eq!(ui.commit(&rows).unwrap_err(), "NATIVE_UI_GLYPH_UNAVAILABLE");
    assert_eq!(ui.report(), before);
    rows = update("row-000", "更新");
    rows.extend(update("unknown", "拒绝"));
    assert!(ui.commit(&rows).is_err());
    assert_eq!(ui.report(), before);
    ui.commit(&update("row-000", "继续")).unwrap();
    ui.append(&mut vec![]).unwrap();
    assert_eq!(
        ui.paint_owner.built,
        before["paintNodesBuilt"].as_u64().unwrap() + 1
    );
    let mut missing = program.clone();
    missing["state"].as_array_mut().unwrap().pop();
    assert!(Ui::open::<TestFiles>(&missing, &root, true).is_err());
    let mut duplicate = program;
    duplicate["state"][1] = duplicate["state"][0].clone();
    assert!(Ui::open::<TestFiles>(&duplicate, &root, true).is_err());
}
#[test]
fn replacement_paint_preserves_source_deduplicates_and_retires_diagnostics_atomically() {
    let (program, root) = fixture();
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    let original = "中\u{10ffff}\u{10ffff}\u{10fffe}";
    ui.commit(&update("row-000", original)).unwrap();
    assert_eq!(ui.diagnostics.len(), 2);
    assert_eq!(ui.diagnostics[0]["codepoint"], 0x10ffff);
    for scale in [1., 1.5, 2.] {
        ui.resize([(1280. * scale) as u32, (720. * scale) as u32], scale)
            .unwrap();
        ui.append(&mut vec![]).unwrap();
        assert_eq!(
            ui.model
                .layout()
                .unwrap()
                .observe(&["row-000".into()])
                .unwrap()[0]
                .text,
            original
        );
        let node = ui
            .model
            .layout()
            .unwrap()
            .observe(&["row-000".into()])
            .unwrap()
            .remove(0);
        let mut expected = node.clone();
        expected.text = "中\u{fffd}\u{fffd}\u{fffd}".into();
        let actual = paint(
            &node,
            &ui.paint_owner.images,
            &mut ui.paint_owner.text,
            [1280., 720.],
            scale as f32,
            ui.missing_glyph,
            Default::default(),
        )
        .unwrap();
        let replacement = paint(
            &expected,
            &ui.paint_owner.images,
            &mut ui.paint_owner.text,
            [1280., 720.],
            scale as f32,
            ui.missing_glyph,
            Default::default(),
        )
        .unwrap();
        assert_eq!(actual.items.len(), replacement.items.len());
        assert!(actual.items.len() > 1);
        // Compare the actual render payloads and placement, not merely counts.
        assert_eq!(
            format!("{:?}", actual.items),
            format!("{:?}", replacement.items)
        );
        let stable = ui.report();
        for _ in 0..10 {
            ui.append(&mut vec![]).unwrap();
        }
        assert_eq!(ui.report(), stable);
        assert_eq!(ui.diagnostics.len(), 2);
    }
    let before = ui.report();
    let mut invalid = update("row-000", "恢复");
    invalid.extend(update("unknown", "无效"));
    assert!(ui.commit(&invalid).is_err());
    assert_eq!(ui.report(), before);
    assert_eq!(ui.diagnostics.len(), 2);
    ui.commit(&update("row-000", "恢复")).unwrap();
    assert!(ui.diagnostics.is_empty());
    ui.append(&mut vec![]).unwrap();
    ui.close().unwrap();
}

#[test]
fn dpi_invalidates_only_paint_and_close_honors_submitted_frame_leases() {
    let (program, root) = fixture();
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    ui.append(&mut vec![]).unwrap();
    let work = ui.model.layout().unwrap().work();
    let built = ui.paint_owner.built;
    let raster = ui.paint_owner.text.work().unwrap().rasterizations;
    ui.resize([1920, 1080], 1.5).unwrap();
    ui.append(&mut vec![]).unwrap();
    assert_eq!(ui.model.layout().unwrap().work(), work);
    assert_eq!(ui.paint_owner.built, built + 23);
    assert!(ui.paint_owner.text.work().unwrap().rasterizations > raster);
    let stable = ui.report();
    ui.resize([1920, 1080], 1.5).unwrap();
    ui.resize([0, 0], 1.5).unwrap();
    assert_eq!(ui.report(), stable);
    assert!(ui.resize([1280, 720], f64::NAN).is_err());
    assert_eq!(ui.report(), stable);
    let mut submitted = vec![];
    ui.append(&mut submitted).unwrap();
    assert_eq!(ui.close().unwrap_err(), "NATIVE_UI_GLYPH_LEASES_ACTIVE");
    assert!(ui.closed);
    assert!(ui.model.layout().is_none());
    assert!(ui.paint_owner.text.residency().leased_entries > 0);
    assert!(ui.append(&mut vec![]).is_err());
    drop(submitted);
    drop(ui);
    let mut ui = Ui::open::<TestFiles>(&program, &root, false).unwrap();
    ui.append(&mut vec![]).unwrap();
    assert!(ui.model.layout().unwrap().work().is_none());
    assert!(ui.paint_owner.text.work().is_none());
    ui.close().unwrap();
    assert_eq!(ui.paint_owner.text.residency().entries, 0);
}
#[test]
fn image_contain_and_clipped_uv_follow_logical_top_origin() {
    let (program, root) = fixture();
    let ui = Ui::open::<TestFiles>(&program, &root, false).unwrap();
    let mut node = ui
        .model
        .layout()
        .unwrap()
        .observe(&["image".into()])
        .unwrap()[0]
        .clone();
    let mut cache = TextServer::new(false).unwrap();
    node.clipped = Rect::new(525., 125., 50., 25.).unwrap();
    let p = paint(
        &node,
        &ui.paint_owner.images,
        &mut cache,
        [1280., 720.],
        1.,
        ui.missing_glyph,
        Default::default(),
    )
    .unwrap();
    assert_eq!(p.items.len(), 1);
    let RenderItem::Sprite(sprite) = &p.items[0] else {
        panic!("image sprite required")
    };
    assert_eq!(sprite.gpu.position, [525., 595.]);
    assert_eq!(sprite.gpu.size, [50., 25.]);
    assert_eq!(sprite.gpu.uv_origin, [0.25, 0.]);
    assert_eq!(sprite.gpu.uv_size, [0.5, 0.5]);
    node.image.as_mut().unwrap().fit = ImageFit::Stretch;
    let p = paint(
        &node,
        &ui.paint_owner.images,
        &mut cache,
        [1280., 720.],
        1.,
        ui.missing_glyph,
        Default::default(),
    )
    .unwrap();
    let RenderItem::Sprite(sprite) = &p.items[0] else {
        panic!()
    };
    assert_eq!(sprite.gpu.uv_origin, [0.25, 0.25]);
    assert_eq!(sprite.gpu.uv_size, [0.5, 0.25]);
    let dispatched = crate::ui::context::UiContext::open::<TestFiles>(&program, &root, false)
        .unwrap()
        .unwrap();
    assert_eq!(dispatched.report()["version"], "native-ui-window/2");
}
