use super::*;
use crate::native_execution::UntrustedNativePhysicsCheckpoint;
fn selected(code: &str, hole: bool) -> Value {
    let mut s = source(false);
    s["physics"]["world"]["gravity"] = json!([0, 0]);
    s["physics"]["world"]["bodies"][0]["motion"] = json!("kinematic");
    s["physics"]["world"]["bodies"][0]["position"] = json!([-3, 0]);
    s["physics"]["world"]["bodies"][0]["shape"]["radius"] = json!(0.25);
    s["components"][0][1]["value"]["position"] = json!({"x":-3,"y":0});
    s["physics"]["world"]["bodies"][1]["position"] =
        if hole { json!([0, 0]) } else { json!([0, -7]) };
    s["physics"]["world"]["bodies"][1]["shape"] =
        json!({"kind":"box","half_extents":if hole{[0.75,2.]}else{[7.,0.2]}});
    s["components"][1][1]["value"]["position"] = json!({"x":0,"y":if hole{0}else{-7}});
    s["navigation"] = json!({"version":"native-navigation/3","dimension":"2d","id":"nav:xy","map2d":{"version":"native-navigation-map2d/1","polygons":[{"id":"region:room","layer":1,"outer":[[-8,-8],[8,-8],[8,8],[-8,8]],"holes":if hole{vec![vec![[-1.,-2.5],[1.,-2.5],[1.,2.5],[-1.,2.5]]]}else{vec![]}}]},"config":ai_game_navigation::Config::default(),"avoidance":{"version":1,"neighbors":16,"distance":4,"horizon":1},"agents":[{"id":"agent:a","body":"fixture:body","anchor_offset":[0,0],"speed":2,"arrival_distance":0.15,"layers":1}],"obstacle_writers":["fixture:run"]});
    s["modules"][0]["code"] = json!(code);
    s["persistence"] = json!("native-persistence-mailbox/2");
    s
}
#[test]
fn navigation_xy_hole_real_physics_arrival_and_exact_restore() {
    let code = r#"exports.run={onFixedUpdate(ctx){
      if(ctx.navigate!==undefined||ctx.readNavigationMesh!==undefined)throw Error('dimension leak');
      if(ctx.tick===0)ctx.navigate2d({agent:'agent:a',target:[3,0]});
      const y=ctx.readField('fixture:body','fixture:transform','/position/y');
      const peak=Math.max(ctx.getState()?.peak||0,Math.abs(y));ctx.setState({peak,nav:ctx.readNavigation2d('agent:a'),work:ctx.readNavigationAvoidance('agent:a')});
      if(ctx.tick===360&&(ctx.readNavigation2d('agent:a').following!=='Arrived'||peak<2.5))throw Error('hole arrival '+JSON.stringify({peak,p:ctx.readField('fixture:body','fixture:transform','/position'),nav:ctx.readNavigation2d('agent:a'),work:ctx.readNavigationAvoidance('agent:a')}));
    }};"#;
    let s = selected(code, true);
    let mut live = open(s.clone()).unwrap();
    for tick in 0..100 {
        live.step(tick).unwrap();
    }
    let bytes = live
        .capture_physics_checkpoint()
        .unwrap()
        .encode_untrusted()
        .unwrap();
    let mut restored = program(s)
        .restore_untrusted_physics(
            UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
            Duration::from_secs(2),
        )
        .unwrap();
    assert_eq!(
        restored
            .capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap(),
        bytes
    );
    for tick in 100..361 {
        assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
    }
    assert_eq!(live.navigation_work().unwrap().cooks, 1);
    assert_eq!(
        live.capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap(),
        restored
            .capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap()
    );
}
#[test]
fn navigation_xy_two_agents_cross_without_physics_penetration() {
    let code = r#"exports.run={onFixedUpdate(ctx){
      if(ctx.tick===0){ctx.navigate2d({agent:'agent:a',target:[3,0]});ctx.navigate2d({agent:'agent:b',target:[-3,0]});}
      const a=ctx.readField('fixture:body','fixture:transform','/position'),b=ctx.readField('fixture:floor','fixture:transform','/position');
      if(Math.hypot(a.x-b.x,a.y-b.y)<.499)throw Error('penetration');
      if(ctx.tick===360&&(ctx.readNavigation2d('agent:a').following!=='Arrived'||ctx.readNavigation2d('agent:b').following!=='Arrived'))throw Error('cross arrival '+JSON.stringify([a,b,ctx.readNavigation2d('agent:a'),ctx.readNavigation2d('agent:b')]));
    }};"#;
    let mut s = selected(code, false);
    let mut body = s["physics"]["world"]["bodies"][0].clone();
    body["id"] = json!("fixture:floor");
    body["transform"]["object"] = json!("fixture:floor");
    body["position"] = json!([3, 0]);
    s["physics"]["world"]["bodies"][1] = body;
    s["components"][1][1]["value"]["position"] = json!({"x":3,"y":0});
    s["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(json!({"object":"fixture:floor","component":"fixture:transform"}));
    let mut agent = s["navigation"]["agents"][0].clone();
    agent["id"] = json!("agent:b");
    agent["body"] = json!("fixture:floor");
    s["navigation"]["agents"]
        .as_array_mut()
        .unwrap()
        .push(agent);
    let mut live = open(s).unwrap();
    for tick in 0..361 {
        live.step(tick).unwrap();
    }
    assert_eq!(live.navigation_work().unwrap().query_starts, 2);
}
#[test]
fn navigation_xy_obstacle_cancel_retarget_and_scope_checks() {
    let code = r#"let stale;function denied(fn,code){try{fn();}catch(e){if(e.code===code)return;throw e;}throw Error('accepted '+code);}
    exports.run={onFixedUpdate(ctx){
      if(stale)denied(()=>stale({agent:'agent:a',target:[0,0]}),'SDK_VIEW_EXPIRED');stale=ctx.navigate2d;
      denied(()=>ctx.navigate2d({agent:'agent:a',target:[0,0,0]}),'SDK_NAVIGATION_COMMAND_INVALID');
      if(ctx.tick===0)ctx.navigate2d({agent:'agent:a',target:[3,0]});
      if(ctx.tick===10){ctx.updateNavigationObstacles2d({expectedRevision:1,changes:[{op:'upsert',obstacle:{id:'obstacle:wall',min:[0,-1],max:[1,1]}}]});if(ctx.readNavigationMap2d().revision!==1)throw Error('early obstacle');}
      if(ctx.tick===11&&ctx.readNavigationMap2d().revision!==2)throw Error('obstacle commit');
      if(ctx.tick===20)ctx.cancelNavigation2d('agent:a');
      if(ctx.tick===21){if(ctx.readNavigation2d('agent:a').status!=='cancelled'||ctx.readNavigationAvoidance('agent:a')!==null)throw Error('cancel stale');ctx.navigate2d({agent:'agent:a',target:[-4,2]});}
      if(ctx.tick===180&&ctx.readNavigation2d('agent:a').following!=='Arrived')throw Error('retarget');
    }};"#;
    let mut live = open(selected(code, false)).unwrap();
    for tick in 0..181 {
        live.step(tick).unwrap();
    }
    assert_eq!(live.navigation_work().unwrap().obstacle_updates, 1);
}
#[test]
fn navigation_selected_versions_dimensions_and_unsupported_bodies_are_explicit() {
    let base = selected("exports.run={onFixedUpdate(){}}", false);
    for (pointer, value) in [
        ("/navigation/version", json!("native-navigation/1")),
        ("/navigation/dimension", json!("3d")),
        ("/navigation/agents/0/anchor_offset", json!([0, 0, 0])),
        ("/navigation/agents/0/layers", json!(0)),
        ("/physics/world/bodies/0/motion", json!("dynamic")),
    ] {
        let mut s = base.clone();
        *s.pointer_mut(pointer)
            .unwrap_or_else(|| panic!("{pointer}")) = value;
        assert!(
            serde_json::from_value::<NativeProgram>(s)
                .map(|p| p.open(Duration::from_secs(2)).is_err())
                .unwrap_or(true),
            "{pointer}"
        );
    }
}

