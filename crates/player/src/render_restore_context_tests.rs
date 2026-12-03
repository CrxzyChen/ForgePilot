//! Offscreen integration of the ordinary restore receipt and autonomous owner.
use super::*;

#[derive(Debug, PartialEq)]
struct ContextObservation {
    ready: bool,
    identity: Option<ai_game_runtime::commit::CommitIdentity>,
    snapshot: Option<ai_game_runtime::commit::CommitIdentity>,
    updates: u64,
    frames: u64,
    error: Option<String>,
}

fn observe(state: &State) -> ContextObservation {
    ContextObservation {
        ready: state.context_ready,
        identity: state.context_identity.clone(),
        snapshot: state
            .render_snapshot
            .as_ref()
            .map(|s| commit_identity::snapshot_identity(s.header()).unwrap()),
        updates: state.work.context_updates,
        frames: state.work.automatic_frames,
        error: state.fatal_error.clone(),
    }
}

fn inspect(host: &mut GameHost) -> ContextObservation {
    let (tx, rx) = mpsc::channel();
    host.render_owner
        .as_mut()
        .unwrap()
        .control(move |state| {
            tx.send(observe(state)).unwrap();
            Ok(Message::Control)
        })
        .unwrap();
    rx.recv_timeout(Duration::from_secs(5)).unwrap()
}

#[test]
fn replacement_request_identity_rejects_before_renderer_or_window_mutation() {
    use crate::native_persistence_window::tests::{app_with_code, identity_receipt};
    for fault in 0..3 {
        let (mut host, root, _) = app_with_code(
            "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestLoad('identity');}};",
        );
        let saved = identity_receipt(&mut host, "seed", false);
        assert_eq!(saved.receipt["status"], "saved");
        host.commit_native_persistence(saved).unwrap();
        host.render_owner =
            Some(RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap());
        // SDK requests carry the original session and populate storage.in_flight;
        // explicit host loads intentionally have no SDK originSession envelope.
        host.native_worker.as_mut().unwrap().submit(&[]).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        let frame = loop {
            if let Some(frame) = host.native_worker.as_mut().unwrap().poll().unwrap() {
                break frame;
            }
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(1));
        };
        host.commit_native_frame(frame).unwrap();
        assert_eq!(host.application.persistence.pending.len(), 1);
        assert!(host.dispatch_native_persistence().unwrap());
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut result = loop {
            if let Some(result) = host
                .native_worker
                .as_mut()
                .unwrap()
                .poll_persistence()
                .unwrap()
            {
                break result;
            }
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(1));
        };
        assert_eq!(result.receipt["status"], "loaded");
        host.validate_native_commit(
            &result.identity,
            result.tick,
            ai_game_runtime::commit::CommitKind::Replacement,
            result.snapshot.as_ref(),
            None,
            result.audio.as_ref(),
        )
        .unwrap();
        let request = (
            result.receipt["originSession"].as_str().unwrap().to_owned(),
            result.receipt["requestId"].as_str().unwrap().to_owned(),
        );
        assert_eq!(host.application.persistence.in_flight.as_ref(), Some(&request));
        // Prove the preliminary check never consumes the matching request.
        host.application.persistence
            .validate_receipt(&result.receipt)
            .unwrap();
        assert_eq!(host.application.persistence.in_flight.as_ref(), Some(&request));
        result.receipt[if fault == 0 {
            "originSession"
        } else {
            "requestId"
        }] = json!("foreign");
        let expected = if fault == 2 {
            result.identity.sequence += 1;
            host.validate_native_commit(
                &result.identity,
                result.tick,
                ai_game_runtime::commit::CommitKind::Replacement,
                result.snapshot.as_ref(),
                None,
                result.audio.as_ref(),
            )
            .unwrap_err()
        } else {
            "NATIVE_SAVE_RECEIPT_IDENTITY".into()
        };
        let window = (
            host.tick,
            host.view.snapshot.clone(),
            host.native_commit_identity.clone(),
            host.interaction.audit.report(),
            host.native_ui_retirement.clone(),
            host.render_frame_changed,
            host.application.persistence.receipts.clone(),
        );
        let renderer = inspect(&mut host);
        assert_eq!(
            host.commit_native_persistence(result).unwrap_err(),
            expected
        );
        assert!(!host.application.replacement.awaiting_render());
        assert_eq!(host.application.persistence.in_flight.as_ref(), Some(&request));
        assert_eq!(inspect(&mut host), renderer);
        assert_eq!(
            (
                host.tick,
                host.view.snapshot.clone(),
                host.native_commit_identity.clone(),
                host.interaction.audit.report(),
                host.native_ui_retirement.clone(),
                host.render_frame_changed,
                host.application.persistence.receipts.clone()
            ),
            window,
        );
        host.close_native_window().unwrap();
        drop(host);
        let resolved = root.canonicalize().unwrap();
        let temporary = std::env::temp_dir().canonicalize().unwrap();
        assert!(resolved.starts_with(&temporary) && resolved != temporary);
        std::fs::remove_dir_all(resolved).unwrap();
    }
}

