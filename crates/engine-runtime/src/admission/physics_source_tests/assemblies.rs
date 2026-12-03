use super::*;
use crate::native_execution::UntrustedNativePhysicsCheckpoint;
use std::time::Duration;

fn selected(code: &str) -> Value {
    let mut v = source(true);
    v["physics"]["version"] = json!("native-physics/6");
    v["physics"]["world"]["capacity"] = json!(8);
    for b in v["physics"]["world"]["bodies"].as_array_mut().unwrap() {
        b.as_object_mut().unwrap().remove("position");
        b.as_object_mut().unwrap().remove("orientation");
        if b["motion"] == "dynamic" {
            b["dynamics"] = json!({"gravity_scale":1,"linear_damping":0});
        }
    }
    let mut b = v["physics"]["world"]["bodies"][0].clone();
    b["id"] = json!("fixture:head");
    b["transform"]["object"] = json!("fixture:head");
    v["physics"]["world"]["bodies"]
        .as_array_mut()
        .unwrap()
        .push(b);
    let mut c = v["components"][0].clone();
    c[0]["object"] = json!("fixture:head");
    c[1]["value"]["position"]["y"] = json!(3);
    v["components"].as_array_mut().unwrap().push(c);
    v["objects"]
        .as_array_mut()
        .unwrap()
        .push(json!("fixture:head"));
    v["object_states"]["fixture:head"] = v["object_states"]["fixture:body"].clone();
    v["object_states"]["fixture:head"]["order"] = json!(2);
    let key = json!({"object":"fixture:head","component":"fixture:transform"});
    v["engine_write_policy"]["components"]
        .as_array_mut()
        .unwrap()
        .push(key.clone());
    v["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(key);
    v["physics"]["joints"] = json!([{"id":"joint:neck","body1":"fixture:body","body2":"fixture:head","frame1":{"position":[0,0.5,0],"rotation":[0,0,0,1]},"frame2":{"position":[0,-0.5,0],"rotation":[0,0,0,1]},"kind":{"type":"spherical"},"contacts_enabled":false}]);
    v["physics"]["assemblies"] = json!([{"id":"ragdoll:actor","kind":"ragdoll","bodies":["fixture:body","fixture:head"],"joints":["joint:neck"],"initial_mode":"driven"}]);
    v["modules"][0]["code"] = json!(format!("{PRELUDE}{code}"));
    v
}
const PRELUDE: &str = r#"
function denied(f,code){try{f();}catch(e){if(e.code===code)return;throw e;}throw Error('expected '+code);}
const request={version:'physics-assemblies/1',dimension:'3d',commands:[{kind:'mode',assembly:'ragdoll:actor',mode:'simulated'}]};
const motion={dimension:'3d',commands:[{kind:'impulse',body:'fixture:body',value:[1,0,0]}]};
"#;

#[test]
fn assembly_source_sdk_and_exact_external_continuation() {
    let v = selected(
        r#"exports.run={onFixedUpdate(ctx){
      if(ctx.tick===1)ctx.commandPhysicsAssemblies({...request,commands:[{kind:'drive',assembly:'ragdoll:actor',poses:[{body:'fixture:body',position:[0,4,0],rotation:[0,0,0,1]},{body:'fixture:head',position:[0,5,0],rotation:[0,0,0,1]}]}]});
      if(ctx.tick===3||ctx.tick===25)ctx.commandPhysicsAssemblies(request);
      if(ctx.tick===4)ctx.commandPhysics(motion);
      if(ctx.tick===20)ctx.commandPhysicsAssemblies({...request,commands:[{kind:'mode',assembly:'ragdoll:actor',mode:'driven'}]});
      ctx.setState({mode:ctx.getPhysicsAssemblyMode('ragdoll:actor')});
    }};"#,
    );
    for capture in [2, 10, 22] {
        let mut a = open(v.clone()).unwrap();
        assert_eq!(
            a.capture_physics_checkpoint().unwrap_err().code,
            "PHYSICS_CHECKPOINT_PENDING_JOINTS"
        );
        for t in 0..capture {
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
        for t in capture..40 {
            assert_eq!(a.step(t).unwrap(), b.step(t).unwrap());
            assert_eq!(a.checkpoint(), b.checkpoint());
        }
    }
}

