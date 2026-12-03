use super::navigation_sdk::{selected, with_wall};
use super::*;

fn writable(code: &str) -> Value {
    let mut source = selected(code);
    source["navigation"]["obstacle_writers"] = json!([source["systems"][0]["id"]]);
    source
}

#[test]
fn navigation_sdk_obstacles_replan_real_physics_without_guest_path_work() {
    let code = r#"exports.run={onFixedUpdate(ctx){
 const agent='agent:player',mesh=ctx.readNavigationMesh();
 const change={op:'upsert',obstacle:{id:'obstacle:wall',min:[1,.5,-1],max:[2,2.5,1]}};
 if(ctx.tick===0)ctx.navigate({agent,target:[3,.6,0]});
 if(ctx.tick===30||ctx.tick===32){ctx.updateNavigationObstacles({expectedRevision:mesh.revision,changes:[change]});if(ctx.readNavigationMesh().revision!==mesh.revision)throw Error('early commit');}
 if(ctx.tick===31||ctx.tick===33){const state=ctx.readNavigation(agent);if(mesh.revision!==2||state.destinationVersion!==1||state.meshRevision!==2)throw Error('versions');}
 const z=Math.abs(ctx.readField(body,'fixture:transform','/position/z'));
 ctx.setState(Math.max(ctx.getState()||0,z));
 if(ctx.tick===300 && (ctx.readNavigation(agent).following!=='Arrived'||ctx.getState()<1.2))throw Error('detour failed '+JSON.stringify({state:ctx.readNavigation(agent),maxZ:ctx.getState(),position:ctx.readField(body,'fixture:transform','/position')}));
 if(ctx.tick===301){ctx.cancelNavigation(agent);ctx.updateNavigationObstacles({expectedRevision:mesh.revision,changes:[{op:'remove',id:'obstacle:wall'}]});ctx.destroyPhysicsObject('fixture:wall');}
 if(ctx.tick===302){if(mesh.revision!==3||mesh.obstacles.length||ctx.readNavigation(agent).status!=='cancelled')throw Error('cancel/remove');ctx.navigate({agent,target:[-2,.6,0]});}
 if(ctx.tick===600 && (ctx.readNavigation(agent).following!=='Arrived'||Math.abs(ctx.readField(body,'fixture:transform','/position/x')+2)>.15))throw Error('return failed');
}};"#;
    let source = with_wall(writable(code));
    let mut a = open(source.clone()).unwrap();
    let mut b = open(source.clone()).unwrap();
    let mut c = open(source).unwrap();
    for tick in 0..601 {
        let receipt = a.step(tick).unwrap();
        assert_eq!(receipt, b.step(tick).unwrap());
        assert_eq!(receipt, c.step(tick).unwrap());
    }
    let work = a.navigation_work().unwrap();
    assert_eq!(work.cooks, 3);
    assert_eq!(work.obstacle_updates, 2);
    assert_eq!(work.source_rasterizations, 1);
    assert_eq!(Some(work), b.navigation_work());
    assert_eq!(Some(work), c.navigation_work());
}

