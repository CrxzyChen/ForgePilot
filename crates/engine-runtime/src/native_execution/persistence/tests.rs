use super::*;
#[path = "scene_tests.rs"]
mod scene_tests;
use crate::{
    native_components::{ComponentKey, ResidentComponents},
    native_execution::{InputAction, InputPhase, NativeModule, NativeSystem},
};
use serde_json::{Value, json};
use std::time::Duration;

#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "persistence-mailbox-fixture/1"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
}
fn program(code: &str) -> (Vec<NativeModule>, Vec<NativeSystem>) {
    (
        vec![NativeModule {
            id: "fixture:module".into(),
            source: "scripts/mailbox.ts".into(),
            code: code.into(),
        }],
        ["owner", "other"]
            .into_iter()
            .map(|name| NativeSystem {
                id: format!("fixture:{name}"),
                module: "fixture:module".into(),
                export: name.into(),
                writable: Rc::new(BTreeSet::new()),
                object_namespace: None,
            })
            .collect(),
    )
}
fn open(code: &str, enabled: bool) -> NativeExecution<Schema> {
    let (modules, systems) = program(code);
    let mut execution = NativeExecution::open(
        ResidentComponents::open(vec![], Schema).unwrap(),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    if enabled {
        execution.enable_persistence_mailbox().unwrap();
    }
    execution
}
fn restore(code: &str, checkpoint: super::super::NativeCheckpoint) -> NativeExecution<Schema> {
    let (modules, systems) = program(code);
    NativeExecution::open_checkpoint(checkpoint, Schema, modules, systems, Duration::from_secs(1))
        .unwrap()
}
const CODE: &str = r#"
exports.owner={onFixedUpdate(ctx){
  if(ctx.tick===0)ctx.setState({request:ctx.requestSave('campaign')});
  else {
    if(ctx.takePersistenceResult('save:1')!==null)throw Error('foreign receipt');
    const s=ctx.getState();ctx.setState({request:s.request,result:ctx.takePersistenceResult(s.request)});
    if(ctx.readInput('input:fail'))throw Error('rollback receipt consumption');
  }
}};
exports.other={onFixedUpdate(ctx){
  if(ctx.tick===0)ctx.setState({request:ctx.requestLoad('campaign')});
  else {
    const s=ctx.getState();ctx.setState({request:s.request,result:ctx.takePersistenceResult(s.request)});
  }
}};
"#;
fn receipts() -> Vec<PersistenceInput> {
    vec![
        PersistenceInput {
            id: "save:0".into(),
            outcome: PersistenceOutcome::Saved { tick: 1 },
        },
        PersistenceInput {
            id: "save:1".into(),
            outcome: PersistenceOutcome::Missing,
        },
    ]
}

#[test]
fn mailbox_commits_scoped_requests_and_replays_explicit_outcomes() {
    let mut execution = open(CODE, true);
    let disabled = open(CODE, false);
    assert_ne!(execution.revision(), disabled.revision());
    let delta = execution.step(0).unwrap();
    assert_eq!(execution.persistence_requests().len(), 2);
    assert_eq!(delta.state.persistence.as_ref().unwrap().requests.len(), 2);
    let checkpoint = execution.checkpoint();
    let mut stripped = checkpoint.clone();
    stripped.state.persistence = None;
    let (modules, systems) = program(CODE);
    assert_eq!(
        NativeExecution::open_checkpoint(
            stripped,
            Schema,
            modules,
            systems,
            Duration::from_secs(1)
        )
        .unwrap_err()
        .code,
        "SDK_REVISION_CONFLICT"
    );
    let mut restored = restore(CODE, checkpoint.clone());
    assert_eq!(
        restored.persistence_requests(),
        execution.persistence_requests()
    );
    let one = execution
        .step_with_persistence_input(1, vec![], receipts())
        .unwrap();
    let two = restored
        .step_with_persistence_input(1, vec![], receipts())
        .unwrap();
    assert_eq!(one, two);
    assert_eq!(one.state.persistence_inputs, receipts());
    assert_eq!(execution.checkpoint(), restored.checkpoint());
    assert_eq!(
        execution.state_snapshot().systems["fixture:owner"]["result"]["outcome"]["status"],
        "saved"
    );
    assert_eq!(
        execution.state_snapshot().systems["fixture:other"]["result"]["outcome"]["status"],
        "missing"
    );
    assert!(execution.persistence_requests().is_empty());
    assert!(
        execution.step(2).unwrap().state.persistence.is_none(),
        "no mailbox copy on unchanged Tick"
    );
    assert_eq!(
        execution.state_snapshot().systems["fixture:owner"]["result"],
        Value::Null
    );
    assert_eq!(checkpoint.state.persistence.unwrap().next_sequence, 2);
}

#[test]
fn mailbox_rolls_back_requests_inputs_and_result_consumption() {
    let code = "exports.owner={onFixedUpdate(ctx){ctx.requestSave('campaign');ctx.setState(123);throw Error('abort');}};exports.other={};";
    let mut failed = open(code, true);
    let initial = failed.checkpoint();
    assert_eq!(failed.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
    assert_eq!(failed.checkpoint(), initial);
    assert!(failed.persistence_requests().is_empty());
    let mut execution = open(CODE, true);
    execution.step(0).unwrap();
    let saved = execution.checkpoint();
    let input = InputAction {
        action: "input:fail".into(),
        phase: InputPhase::Pressed,
        value: json!(true),
    };
    assert_eq!(
        execution
            .step_with_persistence_input(1, vec![input], receipts())
            .unwrap_err()
            .code,
        "SDK_SYSTEM_FAILED"
    );
    assert_eq!(execution.checkpoint(), saved);
    let mut retry = restore(CODE, saved);
    retry
        .step_with_persistence_input(1, vec![], receipts())
        .unwrap();
    assert_eq!(
        retry.state_snapshot().systems["fixture:owner"]["result"]["outcome"]["status"],
        "saved"
    );
}

#[test]
fn mailbox_rejects_invalid_receipts_and_checkpoint_without_mutation() {
    let mut execution = open(CODE, true);
    execution.step(0).unwrap();
    let before = execution.checkpoint();
    for inputs in [
        vec![PersistenceInput {
            id: "save:9".into(),
            outcome: PersistenceOutcome::Missing,
        }],
        vec![receipts()[0].clone(), receipts()[0].clone()],
        vec![PersistenceInput {
            id: "save:0".into(),
            outcome: PersistenceOutcome::Loaded { tick: 1 },
        }],
        vec![PersistenceInput {
            id: "save:0".into(),
            outcome: PersistenceOutcome::Failed {
                code: "unbounded?".into(),
            },
        }],
    ] {
        assert!(
            execution
                .step_with_persistence_input(1, vec![], inputs)
                .is_err()
        );
        assert_eq!(execution.checkpoint(), before);
    }
    assert!(
        execution
            .step_with_persistence_input(99, vec![], receipts())
            .is_err()
    );
    assert_eq!(execution.checkpoint(), before);
    for case in [
        "version",
        "owner",
        "slot",
        "sequence",
        "duplicate",
        "outcome",
    ] {
        let mut invalid = before.clone();
        let mailbox = invalid.state.persistence.as_mut().unwrap();
        match case {
            "version" => mailbox.version = "unsupported/2".into(),
            "owner" => mailbox.requests[0].system = "fixture:absent".into(),
            "slot" => mailbox.requests[0].slot = "../escape".into(),
            "sequence" => mailbox.next_sequence = 0,
            "duplicate" => mailbox.requests.push(mailbox.requests[0].clone()),
            "outcome" => mailbox.requests[0].outcome = Some(PersistenceOutcome::Missing),
            _ => unreachable!(),
        }
        let (modules, systems) = program(CODE);
        assert_eq!(
            NativeExecution::open_checkpoint(
                invalid,
                Schema,
                modules,
                systems,
                Duration::from_secs(1)
            )
            .unwrap_err()
            .code,
            "SDK_PERSISTENCE_STATE_INVALID",
            "{case}"
        );
    }
    execution
        .step_with_persistence_input(1, vec![], receipts())
        .unwrap();
}

#[test]
fn mailbox_bounds_capacity_and_rejects_expired_scope() {
    let code = r#"
let leaked;
exports.owner={onFixedUpdate(ctx){
 if(ctx.tick===0){
   for(let n=0;n<16;n++)ctx.requestSave('campaign');
   let rejected=0;try{ctx.requestLoad('campaign');}catch(e){if(e.message.includes('SDK_PERSISTENCE_LIMIT'))rejected++;}
   try{ctx.requestSave('../escape');}catch(e){if(e.message.includes('SDK_PERSISTENCE_SLOT_INVALID'))rejected++;}
   if(rejected!==2)throw Error('limits');leaked=ctx.requestSave;
 }else{ctx.takePersistenceResult('save:0');if(ctx.requestSave('campaign')!=='save:16')throw Error('sequence reused');}
}};
exports.other={onFixedUpdate(ctx){if(ctx.tick===0){let rejected=false;try{leaked('campaign');}catch(e){rejected=true;}if(!rejected)throw Error('scope');}}};
"#;
    let mut execution = open(code, true);
    execution.step(0).unwrap();
    assert_eq!(execution.persistence_requests().len(), 16);
    assert!(execution.enable_persistence_mailbox().is_err());
    execution
        .step_with_persistence_input(1, vec![], vec![receipts()[0].clone()])
        .unwrap();
    assert_eq!(execution.persistence_requests().len(), 16);
    assert_eq!(
        execution.persistence_requests().last().unwrap().id,
        "save:16"
    );
    let mut disabled = open(
        "exports.owner={onFixedUpdate(ctx){if(typeof ctx.requestSave!=='undefined')throw Error('unexpected capability');}};exports.other={};",
        false,
    );
    let delta = disabled.step(0).unwrap();
    assert!(delta.state.persistence.is_none());
    assert!(
        !serde_json::to_value(disabled.checkpoint()).unwrap()["state"]
            .as_object()
            .unwrap()
            .contains_key("persistence")
    );
    let mut invalid_only = open(
        "exports.owner={onFixedUpdate(ctx){try{ctx.requestSave('../escape');}catch(e){}}};exports.other={};",
        true,
    );
    assert!(invalid_only.step(0).unwrap().state.persistence.is_none());
    assert_eq!(
        invalid_only
            .state_snapshot()
            .persistence
            .unwrap()
            .next_sequence,
        0
    );
}

#[test]
fn mailbox_preserves_unconsumed_outcome_across_restore() {
    let code = r#"exports.owner={onFixedUpdate(ctx){
      if(ctx.tick===0)ctx.requestSave('campaign');
      if(ctx.tick===2)ctx.setState(ctx.takePersistenceResult('save:0'));
    }};exports.other={};"#;
    let mut execution = open(code, true);
    execution.step(0).unwrap();
    execution
        .step_with_persistence_input(1, vec![], vec![receipts()[0].clone()])
        .unwrap();
    let checkpoint = execution.checkpoint();
    assert!(execution.persistence_requests().is_empty());
    assert!(
        execution
            .step_with_persistence_input(2, vec![], vec![receipts()[0].clone()])
            .is_err()
    );
    assert_eq!(execution.checkpoint(), checkpoint);
    let mut restored = restore(code, checkpoint);
    let expected = execution.step(2).unwrap();
    assert_eq!(restored.step(2).unwrap(), expected);
    assert_eq!(
        restored.state_snapshot().systems["fixture:owner"]["outcome"]["status"],
        "saved"
    );
    assert!(
        restored
            .state_snapshot()
            .persistence
            .unwrap()
            .requests
            .is_empty()
    );
}
