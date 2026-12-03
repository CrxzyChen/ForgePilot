use super::*;
use serde_json::json;

#[test]
fn navigation_source_is_shared_while_world_and_pending_state_remain_independent(){
    let mut raw:Value=serde_json::from_str(include_str!("../../../../../fixtures/engine/runtime/physics-source.json")).unwrap();
    raw["modules"]=json!([]);raw["systems"]=json!([]);raw["objects"]=json!([]);raw["components"]=json!([]);
    raw["object_states"]=json!({});raw["engine_write_policy"]["components"]=json!([]);
    raw["spatial"]=json!("bounds3d-snapshot/1");
    raw["physics"]["world"]["dimension"]=json!("3d");raw["physics"]["world"]["gravity"]=json!([0,-9.81,0]);raw["physics"]["world"]["bodies"]=json!([]);
    raw["navigation"]=json!({"version":"native-navigation/1","id":"navigation:shared","geometry":{"vertices":[[-4,0,-4],[4,0,-4],[-4,0,4],[4,0,4]],"triangles":[[0,2,1],[1,2,3]]},"config":ai_game_navigation::Config::default(),"agents":[]});
    let program:crate::admission::NativeProgram=serde_json::from_value(raw).unwrap();
    let source=program.open(Duration::from_secs(1)).unwrap();
    let checkpoint=source.capture_physics_checkpoint().unwrap();let definition=Definition::capture(&source).unwrap();
    let restored=definition.restore_checked(&checkpoint,VmAssembly::Independent(Duration::from_secs(1)),&mut |_|{}).unwrap();
    let original=source.systems.navigation.as_ref().unwrap();let candidate=restored.systems.navigation.as_ref().unwrap();
    assert!(!Rc::ptr_eq(original,candidate));assert!(Rc::ptr_eq(&original.borrow().definition,&candidate.borrow().definition));
    assert!(Rc::ptr_eq(&candidate.borrow().definition,definition.navigation.as_ref().unwrap()));
    let weak=Rc::downgrade(definition.navigation.as_ref().unwrap());
    candidate.borrow_mut().pending.insert("agent:pending".into(),None);
    assert!(original.borrow().pending.is_empty());assert!(source.capture_physics_checkpoint().is_ok());
    assert_eq!(restored.capture_physics_checkpoint().unwrap_err().code,"SDK_NAVIGATION_SAVE_PENDING");
    assert!(definition.retained_work().unwrap().navigation_declaration_json_bytes>0);
    drop(source);drop(restored);assert!(weak.upgrade().is_some());drop(definition);assert!(weak.upgrade().is_none());
}