#[test]
fn navigation_sdk_obstacles_admission_scope_and_deferred_isolation() {
    let code = r#"let old,read;
exports.a={onFixedUpdate(ctx){
 old=ctx.updateNavigationObstacles;read=ctx.readNavigationMesh;
 const revision=read().revision;
 const change={op:'upsert',obstacle:{id:'obstacle:one',min:[1,.5,-1],max:[2,2.5,1]}};
 const submit=changes=>old({expectedRevision:revision,changes});
 denied(()=>old({expectedRevision:0,changes:[]}), 'NAV_STALE_MESH');
 denied(()=>submit([{...change,obstacle:{...change.obstacle,max:[100000.00001,2,1]}}]),'NAV_OBSTACLE_INVALID');
 denied(()=>submit([{...change,obstacle:{...change.obstacle,max:[5,2,1]}}]),'NAV_OBSTACLE_BOUNDS');
 denied(()=>submit([{...change,obstacle:{...change.obstacle,max:[0,2,1]}}]),'NAV_OBSTACLE_INVALID');
 denied(()=>submit(Array.from({length:17},(_,i)=>({...change,obstacle:{...change.obstacle,id:'obstacle:n'+i}}))),'NAV_OBSTACLE_BUDGET');
 denied(()=>submit([{op:'remove',id:'obstacle:missing'}]),'NAV_OBSTACLE_UNKNOWN');
 submit([change]);
 denied(()=>submit([change]),'NAV_OBSTACLE_INVALID');
 if(read().obstacles.length)throw Error('uncommitted read');
}};
exports.b={onFixedUpdate(ctx){
 let touched=false;
 denied(()=>old({get changes(){touched=true;return [];}}),'SDK_VIEW_EXPIRED');
 denied(()=>read(),'SDK_VIEW_EXPIRED');
 denied(()=>ctx.updateNavigationObstacles({get changes(){touched=true;return [];}}),'SDK_WRITE_DENIED');
 if(touched)throw Error('unauthorized getter');
 const mesh=ctx.readNavigationMesh();mesh.obstacles.push({id:'obstacle:fake'});
 if(ctx.readNavigationMesh().obstacles.length)throw Error('shared snapshot');
}};"#;
    let mut source = writable(code);
    source["systems"][0]["export"] = json!("a");
    let mut second = source["systems"][0].clone();
    second["id"] = json!("fixture:second");
    second["export"] = json!("b");
    source["systems"].as_array_mut().unwrap().push(second);
    let mut execution = open(source).unwrap();
    execution.step(0).unwrap();
    assert_eq!(execution.navigation_work().unwrap().obstacle_updates, 1);
}

#[test]
fn navigation_sdk_obstacles_guest_failure_and_removed_agent_are_safe() {
    let edit = "ctx.updateNavigationObstacles({expectedRevision:ctx.readNavigationMesh().revision,changes:[{op:'upsert',obstacle:{id:'obstacle:wall',min:[1,.5,-1],max:[2,2.5,1]}}]});";
    let mut failed = open(writable(&format!(
        "exports.run={{onFixedUpdate(ctx){{{edit}throw Error('injected');}}}};"
    )))
    .unwrap();
    let before = failed.navigation_work();
    assert_eq!(failed.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
    assert_eq!(before, failed.navigation_work());
    assert_eq!(failed.physics_work().unwrap().steps, 0);
    let mut blocked = open(writable("exports.run={onFixedUpdate(ctx){ctx.updateNavigationObstacles({expectedRevision:1,changes:[{op:'upsert',obstacle:{id:'obstacle:full',min:[-4,0,-4],max:[4,3,4]}}]});}};")).unwrap();
    assert_eq!(blocked.step(0).unwrap_err().code, "NAV_NO_WALKABLE_SURFACE");
    assert_eq!(blocked.navigation_work().unwrap().obstacle_updates, 0);
    assert_eq!(blocked.physics_work().unwrap().steps, 0);
    assert_eq!(blocked.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    let code = format!(
        "exports.run={{onFixedUpdate(ctx){{if(ctx.tick===0)ctx.navigate({{agent:'agent:player',target:[3,.6,0]}});if(ctx.tick===1){{ctx.destroyPhysicsObject(body);{edit}}}if(ctx.tick===2 && ctx.readNavigation('agent:player').status!=='cancelled')throw Error('removed agent replanned');}}}};"
    );
    let mut execution = open(writable(&code)).unwrap();
    for tick in 0..4 {
        execution.step(tick).unwrap();
    }
    assert_eq!(execution.navigation_work().unwrap().query_starts, 1);
}

#[test]
fn navigation_sdk_obstacles_writers_require_explicit_existing_systems() {
    let denied = "exports.run={onFixedUpdate(ctx){denied(()=>ctx.updateNavigationObstacles({expectedRevision:1,changes:[]}),'SDK_WRITE_DENIED');}};";
    open(selected(denied)).unwrap().step(0).unwrap();
    let base = writable("exports.run={onFixedUpdate(){}};");
    for writers in [
        json!(["system:unknown"]),
        json!([base["systems"][0]["id"], base["systems"][0]["id"]]),
    ] {
        let mut source = base.clone();
        source["navigation"]["obstacle_writers"] = writers;
        assert_eq!(
            open(source).err().unwrap().code,
            "SDK_NAVIGATION_WRITERS_INVALID"
        );
    }
}
