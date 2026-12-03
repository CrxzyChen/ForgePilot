use super::*;
use crate::admission::{PersistenceMode, validate_persistence_model};
use crate::native_session::{AdvanceRequest, NativeSession, PROTOCOL};

fn open_scene(code: &str) -> NativeExecution<Schema> {
    let mut execution = open(code, false);
    execution.enable_persistence_mailbox_with_scenes().unwrap();
    execution
}

const SCENE: &str = r#"
exports.owner={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({id:ctx.requestScene('fixture:second')});
 else {const id=ctx.getState().id;ctx.setState(ctx.takePersistenceResult(id));}
}};
exports.other={onFixedUpdate(ctx){if(ctx.takePersistenceResult('save:0')!==null)throw Error('foreign receipt');}};
"#;

fn failed() -> PersistenceInput {
    PersistenceInput {
        id: "save:0".into(),
        outcome: PersistenceOutcome::Failed {
            code: "NATIVE_SCENE_UNKNOWN".into(),
        },
    }
}

#[test]
fn scene_mailbox_is_versioned_and_replays_scoped_failure() {
    let mut execution = open_scene(SCENE);
    let v1 = open(SCENE, true);
    assert_ne!(execution.revision(), v1.revision());
    execution.step(0).unwrap();
    let pending = execution.persistence_requests();
    assert_eq!(
        serde_json::to_value(&pending).unwrap(),
        json!([{
            "id":"save:0", "system":"fixture:owner", "scene":"fixture:second", "operation":"scene", "outcome":null
        }])
    );
    let checkpoint = execution.checkpoint();
    validate_persistence_model(Some(PersistenceMode::MailboxV2), &checkpoint).unwrap();
    assert_eq!(
        validate_persistence_model(Some(PersistenceMode::MailboxV1), &checkpoint)
            .unwrap_err()
            .code,
        "SDK_PERSISTENCE_MODEL_CONFLICT"
    );
    let mut restored = restore(SCENE, checkpoint);
    let a = execution
        .step_with_persistence_input(1, vec![], vec![failed()])
        .unwrap();
    let b = restored
        .step_with_persistence_input(1, vec![], vec![failed()])
        .unwrap();
    assert_eq!(
        serde_json::to_value(a).unwrap(),
        serde_json::to_value(b).unwrap()
    );
    assert_eq!(execution.checkpoint(), restored.checkpoint());
    assert_eq!(
        execution.state_snapshot().systems["fixture:owner"]["outcome"]["code"],
        "NATIVE_SCENE_UNKNOWN"
    );
    assert!(
        execution
            .state_snapshot()
            .persistence
            .unwrap()
            .requests
            .is_empty()
    );
    for enabled in [false, true] {
        let mut plain = open(
            "exports.owner={onFixedUpdate(ctx){if(typeof ctx.requestScene!=='undefined')throw Error('unselected');}};exports.other={};",
            enabled,
        );
        plain.step(0).unwrap();
    }
    let base = open(SCENE, false);
    assert_eq!(
        v1.revision(),
        format!(
            "{:x}",
            Sha256::digest(format!("native-persistence-mailbox/1:{}", base.revision()))
        )
    );
}

#[test]
fn scene_request_and_consumption_roll_back_with_the_tick() {
    let mut create = open_scene(
        "exports.owner={onFixedUpdate(ctx){ctx.requestScene('fixture:second');ctx.setState(9);throw Error('abort');}};exports.other={};",
    );
    let before = create.checkpoint();
    assert!(create.step(0).is_err());
    assert_eq!(create.checkpoint(), before);
    assert!(create.persistence_requests().is_empty());
    let code = "exports.owner={onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestScene('fixture:second');else {ctx.takePersistenceResult('save:0');throw Error('abort');}}};exports.other={};";
    let mut consume = open_scene(code);
    consume.step(0).unwrap();
    let before = consume.checkpoint();
    assert!(
        consume
            .step_with_persistence_input(1, vec![], vec![failed()])
            .is_err()
    );
    assert_eq!(consume.checkpoint(), before);
}

