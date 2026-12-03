use super::*;
use crate::native_execution::PersistenceOutcome;

const CODE: &str = r#"exports.update={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({a:ctx.requestSave('a'),b:ctx.requestSave('b')});
 else {
 const state=ctx.getState();
 if(ctx.tick===1){
  if(ctx.takePersistenceResult(state.a)?.outcome.status!=='saved')throw Error('missing a');
  if(ctx.takePersistenceResult(state.b)?.outcome.status!=='saved')throw Error('missing b');
 }
 ctx.writeField('fixture:object','instance:counter','/n',ctx.readInput('input:move')??0);
 }
}};"#;

fn next(s: &NativeSession<ComponentSchemas>, sequence: u64, ticks: u8) -> AdvanceRequest {
    let mut r = request(s, sequence, ticks);
    r.persistence_boundary = Some("yield/1".into());
    r
}
fn saved(id: &str) -> PersistenceInput {
    PersistenceInput {
        id: id.into(),
        outcome: PersistenceOutcome::Saved { tick: 1 },
    }
}

#[test]
fn persistence_boundary_yields_and_resumes_without_consuming_remaining_frames() {
    let mut s = session_code(false, Some(CODE)).with_timing(true);
    let initial = next(&s, 0, 3);
    let receipt = s.advance(initial.clone()).unwrap();
    assert_eq!(receipt.next_tick, 1);
    assert_eq!(receipt.ticks.len(), 1);
    assert!(receipt.failure.is_none());
    let yielded = receipt.persistence_yield.as_ref().unwrap();
    assert_eq!(yielded.remaining_frames, 2);
    assert_eq!(yielded.pending.len(), 2);
    assert_eq!(receipt.timing.as_ref().unwrap().records.len(), 1);
    assert!(Rc::ptr_eq(&receipt, &s.advance(initial.clone()).unwrap()));
    let stable = s.checkpoint().unwrap();
    let mut changed = initial;
    changed.persistence_boundary = None;
    assert_eq!(s.advance(changed).unwrap_err().code, "SDK_REQUEST_CONFLICT");
    let mut partial = next(&s, 1, 2);
    partial.persistence_inputs = vec![saved("save:0")];
    let blocked = s.advance(partial).unwrap();
    assert!(blocked.ticks.is_empty());
    assert_eq!(
        blocked.persistence_yield.as_ref().unwrap().remaining_frames,
        2
    );
    assert!(blocked.timing.as_ref().unwrap().records.is_empty());
    assert_eq!(s.checkpoint().unwrap(), stable);
    let mut resume = next(&s, 2, 2);
    resume.persistence_inputs = vec![saved("save:0"), saved("save:1")];
    resume.inputs=serde_json::from_value(json!([[{"action":"input:move","phase":"value","value":7}],[{"action":"input:move","phase":"value","value":9}]])).unwrap();
    let complete = s.advance(resume).unwrap();
    assert_eq!(complete.next_tick, 3);
    assert!(complete.failure.is_none());
    assert!(complete.persistence_yield.is_none());
    assert_eq!(complete.ticks[0].state.persistence_inputs.len(), 2);
    assert!(complete.ticks[1].state.persistence_inputs.is_empty());
    assert_eq!(s.checkpoint().unwrap().components[0].1.value["n"], 9);
}

#[test]
fn persistence_boundary_last_tick_failure_and_default_contract() {
    let mut s = session_code(false, Some(CODE));
    let one = next(&s, 0, 1);
    let result = s.advance(one).unwrap();
    assert_eq!(
        result.persistence_yield.as_ref().unwrap().remaining_frames,
        0
    );
    let mut plain = session(false);
    let r = request(&plain, 0, 2);
    let result = plain.advance(r).unwrap();
    assert!(
        serde_json::to_value(result.as_ref())
            .unwrap()
            .get("persistence_yield")
            .is_none()
    );
    let bad = next(&plain, 1, 1);
    assert_eq!(
        plain.advance(bad).unwrap_err().code,
        "SDK_PERSISTENCE_UNAVAILABLE"
    );
    let mut unknown = next(&s, 1, 1);
    unknown.persistence_boundary = Some("yield/999".into());
    assert_eq!(
        s.advance(unknown).unwrap_err().code,
        "SDK_PERSISTENCE_BOUNDARY_UNSUPPORTED"
    );
    let mut failed = session_code(
        false,
        Some("exports.update={onFixedUpdate(ctx){ctx.requestSave('a');throw Error('rollback')}}"),
    );
    let r = next(&failed, 0, 4);
    let result = failed.advance(r).unwrap();
    assert!(result.failure.is_some());
    assert!(result.ticks.is_empty());
    assert!(result.persistence_yield.is_none());
    assert!(
        failed
            .checkpoint()
            .unwrap()
            .state
            .persistence
            .unwrap()
            .requests
            .is_empty()
    );
}
