use super::*;

const PRELUDE: &str = r#"
function denied(f,code){try{f();}catch(e){if(e.code===code)return;throw e;}throw Error('expected '+code);}
const body='fixture:body';
const motion={dimension:'DIM',commands:[{kind:'velocity',body,value:ZERO}]};
const query={kind:'overlap',dimension:'DIM',position:ZERO,shape:{kind:'ball',radius:10},limit:8};
"#;
fn selected(three: bool, code: &str) -> Value {
    let mut value = source(three);
    value["modules"][0]["code"] = json!(
        format!("{PRELUDE}{code}")
            .replace("DIM", if three { "3d" } else { "2d" })
            .replace("ZERO", if three { "[0,0,0]" } else { "[0,0]" })
    );
    value
}
fn pair(value: &mut Value) {
    value["systems"][0]["export"] = json!("a");
    let mut second = value["systems"][0].clone();
    second["id"] = json!("fixture:b");
    second["export"] = json!("b");
    value["systems"].as_array_mut().unwrap().push(second);
}

#[test]
fn physics_sdk_destroy_callback_visibility_solver_snapshot_and_id_reuse() {
    for three in [false, true] {
        let mut value = selected(
            three,
            r#"
let old;
exports.a={onFixedUpdate(ctx){
 old=ctx.destroyPhysicsObject;
 if(ctx.tick===0){
  const before=JSON.stringify(ctx.queryPhysicsSnapshot(query));
  ctx.destroyPhysicsObject(body);
  if(!ctx.queryObjects().includes(body))throw Error('premature component deletion');
  if(JSON.stringify(ctx.queryPhysicsSnapshot(query))!==before)throw Error('premature solver deletion');
  denied(()=>ctx.commandPhysics(motion),'SDK_PHYSICS_COMMAND_CONFLICT');
 } else if(ctx.tick===1){
  if(ctx.queryPhysicsSnapshot(query).hits.some(h=>h.body===body))throw Error('stale collider');
  denied(()=>ctx.commandPhysics(motion),'PHYSICS_BODY_UNKNOWN');
  ctx.spawn(body,{});
 } else if(!ctx.queryObjects().includes(body))throw Error('ID reuse missing');
}};
exports.b={onFixedUpdate(ctx){
 denied(()=>old(body),'SDK_VIEW_EXPIRED');
 if(ctx.tick===0){
  if(ctx.queryObjects().includes(body)||ctx.queryObjects().includes('fixture:visual'))throw Error('subtree survived');
  if(!ctx.queryPhysicsSnapshot(query).hits.some(h=>h.body===body))throw Error('lost committed solver snapshot');
  denied(()=>ctx.commandPhysics(motion),'SDK_PHYSICS_COMMAND_CONFLICT');
 }
}};
"#,
        );
        pair(&mut value);
        value["objects"]
            .as_array_mut()
            .unwrap()
            .push(json!("fixture:visual"));
        value["object_states"]["fixture:visual"] = json!({"name":"Visual","parent":"fixture:body","enabled":true,"visible":true,"order":0});
        let mut a = open(value.clone()).unwrap();
        let mut b = open(value).unwrap();
        let revision = a.revision().to_owned();
        for tick in 0..3 {
            assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
        }
        let work = a.physics_work().unwrap();
        assert_eq!(work.removals, 1);
        assert_eq!(work.commands_applied, 1);
        assert_eq!(work.commands_queued, 1);
        assert_eq!(work.pose_reads, 0);
        assert_eq!(work.cold_checkpoint_captures, 1);
        assert_eq!(a.revision(), revision);
    }
}

