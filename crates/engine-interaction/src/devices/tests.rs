use super::*;
use crate::{
    actions::Actions,
    recording::{Entry, Tape},
};
use serde_json::json;
fn d() -> Device {
    Device {
        id: 1,
        generation: 1,
    }
}
#[test]
fn speech_output_is_an_opt_in_unipolar_numeric_axis() {
    let physical = SPEECH_OUTPUT_LEVEL;
    let mut a = Actions::new(vec![("input:voice".into(), vec![physical.into()])],
        Some(json!({"input:voice":"number"})));
    for value in [-0.1, 1.1, f64::NAN] {
        assert!(!a.sample("speech", physical, value, 1, None, None));
    }
    assert!(a.sample("speech", physical, 0.4, 1, None, None));
    assert!(a.sample("speech", physical, 0., 2, None, None));
    assert_eq!(a.pending.iter().map(|e|e["value"].as_f64().unwrap()).collect::<Vec<_>>(), vec![0.4, 0.]);
    assert!(!valid_binding(physical, Some("boolean")));
    assert!(!Actions::new(vec![], Some(json!({}))).sample("speech", physical, 1., 1, None, None));
}
#[test]
fn axis_endpoints_deadzone_repeat_stale_generation_and_removal() {
    assert_eq!(deadzone(-1., false, 0.15), Ok(-1.));
    assert_eq!(deadzone(1., true, 0.15), Ok(1.));
    assert_eq!(deadzone(0.15, false, 0.15), Ok(0.));
    assert!(deadzone(-0.1, true, 0.15).is_err());
    assert!(deadzone(f64::NAN, false, 0.15).is_err());
    let mut s = Devices::default();
    assert!(
        s.pad(PadEvent::Axis {
            device: d(),
            axis: Axis::LeftX,
            value: 1.
        })
        .is_err()
    );
    s.pad(PadEvent::Connected { device: d() }).unwrap();
    let e = PadEvent::Axis {
        device: d(),
        axis: Axis::LeftX,
        value: 1.,
    };
    assert_eq!(s.pad(e).unwrap()[0].value, 1.);
    assert!(s.pad(e).unwrap().is_empty());
    assert_eq!(
        s.pad(PadEvent::Removed { device: d() }).unwrap()[0].value,
        0.
    );
    assert!(s.pad(e).is_err());
}
#[test]
fn multitouch_cancel_does_not_activate_or_promote_second_contact() {
    let mut s = Devices::default();
    let t = Touch {
        device: d(),
        contact: 1,
        phase: Phase::Start,
        position: [20., 40.],
    };
    assert!(matches!(
        s.touch(t, 2.).unwrap().unwrap().ui,
        Some(Input::PointerDown([10., 20.]))
    ));
    assert!(s.touch(t, 2.).unwrap().is_none());
    assert!(
        s.touch(Touch { contact: 2, ..t }, 2.)
            .unwrap()
            .unwrap()
            .ui
            .is_none()
    );
    assert_eq!(s.contact_count(), 2);
    assert!(matches!(
        s.touch(
            Touch {
                phase: Phase::Cancel,
                ..t
            },
            2.
        )
        .unwrap()
        .unwrap()
        .ui,
        Some(Input::PointerCancel)
    ));
    assert!(
        s.touch(
            Touch {
                phase: Phase::End,
                contact: 2,
                ..t
            },
            2.
        )
        .unwrap()
        .unwrap()
        .ui
        .is_none()
    );
    assert_eq!(s.contact_count(), 0);
    for contact in 0..MAX_CONTACTS as u64 {
        s.touch(Touch { contact, ..t }, 1.).unwrap();
    }
    assert!(s.touch(Touch { contact: 100, ..t }, 1.).is_err());
    s.cancel();
    assert_eq!(s.contact_count(), 0);
}
#[test]
fn world_surface_tap_is_an_atomic_camera_plane_sample_and_swipes_are_exclusive() {
    use crate::gestures::{Source, TAP_X, TAP_Y, TAP, SWIPE_LEFT};
    let keys = [TAP_X, TAP_Y, TAP, SWIPE_LEFT];
    let mut a = Actions::new(
        keys.iter().map(|s| ((*s).into(), vec![(*s).into()])).collect(),
        Some(json!({TAP_X:"number", TAP_Y:"number", TAP:"boolean", SWIPE_LEFT:"boolean"})),
    );
    let mut sample = |phase, point, owned| a.surface_event(Source::Touch, phase, point, [1200, 600], owned, 1, None, None);
    sample(Phase::Start, [1050., 300.], false);
    assert!(sample(Phase::End, [1050., 300.], false));
    sample(Phase::Start, [900., 300.], false);
    sample(Phase::Move, [810., 300.], false);
    assert!(sample(Phase::End, [690., 310.], false));
    sample(Phase::Start, [600., 300.], true);
    assert!(!sample(Phase::End, [600., 300.], false));
    sample(Phase::Start, [600., 300.], false);
    sample(Phase::Move, [600., 450.], false);
    assert!(!sample(Phase::End, [600., 300.], false));
    sample(Phase::Start, [600., 300.], false);
    sample(Phase::Cancel, [600., 300.], false);
    assert!(!sample(Phase::End, [600., 300.], false));
    assert_eq!(a.pending.iter().map(|v|(v["action"].as_str().unwrap(),v["value"].as_f64().unwrap())).collect::<Vec<_>>(),
        [(TAP_X,1.5),(TAP_Y,0.),(TAP,1.),(TAP,0.),(TAP_X,0.),(TAP_Y,0.),(SWIPE_LEFT,1.),(SWIPE_LEFT,0.)]);
    assert_eq!(a.held_count(), 0);
}
#[test]
fn world_surface_disarms_at_resize_or_focus_loss_and_rejects_queue_pressure_atomically() {
    use crate::gestures::{Source, TAP};
    let mut a=Actions::new(vec![("tap".into(),vec![TAP.into()])],Some(json!({"tap":"boolean"})));
    a.surface_event(Source::Mouse, Phase::Start, [50.;2], [100;2], false, 2,None,None);
    assert!(!a.surface_event(Source::Mouse,Phase::End,[50.;2],[150;2],false,2,None,None));
    a.surface_event(Source::Mouse, Phase::Start, [50.;2], [100;2], false, 3,None,None);
    a.cancel_devices();
    assert!(!a.surface_event(Source::Mouse,Phase::End,[50.;2],[100;2],false,3,None,None));
    a.pending.resize(crate::actions::INPUT_LIMIT-1,serde_json::Value::Null);
    a.surface_event(Source::Mouse, Phase::Start, [50.;2], [100;2], false, 4,None,None);
    assert!(!a.surface_event(Source::Mouse,Phase::End,[50.;2],[100;2],false,4,None,None));
    assert_eq!(a.pending.len(),crate::actions::INPUT_LIMIT-1);
    assert!(!Actions::new(vec![("old".into(),vec!["TouchContact".into()])],Some(json!({"old":"number"}))).surface_enabled());
}
#[test]
fn simultaneous_stick_look_and_hud_button_keep_independent_captures() {
    use crate::thumb_controls::{Finger, Hit, LOOK, STICK, ZONE};
    use ai_game_ui::Rect;
    let mut actions = Actions::new(
        [STICK[0], STICK[1], LOOK[0], LOOK[1], ZONE].map(|key| (key.into(), vec![key.into()])).to_vec(),
        Some(json!({"TouchStickX":"number","TouchStickY":"number","TouchStickZone":"boolean","TouchLookX":"number","TouchLookY":"number"})),
    );
    let stick = Finger::Touch(d(), 3);
    let camera = Finger::Touch(d(), 8);
    let button = Finger::Touch(d(), 12);
    let bounds = Rect::new(20., 50., 100., 100.).unwrap();
    assert!(actions.thumbs_enabled());
    assert!(!actions.surface_enabled());
    actions.thumb_event(stick, Phase::Start, [70., 100.], 400., Hit::Stick("hud:move", bounds), 1, None, None);
    assert!(actions.pending.is_empty());
    actions.thumb_event(camera, Phase::Start, [390., 110.], 400., Hit::Background, 2, None, None);
    actions.thumb_event(stick, Phase::Move, [70., 20.], 400., Hit::Background, 2, None, None);
    assert_eq!(actions.stick_visual(), Some(("hud:move", [0., 1.])));
    let click = actions.thumb_event(button, Phase::Start, [600., 300.], 400., Hit::Button, 3, None, None);
    assert!(matches!(click, Some(Input::PointerDown([600., 300.]))));
    actions.thumb_event(camera, Phase::Move, [430., 90.], 400., Hit::Button, 3, None, None);
    let click = actions.thumb_event(button, Phase::End, [600., 300.], 400., Hit::Background, 4, None, None);
    assert!(matches!(click, Some(Input::PointerUp([600., 300.]))));
    actions.thumb_event(camera, Phase::End, [430., 90.], 400., Hit::Background, 5, None, None);
    assert_eq!(actions.held_count(), 1);
    actions.thumb_event(stick, Phase::Cancel, [0.;2], 400., Hit::Background, 5, None, None);
    assert_eq!(actions.held_count(), 0);
    assert_eq!(actions.stick_visual(), None);
    assert_eq!(actions.pending.iter().map(|v|(v["action"].as_str().unwrap(), v["value"].as_f64().unwrap())).collect::<Vec<_>>(),
        [(STICK[1],1.),(LOOK[0],0.1),(LOOK[0],0.),(LOOK[1],-0.05),(LOOK[1],0.),(STICK[1],0.)]);
}

