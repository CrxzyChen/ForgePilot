use super::*;
use crate::native_execution::{
    PersistenceInput, PersistenceOutcome, UntrustedNativePhysicsCheckpoint,
};
fn mailbox_source(three: bool, version: u8) -> Value {
    let mut value = source(three);
    value["persistence"] = json!(format!("native-persistence-mailbox/{version}"));
    value["modules"][0]["code"] = json!(
        r#"
exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0){ctx.requestSave('campaign');ctx.requestLoad('other');ctx.setState({count:0});}
 else if(ctx.tick===1){
  const a=ctx.takePersistenceResult('save:0'),b=ctx.takePersistenceResult('save:1');
  if(a?.outcome.status!=='saved'||b?.outcome.code!=='NATIVE_SAVE_RESTORE_CANCELLED')throw Error('wrong completion');
  if(ctx.takePersistenceResult('save:0')!==null||ctx.takePersistenceResult('save:1')!==null)throw Error('duplicate');
  const next=ctx.requestSave('next');if(next!=='save:2')throw Error('sequence reused');
  ctx.setState({count:1,next});
 }else{if(ctx.takePersistenceResult('save:0')!==null)throw Error('replayed completion');}
}};
"#
    );
    value
}
fn completed() -> PersistenceInput {
    PersistenceInput {
        id: "save:0".into(),
        outcome: PersistenceOutcome::Saved { tick: 1 },
    }
}
#[test]
fn physics_mailbox_external_restore_projects_and_cancels_once() {
    for three in [false, true] {
        for version in [1, 2] {
            let value = mailbox_source(three, version);
            let mut live = open(value.clone()).unwrap();
            live.step(0).unwrap();
            let before = live.checkpoint();
            let exact = live
                .capture_physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap();
            let mut exact_restored = program(value.clone())
                .restore_untrusted_physics(
                    UntrustedNativePhysicsCheckpoint::read(exact.as_slice()).unwrap(),
                    Duration::from_secs(2),
                )
                .unwrap();
            assert_eq!(exact_restored.checkpoint(), before);
            let mut snapshot = live.capture_physics_checkpoint().unwrap();
            snapshot
                .project_persistence_outcomes(vec![completed()])
                .unwrap();
            let bytes = snapshot.encode_untrusted().unwrap();
            assert_eq!(live.checkpoint(), before);
            let saved = UntrustedNativePhysicsCheckpoint::read(bytes.as_slice())
                .unwrap()
                .cancel_pending_persistence_on_restore();
            let mut loaded = program(value.clone())
                .restore_untrusted_physics(saved, Duration::from_secs(2))
                .unwrap();
            let state = loaded.checkpoint().state.persistence.unwrap();
            assert_eq!(state.next_sequence, 2);
            assert_eq!(state.requests[0].outcome, Some(completed().outcome));
            assert_eq!(
                state.requests[1].outcome,
                Some(PersistenceOutcome::Failed {
                    code: "NATIVE_SAVE_RESTORE_CANCELLED".into()
                })
            );
            assert!(loaded.persistence_requests().is_empty());
            let inputs = vec![
                completed(),
                PersistenceInput {
                    id: "save:1".into(),
                    outcome: PersistenceOutcome::Failed {
                        code: "NATIVE_SAVE_RESTORE_CANCELLED".into(),
                    },
                },
            ];
            exact_restored
                .step_with_persistence_input(1, vec![], inputs)
                .unwrap();
            loaded.step(1).unwrap();
            assert_eq!(exact_restored.checkpoint(), loaded.checkpoint());
            for tick in 2..34 {
                assert_eq!(
                    exact_restored.step(tick).unwrap(),
                    loaded.step(tick).unwrap()
                );
            }
            assert_eq!(
                exact_restored
                    .capture_physics_checkpoint()
                    .unwrap()
                    .encode_untrusted()
                    .unwrap(),
                loaded
                    .capture_physics_checkpoint()
                    .unwrap()
                    .encode_untrusted()
                    .unwrap()
            );
            let mut changed = value.clone();
            changed.as_object_mut().unwrap().remove("persistence");
            assert!(
                program(changed)
                    .restore_untrusted_physics(
                        UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
                        Duration::from_secs(2)
                    )
                    .is_err()
            );
            let mut changed = value;
            changed["persistence"] = json!(format!("native-persistence-mailbox/{}", 3 - version));
            assert!(
                program(changed)
                    .restore_untrusted_physics(
                        UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
                        Duration::from_secs(2)
                    )
                    .is_err()
            );
        }
    }
}
#[test]
fn physics_mailbox_projection_rejects_invalid_batches_without_mutation() {
    let mut live = open(mailbox_source(false, 2)).unwrap();
    live.step(0).unwrap();
    for inputs in [
        vec![completed(), completed()],
        vec![
            completed(),
            PersistenceInput {
                id: "save:99".into(),
                outcome: PersistenceOutcome::Missing,
            },
        ],
        vec![PersistenceInput {
            id: "save:0".into(),
            outcome: PersistenceOutcome::Loaded { tick: 1 },
        }],
    ] {
        let mut snapshot = live.capture_physics_checkpoint().unwrap();
        let before = snapshot.encode_untrusted().unwrap();
        assert!(snapshot.project_persistence_outcomes(inputs).is_err());
        assert_eq!(snapshot.encode_untrusted().unwrap(), before);
    }
    let mut snapshot = live.capture_physics_checkpoint().unwrap();
    snapshot
        .project_persistence_outcomes(vec![completed()])
        .unwrap();
    let before = snapshot.encode_untrusted().unwrap();
    assert!(
        snapshot
            .project_persistence_outcomes(vec![completed()])
            .is_err()
    );
    assert_eq!(snapshot.encode_untrusted().unwrap(), before);
    assert!(
        live.checkpoint()
            .state
            .persistence
            .unwrap()
            .requests
            .iter()
            .all(|r| r.outcome.is_none())
    );
}