#[test]
fn navigation_xy_narrow_door_uses_collision_correction_and_terminates_when_blocked() {
    let code = r#"exports.run={onFixedUpdate(ctx){
      if(ctx.tick===0)ctx.navigate2d({agent:'agent:a',target:[3,0]});
      const p=ctx.readField('fixture:body','fixture:transform','/position');
      if(p.x>-.249)throw Error('crossed sub-diameter door');
      if(ctx.tick===340){const s=ctx.readNavigation2d('agent:a');if(s.status!=='failed'||s.error!=='NAV_FOLLOW_BLOCKED'||s.following!=='Stopped')throw Error('nonterminal blocked navigation');}
    }};"#;
    let mut s = selected(code, false);
    s["physics"]["world"]["capacity"] = json!(3);
    s["physics"]["world"]["bodies"][1]["position"] = json!([0, -4.1875]);
    s["physics"]["world"]["bodies"][1]["shape"] = json!({"kind":"box","half_extents":[0.1,4.]});
    s["components"][1][1]["value"]["position"] = json!({"x":0,"y":-4.1875});
    let mut upper = s["physics"]["world"]["bodies"][1].clone();
    upper["id"] = json!("fixture:upper");
    upper["transform"]["object"] = json!("fixture:upper");
    upper["position"] = json!([0, 4.1875]);
    s["physics"]["world"]["bodies"]
        .as_array_mut()
        .unwrap()
        .push(upper);
    s["objects"]
        .as_array_mut()
        .unwrap()
        .push(json!("fixture:upper"));
    s["object_states"]["fixture:upper"] = s["object_states"]["fixture:floor"].clone();
    let mut component = s["components"][1].clone();
    component[0]["object"] = json!("fixture:upper");
    component[1]["value"]["position"] = json!({"x":0,"y":4.1875});
    s["components"].as_array_mut().unwrap().push(component);
    s["engine_write_policy"]["components"]
        .as_array_mut()
        .unwrap()
        .push(json!({"object":"fixture:upper","component":"fixture:transform"}));
    let mut live = open(s).unwrap();
    for tick in 0..341 {
        live.step(tick).unwrap();
    }
    assert_eq!(live.navigation_work().unwrap().follow_terminal_failures, 1);
}
#[test]
fn navigation_selected_three_d_retains_grounding_and_rejects_new_fields_on_legacy() {
    let mut s = super::navigation_sdk::selected(
        r#"exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.navigate({agent:'agent:player',target:[3,.6,0]});if(ctx.tick===240){if(ctx.readNavigation('agent:player').following!=='Arrived'||ctx.readNavigationAvoidance('agent:player')===null)throw Error('selected 3D arrival');}}};"#,
    );
    s["navigation"]["version"] = json!("native-navigation/3");
    s["navigation"]["dimension"] = json!("3d");
    s["navigation"]["avoidance"] = json!({"version":1,"neighbors":16,"distance":4,"horizon":1});
    let mut live = open(s.clone()).unwrap();
    for tick in 0..241 {
        live.step(tick).unwrap();
    }
    s["navigation"]["version"] = json!("native-navigation/1");
    s["navigation"]["dimension"] = Value::Null;
    s["navigation"].as_object_mut().unwrap().remove("avoidance");
    assert!(serde_json::from_value::<NativeProgram>(s).is_err());
}
