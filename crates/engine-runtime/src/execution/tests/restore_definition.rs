use super::*;
use std::rc::Rc;
mod assembly;
mod capture_origin;
fn physical()->NativeProgram{
    serde_json::from_str(include_str!("../../../../../fixtures/engine/runtime/physics-source.json")).unwrap()
}
fn saved(session:&WorldRuntime)->crate::native_execution::UntrustedNativePhysicsCheckpoint{
    let bytes=session.execution.capture_physics_checkpoint().unwrap().encode_untrusted().unwrap();
    crate::native_execution::UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap()
}
#[test]
fn retained_definition_restores_only_saved_instances_and_releases_last_owner(){
    let mut original=WorldRuntime::open(physical(),None,Duration::from_secs(1)).unwrap();
    original.advance(&[]).unwrap();
    let weak=Rc::downgrade(original.restore_source.as_ref().unwrap());
    let mut stages=vec![];
    let mut restored=original.restore_physics_observed(saved(&original),Duration::from_secs(1),|s|stages.push(s)).unwrap();
    assert!(Rc::ptr_eq(original.restore_source.as_ref().unwrap(),restored.restore_source.as_ref().unwrap()));
    assert!(stages.contains(&"restore-independent-vm"));
    assert!(!stages.iter().any(|s|s.starts_with("runtime-source-")||s.starts_with("source-residency-")||s.starts_with("source-physics-")));
    {
    // Preserve the old zero-origin assertion only after checking the exact C04-A2
    // canonical preparation cost. Production BackendWork still reports the real 1.
    let restored=capture_origin::PriorCaptureOrigin::verified(&restored,&stages);
    assert_eq!(restored.backend_work().physics.unwrap().cold_checkpoint_captures,0);
    }
    assert_eq!(restored.work().module_compilations,original.work().module_compilations);
    assert_ne!(restored.id(),original.id());
    for _ in 0..4{assert_eq!(restored.advance(&[]).unwrap(),original.advance(&[]).unwrap());}
    let next=restored.restore_physics_observed(saved(&restored),Duration::from_secs(1),|_|{}).unwrap();
    assert!(Rc::ptr_eq(restored.restore_source.as_ref().unwrap(),next.restore_source.as_ref().unwrap()));
    original.cancellation_handle().cancel();assert!(!restored.cancellation_handle().is_cancelled());
    drop(original);drop(restored);assert!(weak.upgrade().is_some());drop(next);assert!(weak.upgrade().is_none());
}
#[test]
fn retained_definition_rejects_changed_source_and_failed_candidate_preserves_live_session(){
    let mut live=WorldRuntime::open(physical(),None,Duration::from_secs(1)).unwrap();
    live.advance(&[]).unwrap();let before=live.diagnostic_checkpoint();let id=live.id().to_owned();
    let mut different=physical();different.project_revision="b".repeat(64);
    let other=WorldRuntime::open(different,None,Duration::from_secs(1)).unwrap();
    assert_eq!(live.restore_physics_observed(saved(&other),Duration::from_secs(1),|_|{}).unwrap_err().code,"SDK_REVISION_CONFLICT");
    assert_eq!(live.restore_physics_observed(saved(&live),Duration::ZERO,|_|{}).unwrap_err().code,"SDK_EXECUTION_LIMIT");
    assert_eq!(live.id(),id);assert_eq!(live.diagnostic_checkpoint(),before);
    live.advance(&[]).unwrap();
}

#[test]
fn detached_solver_canonical_capture_preserves_independent_sessions_and_last_owner_release() {
    let mut original = WorldRuntime::open(physical(), None, Duration::from_secs(1)).unwrap();
    original.advance(&[]).unwrap();
    let weak = Rc::downgrade(original.restore_source.as_ref().unwrap());
    let mut preparation = vec![];
    let prepared = saved(&original).prepare_solver_observed(|stage| preparation.push(stage));
    assert_eq!(preparation.iter().filter(|stage| **stage == "restore-solver-untrusted-decode").count(), 1);
    let mut owner = vec![];
    let mut restored = original.restore_physics_observed(prepared, Duration::from_secs(1), |stage| owner.push(stage)).unwrap();
    // The external canonical roundtrip is real work, retained with the moved solver.
    // The preceding historical zero-origin assertion now has a checked local projection.
    assert_eq!(restored.backend_work().physics.unwrap().cold_checkpoint_captures, 1);
    assert!(owner.contains(&"restore-solver-prepared-transfer"));
    assert!(!owner.iter().any(|stage| matches!(*stage, "restore-solver-untrusted-decode" | "restore-solver-intermediate-encode" | "restore-solver-internal-decode")));
    assert!(Rc::ptr_eq(original.restore_source.as_ref().unwrap(), restored.restore_source.as_ref().unwrap()));
    assert!(owner.contains(&"restore-independent-vm"));
    assert!(!owner.iter().any(|stage| stage.starts_with("runtime-source-") || stage.starts_with("source-residency-") || stage.starts_with("source-physics-")));
    assert_eq!(restored.work().module_compilations, original.work().module_compilations);
    assert_ne!(restored.id(), original.id());
    for _ in 0..4 {
        let unchanged = original.diagnostic_checkpoint();
        let result = restored.advance(&[]).unwrap();
        assert_eq!(original.diagnostic_checkpoint(), unchanged);
        assert_eq!(result, original.advance(&[]).unwrap());
    }
    let prepared = saved(&restored).prepare_solver_observed(|_| {});
    let next = restored.restore_physics_observed(prepared, Duration::from_secs(1), |_| {}).unwrap();
    assert_eq!(next.backend_work().physics.unwrap().cold_checkpoint_captures, 1);
    assert!(Rc::ptr_eq(restored.restore_source.as_ref().unwrap(), next.restore_source.as_ref().unwrap()));
    original.cancellation_handle().cancel();
    assert!(!restored.cancellation_handle().is_cancelled());
    assert!(!next.cancellation_handle().is_cancelled());
    drop(original);
    drop(restored);
    assert!(weak.upgrade().is_some());
    drop(next);
    assert!(weak.upgrade().is_none());
}
