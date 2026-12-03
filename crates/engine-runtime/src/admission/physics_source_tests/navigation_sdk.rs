use super::*;
pub(super) fn selected(code: &str) -> Value {
    let mut value = super::physics_sdk_character::character_source(code);
    value["navigation"] = json!({"version":"native-navigation/1","id":"navigation:room",
        "geometry":{"vertices":[[-4,0.5,-4],[4,0.5,-4],[-4,0.5,4],[4,0.5,4]],"triangles":[[0,2,1],[1,2,3]]},
        "config": ai_game_navigation::Config::default(),
        "agents":[{"id":"agent:player","body":"fixture:body","anchor_offset":[0,-0.66,0],"speed":2,"arrival_distance":0.15}]});
    value
}
#[test]
fn navigation_sdk_drives_real_character_cancel_and_retarget_deterministically() {
    let code = r#"exports.run={onFixedUpdate(ctx){
 const id='agent:player', old=ctx.readNavigation(id);
 if(ctx.tick===0){if(old!==null)throw Error('initial');ctx.navigate({agent:id,target:[3,.6,0]});if(ctx.readNavigation(id)!==null)throw Error('premature');}
 if(ctx.tick===60)ctx.cancelNavigation(id);
 if(ctx.tick===61){if(old.status!=='cancelled'||old.following!=='Stopped')throw Error('cancel');ctx.navigate({agent:id,target:[-2,.6,0]});}
 if(ctx.tick===240){if(old.destinationVersion!==2||old.following!=='Arrived'||Math.abs(ctx.readField(body,'fixture:transform','/position/x')+2)>.15)throw Error('arrival');ctx.setState('arrived');}
 if(old && ('points' in old || 'path' in old))throw Error('unrequested path transport');
}};"#;
    let source = selected(code);
    let mut a = open(source.clone()).unwrap();
    let mut b = open(source).unwrap();
    for tick in 0..241 {
        assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
    }
    assert_eq!(a.navigation_work().unwrap().cooks, 1);
    assert_eq!(a.navigation_work().unwrap().query_starts, 2);
    assert_eq!(a.navigation_work(), b.navigation_work());
    assert_eq!(
        a.try_checkpoint().unwrap_err().code,
        "SDK_PHYSICS_SAVE_UNAVAILABLE"
    );
}

#[test]
fn navigation_sdk_permissions_scope_and_deferred_command_conflicts() {
    let code = r#"let old;
exports.a={onFixedUpdate(ctx){
 const id='agent:player';old=ctx.navigate;
 denied(()=>ctx.navigate({agent:id,target:[100000.00001,0,0]}),'SDK_NAVIGATION_COMMAND_INVALID');
 denied(()=>ctx.navigate({agent:id,target:[0,0,0],extra:1}),'SDK_NAVIGATION_COMMAND_INVALID');
 denied(()=>ctx.navigate({agent:'agent:missing',target:[0,0,0]}),'NAV_AGENT_UNKNOWN');
 ctx.navigate({agent:id,target:[3,.6,0]});
 denied(()=>ctx.cancelNavigation(id),'SDK_NAVIGATION_COMMAND_CONFLICT');
}};
exports.b={onFixedUpdate(ctx){
 let touched=false;denied(()=>old({get agent(){touched=true;return 'agent:player';}}),'SDK_VIEW_EXPIRED');
 if(touched)throw Error('getter ran after expiry');
 denied(()=>ctx.cancelNavigation('agent:player'),'SDK_WRITE_DENIED');
 if(ctx.readNavigation('agent:player')!==null)throw Error('not committed yet');
}};"#;
    let mut source = selected(code);
    source["systems"][0]["export"] = json!("a");
    let mut second = source["systems"][0].clone();
    second["id"] = json!("fixture:second");
    second["export"] = json!("b");
    second["writable"] = json!([]);
    second["object_namespace"] = Value::Null;
    source["systems"].as_array_mut().unwrap().push(second);
    let mut execution = open(source).unwrap();
    execution.step(0).unwrap();
    assert_eq!(execution.navigation_work().unwrap().query_starts, 1);
}

