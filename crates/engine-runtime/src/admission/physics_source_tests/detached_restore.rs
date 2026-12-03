use super::*;
use crate::native_execution::UntrustedNativePhysicsCheckpoint;
use crate::{execution::WorldRuntime, persistence::SaveCapture};

const TIMEOUT: Duration = Duration::from_secs(2);

fn bytes(execution: &NativeExecution<ComponentSchemas>) -> Vec<u8> {
    execution.capture_physics_checkpoint().unwrap().encode_untrusted().unwrap()
}

fn prepared_on_thread(bytes: Vec<u8>) -> (UntrustedNativePhysicsCheckpoint, Vec<&'static str>) {
    fn send<T: Send>() {}
    send::<UntrustedNativePhysicsCheckpoint>();
    std::thread::spawn(move || {
        let mut stages = Vec::new();
        let prepared = UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap()
            .prepare_solver_observed(|stage| stages.push(stage));
        let prepared = prepared.prepare_solver_observed(|_| panic!("prepared solver decoded twice"));
        (prepared, stages)
    }).join().unwrap()
}

fn contact_source(three: bool) -> Value {
    let mut raw = source(three);
    raw["physics"]["version"] = json!("native-physics/4");
    for body in raw["physics"]["world"]["bodies"].as_array_mut().unwrap() {
        body.as_object_mut().unwrap().remove("position");
        body.as_object_mut().unwrap().remove("orientation");
        if body["motion"] == "dynamic" {
            body["dynamics"] = json!({"gravity_scale":1,"linear_damping":0});
        }
    }
    raw
}

#[test]
fn detached_solver_preparation_matches_2d_3d_contacts_after_thread_transfer() {
    for three in [false, true] {
        let raw = contact_source(three);
        let mut original = open(raw.clone()).unwrap();
        for tick in 0..60 { original.step(tick).unwrap(); }
        let memory = original.capture_physics_checkpoint().unwrap();
        let before = memory.encode_untrusted().unwrap();
        assert!(memory.components().state.pending_events.iter()
            .any(|event| event.kind == "core:physics-contact-stay"));
        let (prepared, preparation_stages) = prepared_on_thread(before.clone());
        assert_eq!(preparation_stages.iter().filter(|s| **s == "restore-solver-untrusted-decode").count(), 1);
        let mut consume_once = Some(prepared);
        let mut owner_stages = Vec::new();
        let mut prepared = program(raw.clone()).restore_untrusted_physics_observed(
            consume_once.take().unwrap(), TIMEOUT, |stage| owner_stages.push(stage)).unwrap();
        assert!(consume_once.is_none(), "the detached solver has one consuming owner");
        let mut unprepared = program(raw.clone()).restore_untrusted_physics(
            UntrustedNativePhysicsCheckpoint::read(before.as_slice()).unwrap(), TIMEOUT).unwrap();
        let mut borrowed = program(raw).restore_physics_checkpoint(&memory, TIMEOUT).unwrap();
        assert_eq!(bytes(&original), before, "preparing/restoring cannot mutate the source");
        assert_eq!(memory.encode_untrusted().unwrap(), before, "borrowed save remains intact");
        assert_eq!(bytes(&prepared), before);
        assert_eq!(bytes(&unprepared), before);
        assert_eq!(bytes(&borrowed), before);
        assert!(!owner_stages.iter().any(|stage| matches!(*stage,
            "restore-solver-untrusted-decode" | "restore-solver-intermediate-encode" | "restore-solver-internal-decode")));
        assert!(owner_stages.contains(&"restore-solver-prepared-transfer"));
        for tick in 60..64 {
            let expected = original.step(tick).unwrap();
            assert_eq!(prepared.step(tick).unwrap(), expected);
            assert_eq!(unprepared.step(tick).unwrap(), expected);
            assert_eq!(borrowed.step(tick).unwrap(), expected);
            let saved = bytes(&original);
            assert_eq!(bytes(&prepared), saved);
            assert_eq!(bytes(&unprepared), saved);
            assert_eq!(bytes(&borrowed), saved);
        }
        assert_eq!(prepared.physics_contact_work(), unprepared.physics_contact_work());
        prepared.cancellation_handle().cancel();
        assert!(prepared.step(64).is_err());
        assert_eq!(unprepared.step(64).unwrap(), original.step(64).unwrap());
        assert_eq!(memory.encode_untrusted().unwrap(), before);
    }
}

