use super::*;
fn selected() -> Value {
    let mut v=physics_sdk_character::character_source("exports.run={onFixedUpdate(ctx){ctx.moveCharacter({body,translation:[0.05,0,0]});}};");
    v["persistence"]=json!("native-persistence-mailbox/2");
    v["persistence_regions"]=json!({"version":"native-persistence-regions/1","regions":[
        {"id":"region:floor","roots":[v["objects"][1].clone()],"requires":[]}]});v
}
#[test]
fn partitioned_transfer_restores_complete_solver_and_rejects_source_conflicts() {
    let v=selected();let mut a=open(v.clone()).unwrap();for t in 0..4{a.step(t).unwrap();}
    let saved=a.capture_physics_checkpoint().unwrap();let transfer=saved.to_transfer().unwrap();assert!(transfer.is_partitioned());
    let wire=serde_json::to_value(transfer).unwrap();assert_eq!(wire["version"],"native-physics-transfer/2");assert_eq!(wire["regions"].as_array().unwrap().len(),1);
    let decode=||serde_json::from_value::<crate::native_execution::NativePhysicsTransfer>(wire.clone()).unwrap().read().unwrap();
    let mut b=program(v.clone()).restore_untrusted_physics(decode(),Duration::from_secs(2)).unwrap();
    assert_eq!(a.checkpoint(),b.checkpoint());for t in 4..30{assert_eq!(a.step(t).unwrap(),b.step(t).unwrap());}
    for changed in ["layout","unselected"] {let mut other=v.clone();if changed=="layout"{other["persistence_regions"]["regions"][0]["id"]=json!("region:other");}else{other.as_object_mut().unwrap().remove("persistence_regions");}
        assert_eq!(program(other).restore_untrusted_physics(decode(),Duration::from_secs(2)).unwrap_err().code,"SDK_REVISION_CONFLICT");}
    let mut corrupt=wire.clone();corrupt["regions"][0]["base64"]=json!("e30=");
    assert!(serde_json::from_value::<crate::native_execution::NativePhysicsTransfer>(corrupt).unwrap().read().is_err());
    let mut missing=wire;missing.as_object_mut().unwrap().remove("regions");
    assert!(serde_json::from_value::<crate::native_execution::NativePhysicsTransfer>(missing).unwrap().read().is_err());
    // Complete binary diagnostics retain the same explicit source validation.
    let encoded=saved.encode_untrusted().unwrap();
    program(v).restore_untrusted_physics(crate::native_execution::UntrustedNativePhysicsCheckpoint::read(encoded.as_slice()).unwrap(),Duration::from_secs(2)).unwrap();
}
#[test]
fn partition_source_cannot_bypass_complete_physics_persistence_or_root_validation() {
    for field in ["physics","persistence"] {let mut v=selected();v.as_object_mut().unwrap().remove(field);assert_eq!(open(v).unwrap_err().code,"SDK_PERSISTENCE_REGIONS_INVALID");}
    let mut v=selected();v["persistence_regions"]["regions"][0]["roots"]=json!(["absent:root"]);assert_eq!(open(v).unwrap_err().code,"SDK_PERSISTENCE_REGIONS_INVALID");
}
