use super::*;

pub(super) fn character_source(code: &str) -> Value {
    let mut value = source(true);
    value["physics"]["version"] = json!("native-physics/3");
    value["physics"]["world"]["gravity"] = json!([0, 0, 0]);
    value["physics"]["world"]["bodies"][0]["motion"] = json!("kinematic");
    value["physics"]["world"]["bodies"][0]["shape"] =
        json!({"kind":"capsule","half_height":0.5,"radius":0.25});
    value["physics"]["world"]["bodies"][0]["position"] = json!([0, 1.26, 0]);
    value["components"][0][1]["value"]["position"]["y"] = json!(1.26);
    for body in value["physics"]["world"]["bodies"].as_array_mut().unwrap() {
        body.as_object_mut().unwrap().remove("position");
        body.as_object_mut().unwrap().remove("orientation");
    }
    value["modules"][0]["code"] = json!(format!("{PRELUDE}{code}"));
    value
}
const PRELUDE: &str = r#"
function denied(f,code){try{f();}catch(e){if(e.code===code)return;throw e;}throw Error('expected '+code);}
const body='fixture:body';
const move={body,translation:[.1,-.1,0]};
const velocity={dimension:'3d',commands:[{kind:'velocity',body,value:[0,0,0]}]};
"#;

#[test]
fn physics_sdk_character_deferred_grounded_jump_and_result_expiry() {
    let code = r#"
let oldMove,oldRead;
exports.a={onFixedUpdate(ctx){
 oldMove=ctx.moveCharacter;oldRead=ctx.readCharacterMovement;
 const previous=ctx.readCharacterMovement(body);
 if(ctx.tick===0 && previous!==null)throw Error('initial result');
 if(ctx.tick>0 && ctx.tick<4){
  if(previous.snapshotTick!==ctx.tick || !previous.grounded || previous.collisions.includes(body))throw Error('grounded snapshot');
  const x=ctx.readField(body,'fixture:transform','/position/x');
  if(previous.translation[0]<.09 || previous.translation[0]>.101 || Math.abs(x-(ctx.getState()+previous.translation[0]))>.000001)throw Error('corrected movement'); 
 }
 if(ctx.tick===4 && (previous.grounded || previous.translation[1]<.9))throw Error('jump');
 if(ctx.tick===5 && previous!==null)throw Error('stale result retained');
 ctx.setState(ctx.readField(body,'fixture:transform','/position/x'));
 const before=JSON.stringify(previous);
 if(ctx.tick<3)ctx.moveCharacter(move);
 if(ctx.tick===3)ctx.moveCharacter({...move,translation:[0,1,0]});
 if(JSON.stringify(ctx.readCharacterMovement(body))!==before)throw Error('premature result');
}};
exports.b={onFixedUpdate(ctx){
 let touched=false;
 denied(()=>oldMove({get body(){touched=true;return body;}}),'SDK_VIEW_EXPIRED');
 denied(()=>oldRead(body),'SDK_VIEW_EXPIRED');
 if(touched)throw Error('expired getter');
 if(ctx.tick<4){
  denied(()=>ctx.moveCharacter(move),'SDK_PHYSICS_COMMAND_CONFLICT');
  denied(()=>ctx.commandPhysics(velocity),'SDK_PHYSICS_COMMAND_CONFLICT');
 }
}};
"#;
    let mut selected = character_source(code);
    selected["systems"][0]["id"] = json!("fixture:a");
    selected["systems"][0]["export"] = json!("a");
    let mut second = selected["systems"][0].clone();
    second["id"] = json!("fixture:b");
    second["export"] = json!("b");
    selected["systems"].as_array_mut().unwrap().push(second);
    let mut a = open(selected.clone()).unwrap();
    let mut b = open(selected).unwrap();
    for tick in 0..6 {
        assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
    }
    let work = a.physics_work().unwrap();
    assert_eq!(work.commands_applied, 4);
    assert_eq!(work.commands_queued, 4);
    assert_eq!(work.query_requests, 4); // admission must not solve a second time
    assert_eq!(work.cold_checkpoint_captures, 1);
}