#[test]
fn physics_sdk_destroy_guest_failure_restores_components_without_solver_mutation() {
    for three in [false, true] {
        let mut value = selected(
            three,
            r#"
exports.a={onFixedUpdate(ctx){ctx.destroyPhysicsObject(body);ctx.setState(10);}};
exports.b={onFixedUpdate(ctx){if(ctx.queryObjects().includes(body))throw Error('not committed');throw Error('abort');}};
"#,
        );
        pair(&mut value);
        let mut live = open(value).unwrap();
        let before = live.checkpoint();
        assert_eq!(live.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
        assert_eq!(live.checkpoint(), before);
        let work = live.physics_work().unwrap();
        assert_eq!(
            (work.removals, work.steps, work.commands_applied),
            (0, 0, 0)
        );
        assert_eq!((work.commands_queued, work.commands_discarded), (1, 1));
        assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}

#[test]
fn physics_sdk_destroy_namespace_conflicts_and_shared_budget_are_atomic() {
    for three in [false, true] {
        let code = r#"exports.run={onFixedUpdate(ctx){
 denied(()=>ctx.destroyPhysicsObject(3),'SDK_PHYSICS_COMMAND_INVALID');
 ctx.commandPhysics(motion);
 denied(()=>ctx.destroyPhysicsObject(body),'SDK_PHYSICS_COMMAND_CONFLICT');
 for(let i=0;i<254;i++)ctx.commandPhysics(motion);
 ctx.destroyPhysicsObject('fixture:floor');
 denied(()=>ctx.commandPhysics(motion),'SDK_PHYSICS_COMMAND_LIMIT');
}};"#;
        let mut live = open(selected(three, code)).unwrap();
        live.step(0).unwrap();
        assert_eq!(live.physics_work().unwrap().commands_applied, 256);
        assert_eq!(live.physics_work().unwrap().removals, 1);
        for ns in [Value::Null, json!("other")] {
            let mut value = selected(
                three,
                "exports.run={onFixedUpdate(ctx){denied(()=>ctx.destroyPhysicsObject(body),'SDK_STRUCTURE_DENIED');}};",
            );
            value["systems"][0]["object_namespace"] = ns;
            let mut live = open(value).unwrap();
            live.step(0).unwrap();
            assert_eq!(live.physics_work().unwrap().commands_queued, 0);
        }
    }
}

#[test]
fn physics_sdk_destroy_character_conflict_in_both_orders() {
    for first in [true, false] {
        let code = if first {
            "ctx.moveCharacter(move);denied(()=>ctx.destroyPhysicsObject(body),'SDK_PHYSICS_COMMAND_CONFLICT');"
        } else {
            "ctx.destroyPhysicsObject(body);denied(()=>ctx.moveCharacter(move),'SDK_PHYSICS_COMMAND_CONFLICT');"
        };
        let mut live = open(super::physics_sdk_character::character_source(&format!(
            "exports.run={{onFixedUpdate(ctx){{{code}}}}};"
        )))
        .unwrap();
        live.step(0).unwrap();
        let work = live.physics_work().unwrap();
        assert_eq!(work.commands_applied, 1);
        assert_eq!(work.removals, u64::from(!first));
    }
}

#[test]
fn physics_sdk_destroy_explicit_bindings_foreign_descendants_and_limit() {
    for three in [false, true] {
        let mut value = selected(
            three,
            "exports.run={onFixedUpdate(ctx){ctx.destroyPhysicsObject(body);}};",
        );
        // Body IDs are not object IDs; the index must follow explicit bindings.
        value["physics"]["world"]["bodies"][0]["id"] = json!("solver:body");
        value["physics"]["world"]["bodies"][0]["position"][1] = json!(0);
        value["components"][0][1]["value"]["position"]["y"] = json!(0);
        value["object_states"]["fixture:floor"]["parent"] = json!("fixture:body");
        assert_eq!(
            open(value.clone()).unwrap_err().code,
            "SDK_PHYSICS_TARGET_UNSUPPORTED"
        );
        value["object_states"]["fixture:floor"]["parent"] = Value::Null;
        value["modules"][0]["code"] = json!(
            "exports.run={onFixedUpdate(ctx){ctx.destroyPhysicsObject('fixture:body');ctx.destroyPhysicsObject('fixture:floor');}};"
        );
        let mut live = open(value).unwrap();
        live.step(0).unwrap();
        let work = live.physics_work().unwrap();
        assert_eq!(
            (work.removals, work.commands_applied, work.pose_reads),
            (2, 2, 0)
        );
        for foreign in [false, true] {
            let code = if foreign {
                "SDK_STRUCTURE_DENIED"
            } else {
                "SDK_STRUCTURE_LIMIT"
            };
            let mut value = selected(
                three,
                &format!(
                    "exports.run={{onFixedUpdate(ctx){{denied(()=>ctx.destroyPhysicsObject(body),'{code}');}}}};"
                ),
            );
            for index in 0..if foreign { 1 } else { 256 } {
                let id = format!("{}:child{index}", if foreign { "other" } else { "fixture" });
                value["objects"].as_array_mut().unwrap().push(json!(id));
                value["object_states"][&id] = json!({"name":"Child","parent":"fixture:body","enabled":true,"visible":true,"order":index});
            }
            let mut live = open(value).unwrap();
            live.step(0).unwrap();
            let work = live.physics_work().unwrap();
            assert_eq!((work.removals, work.commands_queued), (0, 0));
        }
    }
}