#[test]
fn virtual_stick_cannot_steal_focus_from_overlay_or_resume_after_cancel_and_restore() {
    use crate::thumb_controls::{Finger, Hit};
    use crate::ui::Model;
    use ai_game_ui::{Rect, interaction::Control};
    let mut ui = Model::new("doc:1".into(), [("hud:stick".into(), "zone".into())].into());
    let bounds = Rect::new(0.,0.,100.,100.).unwrap();
    let control = |name:&str, active| Control {id:name.into(),bounds,visible:active,enabled:true};
    let view = ui.prepare(1, vec![control("hud:stick",true), control("hud:menu",true)], vec![]).unwrap();
    assert!(matches!(ui.thumb_hit([50.;2],Some("zone")),Hit::Background));
    ui.presented(&view).unwrap();
    assert!(matches!(ui.thumb_hit([50.;2],Some("zone")),Hit::Button));
    let view = ui.prepare(2,vec![control("hud:stick",true), control("hud:menu",false)],vec![]).unwrap();
    ui.presented(&view).unwrap();
    let declarations = json!({"x":"number","zone":"boolean"});
    let mut actions = Actions::new(vec![("x".into(),vec!["TouchStickX".into()]),("zone".into(),vec!["TouchStickZone".into()])],Some(declarations.clone()));
    let hit = || ui.thumb_hit([75.,50.],Some("zone"));
    for restore in [false,true] {
        actions.thumb_event(Finger::Mouse,Phase::Start,[75.,50.],200.,hit(),1,None,None);
        assert_eq!(actions.held_count(),1);
        if restore {
            actions.replace_context(declarations.clone());
            assert!(actions.resample().iter().all(|a| a.value == 0.));
        } else {
            actions.reset_thumbs();
            actions.flush(2,None,None);
            assert_eq!(actions.pending.last().unwrap()["value"],0.);
        }
        actions.thumb_event(Finger::Mouse,Phase::Move,[99.,50.],200.,hit(),3,None,None);
        assert_eq!(actions.held_count(),0);
        assert_eq!(actions.stick_visual(),None);
    }
    // The old physical contact cannot resume across pause, but a genuinely
    // new contact can start off-center without a neutral movement first.
    let route = |revision| Some(ai_game_runtime::input::GameRoute {session:"game:1".into(), revision});
    actions.sync_game_route(route(1));
    actions.thumb_event(Finger::Mouse,Phase::Start,[75.,50.],200.,hit(),4,None,None);
    actions.sync_game_route(route(2));
    actions.thumb_event(Finger::Mouse,Phase::Move,[80.,50.],200.,hit(),5,None,None);
    assert_eq!(actions.held_count(),0);
    actions.thumb_event(Finger::Mouse,Phase::End,[80.,50.],200.,hit(),6,None,None);
    actions.thumb_event(Finger::Mouse,Phase::Start,[75.,50.],200.,hit(),7,None,None);
    assert_eq!(actions.held_count(),1);
}
#[test]
fn analog_sources_restore_surviving_value_and_rebind_is_atomic_versioned() {
    let mut a = Actions::new(
        vec![("move".into(), vec!["GamepadLeftX".into(), "KeyW".into()])],
        Some(json!({"move":"number"})),
    );
    assert!(a.sample("pad:1", "GamepadLeftX", 0.5, 1, None, None));
    assert!(a.sample("pad:2", "GamepadLeftX", 1., 1, None, None));
    assert!(a.sample("pad:2", "GamepadLeftX", 0., 1, None, None));
    assert_eq!(a.pending.last().unwrap()["value"], 0.5);
    assert!(
        a.rebind(1, vec![("unknown".into(), vec!["KeyQ".into()])])
            .is_err()
    );
    assert_eq!(a.held_count(), 1);
    assert_eq!(a.mapping_revision(), 1);
    assert_eq!(
        a.rebind(1, vec![("move".into(), vec!["KeyQ".into()])]),
        Ok(2)
    );
    assert_eq!(a.held_count(), 0);
    assert!(a.pending_releases().contains("move"));
    assert!(a.rebind(1, vec![]).is_err());
    a.flush(2, None, None);
    assert_eq!(a.pending.last().unwrap()["value"], 0.);
    assert_eq!(a.binding("KeyQ"), Some("move".into()));
}
#[test]
fn semantic_recording_binds_revision_declared_types_and_release() {
    let mut a = Actions::new(
        vec![("go".into(), vec!["GamepadSouth".into()])],
        Some(json!({"go":"boolean"})),
    );
    a.begin_recording().unwrap();
    assert!(a.rebind(1, vec![]).is_err());
    a.press("pad", "go", 1., 1, None, None);
    a.release("pad", 2, None, None);
    let t = a.finish_recording().unwrap();
    assert_eq!(t.entries.len(), 2);
    assert_eq!(t.mapping_revision, 1);
    assert!(
        t.admit(1, a.mapping_identity(), |s| a.kind(s).map(str::to_owned))
            .is_ok()
    );
    assert!(
        t.admit(2, a.mapping_identity(), |s| a.kind(s).map(str::to_owned))
            .is_err()
    );
    let invalid = Tape {
        entries: vec![Entry {
            tick: 1,
            action: "go".into(),
            value: 1.,
        }],
        ..t
    };
    assert_eq!(
        invalid.admit(1, a.mapping_identity(), |_| Some("boolean".into())),
        Err("INPUT_REPLAY_RELEASE_REQUIRED")
    );
}
#[test]
fn ui_navigation_uses_visible_order_and_cancel_never_activates() {
    use ai_game_ui::{
        Rect,
        interaction::{Control, Interaction},
    };
    let mut ui = Interaction::default();
    ui.replace(vec![
        Control {
            id: "a".into(),
            bounds: Rect::new(0., 0., 20., 20.).unwrap(),
            enabled: true,
            visible: true,
        },
        Control {
            id: "b".into(),
            bounds: Rect::new(0., 30., 20., 20.).unwrap(),
            enabled: true,
            visible: true,
        },
    ])
    .unwrap();
    assert!(ui.route(Input::Navigate { previous: false }).consumed);
    assert_eq!(ui.focused(), Some("a"));
    ui.route(Input::Navigate { previous: false });
    assert_eq!(ui.focused(), Some("b"));
    assert_eq!(ui.route(Input::Confirm).activated, Some("b".into()));
    ui.route(Input::PointerDown([1., 1.]));
    assert!(ui.route(Input::PointerCancel).activated.is_none());
    assert!(ui.route(Input::PointerUp([1., 1.])).activated.is_none());
}
#[test]
fn keyboard_release_restores_axis_and_queue_pressure_retains_release_order() {
    let mut a = Actions::new(
        vec![("move".into(), vec!["GamepadLeftX".into(), "KeyW".into()])],
        Some(json!({"move":"number"})),
    );
    a.sample("pad", "GamepadLeftX", 0.5, 1, None, None);
    a.press("KeyW", "move", 1., 1, None, None);
    a.release("KeyW", 2, None, None);
    assert_eq!(a.pending.last().unwrap()["value"], 0.5);
    a.press("KeyW", "move", 1., 3, None, None);
    while a.pending.len() < crate::actions::INPUT_LIMIT {
        assert!(a.enqueue("move", 1., 3, None, None));
    }
    a.release("KeyW", 4, None, None);
    assert!(!a.held("KeyW"));
    a.pending.clear();
    a.flush(5, None, None);
    assert_eq!(a.pending[0]["value"], 0.5);
    a.cancel_devices();
    a.flush(6, None, None);
    assert_eq!(a.pending.last().unwrap()["value"], 0.);
    assert_eq!(a.held_count(), 0);
}
#[test]
fn replay_held_values_cancel_and_recorded_identity_rejects_other_mapping() {
    let mut a = Actions::new(
        vec![("go".into(), vec!["KeyW".into()])],
        Some(json!({"go":"number"})),
    );
    assert!(a.replay_sample("go", 2., 1, None, None));
    assert_eq!(a.held_count(), 1);
    a.cancel_devices();
    a.flush(2, None, None);
    assert_eq!(a.pending.last().unwrap()["value"], 0.);
    let t = Tape {
        version: "semantic-input/1".into(),
        mapping_revision: 1,
        mapping_identity: "other".into(),
        entries: vec![Entry {
            tick: 1,
            action: "go".into(),
            value: 0.,
        }],
        truncated: false,
    };
    assert_eq!(
        t.admit(1, a.mapping_identity(), |_| Some("number".into())),
        Err("INPUT_REPLAY_CONTRACT")
    );
}
#[test]
fn ui_activation_restores_aggregate_and_rebinding_changes_quit_key_guard() {
    let mut a = Actions::new(
        vec![("go".into(), vec!["GamepadLeftX".into()])],
        Some(json!({"go":"number"})),
    );
    assert!(!a.is_bound("KeyQ"));
    a.sample("a", "GamepadLeftX", 0.5, 1, None, None);
    a.sample("b", "GamepadLeftX", 1., 1, None, None);
    a.pending.clear();
    assert!(a.activate(
        "go",
        ai_game_runtime::input::UiTarget {
            session: "s".into(),
            document: "d".into(),
            node: "n".into(),
            view: 1
        },
        2,
        None,
        None
    ));
    assert_eq!(a.pending.len(), 1);
    assert_eq!(a.pending[0]["value"], 1.);
    a.rebind(1, vec![("go".into(), vec!["KeyQ".into()])])
        .unwrap();
    assert!(a.is_bound("KeyQ"));
    assert_eq!(a.held_count(), 0);
}
#[test]
fn final_release_supersedes_a_pending_analog_restore() {
    let mut a=Actions::new(vec![("go".into(),vec!["GamepadLeftX".into(),"KeyW".into()])],Some(json!({"go":"number"})));
    a.sample("pad","GamepadLeftX",0.5,1,None,None);a.press("KeyW","go",1.,1,None,None);
    while a.pending.len()<crate::actions::INPUT_LIMIT{assert!(a.enqueue("go",1.,1,None,None));}
    a.release("KeyW",2,None,None);a.release("pad",2,None,None);a.pending.clear();a.flush(3,None,None);
    assert_eq!(a.held_count(),0);assert_eq!(a.pending.len(),1);assert_eq!(a.pending[0]["value"],0.);
}
#[test]
fn semantic_recording_bounds_encoded_bytes_and_rejects_truncation() {
    let id="中".repeat(80);
    let mut a=Actions::new(vec![(id.clone(),vec!["KeyW".into()])],Some(json!({id.clone():"number"})));
    a.begin_recording().unwrap();
    for tick in 0..24 {assert!(a.enqueue(&id,if tick%2==0{1.}else{0.},tick,None,None));}
    let tape=a.finish_recording().unwrap();
    assert!(tape.truncated);assert!(tape.entries.len()<24);
    assert!(serde_json::to_vec(&tape).unwrap().len()<=crate::recording::MAX_BYTES);
    assert_eq!(tape.admit(a.mapping_revision(),a.mapping_identity(),|_|Some("number".into())),Err("INPUT_REPLAY_CONTRACT"));
    let mut forged=tape.clone();forged.truncated=false;forged.entries=vec![crate::recording::Entry{tick:0,action:id,value:0.};24];
    assert_eq!(forged.admit(a.mapping_revision(),a.mapping_identity(),|_|Some("number".into())),Err("INPUT_REPLAY_CONTRACT"));
}

