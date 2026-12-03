use super::*;
#[test]
fn game_pause_real_physics_navigation_freeze_resume_and_physical_restore() {
    let mut raw=super::navigation_sdk::selected(r#"exports.run={onFixedUpdate(ctx){if(ctx.getGamePause().gameplayTick===0)ctx.navigate({agent:'agent:player',target:[3,.6,0]});ctx.setState(ctx.readNavigation('agent:player'));}};"#);
    let game=raw["systems"][0]["id"].as_str().unwrap().to_owned();
    let module=raw["systems"][0]["module"].clone();
    let code=raw["modules"][0]["code"].as_str().unwrap().to_owned();
    raw["modules"][0]["code"]=json!(format!("{code} exports.menu={{onFixedUpdate(ctx){{if(ctx.tick===4)ctx.setGamePaused(true);if(ctx.tick===14)ctx.setGamePaused(false);if(ctx.applyImpulse!==undefined||ctx.navigate!==undefined)throw Error('control server capability');}}}};"));
    raw["systems"].as_array_mut().unwrap().push(json!({"id":"game:menu","module":module,"export":"menu","writable":[]}));
    raw["game_pause"]=json!({"version":"native-game-pause/1","owner":"game:menu","systems":{game:"gameplay","game:menu":"control"},"actions":{},"events":{}});
    let mut live=open(raw.clone()).unwrap();for tick in 0..5 {live.step(tick).unwrap();}
    let world=live.snapshot();let work=live.navigation_work();let pending=live.state_snapshot().systems.clone();
    let bytes=live.capture_physics_checkpoint().unwrap().encode_untrusted().unwrap();
    let mut restored=program(raw.clone()).restore_untrusted_physics(crate::native_execution::UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),Duration::from_secs(2)).unwrap();
    for tick in 5..15 {
        assert_eq!(live.step(tick).unwrap(),restored.step(tick).unwrap());
        assert_eq!(live.snapshot(),world);assert_eq!(live.navigation_work(),work);assert_eq!(live.state_snapshot().systems,pending);
    }
    assert_eq!(live.game_clock().unwrap().gameplay_tick,5);
    let bytes=live.capture_physics_checkpoint().unwrap().encode_untrusted().unwrap();
    // Global time is now 15, while the solver is still at gameplay time 5.
    restored=program(raw.clone()).restore_untrusted_physics(crate::native_execution::UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),Duration::from_secs(2)).unwrap();
    for tick in 15..35 {assert_eq!(live.step(tick).unwrap(),restored.step(tick).unwrap());}
    assert_ne!(live.snapshot(),world);assert_eq!(live.game_clock().unwrap().gameplay_tick,25);
}
