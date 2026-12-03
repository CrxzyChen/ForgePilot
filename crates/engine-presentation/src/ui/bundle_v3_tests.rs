use crate::ui::test_files::TestFiles;
use super::*;
use image::{ExtendedColorType, ImageEncoder};
fn fixture() -> (Value, InputDeclarations, Value, Vec<Value>, Vec<u8>) {
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(
            &[255, 0, 0, 255, 0, 255, 0, 255],
            2,
            1,
            ExtendedColorType::Rgba8,
        )
        .unwrap();
    let mut nodes = Vec::new();
    for (id, kind, text) in [
        ("panel", "panel", ""),
        ("label", "label", "中文"),
        ("button", "button", "开始"),
        ("image", "image", ""),
    ] {
        nodes.push(json!({"id":id,"parent":if id=="panel"{Value::Null}else{json!("panel")},"kind":kind,"anchors_min":[0,0],"anchors_max":[0,0],"offsets":[0,0,640,360],"visible":true,"enabled":true,"clip_children":false,"text":text,"text_style":if kind=="label"||kind=="button"{json!({"size":24,"align":"left"})}else{Value::Null},"image":if kind=="image"{json!({"resource":"image:test","fit":"contain"})}else{Value::Null},"fixed_list":null}));
    }
    let text=json!({"version":"native-ui-document/2","font":{"face":"font:noto-sans-sc","missingFace":"reject","missingGlyph":"replacement"},"nodes":nodes}).to_string();
    let bindings = json!([{"node":"label","key":{"object":"fixture:label","component":"instance:ui"},"maxTextBytes":64}]);
    let source = json!({"id":"ui:main","sha256":format!("{:x}",Sha256::digest(text.as_bytes())),"bytes":text.len(),"text":text,"bindings":[{"node":"button","action":"input:start"}],"stateBindings":bindings});
    let hash = format!("{:x}", Sha256::digest(&png));
    let bundle = json!({"version":"native-ui-bundle/3","entry":"ui:main","documents":[source],"font":{"id":"font:noto-sans-sc","sha256":ai_game_text::font::FONT_SHA256,"bytes":ai_game_text::font::FONT_BYTES,"weight":400},"images":[{"id":"image:test","sha256":hash,"width":2,"height":1,"encodedBytes":png.len(),"decodedBytes":8}]});
    let registry = json!({"schemaVersion":"native-registry/3","uiBindings":[{"id":"ui:main","staticTextBytes":"开始".len(),"bindings":bindings}]});
    (
        bundle,
        [("input:start".into(), InputType::Number)].into(),
        registry,
        vec![json!({"id":"image:test","kind":"image","projectPath":"test.png","sourceHash":hash})],
        png,
    )
}
fn source(bundle: &mut Value, edit: impl FnOnce(&mut Value)) {
    let mut document: Value =
        serde_json::from_str(bundle["documents"][0]["text"].as_str().unwrap()).unwrap();
    edit(&mut document);
    let text = document.to_string();
    set_text(bundle, text);
}
fn set_text(bundle: &mut Value, text: String) {
    bundle["documents"][0]["sha256"] = json!(format!("{:x}", Sha256::digest(text.as_bytes())));
    bundle["documents"][0]["bytes"] = json!(text.len());
    bundle["documents"][0]["text"] = json!(text);
}
#[test]
fn bundle3_independently_checks_raw_source_font_bindings_registry_and_image_metadata() {
    let (bundle, actions, registry, resources, _) = fixture();
    assert!(admit(&bundle, &actions, &registry, &resources).is_ok());
    for (pointer, value) in [
        ("/version", json!("native-ui-bundle/2")),
        ("/entry", json!("ui:missing")),
        ("/font/weight", json!(500)),
        ("/font/sha256", json!("0".repeat(64))),
        ("/documents/0/bytes", json!(0)),
        ("/documents/0/sha256", json!("0".repeat(64))),
        ("/documents/0/bindings/0/node", json!("label")),
        ("/documents/0/bindings/0/action", json!("input:missing")),
        ("/documents/0/stateBindings/0/maxTextBytes", json!(1)),
        ("/documents/0/stateBindings/0/node", json!("image")),
        ("/images/0/width", json!(8193)),
        ("/images/0/encodedBytes", json!(26214401)),
        ("/images/0/decodedBytes", json!(7)),
        ("/images/0/id", json!("image:missing")),
    ] {
        let mut wrong = bundle.clone();
        *wrong.pointer_mut(pointer).unwrap() = value;
        assert!(
            admit(&wrong, &actions, &registry, &resources).is_err(),
            "{pointer}"
        );
    }
    let mut wrong = registry.clone();
    wrong["uiBindings"][0]["staticTextBytes"] = json!(0);
    assert!(admit(&bundle, &actions, &wrong, &resources).is_err());
    let mut duplicate = bundle.clone();
    let text = duplicate["documents"][0]["text"]
        .as_str()
        .unwrap()
        .replacen("\"visible\":true", "\"visible\":true,\"visible\":false", 1);
    set_text(&mut duplicate, text);
    assert!(admit(&duplicate, &actions, &registry, &resources).is_err());
    let mut malformed = bundle.clone();
    source(&mut malformed, |d| {
        d["nodes"][3]["offsets"] = json!([1e9, 1e9, 1e9, 1e9]);
    });
    // Equal offsets form a legal zero-area rectangle at the coordinate limit.
    assert!(admit(&malformed, &actions, &registry, &resources).is_ok());
    source(&mut malformed, |d| {
        d["nodes"][3]["offsets"] = json!([0, 0, -1, 24]);
    });
    assert!(
        admit(&malformed, &actions, &registry, &resources)
            .unwrap_err()
            .starts_with("NATIVE_UI_BUNDLE_DOCUMENT")
    );
}
#[test]
fn bundle3_font_policies_remain_explicit_and_replacement_unavailable() {
    let (bundle, actions, registry, resources, _) = fixture();
    let mut unknown = bundle.clone();
    source(&mut unknown, |d| {
        d["font"]["face"] = json!("font:unknown");
    });
    assert_eq!(
        admit(&unknown, &actions, &registry, &resources).unwrap_err(),
        "NATIVE_UI_FONT_UNAVAILABLE"
    );
    source(&mut unknown, |d| {
        d["font"]["missingFace"] = json!("bundled-default");
    });
    assert_eq!(
        admit(&unknown, &actions, &registry, &resources)
            .unwrap()
            .diagnostics
            .len(),
        1
    );
    // Keep this historical test identity; font profile 2 resolves the former
    // replacement-unavailable failure, while explicit rejection stays strict.
    for policy in ["reject", "replacement"] {
        let mut missing = bundle.clone();
        source(&mut missing, |d| {
            d["font"]["missingGlyph"] = json!(policy);
            d["nodes"][1]["text"] = json!("\u{10ffff}");
        });
        if policy == "reject" {
            assert_eq!(
                admit(&missing, &actions, &registry, &resources).unwrap_err(),
                "NATIVE_UI_GLYPH_UNAVAILABLE"
            );
        } else {
            let admitted = admit(&missing, &actions, &registry, &resources).unwrap();
            assert_eq!(admitted.diagnostics.len(), 1);
            assert_eq!(admitted.diagnostics[0]["code"], "UI_GLYPH_REPLACEMENT");
            assert_eq!(admitted.diagnostics[0]["codepoint"], 0x10ffff);
            assert_eq!(
                admitted.bundle().documents[0].text,
                missing["documents"][0]["text"].as_str().unwrap()
            );
        }
    }
    let mut stale = bundle;
    stale["font"]["sha256"] =
        json!("a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da");
    stale["font"]["bytes"] = json!(17772300);
    assert_eq!(
        admit(&stale, &actions, &registry, &resources).unwrap_err(),
        "NATIVE_UI_FONT_CHANGED"
    );
}
#[test]
fn bundle3_actual_image_decode_reuses_aliases_but_checks_each_physical_file() {
    let (mut bundle, actions, registry, mut resources, png) = fixture();
    let base = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../artifacts/r16-ui-bundle-v3-native-tests");
    std::fs::create_dir_all(&base).unwrap();
    let root = (0..)
        .find_map(|i| {
            let path = base.join(format!("run-{}-{i}", std::process::id()));
            match std::fs::create_dir(&path) {
                Ok(()) => Some(path),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => None,
                Err(e) => panic!("{e}"),
            }
        })
        .unwrap();
    std::fs::write(root.join("test.png"), &png).unwrap();
    std::fs::write(root.join("alias.png"), &png).unwrap();
    let mut alias = resources[0].clone();
    alias["id"] = json!("image:alias");
    alias["projectPath"] = json!("alias.png");
    resources.push(alias);
    let mut alias = bundle["images"][0].clone();
    alias["id"] = json!("image:alias");
    bundle["images"].as_array_mut().unwrap().push(alias);
    source(&mut bundle, |d| {
        let mut node = d["nodes"][3].clone();
        node["id"] = json!("image-alias");
        node["image"]["resource"] = json!("image:alias");
        d["nodes"].as_array_mut().unwrap().push(node);
    });
    let admitted = admit(&bundle, &actions, &registry, &resources).unwrap();
    let images = load_images::<TestFiles>(&admitted, &root).unwrap();
    assert_eq!(images.report.unique_decodes, 1);
    assert_eq!(images.report.images, 2);
    assert_eq!(images.report.decoded_bytes, 8);
    assert!(std::sync::Arc::ptr_eq(
        &images.pixels["image:test"],
        &images.pixels["image:alias"]
    ));
    let mut changed = png;
    changed[20] ^= 1;
    std::fs::write(root.join("alias.png"), changed).unwrap();
    assert!(load_images::<TestFiles>(&admitted, &root).is_err());
}