#[test]
fn physics_sdk_character_admission_permissions_and_motion_conflict() {
    let code = r#"exports.run={onFixedUpdate(ctx){
 denied(()=>ctx.moveCharacter({...move,translation:[10.00000001,0,0]}),'SDK_CHARACTER_COMMAND_INVALID');
 denied(()=>ctx.moveCharacter({...move,translation:[0,0]}),'SDK_CHARACTER_COMMAND_INVALID');
 denied(()=>ctx.moveCharacter({...move,extra:1}),'SDK_CHARACTER_COMMAND_INVALID');
 denied(()=>ctx.moveCharacter({...move,maxSlopeAngleDegrees:90}),'SDK_CHARACTER_COMMAND_INVALID');
 denied(()=>ctx.moveCharacter({...move,snapToGround:1.00000001}),'SDK_CHARACTER_COMMAND_INVALID');
 denied(()=>ctx.moveCharacter({...move,offset:.5}),'PHYSICS_CHARACTER_CONFIG_INVALID');
 denied(()=>ctx.moveCharacter({...move,body:'fixture:missing'}),'PHYSICS_BODY_UNKNOWN');
 denied(()=>ctx.readCharacterMovement('fixture:missing'),'PHYSICS_BODY_UNKNOWN');
 denied(()=>ctx.moveCharacter({...move,body:'fixture:floor'}),'SDK_WRITE_DENIED');
 ctx.commandPhysics(velocity);
 denied(()=>ctx.moveCharacter(move),'SDK_PHYSICS_COMMAND_CONFLICT');
}};"#;
    let mut live = open(character_source(code)).unwrap();
    live.step(0).unwrap();
    assert_eq!(live.physics_work().unwrap().commands_applied, 1);
    assert_eq!(live.physics_work().unwrap().query_requests, 0);
    let mut selected = character_source(
        "exports.run={onFixedUpdate(ctx){denied(()=>ctx.moveCharacter(move),'SDK_WRITE_DENIED');}};",
    );
    selected["systems"][0]["writable"] = json!([]);
    open(selected).unwrap().step(0).unwrap();
    let mut selected = character_source(
        "exports.run={onFixedUpdate(ctx){denied(()=>ctx.moveCharacter(move),'PHYSICS_CHARACTER_BODY_UNSUPPORTED');}};",
    );
    selected["physics"]["world"]["bodies"][0]["motion"] = json!("dynamic");
    selected["physics"]["world"]["bodies"][0]["dynamics"] =
        json!({"gravity_scale":0,"linear_damping":0});
    open(selected).unwrap().step(0).unwrap();
    let mut selected = source(false);
    selected["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){if(ctx.moveCharacter!==undefined || ctx.readCharacterMovement!==undefined)throw Error('3D only');}};"
    );
    open(selected).unwrap().step(0).unwrap();
}

#[test]
fn physics_sdk_character_guest_failure_discards_intent() {
    let mut live = open(character_source(
        "exports.run={onFixedUpdate(ctx){ctx.moveCharacter(move);throw Error('abort');}};",
    ))
    .unwrap();
    assert!(live.step(0).is_err());
    let work = live.physics_work().unwrap();
    assert_eq!(work.commands_queued, 1);
    assert_eq!(work.commands_discarded, 1);
    assert_eq!(work.commands_applied, 0);
    assert_eq!(work.query_requests, 0);
    assert_eq!(work.steps, 0);
    assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    // Engine-phase rejection must also account for the failed and remaining intents.
    let mut selected = character_source(
        "exports.run={onFixedUpdate(ctx){ctx.moveCharacter({...move,translation:[1,0,0]});ctx.moveCharacter({...move,body:'fixture:floor'});}};",
    );
    selected["components"][0][1]["value"]["position"]["x"] = json!(9999.9);
    selected["physics"]["world"]["bodies"][1]["motion"] = json!("kinematic");
    selected["physics"]["world"]["bodies"][1]["shape"] =
        json!({"kind":"capsule","half_height":0.5,"radius":0.25});
    selected["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(json!({"object":"fixture:floor","component":"fixture:transform"}));
    let mut live = open(selected).unwrap();
    assert_eq!(live.step(0).unwrap_err().code, "PHYSICS_POSE_INVALID");
    let work = live.physics_work().unwrap();
    assert_eq!(work.commands_queued, 2);
    assert_eq!(work.commands_discarded, 2);
    assert_eq!(work.commands_applied, 0);
    assert_eq!(work.query_requests, 1);
    assert_eq!(work.steps, 0);
    assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
}

#[test]
fn physics_sdk_character_shares_global_command_budget() {
    for character_first in [false, true] {
        let code = format!(
            r#"exports.run={{onFixedUpdate(ctx){{
            const send=()=>ctx.moveCharacter(move);
            const v={{kind:'velocity',body:'fixture:floor',value:[0,0,0]}};
            if({character_first})send();
            for(let i=0;i<7;i++)ctx.commandPhysics({{dimension:'3d',commands:Array.from({{length:32}},()=>v)}});
            ctx.commandPhysics({{dimension:'3d',commands:Array.from({{length:31}},()=>v)}});
            if(!{character_first})send();
            denied(send,'SDK_PHYSICS_COMMAND_LIMIT');
            denied(()=>ctx.commandPhysics({{dimension:'3d',commands:[v]}}),'SDK_PHYSICS_COMMAND_LIMIT');
        }}}};"#
        );
        let mut selected = character_source(&code);
        selected["physics"]["world"]["bodies"][1]["motion"] = json!("kinematic");
        selected["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(json!({"object":"fixture:floor","component":"fixture:transform"}));
        let mut live = open(selected).unwrap();
        for tick in 0..2 {
            live.step(tick).unwrap();
        }
        let work = live.physics_work().unwrap();
        assert_eq!(work.commands_applied, 512);
        assert_eq!(work.commands_queued, 512);
        assert_eq!(work.query_requests, 2);
    }
}
