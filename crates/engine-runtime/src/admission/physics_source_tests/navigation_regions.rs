use super::*;
use crate::native_execution::UntrustedNativePhysicsCheckpoint;
fn selected(code: &str) -> Value {
    let mut v = navigation_sdk::selected(code);
    v["physics"]["world"]["bodies"][1]["shape"]["half_extents"] = json!([40, 0.5, 5]);
    let n = &mut v["navigation"];
    n["version"] = json!("native-navigation/2");
    n.as_object_mut().unwrap().remove("geometry");
    n["agents"][0]["speed"] = json!(10);
    n["regions"] = json!({"version":"native-navigation-regions/1","max_resident":1,
        "regions":(0..3).map(|i|{let x=i*10-4;json!({"id":format!("region:{i}"),"geometry":{
            "vertices":[[x,0.5,-3],[x,0.5,3],[x+12,0.5,-3],[x+12,0.5,3]],"triangles":[[0,1,2],[2,1,3]]}})}).collect::<Vec<_>>(),
        "portals":[{"id":"portal:a","regions":["region:0","region:1"],"position":[7,0.6,0]},
                   {"id":"portal:b","regions":["region:1","region:2"],"position":[17,0.6,0]}]});
    v
}
#[test]
fn partitioned_navigation_transfer_preserves_search_residency_and_continuation() {
    let mut source=selected("exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.navigate({agent:'agent:player',target:[26,.6,0]});}};");
    source["persistence"]=json!("native-persistence-mailbox/2");
    source["persistence_regions"]=json!({"version":"native-persistence-regions/1","regions":[
        {"id":"save:actor","roots":[source["objects"][0].clone()],"requires":["save:floor"]},
        {"id":"save:floor","roots":[source["objects"][1].clone()],"requires":[]}]});
    let mut live=open(source.clone()).unwrap();live.step(0).unwrap();
    let transfer=live.capture_physics_checkpoint().unwrap().to_transfer().unwrap();assert!(transfer.is_partitioned());
    let mut copy=program(source.clone()).restore_untrusted_physics(transfer.read().unwrap(),Duration::from_secs(2)).unwrap();
    for tick in 1..171 {assert_eq!(live.step(tick).unwrap(),copy.step(tick).unwrap());}
    assert_eq!(copy.navigation_residency_work().unwrap().peak,1);
    let transfer=copy.capture_physics_checkpoint().unwrap().to_transfer().unwrap();
    let mut restored=program(source).restore_untrusted_physics(transfer.read().unwrap(),Duration::from_secs(2)).unwrap();
    assert_eq!(live.step(171).unwrap(),restored.step(171).unwrap());
}
#[test]
fn regional_navigation_sdk_crosses_three_regions_and_full_restore_keeps_actual_motion() {
    let code = r#"exports.run={onFixedUpdate(ctx){
      if(ctx.tick===0)ctx.navigate({agent:'agent:player',target:[26,.6,0]});
      if(ctx.tick===170){if(ctx.readNavigation('agent:player').following!=='Arrived')throw Error('not arrived');ctx.navigate({agent:'agent:player',target:[0,.6,0]});}
      if(ctx.tick===350){if(ctx.readNavigation('agent:player').following!=='Arrived')throw Error('return failed');ctx.setState('returned');}
    }};"#;
    let source = selected(code);
    let mut live = open(source.clone()).unwrap();
    assert_eq!(live.navigation_residency_work().unwrap().resident, 0);
    live.step(0).unwrap();
    let saved = live.capture_physics_checkpoint().unwrap();
    let mut copy = program(source.clone())
        .restore_physics_checkpoint(&saved, Duration::from_secs(2))
        .unwrap();
    for tick in 1..351 {
        assert_eq!(live.step(tick).unwrap(), copy.step(tick).unwrap());
    }
    assert_eq!(live.navigation_residency_work().unwrap().peak, 1);
    assert_eq!(live.navigation_residency_work().unwrap().loads, 5);
    assert_eq!(live.navigation_work().unwrap().query_starts, 6);
    let saved = live.capture_physics_checkpoint().unwrap();
    let bytes = saved.encode_untrusted().unwrap();
    let mut copy = program(source.clone())
        .restore_untrusted_physics(
            UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
            Duration::from_secs(2),
        )
        .unwrap();
    assert_eq!(live.step(351).unwrap(), copy.step(351).unwrap());
    let mut changed = source;
    changed["navigation"]["regions"]["max_resident"] = json!(2);
    assert_eq!(
        program(changed)
            .restore_physics_checkpoint(&saved, Duration::from_secs(2))
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
}
#[test]
fn regional_navigation_admission_cancel_and_unavailable_are_explicit() {
    let mut mixed = selected("exports.run={onFixedUpdate(){}};");
    mixed["navigation"]["geometry"] =
        navigation_sdk::selected("")["navigation"]["geometry"].clone();
    assert_eq!(
        open(mixed).unwrap_err().code,
        "SDK_NAVIGATION_SOURCE_INVALID"
    );
    let mut unsupported = selected("exports.run={onFixedUpdate(){}};");
    unsupported["navigation"]["obstacle_writers"] = json!(["fixture:system"]);
    assert_eq!(
        open(unsupported).unwrap_err().code,
        "SDK_NAVIGATION_SOURCE_INVALID"
    );
    let mut missing = selected(
        r#"exports.run={onFixedUpdate(ctx){
      if(ctx.tick===0)ctx.navigate({agent:'agent:player',target:[26,.6,0]});
      if(ctx.tick===1){const n=ctx.readNavigation('agent:player');if(n.status!=='failed'||n.error!=='NAV_ROUTE_UNAVAILABLE'||n.following!=='Stopped')throw Error('false route');ctx.cancelNavigation('agent:player');}
      if(ctx.tick===2 && ctx.readNavigation('agent:player').status!=='cancelled')throw Error('cancel failed');
    }};"#,
    );
    missing["navigation"]["regions"]["portals"] = json!([]);
    let mut live = open(missing).unwrap();
    for tick in 0..3 {
        live.step(tick).unwrap();
    }
    assert_eq!(live.navigation_work().unwrap().cooks, 0);
}