fn point_actions() -> Actions {
    use crate::gestures::{POINT_X, POINT_Y, POINT_DOWN, POINT_CANCEL};
    let keys = [POINT_X, POINT_Y, POINT_DOWN, POINT_CANCEL];
    let bindings = keys.map(|key| (key.to_owned(), vec![key.to_owned()])).into();
    Actions::new(bindings, Some(json!({POINT_X:"number",POINT_Y:"number",POINT_DOWN:"boolean",POINT_CANCEL:"boolean"})))
}

fn queued(a: &Actions) -> Vec<(&str, f64)> {
    a.pending.iter().map(|v| (v["action"].as_str().unwrap(),v["value"].as_f64().unwrap())).collect()
}

#[test]
fn point_press_move_release_and_ui_ownership_match_on_mouse_and_touch() {
    use crate::gestures::{Source, POINT_X as X, POINT_Y as Y, POINT_DOWN as DOWN, POINT_CANCEL as CANCEL};
    for source in [Source::Touch, Source::Mouse] {
        let mut a = point_actions();
        let mut sample = |phase, pos, ui| a.surface_event(source, phase, pos, [1200,600], ui, 1,None,None);
        assert!(!sample(Phase::Start,[600.,300.],true));
        assert!(!sample(Phase::Move,[900.,300.],false));
        assert!(!sample(Phase::End,[900.,300.],false));
        assert!(sample(Phase::Start,[600.,300.],false));
        assert!(sample(Phase::Move,[900.,150.],false));
        assert!(sample(Phase::End,[1050.,450.],false));
        assert_eq!(queued(&a), [(CANCEL,0.),(X,0.),(Y,0.),(DOWN,1.),(X,1.),(Y,0.5),(X,1.5),(Y,-0.5),(DOWN,0.)]);
        assert_eq!(a.held_count(),0);
    }
}