#[test]
fn cancellation_drains_committed_replacement_after_renderer_finished_before_join() {
    let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
        "exports.movement={onFixedUpdate(){}};",
    );
    let old_snapshot = Arc::downgrade(&host.view.snapshot.as_ref().unwrap().0);
    let old_identity =
        commit_identity::snapshot_identity(host.view.snapshot.as_ref().unwrap().header())
            .unwrap();
    host.render_owner =
        Some(RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap());
    host.render_startup = Some(Instant::now());
    host.complete_render_initialization().unwrap();
    let control = host
        .native_worker
        .as_ref()
        .unwrap()
        .scheduled_control()
        .unwrap();
    let channel = control.visual().unwrap();
    assert!(host.publish_committed_ui(Instant::now()).unwrap());
    assert!(inspect(&mut host).ready);
    control.save("save:cancel", "cancel", false).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while host.application.persistence.receipts.is_empty() {
        host.poll_native_commits().unwrap();
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(1));
    }
    let (entered_tx, entered) = mpsc::channel();
    let (release, blocked) = mpsc::channel();
    host.render_owner
        .as_mut()
        .unwrap()
        .control(move |_| {
            entered_tx.send(()).unwrap();
            blocked.recv_timeout(Duration::from_secs(5)).unwrap();
            Ok(Message::Control)
        })
        .unwrap();
    entered.recv_timeout(Duration::from_secs(5)).unwrap();
    control.save("load:cancel", "cancel", true).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while !host.application.replacement.awaiting_render() {
        host.poll_native_commits().unwrap();
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(1));
    }
    let before = host.native_commit_identity.clone();
    assert_eq!(control.report()["awaitingRestore"], true);
    host.begin_native_close(Instant::now()).unwrap();
    release.send(()).unwrap();
    host.render_owner.as_mut().unwrap().stop();
    let deadline = Instant::now() + Duration::from_secs(5);
    while !host.render_owner.as_ref().unwrap().finished() {
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(1));
    }
    // Do not poll renderer here: this is the event-loop gap between an earlier
    // poll and cancellation observing the already-finished render producer.
    assert!(host.application.replacement.awaiting_render());
    assert_eq!(host.native_commit_identity, before);
    while !host.poll_native_cancel().unwrap() {
        assert!(
            Instant::now() < deadline,
            "cancel did not drain: {}",
            control.report()
        );
        thread::sleep(Duration::from_millis(1));
    }
    let restored = host.native_commit_identity.as_ref().unwrap();
    assert_ne!(restored.session, old_identity.session);
    assert_eq!(restored.generation, old_identity.generation + 1);
    assert_eq!(
        host.application.persistence
            .receipts
            .iter()
            .filter(|r| r["status"] == "loaded")
            .count(),
        1
    );
    assert_eq!(host.application.persistence.receipts.len(), 2);
    assert_eq!(control.completed_steps(), 0);
    assert_eq!(host.tick, 0);
    assert!(control.paused());
    assert_eq!(control.report()["pendingInputs"], 0);
    assert_eq!(control.report()["deliveryBudget"]["queuedBytes"], 0);
    assert_eq!(control.report()["awaitingRestore"], false);
    assert_eq!(host.interaction.audit.report()["accepted"], 0);
    assert_eq!(channel.report()["closed"], true);
    assert_eq!(channel.report()["pending"], false);
    assert!(host.application.is_closed() && host.render_owner.is_none() && host.native_worker.is_none());
    assert_eq!(
        host.render_service_report.as_ref().unwrap()["retired"],
        true
    );
    assert!(old_snapshot.upgrade().is_none());
    assert!(host.poll_native_cancel().unwrap());
    assert_eq!(host.application.persistence.receipts.len(), 2);
    drop(host);
    drop(control);
    drop(channel);
    let resolved = root.canonicalize().unwrap();
    let temporary = std::env::temp_dir().canonicalize().unwrap();
    assert!(resolved.starts_with(&temporary) && resolved != temporary);
    std::fs::remove_dir_all(resolved).unwrap();
}

