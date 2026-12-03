use super::*;
use crate::native_execution::UntrustedNativePhysicsCheckpoint;
use std::time::Duration;

fn selected(three: bool, code: &str) -> Value {
    let mut v = source(three);
    let n = if three { 3 } else { 2 };
    v["physics"]["version"] = json!("native-physics/5");
    for b in v["physics"]["world"]["bodies"].as_array_mut().unwrap() {
        b.as_object_mut().unwrap().remove("position");
        b.as_object_mut().unwrap().remove("orientation");
        if b["motion"] == "dynamic" {
            b["dynamics"] = json!({"gravity_scale":1,"linear_damping":0});
        }
    }
    let zero = vec![0.; n];
    let orientation = if three {
        json!({"kind":"quaternion","xyzw":[0,0,0,1]})
    } else {
        json!({"kind":"angle","radians":0})
    };
    v["physics"]["world"]["bodies"][0]["shape"] = json!({"kind":"compound","parts":[{"id":"shape:left","position":zero,"orientation":orientation,"shape":{"kind":"ball","radius":0.4}},{"id":"shape:right","position":(0..n).map(|i|if i==0{0.6}else{0.}).collect::<Vec<_>>(),"orientation":orientation,"shape":{"kind":"box","half_extents":vec![0.2;n]}}]});
    let f = json!({"position":zero,"rotation":if three{vec![0.,0.,0.,1.]}else{vec![0.]}});
    v["physics"]["joints"] = json!([{"id":"joint:main","body1":"fixture:floor","body2":"fixture:body","frame1":f,"frame2":f,"kind":{"type":"distance","length":2.},"contacts_enabled":false}]);
    v["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(json!({"object":"fixture:floor","component":"fixture:transform"}));
    v["modules"][0]["code"] = json!(code.replace("DIM", if three { "3d" } else { "2d" }));
    v
}
const PRELUDE: &str = r#"
function denied(f,code){try{f();}catch(e){if(e.code===code)return;throw e;}throw Error('expected '+code);}
const request={version:'physics-joints/1',dimension:'DIM',commands:[{joint:'joint:main',connected:false}]};
"#;

#[test]
fn compound_joint_source_and_external_continuation_both_dimensions() {
    for three in [false, true] {
        for kind in [
            json!({"type":"fixed"}),
            json!({"type":"hinge","limits":[-0.3,0.3]}),
            json!({"type":"distance","length":2.}),
        ] {
            let mut v = selected(
                three,
                &format!(
                    "{PRELUDE}{}",
                    r#"exports.run={onFixedUpdate(ctx){if(ctx.tick===8)ctx.commandPhysicsJoints(request);if(ctx.tick===10)ctx.commandPhysicsJoints({...request,commands:[{joint:'joint:main',connected:true}]});ctx.setState({connected:ctx.isPhysicsJointConnected('joint:main')});}};"#
                ),
            );
            v["physics"]["joints"][0]["kind"] = kind;
            let mut a = open(v.clone()).unwrap();
            assert_eq!(
                a.capture_physics_checkpoint().unwrap_err().code,
                "PHYSICS_CHECKPOINT_PENDING_JOINTS"
            );
            for t in 0..9 {
                a.step(t).unwrap();
            }
            let bytes = a
                .capture_physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap();
            let mut b = program(v.clone())
                .restore_untrusted_physics(
                    UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
                    Duration::from_secs(2),
                )
                .unwrap();
            assert_eq!(a.checkpoint(), b.checkpoint());
            for t in 9..30 {
                assert_eq!(a.step(t).unwrap(), b.step(t).unwrap());
                assert_eq!(a.checkpoint(), b.checkpoint());
            }
            let mut reversed = v.clone();
            reversed["physics"]["world"]["bodies"]
                .as_array_mut()
                .unwrap()
                .reverse();
            assert_eq!(
                open(v).unwrap().revision(),
                open(reversed).unwrap().revision()
            );
        }
    }
}

#[test]
fn joint_sdk_permissions_atomic_budget_visibility_and_scope() {
    for three in [false, true] {
        let code = format!(
            "{PRELUDE}{}",
            r#"
let old;exports.run={onFixedUpdate(ctx){
 old=ctx.commandPhysicsJoints; if(ctx.tick===0){
 denied(()=>ctx.commandPhysicsJoints({...request,version:'physics-joints/0'}),'SDK_PHYSICS_COMMAND_INVALID');
 denied(()=>ctx.commandPhysicsJoints({...request,commands:[request.commands[0],{joint:'foreign:joint',connected:false}]}),'PHYSICS_JOINT_UNKNOWN');
 for(let i=0;i<8;i++)ctx.commandPhysicsJoints({...request,commands:Array.from({length:32},()=>request.commands[0])});
 denied(()=>ctx.commandPhysicsJoints(request),'SDK_PHYSICS_COMMAND_LIMIT');
 if(!ctx.isPhysicsJointConnected('joint:main'))throw Error('early mutation');
 }else{if(ctx.isPhysicsJointConnected('joint:main'))throw Error('missing commit');}
}};exports.check={onFixedUpdate(ctx){let touched=false;denied(()=>old({get version(){touched=true;return 'physics-joints/1';}}),'SDK_VIEW_EXPIRED');if(touched)throw Error('expired getter');}};"#
        );
        let mut v = selected(three, &code);
        let mut second = v["systems"][0].clone();
        second["id"] = json!("fixture:z-check");
        second["export"] = json!("check");
        v["systems"].as_array_mut().unwrap().push(second);
        let mut a = open(v).unwrap();
        a.step(0).unwrap();
        a.step(1).unwrap();
        assert_eq!(a.physics_work().unwrap().commands_applied, 256);
        let mut v = selected(
            three,
            &format!(
                "{PRELUDE}exports.run={{onFixedUpdate(ctx){{denied(()=>ctx.commandPhysicsJoints(request),'SDK_WRITE_DENIED');}}}};"
            ),
        );
        v["systems"][0]["writable"].as_array_mut().unwrap().pop();
        let mut a = open(v).unwrap();
        a.step(0).unwrap();
        assert_eq!(a.physics_work().unwrap().commands_applied, 0);
    }
}

#[test]
fn joint_guest_failure_discards_and_endpoint_deletion_retires_definition() {
    for three in [false, true] {
        let mut a=open(selected(three,&format!("{PRELUDE}exports.run={{onFixedUpdate(ctx){{ctx.commandPhysicsJoints(request);throw Error('abort');}}}};"))).unwrap();
        assert!(a.step(0).is_err());
        let work = a.physics_work().unwrap();
        assert_eq!(work.commands_queued, 1);
        assert_eq!(work.commands_applied, 0);
        assert_eq!(work.commands_discarded, 1);
        assert_eq!(a.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
        let code = format!(
            "{PRELUDE}{}",
            r#"exports.run={onFixedUpdate(ctx){if(ctx.tick===0){ctx.destroyPhysicsObject('fixture:body');denied(()=>ctx.commandPhysicsJoints(request),'SDK_PHYSICS_COMMAND_CONFLICT');}else{denied(()=>ctx.isPhysicsJointConnected('joint:main'),'PHYSICS_JOINT_UNKNOWN');}}};"#
        );
        let v = selected(three, &code);
        let mut a = open(v.clone()).unwrap();
        a.step(0).unwrap();
        a.step(1).unwrap();
        let saved = a
            .capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap();
        let mut b = program(v)
            .restore_untrusted_physics(
                UntrustedNativePhysicsCheckpoint::read(saved.as_slice()).unwrap(),
                Duration::from_secs(2),
            )
            .unwrap();
        b.step(2).unwrap();
    }
}

#[test]
fn compound_joint_source_rejects_old_versions_nested_shapes_and_foreign_endpoints() {
    let v = selected(false, "exports.run={onFixedUpdate(){}};");
    let mut old = v.clone();
    old["physics"]["version"] = json!("native-physics/4");
    old["physics"].as_object_mut().unwrap().remove("joints");
    assert_eq!(
        open(old).unwrap_err().code,
        "SDK_PHYSICS_COMPOUND_SELECTION"
    );
    let mut bad = v.clone();
    bad["physics"]["joints"][0]["body2"] = json!("foreign:body");
    assert_eq!(open(bad).unwrap_err().code, "PHYSICS_BODY_UNKNOWN");
    let mut bad = v.clone();
    bad["physics"]["joints"][0]["kind"] = json!({"type":"spring"});
    assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
    let mut bad = v;
    bad["physics"]["world"]["bodies"][0]["shape"]["parts"][0]["shape"] =
        json!({"kind":"compound","parts":[]});
    assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
}
