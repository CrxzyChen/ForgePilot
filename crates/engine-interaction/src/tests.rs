use crate::{actions::Actions, ui::Model};
use ai_game_ui::{
    interaction::{Input, Key},
    session::Session,
};
use serde_json::json;

fn actions() -> Actions {
    Actions::new(
        vec![("input:go".into(), vec!["KeyW".into(), "ArrowUp".into()])],
        Some(json!({"input:go":"boolean"})),
    )
}
fn target() -> ai_game_runtime::input::UiTarget {
    ai_game_runtime::input::UiTarget {
        session: "session:test".into(),
        document: "ui:menu".into(),
        node: "menu:start".into(),
        view: 1,
    }
}
#[test]
fn physical_sources_share_one_action_and_preserve_same_cycle_edges() {
    let mut a = actions();
    assert_eq!(a.binding("ArrowUp").as_deref(), Some("input:go"));
    assert!(a.press("KeyW", "input:go", 1., 0, None, None));
    assert!(a.press("KeyW", "input:go", 1., 0, None, None));
    assert!(a.press("ArrowUp", "input:go", 1., 0, None, None));
    assert_eq!(a.pending.len(), 1);
    a.release("KeyW", 0, None, None);
    assert_eq!(a.pending.len(), 1);
    a.release("ArrowUp", 0, None, None);
    a.release("ArrowUp", 0, None, None);
    assert_eq!(a.pending.len(), 2);
    assert_eq!(a.pending[0]["value"], 1.);
    assert_eq!(a.pending[1]["value"], 0.);
}
#[test]
fn full_queue_retains_release_fence_and_new_input_cannot_overtake() {
    let mut a = actions();
    a.press("KeyW", "input:go", 1., 0, None, None);
    for _ in 1..256 {
        assert!(a.enqueue("input:go", 1., 0, None, None));
    }
    a.release("KeyW", 0, None, None);
    assert!(a.pending_releases().contains("input:go"));
    assert_eq!(a.held_count(), 0);
    assert!(!a.enqueue("input:go", 1., 0, None, None));
    assert_eq!(a.pending.len(), 256);
    a.pending.clear();
    assert!(a.enqueue("input:go", 1., 1, None, None));
    assert_eq!(
        a.pending
            .iter()
            .map(|v| v["value"].as_f64().unwrap())
            .collect::<Vec<_>>(),
        vec![0., 1.]
    );
    assert!(a.pending_releases().is_empty());
}
#[test]
fn ui_gesture_is_atomic_at_capacity_and_restores_existing_hold() {
    let mut a = actions();
    for _ in 0..255 {
        a.enqueue("input:go", 0., 0, None, None);
    }
    assert!(!a.activate("input:go", target(), 0, None, None));
    assert_eq!(a.pending.len(), 255);
    a.pending.clear();
    assert!(a.activate("input:go", target(), 0, None, None));
    assert_eq!(
        a.pending
            .iter()
            .map(|v| v["value"].as_f64().unwrap())
            .collect::<Vec<_>>(),
        vec![1., 0.]
    );
    assert!(a.pending.iter().all(|v| v["ui"]["view"] == 1));
    a.pending.clear();
    a.press("KeyW", "input:go", 1., 0, None, None);
    a.pending.clear();
    assert!(a.activate("input:go", target(), 0, None, None));
    assert_eq!(a.pending.len(), 1);
    assert_eq!(a.pending[0]["value"], 1.);
}
#[test]
fn blur_disconnect_replacement_and_close_retire_device_state() {
    let mut a = actions();
    a.press("KeyW", "input:go", 1., 0, None, None);
    a.shift = true;
    a.cancel_devices();
    a.flush(0, None, None);
    assert_eq!(a.held_count(), 0);
    assert!(!a.shift);
    assert_eq!(a.pending[1]["value"], 0.);
    a.press("Mouse0", "input:go", 1., 0, None, None);
    a.replace_context(json!({"input:go":"number"}));
    assert_eq!(a.held_count(), 0);
    assert_eq!(a.resample()[0].value, 0.);
    a.hold("Mouse0", "input:go", 1.);
    a.cancel_devices();
    a.terminate();
    assert!(a.pending_releases().is_empty());
    assert!(!a.enqueue("input:go", 1., 0, Some("NATIVE_WORKER_CLOSED"), None));
}
fn pointer_actions(y_kind: &str) -> Actions {
    Actions::new(vec![
        ("input:look-x".into(), vec!["MouseDeltaX".into()]),
        ("input:look-y".into(), vec!["MouseDeltaY".into()]),
    ], Some(json!({"input:look-x":"number","input:look-y":y_kind})))
}
#[test]
fn pointer_motion_is_ordered_delta_and_never_a_held_velocity() {
    let mut a = pointer_actions("number");
    assert!(a.pointer_motion([0.25, 0.5], 1, None, None));
    assert!(a.pending.is_empty());
    assert!(a.pointer_motion([0.5, 0.25], 2, None, None));
    assert_eq!(a.pending.len(), 2);
    assert_eq!(a.pending[0]["action"], "input:look-x");
    assert_eq!(a.pending[0]["value"], 0.25);
    assert_eq!(a.pending[1]["value"], -0.25);
    assert_eq!(a.held_count(), 0);
    assert!(a.pointer_motion([0.5, 0.25], 3, None, None));
    assert_eq!(a.pending.len(), 2);
    assert!(a.resample().iter().all(|action| action.value == 0.));
}
#[test]
fn pointer_motion_resets_at_focus_viewport_and_world_boundaries() {
    let mut a = pointer_actions("number");
    a.pointer_motion([0.1, 0.1], 0, None, None);
    for boundary in 0..4 {
        match boundary {
            0 => a.cancel_devices(),
            1 => a.reset_pointer_motion(),
            2 => a.replace_context(json!({"input:look-x":"number","input:look-y":"number"})),
            _ => a.terminate(),
        }
        assert!(a.pointer_motion([0.9, 0.9], 1, None, None));
        assert!(a.pending.is_empty());
    }
    assert!(!a.pointer_motion([0.2, 0.2], 2, Some("NATIVE_WORKER_CLOSED"), None));
    assert!(a.pointer_motion([0.1, 0.1], 3, None, None));
    assert!(!a.pointer_motion([f64::NAN, 0.1], 4, None, None));
    assert!(a.pointer_motion([0.9, 0.9], 5, None, None));
    assert!(a.pending.is_empty());
}
#[test]
fn pointer_axes_admit_atomically_and_keep_type_and_capacity_failures() {
    let mut a = pointer_actions("boolean");
    a.pointer_motion([0., 0.], 0, None, None);
    assert!(!a.pointer_motion([0.5, 0.5], 1, None, None));
    assert!(a.pending.is_empty());
    assert_eq!(a.last_receipt.as_ref().unwrap()["code"], "NATIVE_POINTER_INPUT_TYPE");
    let mut a = pointer_actions("number");
    for _ in 0..255 { assert!(a.enqueue("input:look-x", 0., 0, None, None)); }
    a.pointer_motion([0., 0.], 0, None, None);
    assert!(!a.pointer_motion([0.5, 0.5], 1, None, None));
    assert_eq!(a.pending.len(), 255);
    assert_eq!(a.last_receipt.as_ref().unwrap()["code"], "NATIVE_INPUT_QUEUE_LIMIT");
}
// The test supplies actual prepared geometry independently of interaction.
// Original input/visibility assertions below remain unchanged.
struct Menu {
    input:Model,
    layout:Session,
    state_limits:std::collections::BTreeMap<String,usize>,
    version:u64,
    prepared:Option<crate::ui::View>,
}
impl std::ops::Deref for Menu {type Target=Model;fn deref(&self)->&Model{&self.input}}
impl std::ops::DerefMut for Menu {fn deref_mut(&mut self)->&mut Model{&mut self.input}}
impl Menu {
    fn capture(&mut self)->Result<((),crate::ui::View),String>{
        if self.prepared.is_none(){
            let nodes=self.layout.nodes();
            self.prepared=Some(self.input.prepare(self.version,nodes.iter().filter_map(|n|n.control()).collect(),nodes.iter().filter(|n|n.visible&&n.enabled).map(|n|(n.id.clone(),n.clipped)).collect())?);
        }
        Ok(((),self.prepared.as_ref().unwrap().clone()))
    }
    fn resize(&mut self,size:[u32;2],scale:f64)->Result<(),String>{
        if self.layout.resize(ai_game_ui::Rect::new(0.,0.,size[0] as f64/scale,size[1] as f64/scale).unwrap()).map_err(|e|format!("{e:?}"))? {
            self.version+=1;self.prepared=None;
        }Ok(())
    }
    fn commit(&mut self,rows:&std::collections::BTreeMap<(String,String),crate::ui::Fields>)->Result<(),String>{
        let patches:Vec<_>=rows.iter().map(|((_,id),f)|{
            assert!(f.text.len()<=self.state_limits[id]);
            (id.as_str(),ai_game_ui::session::StatePatch{text:Some(f.text.clone()),visible:Some(f.visible),enabled:Some(f.enabled)})
        }).collect();
        let changed=self.layout.patch_document_states(patches).map_err(|e|format!("{e:?}"))?;
        if !changed.changed_ids.is_empty(){self.version+=1;self.prepared=None;}Ok(())
    }
}
fn menu() -> Menu {
    let mut layout=Session::new(include_bytes!("../../../tests/fixtures/r10-ui-source/menu.ui.json"),ai_game_ui::Rect::new(0.,0.,1280.,720.).unwrap()).unwrap();
    layout.defer_controls();
    Menu{input:Model::new("ui:menu".into(),[("menu:start".into(),"input:go".into())].into()),layout,state_limits:Default::default(),version:1,prepared:None}
}

