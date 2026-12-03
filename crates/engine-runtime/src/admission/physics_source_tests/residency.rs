use super::*;

fn selected(code: &str) -> Value {
    let mut v = physics_sdk_character::character_source(code);
    v["physics"]["world"]["capacity"] = json!(8);
    for (name, x) in [("remote", 20), ("far", 100)] {
        let id = format!("fixture:{name}");
        let mut b = v["physics"]["world"]["bodies"][1].clone();
        b["id"] = json!(id);
        b["transform"]["object"] = json!(id);
        b["shape"] = json!({"kind":"box","half_extents":[0.5,3,3]});
        v["physics"]["world"]["bodies"]
            .as_array_mut()
            .unwrap()
            .push(b);
        v["objects"].as_array_mut().unwrap().push(json!(id));
        let mut c = v["components"][1].clone();
        c[0]["object"] = json!(id);
        c[1]["value"]["position"]["x"] = json!(x);
        v["components"].as_array_mut().unwrap().push(c.clone());
        v["engine_write_policy"]["components"]
            .as_array_mut()
            .unwrap()
            .push(c[0].clone());
        v["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(c[0].clone());
        v["object_states"][&id] =
            json!({"name":name,"parent":null,"enabled":true,"visible":true,"order":x});
    }
    v["physics_residency"] = json!({"version":"native-physics-residency/1","focus":"fixture:body","radius":2,"max_resident_bodies":8,
      "cells":[{"id":"cell:remote","bodies":["fixture:remote"],"requires":[]},{"id":"cell:far","bodies":["fixture:far"],"requires":[]}],"pinned":[]});
    v
}
const QUERY: &str =
    r#"const q={kind:'ray',dimension:'3d',origin:[15,1,0],direction:[1,0,0],distance:10,limit:8};"#;

#[test]
fn residency_query_unavailable_is_not_empty_and_pins_restore_remote_hits() {
    let mut v = selected(&format!(
        "{QUERY}exports.run={{onFixedUpdate(ctx){{denied(()=>ctx.queryPhysicsSnapshot(q),'SDK_PHYSICS_QUERY_UNAVAILABLE');denied(()=>ctx.moveCharacter({{body:'fixture:remote',translation:[1,0,0]}}),'PHYSICS_CHARACTER_BODY_UNSUPPORTED');denied(()=>ctx.commandPhysics({{dimension:'3d',commands:[{{kind:'velocity',body:'fixture:remote',value:[1,0,0]}}]}}),'PHYSICS_MOTION_INVALID');const p=ctx.readField('fixture:remote','fixture:transform','/position/x');if(p!==20)throw Error('lost reference');ctx.setState(p);}}}};"
    ));
    let mut a = open(v.clone()).unwrap();
    assert_eq!(a.physics_work().unwrap().parked_bodies, 2);
    a.step(0).unwrap();
    v["physics_residency"]["pinned"] = json!(["cell:remote"]);
    v["physics_residency"]["cells"][0]["requires"] = json!(["cell:far"]);
    v["physics_residency"]["cells"][1]["requires"] = json!(["cell:remote"]);
    v["modules"][0]["code"] = json!(format!(
        "{QUERY}exports.run={{onFixedUpdate(ctx){{const h=ctx.queryPhysicsSnapshot(q).hits;if(h.length!==1||h[0].body!=='fixture:remote')throw Error('remote collision');}}}};"
    ));
    let mut b = open(v).unwrap();
    assert_eq!(b.physics_work().unwrap().resident_bodies, 4);
    b.step(0).unwrap();
}
#[test]
fn residency_character_sweep_crosses_regions_without_missing_collision_and_restores() {
    let v = selected(
        "exports.run={onFixedUpdate(ctx){ctx.moveCharacter({body,translation:[10,0,0]});}};",
    );
    let mut a = open(v.clone()).unwrap();
    a.step(0).unwrap();
    assert_eq!(a.physics_work().unwrap().parked_bodies, 2);
    let saved = a.capture_physics_checkpoint().unwrap();
    let mut b = program(v.clone())
        .restore_physics_checkpoint(&saved, Duration::from_secs(1))
        .unwrap();
    for t in 1..4 {
        assert_eq!(a.step(t).unwrap(), b.step(t).unwrap());
    }
    let c = a.checkpoint();
    let x = c
        .components
        .iter()
        .find(|(k, _)| k.object == "fixture:body")
        .unwrap()
        .1
        .value["position"]["x"]
        .as_f64()
        .unwrap();
    assert!(x > 18. && x < 19.5, "wall must stop motion: {x}");
    assert_eq!(a.physics_work().unwrap().parked_bodies, 1);
    assert!(a.physics_work().unwrap().residency_loads > 0);
    let mut wrong = v;
    wrong["physics_residency"]["radius"] = json!(3);
    assert_eq!(
        program(wrong)
            .restore_physics_checkpoint(&saved, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
}
#[test]
fn residency_budget_failure_does_not_continue_and_references_validate() {
    let mut v = selected(
        "exports.run={onFixedUpdate(ctx){ctx.moveCharacter({body,translation:[10,0,0]});}};",
    );
    v["physics_residency"]["max_resident_bodies"] = json!(2);
    let mut a = open(v.clone()).unwrap();
    a.step(0).unwrap();
    assert_eq!(a.step(1).unwrap_err().code, "SDK_PHYSICS_RESIDENCY_BUDGET");
    assert_eq!(a.step(1).unwrap_err().code, "SDK_SESSION_FAILED");
    for (pointer, value) in [
        (
            "/physics_residency/version",
            json!("native-physics-residency/2"),
        ),
        ("/physics_residency/focus", json!("fixture:missing")),
        (
            "/physics_residency/cells/0/requires",
            json!(["cell:missing"]),
        ),
        ("/physics_residency/cells/0/bodies", json!(["fixture:body"])),
    ] {
        let mut bad = v.clone();
        *bad.pointer_mut(pointer).unwrap() = value;
        assert_eq!(
            open(bad).unwrap_err().code,
            "SDK_PHYSICS_RESIDENCY_SOURCE_INVALID"
        );
    }
}
#[test]
fn residency_destroy_parked_body_and_keep_focus_identity() {
    let v = selected(
        "exports.run={onFixedUpdate(ctx){if(ctx.tick===0){denied(()=>ctx.destroyPhysicsObject(body),'SDK_PHYSICS_RESIDENCY_REFERENCE');ctx.destroyPhysicsObject('fixture:far');}ctx.setState(ctx.tick+1);}};",
    );
    let mut a = open(v.clone()).unwrap();
    a.step(0).unwrap();
    assert_eq!(a.physics_work().unwrap().parked_bodies, 1);
    let saved = a.capture_physics_checkpoint().unwrap();
    let mut b = program(v)
        .restore_physics_checkpoint(&saved, Duration::from_secs(1))
        .unwrap();
    assert_eq!(a.step(1).unwrap(), b.step(1).unwrap());
    assert!(!a.checkpoint().objects.contains(&"fixture:far".into()));
}
#[test]
fn residency_dynamic_contact_island_keeps_all_collisions() {
    let mut v = selected("exports.run={onFixedUpdate(ctx){ctx.setState(ctx.tick+1);}};");
    v["physics"]["world"]["bodies"][0]["motion"] = json!("dynamic");
    v["physics"]["world"]["bodies"][0]["dynamics"] = json!({"gravity_scale":1,"linear_damping":0});
    let mut a = open(v).unwrap();
    assert_eq!(a.physics_work().unwrap().parked_bodies, 0);
    a.step(0).unwrap();
    assert_eq!(a.physics_work().unwrap().resident_bodies, 4);
}

#[test]
fn residency_external_save_preserves_partition_and_rejects_forged_availability() {
    use crate::native_execution::UntrustedNativePhysicsCheckpoint;
    use sha2::{Digest, Sha256};
    let v = selected("exports.run={onFixedUpdate(ctx){ctx.setState(ctx.tick+1);}};");
    let mut live = open(v.clone()).unwrap();
    live.step(0).unwrap();
    let bytes = live
        .capture_physics_checkpoint()
        .unwrap()
        .encode_untrusted()
        .unwrap();
    let size = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let mut restored = program(v.clone())
        .restore_untrusted_physics(
            UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
            Duration::from_secs(1),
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
    assert_eq!(live.step(1).unwrap(), restored.step(1).unwrap());
    for kind in 0..3 {
        let original = std::str::from_utf8(&bytes[48..48 + size]).unwrap();
        let parked = "\"parked\":[\"fixture:far\",\"fixture:remote\"]";
        let changed = match kind {
            0 => original.replace(parked, "\"parked\":[\"fixture:body\",\"fixture:far\"]"),
            1 => original.replace("\"x\":20", "\"x\":999"),
            _ => original.replace(&format!(",{parked}"), ""),
        };
        assert_ne!(changed, original);
        let text = changed.into_bytes();
        let solver = &bytes[48 + size..];
        let mut forged = bytes[..48].to_vec();
        forged[8..12].copy_from_slice(&(text.len() as u32).to_le_bytes());
        let mut hash = Sha256::new();
        hash.update(b"native-physics-execution-save/1");
        hash.update(&forged[8..16]);
        hash.update(&text);
        hash.update(solver);
        forged[16..48].copy_from_slice(&hash.finalize());
        forged.extend_from_slice(&text);
        forged.extend_from_slice(solver);
        let admitted = UntrustedNativePhysicsCheckpoint::read(forged.as_slice()).unwrap();
        assert_eq!(
            program(v.clone())
                .restore_untrusted_physics(admitted, Duration::from_secs(1))
                .unwrap_err()
                .code,
            "SDK_PHYSICS_CHECKPOINT_INVALID"
        );
    }
}

#[test]
fn residency_parked_bodies_keep_logical_capacity_and_reborn_ids_are_not_paged() {
    let mut v=selected(r#"exports.run={onFixedUpdate(ctx){
      const request={prefab:'asset:actor',instance:'fixture:far',translation:[0,0,0]};
      if(ctx.tick===0){denied(()=>ctx.instantiatePhysicsPrefab(request),'PHYSICS_CAPACITY');ctx.destroyPhysicsObject('fixture:far');denied(()=>ctx.instantiatePhysicsPrefab(request),'PHYSICS_CAPACITY');}
      if(ctx.tick===1)ctx.instantiatePhysicsPrefab(request);
      if(ctx.tick>=2)ctx.moveCharacter({body:'fixture:far',translation:[.1,0,0]});
    }};"#);
    v["physics"]["world"]["capacity"]=json!(4);
    v["physics_residency"]["max_resident_bodies"]=json!(4);
    v["registry"]["schemaVersion"]=json!("native-registry/2");
    v["registry"]["prefabs"]=json!({"asset:actor":{"root":"fixture:template","objects":[{"id":"fixture:template","state":v["object_states"]["fixture:body"],"components":{"fixture:transform":v["components"][0][1]}}]}});
    let mut body=v["physics"]["world"]["bodies"][0].clone();body["id"]=json!("fixture:template");body["transform"]["object"]=json!("fixture:template");
    v["physics_prefabs"]=json!({"version":"native-physics-prefabs/1","catalog":{"dimension":"3d","prefabs":{"asset:actor":[body]}}});
    let mut a=open(v.clone()).unwrap();a.step(0).unwrap();a.step(1).unwrap();
    assert_eq!(a.physics_work().unwrap().parked_bodies,1);
    let saved=a.capture_physics_checkpoint().unwrap();let mut b=program(v).restore_physics_checkpoint(&saved,Duration::from_secs(1)).unwrap();
    for t in 2..5 {assert_eq!(a.step(t).unwrap(),b.step(t).unwrap());}
    assert_eq!(a.physics_work().unwrap().resident_bodies,3);
}
