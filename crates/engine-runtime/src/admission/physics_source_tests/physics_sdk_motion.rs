use super::*;

fn motion_source(three: bool, code: &str) -> Value {
    let mut value = source(three);
    value["physics"]["world"]["gravity"] = if three {
        json!([0, 0, 0])
    } else {
        json!([0, 0])
    };
    value["modules"][0]["code"] = json!(
        code.replace("DIM", if three { "3d" } else { "2d" })
            .replace("SIX", if three { "[6,0,0]" } else { "[6,0]" })
            .replace("ZERO", if three { "[0,0,0]" } else { "[0,0]" })
    );
    value
}
const PRELUDE: &str = r#"
function denied(f,code){try{f();}catch(e){if(e.code===code)return;throw e;}throw Error('expected '+code);}
const v={kind:'velocity',body:'fixture:body',value:SIX};
const req={dimension:'DIM',commands:[v]};
"#;

#[test]
fn physics_sdk_motion_order_snapshot_expiry_and_residency() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}{}",
            r#"
let old;
exports.a={onFixedUpdate(ctx){
 old=ctx.commandPhysics;
 if(Math.abs(ctx.readField('fixture:body','fixture:transform','/position/x')-ctx.tick*.1)>.00002)throw Error('motion oracle');
 ctx.commandPhysics({...req,commands:[{...v,value:ZERO}]});
}};
exports.b={onFixedUpdate(ctx){
 let touched=false;
 denied(()=>old({get dimension(){touched=true;return 'DIM';}}),'SDK_VIEW_EXPIRED');
 if(touched)throw Error('expired getter');
 const q={kind:'overlap',dimension:'DIM',position:ZERO,shape:{kind:'ball',radius:10},limit:8};
 const before=JSON.stringify(ctx.queryPhysicsSnapshot(q));
 ctx.commandPhysics(req);
 ctx.commandPhysics({...req,commands:[{kind:'impulse',body:v.body,value:ZERO}]});
 if(JSON.stringify(ctx.queryPhysicsSnapshot(q))!==before)throw Error('premature solver mutation');
}};
"#
        );
        let mut selected = motion_source(three, &code);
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
        let work = live.physics_work().unwrap();
        assert_eq!(work.commands_queued, 24);
        assert_eq!(work.commands_applied, 24);
        assert_eq!(work.commands_discarded, 0);
        assert_eq!(work.steps, 8);
        assert_eq!(work.cold_checkpoint_captures, 1);
        assert_eq!(live.work().module_compilations, 1);
    }
}

#[test]
fn physics_sdk_motion_strict_atomic_admission_and_permissions() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}{}",
            r#"
exports.run={onFixedUpdate(ctx){
 const send=ctx.commandPhysics;
 denied(()=>send({...req,dimension:'wrong'}),'SDK_PHYSICS_COMMAND_INVALID');
 denied(()=>send({...req,extra:1}),'SDK_PHYSICS_COMMAND_INVALID');
 denied(()=>send({...req,commands:[]}),'SDK_PHYSICS_COMMAND_INVALID');
 denied(()=>send({...req,commands:[v,{...v,body:'fixture:missing'}]}),'PHYSICS_BODY_UNKNOWN');
 denied(()=>send({...req,commands:[v,{...v,body:'fixture:floor'}]}),'SDK_WRITE_DENIED');
 denied(()=>send({...req,commands:[{...v,value:[0]}]}),'SDK_PHYSICS_COMMAND_INVALID');
 denied(()=>send({...req,commands:[{...v,value:SIX.map(()=>1000.0000001)}]}),'SDK_PHYSICS_COMMAND_INVALID');
 denied(()=>send({...req,commands:[{...v,value:SIX.map(()=>NaN)}]}),'SDK_NUMBER_INVALID');
 denied(()=>send({...req,commands:[{...v,extra:true}]}),'SDK_PHYSICS_COMMAND_INVALID');
 denied(()=>send({...req,commands:Array.from({length:256},()=>v)}),'SDK_VALUE_LIMIT');
 for(let i=0;i<8;i++)send({...req,commands:Array.from({length:32},()=>v)});
 denied(()=>send(req),'SDK_PHYSICS_COMMAND_LIMIT');
}};
"#
        );
        let mut live = open(motion_source(three, &code)).unwrap();
        live.step(0).unwrap();
        assert_eq!(live.physics_work().unwrap().commands_applied, 256);
        assert_eq!(live.physics_work().unwrap().commands_queued, 256);
        let code = format!(
            "{PRELUDE}exports.run={{onFixedUpdate(ctx){{denied(()=>ctx.commandPhysics(req),'SDK_WRITE_DENIED');}}}};"
        );
        let mut selected = motion_source(three, &code);
        selected["systems"][0]["writable"] = json!([]);
        let mut live = open(selected).unwrap();
        live.step(0).unwrap();
        assert_eq!(live.physics_work().unwrap().commands_applied, 0);
        // With explicit permission, backend motion compatibility still rejects fixed bodies.
        let code = format!(
            "{PRELUDE}exports.run={{onFixedUpdate(ctx){{denied(()=>ctx.commandPhysics({{...req,commands:[{{...v,body:'fixture:floor'}}]}}),'PHYSICS_MOTION_INVALID');}}}};"
        );
        let mut selected = motion_source(three, &code);
        selected["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(json!({"object":"fixture:floor","component":"fixture:transform"}));
        let mut live = open(selected).unwrap();
        live.step(0).unwrap();
        assert_eq!(live.physics_work().unwrap().commands_applied, 0);
    }
}

#[test]
fn physics_sdk_motion_nonzero_impulse_uses_mass() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}{}",
            r#"
exports.run={onFixedUpdate(ctx){
 if(Math.abs(ctx.readField('fixture:body','fixture:transform','/position/x')-ctx.tick*.05)>.00002)throw Error('impulse oracle');
 if(ctx.tick===0)ctx.commandPhysics({...req,commands:[{...v,kind:'impulse'}]});
}};
"#
        );
        let mut selected = motion_source(three, &code);
        selected["physics"]["version"] = json!("native-physics/2");
        selected["physics"]["world"]["bodies"][0]["dynamics"] =
            json!({"gravity_scale":0,"linear_damping":0});
        selected["physics"]["world"]["bodies"][0]["collider"] =
            json!({"offset":if three {json!([0,0,0])} else {json!([0,0])},"mass":2});
        let mut live = open(selected).unwrap();
        for tick in 0..8 {
            live.step(tick).unwrap();
        }
        assert_eq!(live.physics_work().unwrap().commands_applied, 1);
    }
}

#[test]
fn physics_sdk_motion_failed_guest_discards_all_commands() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}exports.run={{onFixedUpdate(ctx){{ctx.commandPhysics(req);ctx.setState(42);throw Error('abort');}}}};"
        );
        let mut live = open(motion_source(three, &code)).unwrap();
        assert!(live.step(0).is_err());
        let work = live.physics_work().unwrap();
        assert_eq!(work.commands_queued, 1);
        assert_eq!(work.commands_applied, 0);
        assert_eq!(work.commands_discarded, 1);
        assert_eq!(work.steps, 0);
        assert_eq!(live.tick(), 0);
        assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}
