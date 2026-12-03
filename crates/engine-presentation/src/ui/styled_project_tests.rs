use super::*;
#[test]
fn project_fonts_share_text_layout_preserve_state_and_retire_real_paint() {
    use ai_game_core::text::Measurement;
    let (mut program, root) = fixture();
    let rows: [(&str, &[u8]); 4] = [
        (
            "latin",
            include_bytes!("../../../../fixtures/engine/text/notosans.ttf"),
        ),
        (
            "arabic",
            include_bytes!("../../../../fixtures/engine/text/notosansarabic.ttf"),
        ),
        (
            "hebrew",
            include_bytes!("../../../../fixtures/engine/text/notosanshebrew.ttf"),
        ),
        (
            "cjk",
            include_bytes!("../../../../third-party/ai-game-sans-sc/AIGameSansSC.ttf"),
        ),
    ];
    let fonts=rows.iter().map(|(id,bytes)|{let path=format!("{id}.ttf");std::fs::write(root.join(&path),bytes).unwrap();json!({"id":format!("font:{id}"),"path":path,"sha256":format!("{:x}",Sha256::digest(bytes)),"bytes":bytes.len(),"index":0,"variations":{"wght":400}})}).collect::<Vec<_>>();
    program["ui"]["version"] = json!("native-ui-bundle/4");
    program["ui"]["font"] = json!({"version":"text-font-set/1","id":"fonts:main","fonts":fonts,"fallback":["font:latin","font:arabic","font:hebrew","font:cjk"],"language":"und","direction":"auto","features":{}});
    let source = &mut program["ui"]["documents"][0];
    let mut document: Value = serde_json::from_str(source["text"].as_str().unwrap()).unwrap();
    document["font"]["face"] = json!("fonts:main");
    document["nodes"][2]["text_style"]["flow"] = json!({"version":"native-ui-text-flow/1","wrap":"word","overflow":"ellipsis","max_lines":1});
    let text = document.to_string();
    source["bytes"] = json!(text.len());
    source["sha256"] = json!(format!("{:x}", Sha256::digest(text.as_bytes())));
    source["text"] = json!(text);
    let mut ui = Ui::open::<TestFiles>(&program, &root, true).unwrap();
    let original = "office a\u{301} العربية עברית 中文";
    ui.commit(&update("row-000", original)).unwrap();
    let input = ui.paint_input().unwrap();
    let node = input.nodes.iter().find(|n| n.id == "row-000").unwrap();
    assert_eq!(node.text, original);
    let expected = ui
        .fonts
        .as_ref()
        .unwrap()
        .layout(
            original,
            serde_json::from_value(document["nodes"][2]["text_style"]["flow"].clone()).unwrap(),
            16.,
            node.bounds.width,
            Some(node.bounds.height),
            MissingGlyph::Replacement,
        )
        .unwrap()
        .0;
    assert_eq!(node.text_layout.as_deref(), Some(&expected));
    drop(input);
    let mut items = Vec::new();
    ui.append(&mut items).unwrap();
    assert!(!items.is_empty());
    assert!(ui.paint_owner.text.work().unwrap().rasterizations > 0);
    drop(items);
    let before = ui.report();
    ui.append(&mut Vec::new()).unwrap();
    assert_eq!(ui.report(), before);
    let weak = Arc::downgrade(ui.fonts.as_ref().unwrap());
    // A failed new candidate never mutates the active window or its font ownership.
    std::fs::write(root.join("latin.ttf"), b"changed").unwrap();
    assert!(Ui::open::<TestFiles>(&program, &root, true).is_err());
    assert_eq!(ui.report(), before);
    ui.commit(&update("row-001", "仍然有效")).unwrap();
    ui.append(&mut Vec::new()).unwrap();
    ui.close().unwrap();
    assert!(weak.upgrade().is_none());
    assert_eq!(ui.paint_owner.text.residency().payload_bytes, 0);
}