fn navigation_with_parked_body() -> Value {
    let mut raw = navigation_sdk::selected(r#"exports.run={onFixedUpdate(ctx){
 const agent='agent:player', mesh=ctx.readNavigationMesh();
 denied(()=>ctx.queryPhysicsSnapshot({kind:'ray',dimension:'3d',origin:[95,1,0],direction:[1,0,0],distance:10,limit:8}),'SDK_PHYSICS_QUERY_UNAVAILABLE');
 if(ctx.tick===0)ctx.navigate({agent,target:[3,.6,0]});
 if(ctx.tick===1)ctx.updateNavigationObstacles({expectedRevision:mesh.revision,changes:[{op:'upsert',obstacle:{id:'obstacle:barrier',min:[1,.5,-1],max:[2,2.5,1]}}]});
 if(ctx.tick===3)ctx.cancelNavigation(agent);
 if(ctx.tick===4)ctx.updateNavigationObstacles({expectedRevision:mesh.revision,changes:[{op:'remove',id:'obstacle:barrier'}]});
 if(ctx.tick===5)ctx.navigate({agent,target:[-2,.6,0]});
 ctx.setState({navigation:ctx.readNavigation(agent),mesh:ctx.readNavigationMesh(),random:ctx.randomU32()});
}};"#);
    raw["navigation"]["obstacle_writers"] = json!([raw["systems"][0]["id"]]);
    raw["persistence"] = json!("native-persistence-mailbox/2");
    raw["physics"]["world"]["capacity"] = json!(3);
    let id = "fixture:remote";
    let mut body = raw["physics"]["world"]["bodies"][1].clone();
    body["id"] = json!(id);
    body["transform"]["object"] = json!(id);
    body["shape"] = json!({"kind":"box","half_extents":[0.5,3,3]});
    raw["physics"]["world"]["bodies"].as_array_mut().unwrap().push(body);
    raw["objects"].as_array_mut().unwrap().push(json!(id));
    let mut component = raw["components"][1].clone();
    component[0]["object"] = json!(id);
    component[1]["value"]["position"]["x"] = json!(100);
    raw["components"].as_array_mut().unwrap().push(component.clone());
    raw["engine_write_policy"]["components"].as_array_mut().unwrap().push(component[0].clone());
    raw["systems"][0]["writable"].as_array_mut().unwrap().push(component[0].clone());
    raw["object_states"][id] = json!({"name":"Remote","parent":null,"enabled":true,"visible":true,"order":2});
    raw["physics_residency"] = json!({"version":"native-physics-residency/1","focus":"fixture:body","radius":2,"max_resident_bodies":3,
        "cells":[{"id":"cell:remote","bodies":[id],"requires":[]}],"pinned":[]});
    raw
}

#[test]
fn detached_solver_preparation_keeps_navigation_and_parked_residency() {
    let raw = navigation_with_parked_body();
    let mut original = open(raw.clone()).unwrap();
    for tick in 0..4 { original.step(tick).unwrap(); }
    assert_eq!(original.physics_work().unwrap().parked_bodies, 1);
    assert_eq!(original.physics_work().unwrap().resident_bodies, 2);
    let before = bytes(&original);
    assert_eq!(&before[..8], b"AIGEXEC2");
    let (prepared, _) = prepared_on_thread(before.clone());
    let mut prepared = program(raw.clone()).restore_untrusted_physics(prepared, TIMEOUT).unwrap();
    let mut unprepared = program(raw).restore_untrusted_physics(
        UntrustedNativePhysicsCheckpoint::read(before.as_slice()).unwrap(), TIMEOUT).unwrap();
    assert_eq!(bytes(&original), before);
    assert_eq!(bytes(&prepared), before);
    assert_eq!(bytes(&unprepared), before);
    for tick in 4..10 {
        let expected = original.step(tick).unwrap();
        assert_eq!(prepared.step(tick).unwrap(), expected);
        assert_eq!(unprepared.step(tick).unwrap(), expected);
        assert_eq!(bytes(&prepared), bytes(&original));
        assert_eq!(bytes(&unprepared), bytes(&original));
        assert_eq!(prepared.physics_work().unwrap().parked_bodies, 1);
        assert_eq!(prepared.physics_work().unwrap().resident_bodies, 2);
        assert_eq!(prepared.physics_work(), unprepared.physics_work());
        assert_eq!(prepared.navigation_work(), unprepared.navigation_work());
    }
}

