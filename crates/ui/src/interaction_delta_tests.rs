use super::*;

fn controls(count: usize) -> Vec<Control> {
    (0..count)
        .map(|i| Control {
            id: format!("button:{i}"),
            bounds: Rect::new(0.0, 0.0, 20.0, 20.0).unwrap(),
            enabled: true,
            visible: true,
        })
        .collect()
}

fn patch(id: &str) -> ControlPatch {
    ControlPatch {
        id: id.into(),
        bounds: None,
        enabled: None,
        visible: None,
    }
}

#[test]
fn one_record_update_preserves_collection_and_unrelated_capture() {
    let mut ui = Interaction::default();
    ui.replace(controls(4096)).unwrap();
    ui.route(Input::PointerDown([1.0, 1.0]));
    let storage = ui.controls.as_ptr();
    let mut update = patch("button:0");
    update.bounds = Some(Rect::new(40.0, 0.0, 20.0, 20.0).unwrap());
    assert_eq!(
        ui.patch(&[update.clone()]).unwrap(),
        UpdateWork {
            validated: 1,
            changed: 1
        }
    );
    assert_eq!(ui.controls.as_ptr(), storage);
    assert_eq!(ui.focused(), Some("button:4095"));
    assert_eq!(
        ui.patch(&[update]).unwrap(),
        UpdateWork {
            validated: 1,
            changed: 0
        }
    );
    assert_eq!(
        ui.route(Input::PointerUp([1.0, 1.0])),
        Routed {
            consumed: true,
            activated: Some("button:4095".into())
        }
    );
    assert_eq!(&ui.controls[1..], &controls(4096)[1..]);
}

#[test]
fn incremental_matches_rebuild_and_cancels_disabled_capture() {
    let original = controls(3);
    let mut delta = Interaction::default();
    let mut full = Interaction::default();
    delta.replace(original.clone()).unwrap();
    full.replace(original.clone()).unwrap();
    for ui in [&mut delta, &mut full] {
        ui.route(Input::PointerDown([1.0, 1.0]));
        ui.route(Input::KeyDown {
            key: Key::Enter,
            shift: false,
        });
    }
    let mut a = patch("button:0");
    a.bounds = Some(Rect::new(50.0, 0.0, 20.0, 20.0).unwrap());
    let mut b = patch("button:1");
    b.visible = Some(false);
    let mut c = patch("button:2");
    c.enabled = Some(false);
    assert_eq!(delta.patch(&[a.clone(), b, c]).unwrap().changed, 3);
    let mut rebuilt = original;
    rebuilt[0].bounds = a.bounds.unwrap();
    rebuilt[1].visible = false;
    rebuilt[2].enabled = false;
    full.replace(rebuilt).unwrap();
    assert_eq!(delta.controls, full.controls);
    for event in [
        Input::PointerUp([1.0, 1.0]),
        Input::KeyUp(Key::Enter),
        Input::KeyDown {
            key: Key::Tab,
            shift: false,
        },
        Input::KeyUp(Key::Tab),
        Input::PointerDown([51.0, 1.0]),
        Input::PointerUp([51.0, 1.0]),
    ] {
        assert_eq!(delta.route(event), full.route(event));
        assert_eq!(delta.focused(), full.focused());
    }
}

#[test]
fn invalid_batches_are_atomic_and_replacement_rebuilds_index() {
    let mut ui = Interaction::default();
    ui.replace(controls(2)).unwrap();
    ui.route(Input::PointerDown([1.0, 1.0]));
    let mut valid = patch("button:1");
    valid.enabled = Some(false);
    let mut invalid = patch("button:0");
    invalid.bounds = Some(Rect {
        x: 0.0,
        y: 0.0,
        width: f64::NAN,
        height: 1.0,
    });
    for batch in [
        vec![valid.clone(), invalid],
        vec![valid.clone(), patch("missing")],
        vec![valid.clone(), valid.clone()],
        vec![valid; 4097],
    ] {
        assert_eq!(ui.patch(&batch), Err(InvalidControls));
        assert_eq!(ui.controls, controls(2));
        assert_eq!(ui.focused(), Some("button:1"));
    }
    assert_eq!(
        ui.route(Input::PointerUp([1.0, 1.0])).activated.as_deref(),
        Some("button:1")
    );
    let mut replacement = controls(1);
    replacement[0].id = "new".into();
    ui.replace(replacement).unwrap();
    assert_eq!(ui.patch(&[patch("button:0")]), Err(InvalidControls));
    assert_eq!(ui.patch(&[patch("new")]).unwrap().changed, 0);
}
