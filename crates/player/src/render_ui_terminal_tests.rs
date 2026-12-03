//! A terminal join must retain actual retirement proof even if a replacement
//! completion has not reached the window. No GPU, sleeps or fabricated report.
use super::*;
use sha2::{Digest, Sha256};

fn ui() -> ui_context::UiContext {
    let document = json!({"version":"native-ui-document/2",
        "font":{"face":"font:noto-sans-sc","missingFace":"reject","missingGlyph":"replacement"},
        "nodes":[{"id":"label","parent":null,"kind":"label","anchors_min":[0,0],"anchors_max":[0,0],
        "offsets":[12,12,300,80],"visible":true,"enabled":true,"clip_children":false,
        "text":"saved","text_style":{"size":24,"align":"left"},"image":null,"fixed_list":null}]}).to_string();
    let source = json!({"ui":{"version":"native-ui-bundle/3","entry":"ui:terminal",
        "documents":[{"id":"ui:terminal","bytes":document.len(),"sha256":format!("{:x}",Sha256::digest(document.as_bytes())),
        "text":document,"bindings":[],"stateBindings":[]}],
        "font":{"id":"font:noto-sans-sc","sha256":ai_game_text::font::FONT_SHA256,
        "bytes":ai_game_text::font::FONT_BYTES,"weight":400},"images":[]},
        "program":{"input_actions":{},"registry":{"schemaVersion":"native-registry/3",
        "uiBindings":[{"id":"ui:terminal","staticTextBytes":5,"bindings":[]}]}},"resources":[],"state":[]});
    ui_context::UiContext::open::<crate::ui_files::UiFiles>(&source, Path::new("."), true).unwrap().unwrap()
}

#[test]
fn unconsumed_replacement_keeps_real_painter_retirement_for_terminal_join() {
    let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
        "exports.movement={onFixedUpdate(){}};",
    );
    let saved = crate::native_persistence_window::tests::identity_receipt(&mut host, "save:terminal", false);
    host.commit_native_persistence(saved).unwrap();
    let restored = crate::native_persistence_window::tests::identity_receipt(&mut host, "load:terminal", true);
    let ticket = ai_game_application::replacement::Replacement::default().begin(&restored, true).unwrap();
    let mut state = host.make_render_state();
    let mut ui = ui();
    ui.paint_frame().unwrap().append(&mut state.ui_painter, &mut state.ui_items).unwrap();
    let mut owner = RenderOwner::start(state, Arc::new(|| {})).unwrap();
    let (sent, received) = mpsc::channel();
    owner.control(move |state| {
        let result = state.replace_scene(ticket, restored)?;
        assert!(state.ui_painter.is_none());
        sent.send(()).unwrap();
        Ok(result)
    }).unwrap();
    received.recv_timeout(Duration::from_secs(5)).unwrap();
    // Terminal failure exits without consuming Message::Replacement. Join is
    // still responsible for the old window's detached painter retirement proof.
    let retired = owner.join().unwrap().retired();
    assert!(retired.error.is_none());
    let report = retired.ui_paint.expect("actual retirement survives terminal join");
    assert_eq!(report["paintClosed"], true);
    assert_eq!(report["glyphResidency"]["entries"], 0);
    ui.painted(report);
    assert_eq!(ui.close().unwrap()["closed"], true);
    host.close_native_window().unwrap();
    drop(host);
    let root = root.canonicalize().unwrap();
    assert!(root.starts_with(std::env::temp_dir().canonicalize().unwrap()));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn later_painter_lease_failure_cannot_reuse_prior_retirement_proof() {
    let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
        "exports.movement={onFixedUpdate(){}};",
    );
    let saved = crate::native_persistence_window::tests::identity_receipt(&mut host, "save:leased", false);
    host.commit_native_persistence(saved).unwrap();
    let restored = crate::native_persistence_window::tests::identity_receipt(&mut host, "load:leased", true);
    let ticket = ai_game_application::replacement::Replacement::default().begin(&restored, true).unwrap();
    let mut state = host.make_render_state();
    let mut old_ui = ui();
    old_ui.paint_frame().unwrap().append(&mut state.ui_painter, &mut state.ui_items).unwrap();
    let Message::Replacement(_, _, _, Some(report)) = state.replace_scene(ticket, restored).unwrap() else {panic!("replacement")};
    old_ui.painted(report);
    old_ui.close().unwrap();
    let mut next_ui = ui();
    next_ui.paint_frame().unwrap().append(&mut state.ui_painter, &mut state.ui_items).unwrap();
    let leased = state.ui_items.clone();
    assert!(!leased.is_empty());
    let retired = RenderOwner::start(state, Arc::new(|| {})).unwrap().join().unwrap().retired();
    assert_eq!(retired.error.as_deref(), Some("NATIVE_UI_GLYPH_LEASES_ACTIVE"));
    assert!(retired.ui_paint.is_none(), "old proof cannot certify a later failed painter");
    assert_eq!(next_ui.close().unwrap_err(), "NATIVE_UI_PAINT_RETIREMENT_REQUIRED");
    drop(leased);
    host.close_native_window().unwrap();
    drop(host);
    let root = root.canonicalize().unwrap();
    assert!(root.starts_with(std::env::temp_dir().canonicalize().unwrap()));
    fs::remove_dir_all(root).unwrap();
}