#[test]
fn navigation_sdk_script_failure_discards_and_engine_conflict_fails_session() {
    let mut execution = open(selected("exports.run={onFixedUpdate(ctx){ctx.navigate({agent:'agent:player',target:[3,.6,0]});throw Error('injected');}};")).unwrap();
    let before = execution.navigation_work();
    assert_eq!(execution.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
    assert_eq!(execution.navigation_work(), before);
    assert_eq!(execution.physics_work().unwrap().steps, 0);
    assert_eq!(execution.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    let mut execution = open(selected("exports.run={onFixedUpdate(ctx){ctx.navigate({agent:'agent:player',target:[3,.6,0]});ctx.moveCharacter(move);}};")).unwrap();
    assert_eq!(
        execution.step(0).unwrap_err().code,
        "SDK_PHYSICS_COMMAND_CONFLICT"
    );
    assert_eq!(execution.physics_work().unwrap().steps, 0);
    assert_eq!(execution.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
}

#[test]
fn navigation_sdk_source_admission_and_identity_are_explicit() {
    let original = selected("exports.run={onFixedUpdate(ctx){}};");
    let mut missing = original.clone();
    missing.as_object_mut().unwrap().remove("physics");
    assert_eq!(
        open(missing).err().unwrap().code,
        "SDK_NAVIGATION_PHYSICS_REQUIRED"
    );
    let mut invalid = original.clone();
    invalid["navigation"]["agents"][0]["speed"] = json!(0);
    assert_eq!(
        open(invalid).err().unwrap().code,
        "SDK_NAVIGATION_AGENT_INVALID"
    );
    let mut duplicate = original.clone();
    let agent = duplicate["navigation"]["agents"][0].clone();
    duplicate["navigation"]["agents"]
        .as_array_mut()
        .unwrap()
        .push(agent);
    assert_eq!(
        open(duplicate).err().unwrap().code,
        "SDK_NAVIGATION_AGENT_INVALID"
    );
    let a = open(original.clone())
        .unwrap()
        .checkpoint()
        .execution_revision;
    let mut changed = original.clone();
    changed["navigation"]["agents"][0]["speed"] = json!(3);
    assert_ne!(a, open(changed).unwrap().checkpoint().execution_revision);
    let mut plain = original;
    plain.as_object_mut().unwrap().remove("navigation");
    plain["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){if(ctx.navigate!==undefined||ctx.readNavigation!==undefined)throw Error('unselected API');}};"
    );
    open(plain).unwrap().step(0).unwrap();
}

#[test]
fn navigation_sdk_removed_body_cancels_and_rejects_new_motion() {
    let code = r#"exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.navigate({agent:'agent:player',target:[3,.6,0]});
 if(ctx.tick===1)ctx.destroyPhysicsObject(body);
 if(ctx.tick===2){
   if(ctx.readNavigation('agent:player').status!=='cancelled')throw Error('removed agent still active');
   denied(()=>ctx.navigate({agent:'agent:player',target:[3,.6,0]}),'PHYSICS_BODY_UNKNOWN');
 }
}};"#;
    let mut execution = open(selected(code)).unwrap();
    for tick in 0..3 {
        execution.step(tick).unwrap();
    }
    assert_eq!(execution.physics_work().unwrap().removals, 1);
    assert_eq!(execution.navigation_work().unwrap().query_starts, 1);
}

#[test]
fn navigation_sdk_engine_routes_around_real_wall_without_guest_path_loop() {
    let code = r#"exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.navigate({agent:'agent:player',target:[3,.6,0]});
 const z=ctx.readField(body,'fixture:transform','/position/z');
 ctx.setState(Math.max(ctx.getState()||0,Math.abs(z)));
 if(ctx.tick===300){
   if(ctx.readNavigation('agent:player').following!=='Arrived'||ctx.getState()<1.2)throw Error('no real detour');
   if(Math.abs(ctx.readField(body,'fixture:transform','/position/x')-3)>.15)throw Error('not at destination');
 }
}};"#;
    let mut source = selected(code);
    let mut vertices = vec![];
    let mut triangles = vec![];
    for z in 0..=8 {
        for x in 0..=8 {
            vertices.push([x as f32 - 4., 0.5, z as f32 - 4.]);
        }
    }
    for z in 0..8 {
        for x in 0..8 {
            if x == 5 && (3..5).contains(&z) {
                continue;
            }
            let a = z * 9 + x;
            triangles.extend([[a, a + 9, a + 1], [a + 1, a + 9, a + 10]]);
        }
    }
    source["navigation"]["geometry"] = json!({"vertices":vertices,"triangles":triangles});
    source = with_wall(source);
    let mut execution = open(source).unwrap();
    for tick in 0..301 {
        execution.step(tick).unwrap();
    }
    assert!(execution.navigation_work().unwrap().iterations > 1);
    assert_eq!(execution.navigation_work().unwrap().cooks, 1);
}

pub(super) fn with_wall(mut source: Value) -> Value {
    source["physics"]["world"]["capacity"] = json!(3);
    let mut wall = source["physics"]["world"]["bodies"][1].clone();
    wall["id"] = json!("fixture:wall");
    wall["transform"]["object"] = json!("fixture:wall");
    wall["shape"] = json!({"kind":"box","half_extents":[0.5,1,1]});
    source["physics"]["world"]["bodies"]
        .as_array_mut()
        .unwrap()
        .push(wall);
    let mut component = source["components"][1].clone();
    component[0]["object"] = json!("fixture:wall");
    component[1]["value"]["position"] = json!({"x":1.5,"y":1.5,"z":0});
    source["components"].as_array_mut().unwrap().push(component);
    source["objects"]
        .as_array_mut()
        .unwrap()
        .push(json!("fixture:wall"));
    source["object_states"]["fixture:wall"] =
        json!({"name":"Wall","parent":null,"enabled":true,"visible":true,"order":2});
    let key = source["components"][2][0].clone();
    source["engine_write_policy"]["components"]
        .as_array_mut()
        .unwrap()
        .push(key);
    source
}
