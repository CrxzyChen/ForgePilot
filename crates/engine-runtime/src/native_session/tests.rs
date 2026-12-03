use super::*;
use crate::{
    native_components::{ComponentData, ComponentKey, ResidentComponents},
    native_execution::{NativeModule, NativeSystem},
    native_schema::ComponentSchemas,
};
use serde_json::json;
use std::time::Duration;

#[path = "observation_tests.rs"]
mod observation_tests;
#[path = "persistence_tests.rs"]
mod persistence_tests;
#[path = "backend_work_tests.rs"]
mod backend_work_tests;

fn session(fail: bool) -> NativeSession<ComponentSchemas> {
    session_code(fail, None)
}
fn session_code(fail: bool, code: Option<&str>) -> NativeSession<ComponentSchemas> {
    let registry=ComponentSchemas::from_json(br#"{"schemaVersion":"2.0.0-alpha.1","components":[{"type":"fixture:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}]}"#).unwrap();
    let key = ComponentKey {
        object: "fixture:object".into(),
        component: "instance:counter".into(),
    };
    let world = ResidentComponents::open_typed(
        vec![key.object.clone()],
        vec![(
            key.clone(),
            ComponentData {
                enabled: true,
                component_type: Some("fixture:counter".into()),
                value: json!({"n":0}),
            },
        )],
        registry,
    )
    .unwrap();
    let mut execution = NativeExecution::open(
        world,
        vec![NativeModule {
            id: "fixture:module".into(),
            source: "scripts/main.ts".into(),
            code: code.map(str::to_owned).unwrap_or_else(|| format!(
                r"
        module.exports.update={{onFixedUpdate(ctx){{
            ctx.writeField('fixture:object','instance:counter','/n',ctx.readInput('input:move') ?? ctx.tick+1);
            if({fail} && ctx.tick===3)throw Error('injected failure');
        }}}};"
            )),
        }],
        vec![NativeSystem {
            id: "fixture:system".into(),
            module: "fixture:module".into(),
            export: "update".into(),
            writable: Rc::new([key].into()),
            object_namespace: None,
        }],
        Duration::from_millis(100),
    )
    .unwrap();
    if code.is_some() {
        execution.enable_persistence_mailbox().unwrap();
    }
    NativeSession::new("session:fixture".into(), execution).unwrap()
}
fn request(session: &NativeSession<ComponentSchemas>, sequence: u64, ticks: u8) -> AdvanceRequest {
    let checkpoint = session.checkpoint().unwrap();
    AdvanceRequest {
        persistence_boundary: None,
        persistence_inputs: vec![],
        protocol: PROTOCOL.into(),
        session: "session:fixture".into(),
        revision: checkpoint.execution_revision,
        sequence,
        expected_tick: checkpoint.tick,
        ticks,
        inputs: vec![vec![]; usize::from(ticks)],
    }
}

#[test]
fn native_session_spatial_work_is_optional_retry_stable_and_not_authority() {
    let mut plain = session(false);
    let mut observed = session(false).with_sdk_spatial_work(true);
    let command = request(&plain, 0, 8);
    let a = plain.advance(command.clone()).unwrap();
    let b = observed.advance(command.clone()).unwrap();
    assert!(a.spatial_work.is_none());
    assert!(
        serde_json::to_value(a.as_ref())
            .unwrap()
            .get("spatial_work")
            .is_none()
    );
    let work = b.spatial_work.unwrap();
    assert_eq!(work.version, "native-spatial-work/1");
    assert_eq!(work.query_calls, 0);
    assert_eq!(work.index2d_updates, 0);
    assert!(!work.overflowed);
    assert_eq!(a.ticks, b.ticks);
    assert_eq!(plain.checkpoint().unwrap(), observed.checkpoint().unwrap());
    let retry = observed.advance(command).unwrap();
    assert!(Rc::ptr_eq(&b, &retry));
    assert_eq!(retry.spatial_work, b.spatial_work);
}

#[test]
fn native_session_sdk_access_work_is_optional_retry_stable_and_counts_failed_ticks() {
    for fail in [false, true] {
        let mut plain = session(fail);
        let mut observed = session(fail).with_sdk_access_work(true);
        let command = request(&plain, 0, 8);
        let a = plain.advance(command.clone()).unwrap();
        let b = observed.advance(command.clone()).unwrap();
        assert!(a.sdk_access_work.is_none());
        assert!(
            serde_json::to_value(a.as_ref())
                .unwrap()
                .get("sdk_access_work")
                .is_none()
        );
        assert_eq!(plain.checkpoint().unwrap(), observed.checkpoint().unwrap());
        let work = b.sdk_access_work.unwrap();
        assert_eq!(work.version, "native-sdk-access-counters/1");
        assert_eq!(work.write_field, if fail { 4 } else { 8 });
        assert_eq!(
            work.read_field + work.read_batch + work.write_batch + work.read_view + work.view_read,
            0
        );
        assert!(!work.overflowed);
        let retry = observed.advance(command.clone()).unwrap();
        assert!(Rc::ptr_eq(&b, &retry));
        assert_eq!(retry.sdk_access_work, Some(work));
        let mut conflicting = command;
        conflicting.inputs[0].push(crate::native_execution::InputAction {
            action: "input:move".into(),
            phase: crate::native_execution::InputPhase::Pressed,
            value: json!(true),
        });
        assert_eq!(
            observed.advance(conflicting).unwrap_err().code,
            "SDK_REQUEST_CONFLICT"
        );
        let next = request(&observed, 1, 1);
        let next = observed.advance(next).unwrap();
        assert_eq!(
            next.sdk_access_work.unwrap().write_field,
            work.write_field + u64::from(!fail)
        );
        assert_eq!(next.failure.is_some(), fail);
    }
}

#[test]
fn native_session_timing_is_optional_bounded_and_non_authoritative() {
    for fail in [false, true] {
        let mut plain = session(fail);
        let mut observed = session(fail).with_timing(true);
        let command = request(&plain, 0, 8);
        let a = plain.advance(command.clone()).unwrap();
        let b = observed.advance(command.clone()).unwrap();
        assert!(a.timing.is_none());
        assert!(
            serde_json::to_value(a.as_ref())
                .unwrap()
                .get("timing")
                .is_none()
        );
        assert_eq!(plain.checkpoint().unwrap(), observed.checkpoint().unwrap());
        assert_eq!(
            serde_json::to_value(&a.work).unwrap(),
            serde_json::to_value(&b.work).unwrap()
        );
        let timing = b.timing.as_ref().unwrap();
        assert_eq!(timing.format, "native-tick-timing/1");
        assert_eq!(timing.clock.version, "native-session-timing-clock/1");
        assert_eq!(timing.clock.status, "MEASURED");
        assert!(timing.clock.failure.is_none());
        assert_eq!(timing.records.len(), if fail { 4 } else { 8 });
        let mut previous = 0;
        for (index, record) in timing.records.iter().enumerate() {
            assert_eq!(record.tick, index as u64);
            assert_eq!(record.committed, !fail || index < 3);
            assert!(record.elapsed_ms.is_finite() && record.elapsed_ms >= 0.0);
            let completed = record.completed_at_ns.as_ref().unwrap().parse::<u64>().unwrap();
            assert!(completed >= previous);previous = completed;
        }
        let retry = observed.advance(command).unwrap();
        assert!(Rc::ptr_eq(&b, &retry));
        assert_eq!(
            serde_json::to_value(b.as_ref()).unwrap(),
            serde_json::to_value(retry.as_ref()).unwrap()
        );
        if !fail {
            observed = observed.with_timing(false).with_timing(true);
            let next = request(&observed, 1, 8);
            let a = plain.advance(next.clone()).unwrap();
            let b = observed.advance(next).unwrap();
            assert!(a.timing.is_none());
            assert_eq!(plain.checkpoint().unwrap(), observed.checkpoint().unwrap());
            assert!(b.timing.as_ref().unwrap().records[0].completed_at_ns.as_ref().unwrap().parse::<u64>().unwrap() >= previous);
        }
    }
}

#[test]
fn native_session_retry_is_shared_and_conflicts_do_not_mutate() {
    let mut session = session(false);
    let first = request(&session, 0, 8);
    let receipt = session.advance(first.clone()).unwrap();
    assert_eq!(receipt.next_tick, 8);
    assert_eq!(receipt.work.module_compilations, 1);
    assert_eq!(receipt.work.system_calls, 8);
    assert!(Rc::ptr_eq(
        &receipt,
        &session.advance(first.clone()).unwrap()
    ));
    let saved = session.checkpoint().unwrap();
    for case in 0..7 {
        let mut invalid = request(&session, 1, 1);
        match case {
            0 => invalid.session = "session:other".into(),
            1 => invalid.revision.push('0'),
            2 => invalid.expected_tick = 0,
            3 => invalid.ticks = 9,
            4 => invalid.sequence = 2,
            5 => invalid.protocol = "unknown".into(),
            _ => {
                invalid = first.clone();
                invalid.ticks = 1;
            }
        }
        assert!(session.advance(invalid).is_err());
        assert_eq!(session.checkpoint().unwrap(), saved);
    }
    let next = request(&session, 1, 1);
    let advanced = session.advance(next).unwrap();
    assert_eq!(advanced.work.module_compilations, 1);
    assert_eq!(advanced.work.system_calls, 9);
    assert_eq!(
        session.advance(first).unwrap_err().code,
        "SDK_SEQUENCE_CONFLICT"
    );
    let next = request(&session, 2, 1);
    session.close();
    assert_eq!(
        session.advance(next).unwrap_err().code,
        "SDK_SESSION_CLOSED"
    );
}

#[test]
fn native_session_failed_batch_reports_committed_prefix_and_replays_failure() {
    let mut session = session(true);
    let first = request(&session, 0, 8);
    let receipt = session.advance(first.clone()).unwrap();
    assert_eq!(receipt.ticks.len(), 3);
    assert_eq!(receipt.work.module_compilations, 1);
    assert_eq!(receipt.work.system_calls, 4);
    assert_eq!(receipt.next_tick, 3);
    assert_eq!(receipt.failure.as_ref().unwrap().code, "SDK_SYSTEM_FAILED");
    assert_eq!(
        session.checkpoint().unwrap().components[0].1.value,
        json!({"n":3})
    );
    assert!(Rc::ptr_eq(&receipt, &session.advance(first).unwrap()));
    let next = request(&session, 1, 1);
    let failed = session.advance(next).unwrap();
    assert!(failed.ticks.is_empty());
    assert_eq!(failed.failure.as_ref().unwrap().code, "SDK_SESSION_FAILED");
}

#[test]
fn native_session_one_and_eight_tick_requests_agree() {
    let mut one = session(false);
    let mut eight = session(false);
    let mut a = vec![];
    let mut b = vec![];
    for seq in 0..24 {
        let request = request(&one, seq, 1);
        a.extend(one.advance(request).unwrap().ticks.clone());
    }
    for seq in 0..3 {
        let request = request(&eight, seq, 8);
        b.extend(eight.advance(request).unwrap().ticks.clone());
    }
    assert_eq!(a, b);
    assert_eq!(one.checkpoint().unwrap(), eight.checkpoint().unwrap());
}

#[test]
fn native_inputs_batching_retry_and_held_state_agree() {
    use crate::native_execution::InputPhase;
    let frames: Vec<Vec<InputAction>> = (0..24)
        .map(|tick| {
            if tick % 3 == 0 {
                vec![InputAction {
                    action: "input:move".into(),
                    phase: InputPhase::Value,
                    value: json!(tick + 10),
                }]
            } else {
                vec![]
            }
        })
        .collect();
    let mut one = session(false);
    let mut eight = session(false);
    let mut a = vec![];
    let mut b = vec![];
    for (i, frame) in frames.iter().enumerate() {
        let mut r = request(&one, i as u64, 1);
        r.inputs = vec![frame.clone()];
        a.extend(one.advance(r).unwrap().ticks.clone());
    }
    for (i, chunk) in frames.chunks(8).enumerate() {
        let mut r = request(&eight, i as u64, 8);
        r.inputs = chunk.to_vec();
        let receipt = eight.advance(r.clone()).unwrap();
        assert!(Rc::ptr_eq(&receipt, &eight.advance(r).unwrap()));
        b.extend(receipt.ticks.clone());
    }
    assert_eq!(a, b);
    assert_eq!(one.checkpoint().unwrap(), eight.checkpoint().unwrap());
    assert_eq!(one.checkpoint().unwrap().state.inputs["input:move"], 31);
    assert_eq!(
        a.iter().map(|r| r.state.input_events.len()).sum::<usize>(),
        8
    );
}

#[test]
fn native_input_invalid_late_frame_is_atomic_and_failed_tick_restores_held_value() {
    use crate::native_execution::InputPhase;
    let mut session = session(true);
    let before = session.checkpoint().unwrap();
    let mut invalid = request(&session, 0, 8);
    invalid.inputs[7] = vec![InputAction {
        action: "input:move".into(),
        phase: InputPhase::Value,
        value: json!({"invalid":1}),
    }];
    assert_eq!(
        session.advance(invalid).unwrap_err().code,
        "SDK_INPUT_INVALID"
    );
    assert_eq!(session.checkpoint().unwrap(), before);
    let mut r = request(&session, 0, 8);
    for (i, frame) in r.inputs.iter_mut().enumerate() {
        frame.push(InputAction {
            action: "input:move".into(),
            phase: InputPhase::Value,
            value: json!(i + 10),
        });
    }
    let receipt = session.advance(r).unwrap();
    assert_eq!(receipt.next_tick, 3);
    assert_eq!(session.checkpoint().unwrap().state.inputs["input:move"], 12);
    assert_eq!(receipt.ticks.len(), 3);
    assert_eq!(receipt.work.module_compilations, 1);
    assert_eq!(receipt.work.system_calls, 4);
}
