use crate::actions::Actions;
use ai_game_runtime::input::GameRoute;
use serde_json::json;
#[test]
fn game_pause_route_fences_multiple_held_sources_and_requires_physical_release() {
    let mut a=Actions::new(vec![("input:move".into(),vec!["KeyW".into()])],Some(json!({"input:move":"number"})));
    let route=|revision|Some(GameRoute{session:"session:first".into(),revision});
    a.sync_game_route(route(1));
    assert!(a.sample("keyboard:w","KeyW",1.,0,None,None));
    assert!(a.sample("pad:w","KeyW",1.,0,None,None));
    assert_eq!(a.held_count(),2);
    a.pending.clear();a.sync_game_route(route(2));
    assert_eq!(a.held_count(),0);assert!(a.pending_releases().contains("input:move"));
    assert!(!a.sample("keyboard:w","KeyW",1.,1,None,None));
    assert!(!a.press("pad:w","input:move",1.,1,None,None));
    a.flush(1,None,None);assert_eq!(a.pending[0]["value"],0.);assert_eq!(a.pending[0]["gameRoute"]["revision"],2);
    a.sync_game_route(route(3));
    a.release("keyboard:w",2,None,None);assert!(a.sample("keyboard:w","KeyW",1.,2,None,None));
    assert!(!a.sample("pad:w","KeyW",1.,2,None,None));
    a.sync_game_route(Some(GameRoute{session:"session:restored".into(),revision:2}));
    assert!(a.resample().iter().all(|a|a.value==0.));
    assert!(!a.sample("keyboard:w","KeyW",1.,3,None,None));
    // Focus loss retires sources, so an absent key-up cannot stick forever.
    a.cancel_devices();a.flush(4,None,None);
    assert!(a.sample("keyboard:w","KeyW",1.,4,None,None));
    a.sync_game_route(route(4));
    // Device removal is a neutral sample; a new device can start normally.
    assert!(a.sample("keyboard:w","KeyW",0.,5,None,None));
    assert!(a.sample("keyboard:w","KeyW",1.,5,None,None));
}
