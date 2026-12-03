//! Isolated evidence driver of production retained UI; not a host protocol adapter.
#![forbid(unsafe_code)]
use ai_game_ui::{
    Rect,
    document_v2::retained::{Delta, RetainedLayout},
    interaction::{Input, Key},
    session::StatePatch,
};
use serde_json::{Value, json};

fn frame(
    ui: &RetainedLayout,
    frames: &mut Vec<Value>,
    delta: Delta,
    hash: &str,
    reset: bool,
    action: &str,
) {
    let sequence = frames.len();
    frames.push(json!({"action":action,"expectedNodes":ui.nodes(),"expectedFocus":ui.focused(),"publication":{
        "version":"native-ui-publication/2","token":"ui-session:publication-probe","documentSha256":hash,
        "sequence":sequence,"baseSequence":if reset {None} else {Some(sequence-1)},"reset":reset,
        "updates":if reset {ui.nodes().to_vec()} else {delta.updates},"removed":delta.removed,
        "order":if reset {Some(ui.nodes().iter().map(|n|n.id.clone()).collect::<Vec<_>>())} else {delta.order},
        "focus":ui.focused(),"diagnostics":[],"work":ui.work()
    }}));
}
fn main() {
    let args: Vec<_> = std::env::args().collect();
    assert_eq!(args.len(), 5);
    let source = std::fs::read(&args[1]).unwrap();
    let observe = match args[4].as_str() {
        "observed" => true,
        "plain" => false,
        _ => panic!("observation mode"),
    };
    let mut ui = RetainedLayout::new(
        &source,
        Rect::new(0.0, 0.0, 1280.0, 720.0).unwrap(),
        observe,
    )
    .unwrap();
    let mut frames = Vec::new();
    frame(&ui, &mut frames, Delta::default(), &args[2], true, "open");
    let delta = ui.patch_text("row-000", "实际引擎文本更新".into()).unwrap();
    frame(&ui, &mut frames, delta, &args[2], false, "text");
    for offset in [12.0, 24.0, 4320.0, 0.0] {
        let delta = ui.scroll("list", offset).unwrap();
        frame(&ui, &mut frames, delta, &args[2], false, "scroll");
    }
    for visible in [false, true] {
        let delta = ui
            .patch_states([(
                "list",
                StatePatch {
                    visible: Some(visible),
                    ..StatePatch::default()
                },
            )])
            .unwrap();
        frame(&ui, &mut frames, delta, &args[2], false, "visibility");
    }
    let delta = ui
        .resize(Rect::new(0.0, 0.0, 1920.0, 1080.0).unwrap())
        .unwrap();
    frame(&ui, &mut frames, delta, &args[2], false, "resize");
    for index in 0..220 {
        let (_, delta) = ui
            .route(Input::KeyDown {
                key: Key::Tab,
                shift: index >= 200,
            })
            .unwrap();
        frame(&ui, &mut frames, delta, &args[2], false, "tab_down");
        let (_, delta) = ui.route(Input::KeyUp(Key::Tab)).unwrap();
        frame(&ui, &mut frames, delta, &args[2], false, "tab_up");
    }
    let (_, delta) = ui.route(Input::Blur).unwrap();
    frame(&ui, &mut frames, delta, &args[2], false, "blur");
    std::fs::write(&args[3], serde_json::to_vec(&frames).unwrap()).unwrap();
    println!(
        "{}",
        json!({"frames":frames.len(),"scope":"REAL_INTERNAL_UI_NOT_SESSION_OR_WINDOW","observe":observe})
    );
}
