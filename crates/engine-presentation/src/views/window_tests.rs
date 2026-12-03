use super::*;
use ai_game_interaction::ui::Model;
use ai_game_ui::{
    Rect,
    interaction::{Control, Input},
};
#[test]
fn independent_view_dpi_focus_hit_and_text_state() {
    let mut a = View::default();
    let mut b = View::default();
    a.resize([800, 600], 1.).unwrap();
    b.resize([800, 600], 2.).unwrap();
    assert_ne!(a.id(), b.id());
    assert_eq!(a.viewport(), ([800, 600], 1.));
    assert_eq!(b.viewport(), ([800, 600], 2.));
    a.text_entry = Some(Default::default());
    b.text_entry = Some(Default::default());
    let first = a.text_entry.as_mut().unwrap();
    first.input.focus();
    first
        .text(1, ai_game_interaction::text::Event::KeyText("中文".into()))
        .unwrap();
    assert_eq!(first.document.text(), "中文");
    assert_eq!(b.text_entry.as_ref().unwrap().document.text(), "");
    let mut ma = Model::new("doc".into(), Default::default());
    let mut mb = Model::new("doc".into(), Default::default());
    let rect = Rect::new(0., 0., 100., 30.).unwrap();
    let controls = || {
        vec![Control {
            id: "field".into(),
            bounds: rect,
            enabled: true,
            visible: true,
        }]
    };
    let va = ma
        .prepare(1, controls(), vec![("field".into(), rect)])
        .unwrap();
    let vb = mb
        .prepare(1, controls(), vec![("field".into(), rect)])
        .unwrap();
    assert_eq!(ma.presented(&vb), Err("NATIVE_UI_VIEW_OWNER".into()));
    ma.presented(&va).unwrap();
    mb.presented(&vb).unwrap();
    assert!(ma.input(Input::PointerDown([20., 10.])).unwrap().0.consumed);
    assert_eq!(ma.focused(), Some("field"));
    assert_eq!(mb.focused(), None);
    ma.input(Input::Blur).unwrap();
    assert_eq!(mb.visible_version(), 1);
    b.resize([1200, 800], 1.5).unwrap();
    assert_eq!(a.viewport(), ([800, 600], 1.));
}