#[test]
fn scene_mailbox_bounds_scope_and_rejects_wrong_outcomes() {
    let code = r#"let leaked;
exports.owner={onFixedUpdate(ctx){
 for(const id of ['../escape','bad','A:scene','a:Bad','a:b:c','a:'+'x'.repeat(256)]){
  let denied=false;try{ctx.requestScene(id);}catch(e){denied=e.message.includes('SDK_SCENE_ID_INVALID');}if(!denied)throw Error('id');
 }
 for(let i=0;i<16;i++)ctx.requestScene('fixture:second');
 let denied=false;try{ctx.requestSave('slot');}catch(e){denied=e.message.includes('SDK_PERSISTENCE_LIMIT');}if(!denied)throw Error('limit');
 leaked=ctx.requestScene;
}};
exports.other={onFixedUpdate(ctx){let denied=false;try{leaked('fixture:second');}catch(e){denied=true;}if(!denied)throw Error('scope');}};"#;
    let mut execution = open_scene(code);
    execution.step(0).unwrap();
    assert_eq!(execution.persistence_requests().len(), 16);
    for outcome in [
        PersistenceOutcome::Saved { tick: 1 },
        PersistenceOutcome::Loaded { tick: 1 },
        PersistenceOutcome::Missing,
    ] {
        assert_eq!(
            execution
                .validate_persistence_inputs(&[PersistenceInput {
                    id: "save:0".into(),
                    outcome
                }])
                .unwrap_err()
                .code,
            "SDK_PERSISTENCE_RECEIPT_INVALID"
        );
    }
    let mut mixed = execution.checkpoint();
    mixed.state.persistence.as_mut().unwrap().requests[0].slot = "slot".into();
    let (modules, systems) = program(code);
    assert_eq!(
        NativeExecution::open_checkpoint(mixed, Schema, modules, systems, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_PERSISTENCE_STATE_INVALID"
    );
}

#[test]
fn scene_mailbox_session_yields_only_committed_requests() {
    let execution = open_scene(SCENE);
    let mut session = NativeSession::new("session:scene".into(), execution).unwrap();
    let request = |s: &NativeSession<Schema>, sequence| AdvanceRequest {
        protocol: PROTOCOL.into(),
        session: "session:scene".into(),
        revision: s.checkpoint().unwrap().execution_revision,
        sequence,
        expected_tick: s.checkpoint().unwrap().tick,
        ticks: 3,
        inputs: vec![vec![]; 3],
        persistence_inputs: vec![],
        persistence_boundary: Some("yield/1".into()),
    };
    let first = request(&session, 0);
    let receipt = session.advance(first.clone()).unwrap();
    assert_eq!(receipt.next_tick, 1);
    assert_eq!(receipt.ticks.len(), 1);
    let yielded = receipt.persistence_yield.as_ref().unwrap();
    assert_eq!(yielded.version, "native-persistence-yield/2");
    assert_eq!(yielded.remaining_frames, 2);
    assert_eq!(yielded.pending[0].scene.as_deref(), Some("fixture:second"));
    assert!(Rc::ptr_eq(&receipt, &session.advance(first).unwrap()));
    let blocked = session.advance(request(&session, 1)).unwrap();
    assert!(blocked.ticks.is_empty());
    assert_eq!(
        blocked.persistence_yield.as_ref().unwrap().remaining_frames,
        3
    );
    let mut resume = request(&session, 2);
    resume.ticks = 1;
    resume.inputs.truncate(1);
    resume.persistence_inputs = vec![failed()];
    let completed = session.advance(resume).unwrap();
    assert!(completed.failure.is_none());
    assert!(completed.persistence_yield.is_none());
    assert_eq!(completed.next_tick, 2);
}
