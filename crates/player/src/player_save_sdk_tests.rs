use crate::persistence::testing::{Injection, Storage};
use serde_json::json;
use std::fs;

#[test]
fn sdk_fault_receipt_retry_and_failed_consumer_tick_are_atomic() {
    use crate::ExecutionOwner;
    for stages in [
        vec!["partial-write"],
        vec!["sync"],
        vec!["rename"],
        vec!["rename", "cleanup"],
    ] {
        let storage = Storage::new();
        assert_eq!(storage.save("original")["status"], "saved");
        let path = storage.0.join("main.json");
        let original = fs::read(&path).unwrap();
        let (mut program, scene) = crate::application_execution_tests::tests::fixture();
        program["program"]["persistence"] = json!("native-persistence-mailbox/1");
        program["program"]["modules"][0]["code"] = json!(
            r#"
exports.movement={onFixedUpdate(ctx){
 if(ctx.tick===0){ctx.setState({id:ctx.requestSave('main')});return;}
 const s=ctx.getState();
 if(ctx.tick===1){
   const r=ctx.takePersistenceResult(s.id);
   if(r?.outcome.status!=='failed'||r.outcome.code!=='SAVE_WRITE_FAILED')throw Error('wrong failure');
   if(ctx.takePersistenceResult(s.id)!==null)throw Error('failure consumed twice');
   if(ctx.readInput('input:move')===-1)throw Error('consumer aborted');
   ctx.setState({id:ctx.requestSave('main'),consumedFailure:s.id});
 }else if(ctx.tick===2){
   const r=ctx.takePersistenceResult(s.id);
   if(r?.outcome.status!=='saved')throw Error('new save did not recover');
   if(ctx.takePersistenceResult(s.id)!==null)throw Error('success consumed twice');
   ctx.setState({complete:true});
 }
}};
"#
        );
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        player.step(&[]).unwrap();
        let session = player.session_identity().to_owned();
        let requests = player.pending_persistence_requests();
        assert_eq!(requests.len(), 1);
        let id = &requests[0].id;
        let failed = {
            let _injection = Injection::start(&stages);
            player
                .dispatch_persistence(
                    Some(&storage.0),
                    "fixture:io",
                    &session,
                    id,
                    &program,
                    &scene,
                )
                .unwrap()
        };
        assert_eq!(failed["status"], "failed");
        assert_eq!(failed["code"], "SAVE_WRITE_FAILED");
        assert!(player.pending_persistence_requests().is_empty());
        // With all injected faults removed, dispatching again must not overwrite the old slot.
        assert_eq!(
            player
                .dispatch_persistence(
                    Some(&storage.0),
                    "fixture:io",
                    &session,
                    id,
                    &program,
                    &scene
                )
                .unwrap(),
            failed
        );
        assert_eq!(fs::read(&path).unwrap(), original);
        let before = player.visual.snapshot(player.source());
        assert!(
            player
                .step(&[json!({"action":"input:move","value":-1})])
                .unwrap_err()
                .contains("SDK_SYSTEM_FAILED")
        );
        assert_eq!(player.visual.snapshot(player.source()), before);
        assert_eq!(player.tick(), 1);
        assert_eq!(
            player
                .dispatch_persistence(
                    Some(&storage.0),
                    "fixture:io",
                    &session,
                    id,
                    &program,
                    &scene
                )
                .unwrap(),
            failed
        );
        assert_eq!(fs::read(&path).unwrap(), original);
        assert!(
            player
                .step(&[json!({"action":"input:move","value":0})])
                .unwrap_err()
                .contains("SDK_SESSION_FAILED")
        );
        // A failed guest VM cannot be reused. Rebuild explicitly from the rolled-back
        // checkpoint, including the host's completed but unconsumed failure outcome.
        assert_eq!(
            player
                .save_persistent(&storage.0, "fixture:io", "recovery", "host:checkpoint")
                .unwrap()["status"],
            "saved"
        );
        let mut recovered = ExecutionOwner::open(&program, &scene).unwrap();
        assert_eq!(
            recovered
                .load_persistent(
                    &storage.0,
                    "fixture:io",
                    "recovery",
                    "host:restore",
                    &program,
                    &scene
                )
                .unwrap()["status"],
            "loaded"
        );
        assert_eq!(recovered.visual.snapshot(recovered.source())["payload"], before["payload"]);
        assert_ne!(recovered.session_identity(), session);
        player = recovered;
        let session = player.session_identity().to_owned();
        player
            .step(&[json!({"action":"input:move","value":0})])
            .unwrap();
        // The failure is already present in the restored mailbox, not reinjected
        // as a new external completion. Guest assertions above prove consumption.
        assert!(player.take_persistence_trace().is_empty());
        let retry = player.pending_persistence_requests();
        assert_eq!(retry.len(), 1);
        assert_ne!(retry[0].id, *id);
        let saved = player
            .dispatch_persistence(
                Some(&storage.0),
                "fixture:io",
                &session,
                &retry[0].id,
                &program,
                &scene,
            )
            .unwrap();
        assert_eq!(saved["status"], "saved");
        let replacement = fs::read(&path).unwrap();
        assert_ne!(replacement, original);
        {
            let _injection = Injection::start(&["partial-write"]);
            assert_eq!(
                player
                    .dispatch_persistence(
                        Some(&storage.0),
                        "fixture:io",
                        &session,
                        &retry[0].id,
                        &program,
                        &scene
                    )
                    .unwrap(),
                saved
            );
        }
        assert_eq!(fs::read(&path).unwrap(), replacement);
        player.step(&[]).unwrap();
        assert_eq!(player.take_persistence_trace().len(), 1);
        player.step(&[]).unwrap();
        assert!(player.take_persistence_trace().is_empty());
        assert!(player.pending_persistence_requests().is_empty());
        println!(
            "{}",
            json!({"sdkFaultStages":stages,"failedReceipt":failed,"savedReceipt":saved,
            "failedTickRolledBack":true,"consumedOnce":true,"retryWithoutWrite":true})
        );
    }
}