#[test]
fn point_cancel_fence_precedes_next_press_after_capacity_or_focus_loss() {
    use crate::gestures::{Source, POINT_X as X, POINT_Y as Y, POINT_DOWN as DOWN, POINT_CANCEL as CANCEL};
    let mut a=point_actions();
    assert!(a.surface_event(Source::Mouse,Phase::Start,[50.,50.],[100,100],false,1,None,None));
    a.pending.resize(crate::actions::INPUT_LIMIT, serde_json::Value::Null);
    assert!(!a.surface_event(Source::Mouse,Phase::End,[55.,55.],[100,100],false,1,None,None));
    assert_eq!(a.held_count(),0);
    a.pending.clear();
    assert!(a.surface_event(Source::Touch,Phase::Start,[50.,50.],[100,100],false,2,None,None));
    assert_eq!(queued(&a),[(CANCEL,1.),(DOWN,0.),(CANCEL,0.),(X,0.),(Y,0.),(DOWN,1.)]);
    a.pending.clear();
    a.cancel_devices(); a.flush(3,None,None);
    assert_eq!(queued(&a),[(CANCEL,1.),(DOWN,0.)]);
    assert!(!a.surface_event(Source::Touch,Phase::End,[50.,50.],[100,100],false,3,None,None));
}

#[test]
fn points_reject_unadmitted_start_and_cancel_for_resize_ui_and_explicit_cancel() {
    use crate::gestures::{Source, POINT_DOWN as DOWN, POINT_CANCEL as CANCEL};
    let mut a=point_actions();
    a.pending.resize(crate::actions::INPUT_LIMIT-1,serde_json::Value::Null);
    assert!(!a.surface_event(Source::Touch,Phase::Start,[50.;2],[100;2],false,1,None,None));
    a.pending.clear();
    assert!(!a.surface_event(Source::Touch,Phase::Move,[49.;2],[100;2],false,1,None,None));
    assert!(!a.surface_event(Source::Touch,Phase::End,[50.;2],[100;2],false,1,None,None));
    for (phase,size,owned) in [(Phase::Move,[180;2],false),(Phase::Move,[100;2],true),(Phase::Cancel,[100;2],false)] {
        assert!(a.surface_event(Source::Touch,Phase::Start,[50.;2],[100;2],false,2,None,None));
        a.pending.clear();
        assert!(!a.surface_event(Source::Mouse,Phase::Move,[60.;2],[100;2],false,2,None,None));
        a.surface_event(Source::Touch,phase,[50.;2],size,owned,2,None,None);
        assert_eq!(queued(&a),[(CANCEL,1.),(DOWN,0.)]);
        a.pending.clear();
    }
}
