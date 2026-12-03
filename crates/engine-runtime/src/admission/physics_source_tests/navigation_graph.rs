use super::*;
use crate::native_execution::UntrustedNativePhysicsCheckpoint;
fn selected(code: &str, n: usize) -> Value {
    let mut v = navigation_sdk::selected(code);
    v["physics"]["world"]["bodies"][1]["shape"]["half_extents"] = json!([1000, 0.5, 5]);
    v["navigation"]["version"] = json!("native-navigation/4");
    v["navigation"].as_object_mut().unwrap().remove("geometry");
    v["navigation"]["agents"][0]["speed"] = json!(100);
    v["navigation"]["regions"] = json!({"version":"native-navigation-regions/2","max_resident":1,
        "regions":(0..n).map(|i|{let x=i as i32*10;json!({"id":format!("region:{i:03}"),"geometry":{"vertices":[[x-2,0.5,-3],[x-2,0.5,3],[x+10,0.5,-3],[x+10,0.5,3]],"triangles":[[0,1,2],[2,1,3]]}})}).collect::<Vec<_>>(),
        "portals":(0..n-1).map(|i|json!({"id":format!("portal:{i:03}"),"regions":[format!("region:{i:03}"),format!("region:{:03}",i+1)],"position":[i*10+9,0.6,0]})).collect::<Vec<_>>()});
    v
}
#[test]
fn region_graph_runtime_long_route_actual_physics_and_complete_restore() {
    let code = r#"exports.run={onFixedUpdate(ctx){
      if(ctx.tick===0)ctx.navigate({agent:'agent:player',target:[958,.6,0]});
      if(ctx.tick===2500){if(ctx.readNavigation('agent:player').following!=='Arrived')throw Error('not arrived '+JSON.stringify(ctx.readNavigation('agent:player'))+' at '+ctx.readField(body,'fixture:transform','/position/x'));ctx.setState('arrived');}
    }};"#;
    let source = selected(code, 96);
    let mut a = open(source.clone()).unwrap();
    for tick in 0..48 {
        a.step(tick).unwrap();
    }
    let bytes = a
        .capture_physics_checkpoint()
        .unwrap()
        .encode_untrusted()
        .unwrap();
    let mut b = program(source.clone())
        .restore_untrusted_physics(
            UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
            Duration::from_secs(5),
        )
        .unwrap();
    for tick in 48..2501 {
        assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
    }
    assert_eq!(a.navigation_residency_work().unwrap().peak, 1);
    assert_eq!(a.navigation_residency_work().unwrap().loads, 96);
    assert_eq!(
        a.capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap(),
        b.capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap()
    );
}
#[test]
fn region_graph_runtime_deferred_changes_unavailable_cancel_and_file_codec() {
    let code = r#"exports.run={onFixedUpdate(ctx){const r=ctx.readNavigationRegions();const send=changes=>ctx.updateNavigationRegions({version:'navigation-region-update/1',expectedRevision:r.revision,changes});
      if(ctx.tick===0){ctx.navigate({agent:'agent:player',target:[68,.6,0]});send([{op:'move_portal',id:'portal:003',position:[39,.6,1]}]);if(ctx.readNavigationRegions().revision!==1)throw Error('premature');}
      if(ctx.tick===1){if(r.revision!==2)throw Error('commit');send([{op:'availability',id:'region:003',available:false}]);}
      if(ctx.tick===2){if(ctx.readNavigation('agent:player').error!=='NAV_ROUTE_UNAVAILABLE')throw Error('unavailable');send([{op:'availability',id:'region:003',available:true}]);}
      if(ctx.tick===4)ctx.cancelNavigation('agent:player');
      if(ctx.tick===5){if(ctx.readNavigation('agent:player').status!=='cancelled')throw Error('cancel');send([{op:'remove_portal',id:'portal:003'}]);}
      if(ctx.tick===7)ctx.navigate({agent:'agent:player',target:[68,.6,0]});
      if(ctx.tick===8&&ctx.readNavigation('agent:player').error!=='NAV_ROUTE_UNAVAILABLE')throw Error('removed link');
    }};"#;
    let source = selected(code, 8);
    let mut a = open(source.clone()).unwrap();
    a.step(0).unwrap();
    for tick in 0..12 {
        let bytes = a
            .capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap();
        let mut b = program(source.clone())
            .restore_untrusted_physics(
                UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
                Duration::from_secs(3),
            )
            .unwrap();
        assert_eq!(
            a.capture_physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap(),
            b.capture_physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap()
        );
        assert_eq!(a.step(tick + 1).unwrap(), b.step(tick + 1).unwrap());
        a = b;
    }
}
#[test]
fn region_graph_runtime_scope_authority_and_atomic_rejection() {
    let code = r#"let old;exports.a={onFixedUpdate(ctx){old=ctx.updateNavigationRegions;const request={version:'navigation-region-update/1',expectedRevision:1,changes:[{op:'availability',id:'region:003',available:false}]};
      denied(()=>ctx.updateNavigationRegions({...request,expectedRevision:0}),'NAV_REGION_REVISION');
      denied(()=>ctx.updateNavigationRegions({...request,changes:Array(65).fill(request.changes[0])}),'NAV_REGION_CHANGE_LIMIT');
      denied(()=>ctx.updateNavigationRegions({...request,changes:[{op:'move_portal',id:'portal:000',position:[100000.00001,0,0]}]}),'SDK_NAVIGATION_REGION_REQUEST');
      ctx.updateNavigationRegions(request);denied(()=>ctx.updateNavigationRegions(request),'NAV_REGION_CHANGE_CONFLICT');
    }};exports.b={onFixedUpdate(ctx){let touched=false;denied(()=>old({get version(){touched=true;return 'x';}}),'SDK_VIEW_EXPIRED');if(touched)throw Error('getter after expiry');denied(()=>ctx.updateNavigationRegions({version:'navigation-region-update/1',expectedRevision:1,changes:[{op:'availability',id:'region:004',available:false}]}),'SDK_WRITE_DENIED');if(ctx.readNavigationRegions().revision!==1)throw Error('premature');}};"#;
    let mut v = selected(code, 8);
    v["systems"][0]["export"] = json!("a");
    let mut second = v["systems"][0].clone();
    second["id"] = json!("fixture:second");
    second["export"] = json!("b");
    second["writable"] = json!([]);
    second["object_namespace"] = Value::Null;
    v["systems"].as_array_mut().unwrap().push(second);
    let mut a = open(v).unwrap();
    a.step(0).unwrap();
    assert_eq!(a.navigation_residency_work().unwrap().resident, 0);
}
#[test]
fn region_graph_runtime_guest_failure_drops_intents_and_selection_is_strict() {
    let mut a=open(selected("exports.run={onFixedUpdate(ctx){ctx.updateNavigationRegions({version:'navigation-region-update/1',expectedRevision:1,changes:[{op:'remove_portal',id:'portal:000'}]});throw Error('injected');}};",3)).unwrap();
    let before = a.navigation_work();
    assert_eq!(a.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
    assert_eq!(before, a.navigation_work());
    assert_eq!(a.step(1).unwrap_err().code, "SDK_SESSION_FAILED");
    let v = selected("exports.run={onFixedUpdate(){}};", 3);
    let mut old = v.clone();
    old["navigation"]["version"] = json!("native-navigation/2");
    assert!(open(old).is_err());
    let mut wrong = v.clone();
    wrong["navigation"]["regions"]["version"] = json!("native-navigation-regions/1");
    assert!(open(wrong).is_err());
    let mut denied = v;
    denied["systems"][0]["writable"] = json!([]);
    denied["systems"][0]["object_namespace"] = Value::Null;
    assert_eq!(
        open(denied).unwrap_err().code,
        "SDK_NAVIGATION_REGION_AUTHORITY"
    );
}
