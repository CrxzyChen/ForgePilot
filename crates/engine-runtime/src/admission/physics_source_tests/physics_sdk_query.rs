use super::*;

fn query_source(three: bool, code: &str) -> Value {
    let mut value = source(three);
    value["physics"]["world"]["gravity"] = if three {
        json!([0, 0, 0])
    } else {
        json!([0, 0])
    };
    value["physics"]["world"]["bodies"][0]["velocity"] = if three {
        json!([0, -1, 0])
    } else {
        json!([0, -1])
    };
    value["physics"]["world"]["bodies"][0]["memberships"] = json!(1);
    value["physics"]["world"]["bodies"][1]["memberships"] = json!(2);
    value["modules"][0]["code"] = json!(
        code.replace("DIM", if three { "3d" } else { "2d" })
            .replace("ORIGIN", if three { "[0,5,0]" } else { "[0,5]" })
            .replace("DIRECTION", if three { "[0,-1,0]" } else { "[0,-1]" })
            .replace("POSITION", if three { "[0,2,0]" } else { "[0,2]" })
    );
    value
}
const PRELUDE: &str = r#"
const request={kind:'ray',dimension:'DIM',origin:ORIGIN,direction:DIRECTION,distance:10,limit:256};
function denied(fn,code){try{fn();}catch(e){if(e.code===code)return;throw Error('wrong code '+e.code+' expected '+code);}throw Error('missing '+code);}
"#;

#[test]
fn physics_sdk_query_geometry_filters_snapshot_and_residency() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}{}",
            r#"
exports.run={onFixedUpdate(ctx){
 const q=ctx.queryPhysicsSnapshot;
 const before=q(request);
 if(before.snapshotTick!==ctx.tick||before.hits.length!==2)throw Error('snapshot');
 const hit=before.hits[0];
 if(hit.body!=='fixture:body'||hit.transform.object!=='fixture:body'||hit.transform.component!=='fixture:transform')throw Error('identity');
 const y=ctx.readField('fixture:body','fixture:transform','/position/y');
 if(Math.abs(hit.distance-(4.5-y))>0.00001)throw Error('ray oracle');
 if(Math.abs(hit.normal[1]-1)>0.00001||Math.abs(hit.point[1]-(y+0.5))>0.00001)throw Error('ray vectors');
 hit.transform.object='fake:object';hit.point[0]=999;before.hits.length=0;
 if(q({...request,filter:{}}).hits[0].transform.object!=='fixture:body')throw Error('independent/default');
 if(q({...request,filter:{mask:2}}).hits[0].body!=='fixture:floor')throw Error('layer filter');
 if(q({...request,filter:{exclude:'fixture:body'}}).hits[0].body!=='fixture:floor')throw Error('exclusion');
 const overlap=q({kind:'overlap',dimension:'DIM',position:POSITION,shape:{kind:'ball',radius:0.25},limit:256});
 if(overlap.hits.length!==1||overlap.hits[0].body!=='fixture:body'||'distance' in overlap.hits[0]||'work' in overlap)throw Error('overlap');
 ctx.setState({distance:q(request).hits[0].distance,snapshot:before.snapshotTick});
}};
"#
        );
        let mut live = open(query_source(three, &code)).unwrap();
        let initial = live.physics_work().unwrap();
        for tick in 0..8 {
            live.step(tick).unwrap();
        }
        let after = live.physics_work().unwrap();
        assert_eq!(after.query_requests, 48);
        assert_eq!(after.query_returned_hits, 72);
        assert_eq!(after.insertions, initial.insertions);
        assert_eq!(
            after.cold_checkpoint_captures,
            initial.cold_checkpoint_captures
        );
        assert_eq!(
            after.query_insertion_leaf_updates,
            initial.query_insertion_leaf_updates
        );
        assert_eq!(
            after.query_pose_leaf_updates,
            initial.query_pose_leaf_updates
        );
        assert_eq!(live.work().module_compilations, 1);
    }
}

#[test]
fn physics_sdk_query_strict_input_budget_and_failed_tick() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}{}",
            r#"
