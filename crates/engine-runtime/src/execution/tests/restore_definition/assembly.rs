use super::*;
use crate::native_execution::restore_source::{Definition,VmAssembly};

#[test]
fn cold_restore_compiles_once_and_keeps_an_independent_candidate(){
    let mut active=WorldRuntime::open(physical(),None,Duration::from_secs(1)).unwrap();
    for _ in 0..4{active.advance(&[]).unwrap();}
    let mut phases=vec![];
    let mut candidate=WorldRuntime::open_observed(physical(),Some(RestorePoint::Physics(saved(&active))),Duration::from_secs(1),|p|phases.push(p)).unwrap();
    assert_eq!(phases.iter().filter(|p|**p=="runtime-vm-and-modules").count(),1);
    assert_eq!(phases.iter().filter(|p|**p=="restore-admitted-cold-vm").count(),1);
    assert!(!phases.contains(&"restore-independent-vm"));
    assert!(!Rc::ptr_eq(active.restore_source.as_ref().unwrap(),candidate.restore_source.as_ref().unwrap()));
    assert_eq!(candidate.diagnostic_checkpoint(),active.diagnostic_checkpoint());
    assert_eq!(candidate.work().module_compilations,active.work().module_compilations);
    for _ in 0..4{assert_eq!(candidate.advance(&[]).unwrap(),active.advance(&[]).unwrap());}
    active.cancellation_handle().cancel();assert!(!candidate.cancellation_handle().is_cancelled());candidate.advance(&[]).unwrap();
}
#[test]
fn cold_rules_require_the_exact_source_owner_and_cancelled_handoff_fails(){
    let active=WorldRuntime::open(physical(),None,Duration::from_secs(1)).unwrap();
    let (definition,a)=Definition::take_cold(physical().open(Duration::from_secs(1)).unwrap()).unwrap();
    let (_,b)=Definition::take_cold(physical().open(Duration::from_secs(1)).unwrap()).unwrap();
    assert_eq!(definition.restore_untrusted(saved(&active),b,&mut |_|{}).unwrap_err().code,"SDK_REVISION_CONFLICT");
    definition.restore_untrusted(saved(&active),a,&mut |_|{}).unwrap();
    let cold=physical().open(Duration::from_secs(1)).unwrap();let cancellation=cold.cancellation_handle();
    let (definition,rules)=Definition::take_cold(cold).unwrap();cancellation.cancel();
    assert_eq!(definition.restore_untrusted(saved(&active),rules,&mut |_|{}).unwrap_err().code,"SDK_EXECUTION_CANCELLED");
    let mut ran=physical().open(Duration::from_secs(1)).unwrap();ran.step(0).unwrap();
    assert!(matches!(Definition::take_cold(ran),Err(e) if e.code=="SDK_PHYSICS_LIFECYCLE_INVALID"));
    // Rejected ownership/cancellation never consumes or changes the immutable definition.
    definition.restore_untrusted(saved(&active),VmAssembly::Independent(Duration::from_secs(1)),&mut |_|{}).unwrap();
    assert_eq!(active.tick(),0);
}
#[test]
fn retained_payload_charges_are_exact_for_named_domains_and_stable_across_ticks(){
    let program=physical();let bytes:usize=program.modules.iter().map(|m|m.code.len()).sum();
    let mut active=WorldRuntime::open(program,None,Duration::from_secs(1)).unwrap();
    let before=active.diagnostic_checkpoint();let work=active.restore_source_work().unwrap().unwrap();
    assert_eq!(work.module_code_utf8_bytes,bytes);assert_eq!(work.physical_component_records,2);
    assert_eq!(work.physical_component_value_charge_bytes,2*crate::native_components::value_charge(&json!({"scale":{"x":1,"y":1}})).unwrap());
    assert_eq!(work.physical_bindings,2);assert_eq!(work.physical_identity_bytes,128);
    assert_eq!(work.qualification,"EXACT_NAMED_PAYLOADS_NOT_TOTAL_HEAP");assert!(!work.exclusions.is_empty());
    assert_eq!(active.diagnostic_checkpoint(),before);
    active.advance(&[]).unwrap();
    let restored=active.restore_physics_observed(saved(&active),Duration::from_secs(1),|_|{}).unwrap();
    assert_eq!(serde_json::to_value(work).unwrap(),serde_json::to_value(restored.restore_source_work().unwrap().unwrap()).unwrap());
}
