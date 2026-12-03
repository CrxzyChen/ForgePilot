use super::*;
fn package()->Value{serde_json::from_str(include_str!("../../../fixtures/engine/web/browser-program.json")).unwrap()}
fn session()->Session{Session::open(package()).unwrap()}
#[test]
fn browser_game_pause_contract_is_rejected_before_vm(){
    let mut p=package();
    p["program"]["game_pause"]=json!({"version":"native-game-pause/1","owner":"game:menu","systems":{"game:menu":"control","game:play":"gameplay"},"actions":{},"events":{}});
    assert_eq!(Session::open(p).err().unwrap(),"WEB_CAPABILITY_UNSUPPORTED");
}
#[test]
fn browser_rejects_capabilities_before_vm_and_preserves_original_shape_schema(){
    let mut p=package();p["program"]["spatial"]=json!("bounds3d-snapshot/1");assert!(Session::open(p).err().unwrap().contains("WEB_CAPABILITY_UNSUPPORTED"));
    let mut p=package();let shape=p["program"]["registry"]["components"].as_array_mut().unwrap().iter_mut().find(|v|v["type"]=="render:shape2d").unwrap();shape["fields"][0]["constraints"]=Value::Null;
    assert!(Session::open(p).err().unwrap().contains("NATIVE_RENDER_REGISTRY_INVALID"));
    let mut p=package();p["inputBindings"]["KeyX"]=json!("undeclared:action");assert_eq!(Session::open(p).err().unwrap(),"WEB_INPUT_BINDING_INVALID");
}
#[test]
fn browser_camera_projects_original_world_and_closes_all_cpu_owners(){
    let mut s=session();let frame=s.frame();assert_eq!(frame.len(),16);assert_eq!(frame[8],160.);assert_eq!(frame[9],120.);assert_eq!(frame[4],1.);assert_eq!(frame[7],-1.);
    s.close();assert!(s.frame().is_empty());assert!(s.runtime.is_none());assert!(s.package.program.is_null());assert!(s.command(json!({"op":"resume"})).is_err());s.close();
}
#[test]
fn browser_commit_requires_matching_generation_and_real_transaction_ack(){
    let mut s=session();s.command(json!({"op":"save","slot":"test"})).unwrap();let p=s.pending.as_ref().unwrap();let (token,generation)=(p.token,p.generation);
    assert!(s.command(json!({"op":"storage-complete","token":token,"generation":generation+1,"committed":true})).unwrap_err().contains("STALE"));assert!(s.pending.is_some());
    let receipt=s.command(json!({"op":"storage-complete","token":token,"generation":generation,"committed":false})).unwrap();assert_eq!(receipt["outcome"]["code"],"WEB_STORAGE_NOT_COMMITTED");assert!(!s.lifecycle.blocked());
    assert!(s.command(json!({"op":"storage-complete","token":token,"generation":generation,"committed":true})).is_err());
}
#[test]
fn browser_failed_load_preserves_world_and_manual_pause_across_async_io(){
    let mut s=session();s.command(json!({"op":"pause"})).unwrap();let id=s.runtime.as_ref().unwrap().id().to_owned();let frame=s.frame().to_vec();
    s.command(json!({"op":"load","slot":"test"})).unwrap();let p=s.pending.as_ref().unwrap();let (token,generation)=(p.token,p.generation);
    let receipt=s.command(json!({"op":"storage-complete","token":token,"generation":generation,"bytes":[123]})).unwrap();assert_eq!(receipt["outcome"]["status"],"failed");assert_eq!(s.runtime.as_ref().unwrap().id(),id);assert_eq!(s.frame(),frame);assert!(s.schedule.paused());assert!(!s.lifecycle.blocked());
}
#[test]
fn browser_queue_and_storage_bounds_reject_before_mutation(){
    let mut s=session();assert!(s.command(json!({"op":"input","actions":vec![json!({"action":"move:right","value":true});257]})).is_err());assert!(s.inputs.is_empty());
    assert!(s.command(json!({"op":"save","slot":"../escape"})).is_err());assert!(s.pending.is_none());
    s.command(json!({"op":"save","slot":"valid"})).unwrap();let token=s.pending.as_ref().unwrap().token;assert!(s.command(json!({"op":"save","slot":"second"})).is_err());assert_eq!(s.pending.as_ref().unwrap().token,token);
}