exports.run={onFixedUpdate(ctx){
 const q=ctx.queryPhysicsSnapshot;
 denied(()=>q({...request,dimension:'other'}),'SDK_PHYSICS_QUERY_INVALID');
 denied(()=>q({...request,extra:1}),'SDK_PHYSICS_QUERY_INVALID');
 denied(()=>q({...request,origin:[0]}),'SDK_PHYSICS_QUERY_INVALID');
 denied(()=>q({...request,distance:10000.0000001}),'SDK_PHYSICS_QUERY_INVALID');
 denied(()=>q({...request,distance:NaN}),'SDK_NUMBER_INVALID');
 denied(()=>q({...request,limit:0}),'PHYSICS_QUERY_LIMIT_INVALID');
 denied(()=>q({...request,limit:257}),'PHYSICS_QUERY_LIMIT_INVALID');
 denied(()=>q({...request,limit:1}),'PHYSICS_QUERY_HIT_LIMIT');
 denied(()=>q({...request,filter:{mask:-1}}),'SDK_PHYSICS_QUERY_INVALID');
 denied(()=>q({...request,filter:{exclude:'missing:body'}}),'PHYSICS_BODY_UNKNOWN');
 denied(()=>q({kind:'overlap',dimension:'DIM',position:POSITION,shape:{kind:'ball',radius:0.000999999999},limit:2}),'SDK_PHYSICS_QUERY_INVALID');
 if(q(request).hits.length!==2)throw Error('caught error poisoned solver');
}};
"#
        );
        let mut live = open(query_source(three, &code)).unwrap();
        live.step(0).unwrap();
        assert_eq!(live.physics_work().unwrap().query_requests, 2);
        assert_eq!(live.physics_work().unwrap().query_returned_hits, 2);

        let code = format!(
            "{PRELUDE}{}",
            r#"exports.run={onFixedUpdate(ctx){
 ctx.writeField('fixture:floor','fixture:data','/n',10);ctx.setState({n:ctx.randomU32()});
 ctx.queryPhysicsSnapshot({...request,limit:1});
}};"#
        );
        let mut selected = query_source(three, &code);
        selected["registry"]["components"].as_array_mut().unwrap().push(json!({
            "type":"fixture:data","label":"Data","fields":[{"name":"n","type":"number","default":0}]
        }));
        selected["components"].as_array_mut().unwrap().push(json!([
            {"object":"fixture:floor","component":"fixture:data"},
            {"component_type":"fixture:data","value":{"n":0}}
        ]));
        let mut live = open(selected).unwrap();
        let before = live.checkpoint();
        let failure = live.step(0).unwrap_err();
        assert_eq!(failure.code, "SDK_SYSTEM_FAILED");
        assert!(failure.detail.contains("PHYSICS_QUERY_HIT_LIMIT"));
        assert_eq!(live.checkpoint(), before);
        assert_eq!(live.physics_work().unwrap().steps, 0);
    }
}

#[test]
fn physics_sdk_query_scope_and_same_tick_visibility() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}{}",
            r#"
let saved,first;
exports.a={onFixedUpdate(ctx){saved=ctx.queryPhysicsSnapshot;first=JSON.stringify(saved(request));}};
exports.b={onFixedUpdate(ctx){
 let getters=0;
 denied(()=>saved({get kind(){getters++;return 'ray';}}),'SDK_VIEW_EXPIRED');
 if(getters!==0)throw Error('expired getter executed');
 if(JSON.stringify(ctx.queryPhysicsSnapshot(request))!==first)throw Error('callback snapshot changed');
}};
"#
        );
        let mut selected = query_source(three, &code);
        selected["systems"][0]["id"] = json!("fixture:a");
        selected["systems"][0]["export"] = json!("a");
        let mut second = selected["systems"][0].clone();
        second["id"] = json!("fixture:b");
        second["export"] = json!("b");
        selected["systems"].as_array_mut().unwrap().push(second);
        let mut live = open(selected).unwrap();
        for tick in 0..8 {
            live.step(tick).unwrap();
        }
        assert_eq!(live.physics_work().unwrap().query_requests, 16);
    }
}

#[test]
fn physics_sdk_query_sensor_tie_order_and_unselected_world() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}{}",
            r#"exports.run={onFixedUpdate(ctx){
 const q=ctx.queryPhysicsSnapshot;
 if(q(request).hits.map(h=>h.body).join()!=='fixture:floor')throw Error('sensor exclusion');
 const hits=q({...request,filter:{includeSensors:true}}).hits;
 if(hits.map(h=>h.body).join()!=='fixture:body,fixture:floor')throw Error('stable ties');
 if(Math.abs(hits[0].distance-4.5)>0.00001||hits[0].distance!==hits[1].distance)throw Error('tie distance');
}};"#
        );
        let mut selected = query_source(three, &code);
        selected["physics"]["world"]["bodies"][0]["position"][1] = json!(0);
        selected["physics"]["world"]["bodies"][0]["velocity"][1] = json!(0);
        selected["physics"]["world"]["bodies"][0]["sensor"] = json!(true);
        selected["components"][0][1]["value"]["position"]["y"] = json!(0);
        let mut live = open(selected).unwrap();
        live.step(0).unwrap();
        let mut plain = query_source(
            three,
            "exports.run={onFixedUpdate(ctx){if('queryPhysicsSnapshot' in ctx)throw Error('unselected physics API');}};",
        );
        plain.as_object_mut().unwrap().remove("physics");
        open(plain).unwrap().step(0).unwrap();
    }
}
