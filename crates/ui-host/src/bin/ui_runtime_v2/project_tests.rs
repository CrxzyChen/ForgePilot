use super::protocol::Process;
use serde_json::{Value, json};
const FONT: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../fixtures/engine/text/notosans.ttf"
));
fn spec() -> Value {
    json!({"version":"text-font-set/1","id":"fonts:test","fonts":[{"id":"font:latin","path":"fonts/latin.ttf","sha256":"bfb7bb691513f12e734dc346c03a03f784912432d7e3fa8e56efcf906fe86b3d","bytes":FONT.len(),"index":0,"variations":{"wght":400}}],"fallback":["font:latin"],"language":"und","direction":"auto","features":{}})
}
fn call(p: &mut Process, c: Value) -> Result<Value, String> {
    p.request(
        serde_json::to_string(&json!({"protocol":"native-ui-session/2","command":c}))
            .unwrap()
            .as_bytes(),
    )
}
fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        write!(out, "{b:02x}").unwrap();
    }
    out
}
fn load(p: &mut Process) {
    call(
        p,
        json!({"op":"project_fonts","version":"native-ui-project-fonts/1","fonts":spec()}),
    )
    .unwrap();
    for (i, bytes) in FONT.chunks(262144).enumerate() {
        assert_eq!(call(p,json!({"op":"project_font_chunk","id":"font:latin","offset":i*262144,"hex":hex(bytes)})).unwrap(),json!({"accepted":true}));
    }
}
fn open() -> Value {
    json!({"op":"open_project","session":"ui-session:project","viewport":[640,360],"observe_work":false,"presentation":"native-ui-project-paint/1","document":{"version":"native-ui-document/2","font":{"face":"fonts:test","missingFace":"reject","missingGlyph":"reject"},"nodes":[{"id":"text","parent":null,"kind":"button","anchors_min":[0,0],"anchors_max":[0,0],"offsets":[10,10,400,90],"visible":true,"enabled":true,"clip_children":false,"text":"office ffi á","text_style":{"size":24,"align":"left","flow":{"version":"native-ui-text-flow/1","wrap":"word","overflow":"clip","max_lines":3}},"image":null,"fixed_list":null}]}})
}
#[test]
fn project_fonts_are_explicit_and_legacy_open_cannot_select_them() {
    let mut p = Process::default();
    assert!(call(&mut p, open()).is_err());
    let mut old = open();
    old["op"] = json!("open");
    assert_eq!(call(&mut p, old).unwrap_err(), "NATIVE_UI_REQUEST");
    let mut b = json!({"op":"project_fonts","version":"native-ui-project-fonts/1","fonts":spec(),"file":"arbitrary.ttf"});
    assert_eq!(call(&mut p, b.clone()).unwrap_err(), "NATIVE_UI_REQUEST");
    b.as_object_mut().unwrap().remove("file");
    b["fonts"]["fonts"][0]["bytes"] = json!(33554433);
    assert!(call(&mut p, b).is_err());
}
#[test]
fn chunks_reject_wrong_offsets_ids_hex_and_incomplete_payloads() {
    let mut p = Process::default();
    call(
        &mut p,
        json!({"op":"project_fonts","version":"native-ui-project-fonts/1","fonts":spec()}),
    )
    .unwrap();
    for c in [
        json!({"op":"project_font_chunk","id":"missing","offset":0,"hex":"00"}),
        json!({"op":"project_font_chunk","id":"font:latin","offset":1,"hex":"00"}),
        json!({"op":"project_font_chunk","id":"font:latin","offset":0,"hex":"gg"}),
        json!({"op":"project_font_chunk","id":"font:latin","offset":0,"hex":"0"}),
        json!({"op":"project_font_chunk","id":"font:latin","offset":0,"hex":"00".repeat(262145)}),
    ] {
        assert!(call(&mut p, c).is_err());
    }
    assert!(
        call(&mut p, open())
            .unwrap_err()
            .contains("TEXT_FONT_CHANGED")
    );
    assert!(call(&mut p, open()).is_err());
}
#[test]
fn project_shaping_raster_input_snapshot_and_close_share_one_owner() {
    let mut p = Process::default();
    load(&mut p);
    let initial = call(&mut p, open()).unwrap();
    assert_eq!(
        initial["nodes"][0]["text_layout"]["version"],
        "native-ui-text-layout/2"
    );
    let raster = &initial["paint"]["raster"];
    assert_eq!(raster["scale"], 2);
    assert!(raster["glyphs"].as_array().unwrap().len() > 2);
    assert!(raster["runs"][0]["glyphs"].as_array().unwrap().len() < 12);
    let down=call(&mut p,json!({"op":"input","session":"ui-session:project","revision":0,"event":{"type":"pointer_down","point":[20,20]}})).unwrap();
    assert_eq!(down["paint"]["pressed"], "text");
    assert_eq!(down["paint"]["raster"]["runs"], json!([]));
    let snapshot = call(
        &mut p,
        json!({"op":"snapshot","session":"ui-session:project","revision":1}),
    )
    .unwrap();
    assert_eq!(&snapshot["paint"]["raster"], raster);
    assert_eq!(
        call(
            &mut p,
            json!({"op":"close","session":"ui-session:project","revision":1})
        )
        .unwrap(),
        json!({"closed":true})
    );
    assert!(call(&mut p, open()).is_err());
}
#[test]
fn hidden_unflowed_text_cannot_bypass_missing_glyph_policy() {
    let mut p = Process::default();
    load(&mut p);
    let mut o = open();
    o["document"]["nodes"][0]["text"] = json!("\u{10ffff}");
    o["document"]["nodes"][0]["visible"] = json!(false);
    o["document"]["nodes"][0]["text_style"]
        .as_object_mut()
        .unwrap()
        .remove("flow");
    assert!(call(&mut p, o).is_err());
}