#[test]
fn paused_restore_publishes_matching_context_without_tick_or_redraw() {
    let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
        "exports.movement={onFixedUpdate(){}};",
    );
    let old_snapshot = Arc::downgrade(&host.view.snapshot.as_ref().unwrap().0);
    let old_identity =
        commit_identity::snapshot_identity(host.view.snapshot.as_ref().unwrap().header())
            .unwrap();
    host.render_owner =
        Some(RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap());
    host.render_startup = Some(Instant::now());
    host.complete_render_initialization().unwrap();
    let control = host
        .native_worker
        .as_ref()
        .unwrap()
        .scheduled_control()
        .unwrap();
    let channel = control.visual().unwrap();
    assert!(control.paused());
    // Establish the old world's context once. No context/redraw is submitted
    // manually after this point; restoration must publish its own new context.
    assert!(host.publish_committed_ui(Instant::now()).unwrap());
    let initial = inspect(&mut host);
    assert!(initial.ready);
    assert_eq!(initial.identity, Some(old_identity.clone()));
    assert_eq!(host.native_display_schedule.report()["redraws"], 0);

    control.save("save:context", "context", false).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while host.application.persistence.receipts.back().is_none() {
        host.poll_native_commits().unwrap();
        assert!(Instant::now() < deadline, "save receipt did not arrive");
        thread::sleep(Duration::from_millis(1));
    }
    assert_eq!(
        host.application.persistence.receipts.back().unwrap()["status"],
        "saved"
    );
    let before_identity = host.native_commit_identity.clone();

    // First gate proves that window admission does not skip renderer retirement.
    let (entered_tx, entered) = mpsc::channel();
    let (release, blocked) = mpsc::channel();
    host.render_owner
        .as_mut()
        .unwrap()
        .control(move |_| {
            entered_tx.send(()).unwrap();
            blocked.recv_timeout(Duration::from_secs(5)).unwrap();
            Ok(Message::Control)
        })
        .unwrap();
    entered.recv_timeout(Duration::from_secs(5)).unwrap();
    control.save("load:context", "context", true).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while !host.application.replacement.awaiting_render() {
        host.poll_native_commits().unwrap();
        assert!(
            Instant::now() < deadline,
            "replacement did not reach the render barrier"
        );
        thread::sleep(Duration::from_millis(1));
    }
    assert_eq!(host.native_commit_identity, before_identity);
    assert_eq!(control.report()["awaitingRestore"], true);
    assert_eq!(
        control.input("input:move", 7., "test").unwrap_err(),
        "NATIVE_WORLD_TRANSITION"
    );
    assert!(!host.enqueue_player_input("input:move", 8.));
    assert_eq!(control.report()["pendingInputs"], 0);
    assert!(!channel.available_for(Some(&old_identity)).1);

    // FIFO places this gate after the real replace_scene/clear_frame, while the
    // host has not yet consumed its Replacement message. It exposes the exact
    // context gap without an EventLoop, GPU, artificial Tick, or forced redraw.
    let (cleared_tx, cleared) = mpsc::channel();
    let (release_cleared, hold_cleared) = mpsc::channel();
    host.render_owner
        .as_mut()
        .unwrap()
        .control(move |state| {
            cleared_tx.send(observe(state)).unwrap();
            hold_cleared.recv_timeout(Duration::from_secs(5)).unwrap();
            Ok(Message::Control)
        })
        .unwrap();
    release.send(()).unwrap();
    let cleared = cleared.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(!cleared.ready);
    assert!(cleared.identity.is_none());
    assert!(cleared.snapshot.is_none());
    assert!(cleared.error.is_none());
    let deadline = Instant::now() + Duration::from_secs(5);
    while host.application.replacement.awaiting_render() {
        host.poll_render_owner().unwrap();
        assert!(
            Instant::now() < deadline,
            "host did not install the restored world"
        );
        thread::sleep(Duration::from_millis(1));
    }
    let restored = host.native_commit_identity.clone().unwrap();
    assert_ne!(restored.session, old_identity.session);
    assert_eq!(restored.generation, old_identity.generation + 1);
    assert_eq!(restored.tick, 0);
    assert_eq!(host.application.persistence.receipts.len(), 2);
    assert_eq!(
        host.application.persistence.receipts.back().unwrap()["status"],
        "loaded"
    );
    assert_eq!(control.report()["awaitingRestore"], false);
    assert!(control.paused());
    assert_eq!(control.completed_steps(), 0);
    assert_eq!(host.tick, 0);
    assert_eq!(host.native_display_schedule.report()["redraws"], 0);
    assert!(!channel.available_for(Some(&old_identity)).1);
    assert!(channel.available_for(Some(&restored)).1);
    // Restore samples every declared binding, including the neutral value of
    // an unheld action. This is a new-world reset, not replay of rejected input.
    assert_eq!(control.report()["pendingInputs"], 1);
    let restored_audit = host.interaction.audit.report();
    assert_eq!(restored_audit["accepted"], 1);
    let accepted: Vec<_> = restored_audit["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| event["stage"] == "accepted")
        .map(|event| {
            json!([
                event["sequence"],
                event["action"],
                event["value"],
                event["tick"],
                event["origin"]
            ])
        })
        .collect();
    assert_eq!(
        accepted,
        vec![json!([1, "input:move", 0., 0, "restore_sync"])]
    );
    let rejected: Vec<_> = restored_audit["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| event["stage"] == "rejected")
        .map(|event| {
            json!([
                event["action"],
                event["value"],
                event["tick"],
                event["code"]
            ])
        })
        .collect();
    assert_eq!(
        rejected,
        vec![
            json!(["input:move", 7., 0, "NATIVE_WORLD_TRANSITION"]),
            json!(["input:move", 8., 0, "NATIVE_WORLD_TRANSITION"])
        ]
    );

    release_cleared.send(()).unwrap();
    let installed = inspect(&mut host);
    assert!(
        installed.ready,
        "restore still waits for a later redraw/Tick: {installed:?}"
    );
    assert_eq!(installed.identity, Some(restored.clone()));
    assert!(installed.updates > cleared.updates);
    assert!(installed.error.is_none());
    let deadline = Instant::now() + Duration::from_secs(5);
    while channel.report()["pending"] != false {
        assert!(
            Instant::now() < deadline,
            "matching context did not unblock autonomous rendering"
        );
        thread::sleep(Duration::from_millis(1));
    }
    let rendered = inspect(&mut host);
    assert_eq!(rendered.snapshot, Some(restored));
    assert!(rendered.frames > cleared.frames);
    assert!(rendered.error.is_none());
    assert_eq!(control.report()["tick"], 0);
    assert_eq!(control.completed_steps(), 0);
    assert_eq!(host.native_display_schedule.report()["redraws"], 0);
    assert!(
        old_snapshot.upgrade().is_none(),
        "old render snapshot lease survived replacement"
    );

    // Input becomes available again while simulation remains paused; shutdown
    // cancels both the restore reset and this explicit new input without a Tick.
    assert!(host.enqueue_player_input("input:move", 9.));
    assert_eq!(control.report()["pendingInputs"], 2);
    let restored_snapshot = Arc::downgrade(&host.view.snapshot.as_ref().unwrap().0);
    host.begin_native_close(Instant::now()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while !host.poll_native_cancel().unwrap() {
        assert!(
            Instant::now() < deadline,
            "close did not drain and join both owners"
        );
        thread::sleep(Duration::from_millis(1));
    }
    assert!(host.application.is_closed() && host.native_worker.is_none() && host.render_owner.is_none());
    assert_eq!(
        host.render_service_report.as_ref().unwrap()["retired"],
        true
    );
    assert_eq!(channel.report()["closed"], true);
    assert_eq!(channel.report()["pending"], false);
    assert_eq!(control.report()["ended"], true);
    assert_eq!(control.report()["pendingInputs"], 0);
    assert_eq!(control.report()["deliveryBudget"]["queuedBytes"], 0);
    let closed_audit = host.interaction.audit.report();
    assert_eq!(closed_audit["accepted"], 2);
    assert_eq!(closed_audit["submitted"], 0);
    assert_eq!(closed_audit["applied"], 0);
    assert_eq!(closed_audit["cancelled"], 2);
    let accepted: Vec<_> = closed_audit["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| event["stage"] == "accepted")
        .map(|event| {
            json!([
                event["sequence"],
                event["action"],
                event["value"],
                event["tick"],
                event["origin"]
            ])
        })
        .collect();
    assert_eq!(
        accepted,
        vec![
            json!([1, "input:move", 0., 0, "restore_sync"]),
            json!([2, "input:move", 9., 0, "window"])
        ]
    );
    let cancelled: Vec<_> = closed_audit["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| event["stage"] == "cancelled")
        .map(|event| json!([event["sequence"], event["tick"]]))
        .collect();
    assert_eq!(cancelled, vec![json!([1, 0]), json!([2, 0])]);
    assert_eq!(control.completed_steps(), 0);
    drop(host);
    drop(control);
    drop(channel);
    assert!(
        restored_snapshot.upgrade().is_none(),
        "restored render snapshot lease survived all owners"
    );
    let resolved = root.canonicalize().unwrap();
    let temporary = std::env::temp_dir().canonicalize().unwrap();
    assert!(resolved.starts_with(&temporary) && resolved != temporary);
    std::fs::remove_dir_all(resolved).unwrap();
}