#[test]
fn assembly_sdk_atomic_whole_group_authority_conflicts_and_scope() {
    let mut v = selected(
        r#"let old;exports.run={onFixedUpdate(ctx){old=ctx.commandPhysicsAssemblies;
      if(ctx.tick===0){
        denied(()=>ctx.commandPhysicsAssemblies({...request,commands:[request.commands[0],{kind:'mode',assembly:'unknown:group',mode:'driven'}]}),'PHYSICS_ASSEMBLY_UNKNOWN');
        denied(()=>ctx.destroyPhysicsObject('fixture:body'),'PHYSICS_ASSEMBLY_PARTIAL_REMOVE');
        denied(()=>ctx.commandPhysicsJoints({version:'physics-joints/1',dimension:'3d',commands:[{joint:'joint:neck',connected:true}]}),'PHYSICS_ASSEMBLY_JOINT_OWNED');
        ctx.commandPhysicsAssemblies(request);
        denied(()=>ctx.commandPhysics(motion),'SDK_PHYSICS_COMMAND_CONFLICT');
        denied(()=>ctx.commandPhysicsAssemblies(request),'SDK_PHYSICS_COMMAND_CONFLICT');
        if(ctx.getPhysicsAssemblyMode('ragdoll:actor')!=='driven')throw Error('early mode');
      }else{
        if(ctx.getPhysicsAssemblyMode('ragdoll:actor')!=='simulated')throw Error('missing mode');
        ctx.commandPhysics(motion);
        denied(()=>ctx.commandPhysicsAssemblies(request),'SDK_PHYSICS_COMMAND_CONFLICT');
      }
    }};exports.check={onFixedUpdate(ctx){let touched=false;denied(()=>old({get version(){touched=true;return 'physics-assemblies/1';}}),'SDK_VIEW_EXPIRED');if(touched)throw Error('getter');}};"#,
    );
    let mut second = v["systems"][0].clone();
    second["id"] = json!("fixture:zcheck");
    second["export"] = json!("check");
    v["systems"].as_array_mut().unwrap().push(second);
    let mut a = open(v).unwrap();
    a.step(0).unwrap();
    a.step(1).unwrap();
    assert_eq!(a.physics_work().unwrap().commands_applied, 2);
    let mut v = selected(
        "exports.run={onFixedUpdate(ctx){denied(()=>ctx.commandPhysicsAssemblies(request),'SDK_WRITE_DENIED');denied(()=>ctx.destroyPhysicsAssembly('ragdoll:actor'),'SDK_WRITE_DENIED');}};",
    );
    v["systems"][0]["writable"].as_array_mut().unwrap().pop();
    let mut a = open(v).unwrap();
    a.step(0).unwrap();
    assert_eq!(a.physics_work().unwrap().commands_applied, 0);
}

#[test]
fn assembly_guest_failure_and_complete_destruction_restore() {
    let mut a=open(selected("exports.run={onFixedUpdate(ctx){ctx.commandPhysicsAssemblies(request);throw Error('abort');}};")).unwrap();
    assert!(a.step(0).is_err());
    assert_eq!(a.physics_work().unwrap().commands_applied, 0);
    assert_eq!(a.physics_work().unwrap().commands_discarded, 1);
    assert_eq!(a.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    let v = selected(
        "exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.destroyPhysicsAssembly('ragdoll:actor');else denied(()=>ctx.getPhysicsAssemblyMode('ragdoll:actor'),'PHYSICS_ASSEMBLY_UNKNOWN');}};",
    );
    let mut a = open(v.clone()).unwrap();
    a.step(0).unwrap();
    a.step(1).unwrap();
    assert_eq!(a.physics_work().unwrap().commands_applied, 2);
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

#[test]
fn assembly_source_rejects_legacy_selection_topology_and_mutation() {
    let v = selected("exports.run={onFixedUpdate(){}};");
    let mut old = v.clone();
    old["physics"]["version"] = json!("native-physics/5");
    old["physics"].as_object_mut().unwrap().remove("assemblies");
    assert_eq!(open(old).unwrap_err().code, "PHYSICS_ADVANCED_SELECTION");
    for (path, value) in [
        (
            "/physics/assemblies/0/bodies",
            json!(["fixture:body", "fixture:body"]),
        ),
        ("/physics/assemblies/0/joints", json!([])),
        ("/physics/assemblies/0/kind", json!("soft_lattice")),
        ("/physics/world/bodies/0/sensor", json!(true)),
    ] {
        let mut bad = v.clone();
        *bad.pointer_mut(path).unwrap() = value;
        assert!(open(bad).is_err());
    }
    let mut bad = v.clone();
    bad["physics"]["assemblies"][0]["initial_mode"] = json!("blend");
    assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
    let mut a = open(v.clone()).unwrap();
    a.step(0).unwrap();
    let saved = a
        .capture_physics_checkpoint()
        .unwrap()
        .encode_untrusted()
        .unwrap();
    let mut changed = v;
    changed["physics"]["joints"][0]["kind"] = json!({"type":"fixed"});
    assert!(
        program(changed)
            .restore_untrusted_physics(
                UntrustedNativePhysicsCheckpoint::read(saved.as_slice()).unwrap(),
                Duration::from_secs(2)
            )
            .is_err()
    );
}

#[test]
fn assembly_shared_budget_has_no_secondary_queue() {
    let mut v = selected(
        r#"exports.run={onFixedUpdate(ctx){
   for(let i=0;i<8;i++)ctx.commandPhysics({...motion,commands:Array.from({length:32},()=>motion.commands[0])});
   denied(()=>ctx.commandPhysicsAssemblies(request),'SDK_PHYSICS_COMMAND_LIMIT');
   denied(()=>ctx.destroyPhysicsAssembly('ragdoll:actor'),'SDK_PHYSICS_COMMAND_CONFLICT');
 }};"#,
    );
    v["physics"]["assemblies"][0]["initial_mode"] = json!("simulated");
    let mut a = open(v).unwrap();
    a.step(0).unwrap();
    assert_eq!(a.physics_work().unwrap().commands_applied, 256);
}
