use ai_game_runtime::commit::{CommitIdentity,CommitKind};
use ai_game_presentation::delivery::*;
use ai_game_presentation::frame::CommittedFrame;
use std::sync::Arc;
use std::time::Instant;

    use super::*;
    use crate::execution_host::SimulationRunner;
    use serde_json::json;
    fn fixture() -> (SimulationRunner, Channel) {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let mut worker = SimulationRunner::open(program, scene).unwrap();
        let snapshot = worker.take_initial().unwrap().into();
        let controller = worker.take_initial_controller().map(Arc::new);
        worker.take_initial_ui();
        worker.take_initial_audio();
        let channel = Channel::new(snapshot, controller, Arc::default(), Arc::new(|| {})).unwrap();
        (worker, channel)
    }
    fn tick(worker: &mut SimulationRunner, value: f64) -> CommittedFrame {
        worker
            .submit(&[json!({"action":"input:move","value":value})])
            .unwrap();
        let deadline = Instant::now() + std::time::Duration::from_secs(5);
        loop {
            if let Some(mut frame) = worker.poll().unwrap() {
                frame.materialize().unwrap();
                return frame;
            }
            assert!(Instant::now() < deadline);
            std::thread::yield_now();
        }
    }
    #[test]
    fn dispatch_pause_policy_reaches_visual_clock_without_window_receipt() {
        let (mut worker, channel) = fixture();
        let control = worker
            .activate_dispatch(0, ai_game_interaction::audit::NativeInputAudit::default())
            .unwrap();
        control.enable_visual(channel.clone()).unwrap();
        assert_eq!(channel.presentation_clock(), (true, 0));
        control.resume().unwrap();
        assert_eq!(channel.presentation_clock(), (false, 1));
        control.pause();
        assert_eq!(channel.presentation_clock(), (true, 2));
        control.pause();
        assert_eq!(channel.presentation_clock(), (true, 2));
        assert!(
            channel.available().1,
            "Pause freezes presentation history, not committed snapshot availability"
        );
        worker.close().unwrap();
        assert!(channel.presentation_clock().0);
    }
    #[test]
    fn changed_ui_joins_its_visual_but_unchanged_ui_never_waits_for_tick_receipts() {
        let (mut worker, channel) = fixture();
        let initial = channel.state.lock().unwrap().cursor.clone();
        let mut first = tick(&mut worker, 1.);
        first.reliable.ui.clear();
        channel.publish(&mut first, 0).unwrap();
        assert!(channel.available_for(Some(&initial)).1);
        // Publish a UI-changing successor between the scheduler check and take.
        let mut second = tick(&mut worker, 2.);
        second.reliable.ui.insert(
            ("ui:test".into(), "node:test".into()),
            ai_game_presentation::ui::projection::Fields {
                text: "Changed".into(),
                visible: true,
                enabled: true,
            },
        );
        channel.publish(&mut second, 0).unwrap();
        assert!(!channel.available_for(Some(&first.identity)).1);
        assert!(channel.take_for(Some(&first.identity)).is_err());
        assert_eq!(channel.report()["consumed"], 0);
        assert_eq!(
            second.reliable.ui.len(),
            1,
            "Reliable UI is neither moved nor dropped by the readiness join"
        );
        assert_eq!(
            channel
                .take_for(Some(&second.identity))
                .unwrap()
                .unwrap()
                .identity,
            second.identity
        );
        let mut third = tick(&mut worker, 3.);
        third.reliable.ui.clear();
        channel.publish(&mut third, 0).unwrap();
        assert_eq!(
            channel
                .take_for(Some(&second.identity))
                .unwrap()
                .unwrap()
                .identity,
            third.identity
        );
        let mut stale = second.identity.clone();
        stale.generation += 1;
        assert!(channel.take_for(Some(&stale)).is_err());
        channel.hold();
        assert!(channel.take_for(Some(&third.identity)).is_err());
        channel.close();
        assert!(channel.take_for(Some(&third.identity)).is_err());
        worker.close().unwrap();
    }
    #[test]
    fn complete_latest_state_shares_payload_and_preserves_reliable_frames() {
        let (mut worker, channel) = fixture();
        let mut reliable = Vec::new();
        for n in 1..=3 {
            let mut frame = tick(&mut worker, n as f64);
            frame.reliable.ui.insert(
                ("ui:test".into(), "node:test".into()),
                ai_game_presentation::ui::projection::Fields {
                    text: format!("Tick {n}"),
                    visible: true,
                    enabled: true,
                },
            );
            frame.reliable.persistence_inputs.push(
                ai_game_runtime::native_execution::PersistenceInput {
                    id: format!("save:{n}"),
                    outcome: ai_game_runtime::native_execution::PersistenceOutcome::Saved {
                        tick: n,
                    },
                },
            );
            channel.publish(&mut frame, n).unwrap();
            reliable.push(frame);
        }
        assert_eq!(channel.report()["coalesced"], 2);
        let latest = channel.take().unwrap();
        assert_eq!(latest.identity.tick, 3);
        assert_eq!(latest.applied_inputs, 3);
        assert!(Arc::ptr_eq(&latest, reliable[2].visual.as_ref().unwrap()));
        assert_eq!(
            reliable.iter().map(|f| f.identity.tick).collect::<Vec<_>>(),
            vec![1, 2, 3]
        );
        assert!(channel.take().is_none());
        for frame in &reliable {
            let n = frame.identity.tick;
            assert_eq!(
                frame.reliable.ui.values().next().unwrap().text,
                format!("Tick {n}")
            );
            assert_eq!(frame.reliable.persistence_inputs.len(), 1);
            assert_eq!(frame.reliable.persistence_inputs[0].id, format!("save:{n}"));
            crate::delivery_budget::frame_bytes(
                frame,
                crate::delivery_budget::OUTPUT_BYTES,
            )
            .unwrap();
        }
        worker.close().unwrap();
    }
    #[test]
    fn producer_rejects_wrong_identity_before_replacing_latest() {
        for mode in 0..5 {
            let (mut worker, channel) = fixture();
            let mut frame = tick(&mut worker, 1.);
            match mode {
                0 => frame.identity.sequence += 1,
                1 => frame.identity.generation += 1,
                2 => frame.identity.session = "session:foreign".into(),
                3 => frame.identity.execution_revision = "other".into(),
                _ => frame.identity.tick += 1,
            }
            assert!(channel.publish(&mut frame, 1).is_err());
            assert_eq!(channel.report()["published"], 0);
            assert!(channel.take().is_none());
            worker.close().unwrap();
        }
    }
    #[test]
    fn base_dependency_and_replacement_are_validated_before_coalescing() {
        let (mut worker, channel) = fixture();
        let mut first = tick(&mut worker, 0.);
        channel.publish(&mut first, 0).unwrap();
        let mut next = tick(&mut worker, 0.);
        // A syntactically valid full header cannot disguise a mismatched base.
        next.snapshot = None;
        next.shared_snapshot = None;
        next.preparation = None;
        let mut wrong = first.identity.clone();
        wrong.sequence += 2;
        next.render_base = Some(wrong);
        assert!(channel.publish(&mut next, 0).is_err());
        assert_eq!(channel.take().unwrap().identity, first.identity);
        next.render_base = Some(first.identity.clone());
        channel.publish(&mut next, 0).unwrap();
        let replacement = next
            .identity
            .next(
                "session:replacement",
                &next.identity.execution_revision,
                0,
                CommitKind::Replacement,
            )
            .unwrap();
        channel.control(&replacement, true).unwrap();
        assert!(!channel.available().1);
        let old = next.visual.as_ref().unwrap();
        assert_eq!(
            channel
                .install(
                    old.snapshot.clone(),
                    old.controller.clone(),
                    old.versions.clone()
                )
                .unwrap_err(),
            "VISUAL_INSTALL_FRONTIER"
        );
        let mut snapshot = old.snapshot.clone();
        ai_game_presentation::frame::stamp(snapshot.make_mut(), &replacement);
        channel.install(snapshot, None, Arc::default()).unwrap();
        assert_eq!(channel.take().unwrap().identity, replacement);
        let mut stale = tick(&mut worker, 1.);
        assert!(channel.publish(&mut stale, 0).is_err());
        worker.close().unwrap();
    }
    #[test]
    fn hold_and_close_fence_late_frames_and_require_exact_frontier() {
        let (mut worker, channel) = fixture();
        channel.hold();
        let mut frame = tick(&mut worker, 1.);
        channel.publish(&mut frame, 1).unwrap();
        assert!(channel.take().is_none());
        let visual = frame.visual.as_ref().unwrap();
        let mut wrong = visual.snapshot.clone();
        wrong.make_mut()["sequence"] = json!(99);
        assert!(
            channel
                .install(wrong, visual.controller.clone(), visual.versions.clone())
                .is_err()
        );
        channel
            .install(
                visual.snapshot.clone(),
                visual.controller.clone(),
                visual.versions.clone(),
            )
            .unwrap();
        assert_eq!(channel.take().unwrap().identity.tick, 1);
        channel.close();
        let mut late = tick(&mut worker, 2.);
        channel.publish(&mut late, 2).unwrap();
        assert!(channel.take().is_none());
        let late = late.visual.unwrap();
        assert_eq!(
            channel
                .install(
                    late.snapshot.clone(),
                    late.controller.clone(),
                    late.versions.clone()
                )
                .unwrap_err(),
            "VISUAL_CHANNEL_CLOSED"
        );
        assert!(!channel.available().1);
        worker.close().unwrap();
    }
    #[test]
    fn close_drains_committed_frame_and_final_retirement_releases_only_owned_payload() {
        let (mut worker, channel) = fixture();
        channel.close();
        let mut committed = tick(&mut worker, 1.);
        channel.publish(&mut committed, 1).unwrap();
        assert!(channel.take().is_none());
        let owned = Arc::downgrade(committed.visual.as_ref().unwrap());
        let frontier = channel.state.lock().unwrap().cursor.clone();
        let mut late = tick(&mut worker, 2.);
        worker.close().unwrap();
        channel.retire();
        assert!(channel.state.lock().unwrap().latest.is_none());
        assert_eq!(channel.state.lock().unwrap().cursor, frontier);
        // Retirement releases the channel's lease, never a reliable receipt's
        // separately owned payload before its consumer has finished with it.
        assert!(owned.upgrade().is_some());
        let visual = committed.visual.take().unwrap();
        assert_eq!(visual.identity, committed.identity);
        assert_eq!(visual.snapshot.header()["tick"], 1);
        drop(visual);
        assert!(owned.upgrade().is_none());
        assert_eq!(
            channel.publish(&mut late, 2).unwrap_err(),
            "VISUAL_CHANNEL_RETIRED"
        );
        assert_eq!(
            channel.control(&late.identity, false).unwrap_err(),
            "VISUAL_CHANNEL_RETIRED"
        );
        assert_eq!(channel.state.lock().unwrap().cursor, frontier);
        assert!(channel.take_for(Some(&frontier)).is_err());
        channel.close();
        channel.retire();
        assert!(channel.state.lock().unwrap().latest.is_none());
    }
    #[test]
    fn runner_join_retires_visual_payload_after_success_or_owner_panic() {
        for panic_owner in [false, true] {
            let (program, scene) = crate::application_execution_tests::tests::fixture();
            let mut worker = SimulationRunner::open_with_probe(
                program,
                scene,
                None,
                panic_owner.then(|| {
                    Box::new(
                        |_: u64, _: &ai_game_runtime::native_execution::ExecutionCancellation| -> () {
                            panic!("injected retirement owner panic");
                        },
                    )
                        as Box<
                            dyn FnMut(
                                    u64,
                                    &ai_game_runtime::native_execution::ExecutionCancellation,
                                ) + Send,
                        >
                }),
            )
            .unwrap();
            let channel = Channel::new(
                worker.take_initial().unwrap().into(),
                worker.take_initial_controller().map(Arc::new),
                Arc::default(),
                Arc::new(|| {}),
            )
            .unwrap();
            worker.take_initial_audio();
            worker.take_initial_ui();
            let owned = Arc::downgrade(channel.state.lock().unwrap().latest.as_ref().unwrap());
            let control = worker
                .activate_dispatch(0, ai_game_interaction::audit::NativeInputAudit::default())
                .unwrap();
            control.enable_visual(channel.clone()).unwrap();
            if panic_owner {
                control.step().unwrap();
                let deadline = Instant::now() + std::time::Duration::from_secs(5);
                while !worker.is_finished() {
                    assert!(
                        Instant::now() < deadline,
                        "panicked producer did not retire"
                    );
                    std::thread::sleep(std::time::Duration::from_millis(1));
                }
                assert_eq!(worker.close().unwrap_err(), "NATIVE_DISPATCH_PANIC");
            } else {
                worker.close().unwrap();
            }
            assert!(
                owned.upgrade().is_none(),
                "diagnostic handles retained the visual base"
            );
            assert!(channel.state.lock().unwrap().latest.is_none());
            assert_eq!(channel.report()["closed"], true);
            assert_eq!(control.visual().unwrap().report()["pending"], false);
            assert_eq!(control.report()["ended"], true);
            worker.close().unwrap();
        }
    }