fn session_bytes(session: &WorldRuntime) -> Vec<u8> {
    match session.capture_save(None).unwrap() {
        SaveCapture::Physics(saved) => saved.encode_untrusted().unwrap(),
        _ => panic!("expected physical save"),
    }
}

// Rebuild only the public bounded execution envelope, retaining its canonical
// metadata order. The malformed inner solver is intentionally not trusted.
fn envelope(bytes: &[u8], metadata: Option<&str>, solver: Option<&[u8]>) -> Vec<u8> {
    let size = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let metadata = metadata.map(str::as_bytes).unwrap_or(&bytes[48..48 + size]);
    let solver = solver.unwrap_or(&bytes[48 + size..]);
    let mut result = bytes[..48].to_vec();
    result[8..12].copy_from_slice(&(metadata.len() as u32).to_le_bytes());
    result[12..16].copy_from_slice(&(solver.len() as u32).to_le_bytes());
    let mut hash = Sha256::new();
    hash.update(if &bytes[..8] == b"AIGEXEC2" {
        b"native-physics-execution-save/2"
    } else { b"native-physics-execution-save/1" });
    hash.update(&result[8..16]);
    hash.update(metadata);
    hash.update(solver);
    result[16..48].copy_from_slice(&hash.finalize());
    result.extend_from_slice(metadata);
    result.extend_from_slice(solver);
    result
}

#[test]
fn detached_solver_preparation_defers_errors_behind_revision_and_preserves_source() {
    let raw = source(false);
    let mut live = WorldRuntime::open(program(raw.clone()), None, TIMEOUT).unwrap();
    live.advance(&[]).unwrap();
    let before = session_bytes(&live);
    let before_state = live.diagnostic_checkpoint();
    let id = live.id().to_owned();
    let size = u32::from_le_bytes(before[8..12].try_into().unwrap()) as usize;
    let text = std::str::from_utf8(&before[48..48 + size]).unwrap();
    let metadata: Value = serde_json::from_str(text).unwrap();
    let mut bad_solver = before[48 + size..].to_vec();
    bad_solver[0] ^= 1;
    let corrupt = envelope(&before, None, Some(&bad_solver));
    let dimension = text.replacen("\"dimension\":2", "\"dimension\":3", 1);
    assert_ne!(dimension, text);
    let original_digest = format!("\"source_digest\":{}", metadata["driver"]["source_digest"]);
    let altered_digest = format!("\"source_digest\":{}", json!(vec![0; 32]));
    let source_model = text.replacen(&original_digest, &altered_digest, 1);
    assert_ne!(source_model, text);
    for forged in [corrupt.clone(), envelope(&before, Some(&dimension), None), envelope(&before, Some(&source_model), None)] {
        let plain_error = live.restore_physics_observed(
            UntrustedNativePhysicsCheckpoint::read(forged.as_slice()).unwrap(), TIMEOUT, |_| {}).unwrap_err();
        assert_ne!(plain_error.code, "SDK_REVISION_CONFLICT");
        let (prepared, _) = prepared_on_thread(forged);
        let prepared_error = live.restore_physics_observed(prepared, TIMEOUT, |_| {}).unwrap_err();
        assert_eq!(prepared_error, plain_error);
        assert_eq!(live.id(), id);
        assert_eq!(live.diagnostic_checkpoint(), before_state);
        assert_eq!(session_bytes(&live), before);
    }
    let mut changed = raw;
    changed["project_revision"] = json!("b".repeat(64));
    let different = WorldRuntime::open(program(changed), None, TIMEOUT).unwrap();
    let other_before = session_bytes(&different);
    for prepare in [false, true] {
        let saved = if prepare { prepared_on_thread(corrupt.clone()).0 } else {
            UntrustedNativePhysicsCheckpoint::read(corrupt.as_slice()).unwrap()
        };
        assert_eq!(different.restore_physics_observed(saved, TIMEOUT, |_| {}).unwrap_err().code,
            "SDK_REVISION_CONFLICT", "source revision must precede deferred solver errors");
        assert_eq!(session_bytes(&different), other_before);
    }
    let (prepared, _) = prepared_on_thread(before.clone());
    let mut restored = live.restore_physics_observed(prepared, TIMEOUT, |_| {}).unwrap();
    assert_ne!(restored.id(), live.id());
    assert_eq!(session_bytes(&live), before);
    assert_eq!(restored.advance(&[]).unwrap(), live.advance(&[]).unwrap());
    assert_eq!(session_bytes(&restored), session_bytes(&live));
}