#[test]
fn only_presented_geometry_can_capture_input_and_versions_are_owner_bound() {
    let mut ui = menu();
    ui.require_presentation();
    let (_, first) = ui.capture().unwrap();
    assert!(
        !ui.input(Input::PointerDown([150., 200.]))
            .unwrap()
            .0
            .consumed
    );
    ui.input(Input::PointerUp([150., 200.])).unwrap();
    ui.presented(&first).unwrap();
    assert!(
        ui.input(Input::PointerDown([150., 200.]))
            .unwrap()
            .0
            .consumed
    );
    ui.resize([640, 360], 1.).unwrap();
    let (_, second) = ui.capture().unwrap();
    // Prepared resize is not permission to hit its new geometry.
    assert_eq!(
        ui.input(Input::PointerUp([150., 200.]))
            .unwrap()
            .1
            .as_deref(),
        Some("input:go")
    );
    ui.presented(&second).unwrap();
    assert!(ui.presented(&first).is_err());
    let (_, foreign) = menu().capture().unwrap();
    assert!(ui.presented(&foreign).is_err());
    ui.close();
    assert!(ui.input(Input::KeyUp(Key::Enter)).is_err());
}
#[test]
fn painted_disabled_target_cancels_capture_without_falling_through() {
    let mut ui = menu();
    ui.state_limits.insert("menu:start".into(), 128);
    ui.require_presentation();
    let (_, first) = ui.capture().unwrap();
    ui.presented(&first).unwrap();
    ui.input(Input::PointerDown([150., 200.])).unwrap();
    ui.commit(
        &[(
            ("ui:menu".into(), "menu:start".into()),
            crate::ui::Fields {
                text: "Start".into(),
                visible: true,
                enabled: false,
            },
        )]
        .into(),
    )
    .unwrap();
    let (_, next) = ui.capture().unwrap();
    ui.presented(&next).unwrap();
    let (routed, action) = ui.input(Input::PointerUp([150., 200.])).unwrap();
    assert!(routed.consumed);
    assert!(action.is_none());
}

#[test]
fn presented_view_ack_only_repaints_when_visible_admission_changes_focus() {
    let mut ui=menu();
    ui.state_limits.insert("menu:start".into(),128);
    ui.require_presentation();
    let (_,first)=ui.capture().unwrap();
    assert!(!ui.presented(&first).unwrap());
    assert_eq!(ui.input.visible_version(),first.version());
    ui.input(Input::PointerDown([150.,200.])).unwrap();
    assert!(ui.input.focused().is_some());
    ui.commit(&[(("ui:menu".into(),"menu:start".into()),crate::ui::Fields{
        text:"Start".into(),visible:true,enabled:false,
    })].into()).unwrap();
    let (_,next)=ui.capture().unwrap();
    assert!(ui.input.focused().is_some(),"prepared geometry is not visible authority");
    assert!(ui.presented(&next).unwrap(),"removing visible focus still needs paint");
    assert!(ui.input.focused().is_none());
    assert!(!ui.presented(&next).unwrap(),"an idempotent ACK is not new paint demand");
    assert!(ui.presented(&first).is_err(),"stale versions remain rejected");
}
