use super::*;

#[test]
fn player_projection_bounds_apply_failure_retains_unapplied_tail_for_terminal_record() {
    let (mut app, root, response) = pending();
    // Inject a corrupt local presentation frontier after staging has validated
    // the complete reliable stream. No authoritative world mutation is made.
    app.tick = 99;
    assert_eq!(
        app.receive_projection_refresh(response).unwrap_err(),
        "NATIVE_WORKER_TICK_ORDER"
    );
    let terminal = app.terminate_projection_refresh().unwrap();
    assert_eq!(terminal["rejected"]["identity"]["tick"], 1);
    assert_eq!(
        terminal["rejected"]["outcome"],
        "presentation-application-failed"
    );
    let commits = terminal["commits"].as_array().unwrap();
    assert_eq!(commits.len(), 2);
    assert_eq!(commits[0]["identity"]["tick"], 2);
    assert_eq!(commits[1]["identity"]["tick"], 3);
    assert_eq!(app.interaction.audit.report()["applied"], 1);
    identity_cleanup(app, root);
}

fn pending() -> (GameHost, PathBuf, ai_game_presentation::frame::ProjectionRefresh) {
    let (mut app, root, _) = app_with_code("exports.movement={onFixedUpdate(){}};");
    app.native_commit_identity = Some(
        app.native_worker
            .as_ref()
            .unwrap()
            .initial_identity()
            .clone(),
    );
    let control = app
        .native_worker
        .as_mut()
        .unwrap()
        .activate_dispatch(0, app.interaction.audit.clone())
        .unwrap();
    app.application.schedule.bind(control.clone());
    control.input("input:move", 1., "test").unwrap();
    control.stop_at(Some(3));
    control.resume().unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while control.report()["tick"] != 3 {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
    app.view.snapshot = None;
    let response = loop {
        if let Some(frame) = app.native_worker.as_mut().unwrap().poll().unwrap() {
            app.receive_native_frame(frame).unwrap();
        }
        if let Some(r) = app
            .native_worker
            .as_mut()
            .unwrap()
            .poll_projection_refresh()
            .unwrap()
        {
            break r;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    };
    (app, root, response)
}

#[test]
fn player_projection_bounds_real_buffer_reports_charge_and_releases_on_success() {
    let (mut app, root, response) = pending();
    let before = serde_json::to_value(&app.native_projection_stats).unwrap();
    assert_eq!(before["capacityBytes"], 32 * 1024 * 1024);
    assert!(before["pendingBytes"].as_u64().unwrap() > 0);
    app.receive_projection_refresh(response).unwrap();
    let after = serde_json::to_value(&app.native_projection_stats).unwrap();
    assert_eq!(after["pendingBytes"], 0);
    assert!(after["peakBytes"].as_u64().unwrap() > 0);
    assert_eq!(app.interaction.audit.report()["applied"], 1);
    identity_cleanup(app, root);
}

#[test]
fn player_projection_bounds_late_response_rejects_before_mutation_and_keeps_applied_input() {
    let (mut app, root, response) = pending();
    std::thread::sleep(Duration::from_millis(5100));
    let result = app.receive_projection_refresh(response);
    let tick = app.tick;
    let audit = app.interaction.audit.report();
    identity_cleanup(app, root);
    assert_eq!(result.unwrap_err(), "NATIVE_REFRESH_TIMEOUT");
    assert_eq!(tick, 0);
    assert_eq!(audit["applied"], 1);
    assert_eq!(audit["cancelled"], 0);
}

#[test]
fn player_projection_bounds_production_bytes_reject_before_count_and_keep_terminal_stream() {
    let (mut app, root, response) = pending();
    let mut base = response.identity.clone();
    for tick in 4..=8 {
        let identity = base
            .next(
                &base.session,
                &base.execution_revision,
                tick,
                ai_game_runtime::commit::CommitKind::Tick,
            )
            .unwrap();
        let mut ui = std::collections::BTreeMap::new();
        ui.insert(
            ("document:probe".into(), "node:probe".into()),
            ai_game_presentation::ui::projection::Fields {
                text: "x".repeat(7 * 1024 * 1024),
                visible: true,
                enabled: true,
            },
        );
        let frame = CommittedFrame {
            reliable: ai_game_presentation::frame::ReliableOutput {
                game_pause: None,
                input_rejections: vec![],
                ui,
                persistence_requests: vec![],
                persistence_inputs: vec![],
            },
            visual: None,
            preparation: None,
            shared_snapshot: None,
            render_versions: None,
            identity: identity.clone(),
            render_base: Some(base),
            controller: None,
            audio: None,
            snapshot: None,
        };
        // Synthetic detached payload, full production limits; the initial
        // three buffered commits came from the real worker and host.
        let result = app.receive_native_frame(frame);
        if tick < 8 {
            result.unwrap();
        } else {
            assert_eq!(result.unwrap_err(), "NATIVE_REFRESH_PENDING_BYTES");
        }
        base = identity;
    }
    let stats = serde_json::to_value(&app.native_projection_stats).unwrap();
    assert_eq!(stats["peakPending"], 7);
    assert!(stats["pendingBytes"].as_u64().unwrap() <= 32 * 1024 * 1024);
    assert_eq!(stats["rejected"]["identity"]["tick"], 8);
    assert_eq!(
        app.receive_projection_refresh(response).unwrap_err(),
        "NATIVE_REFRESH_PENDING_BYTES"
    );
    let terminal = app.terminate_projection_refresh().unwrap();
    assert_eq!(terminal["status"], "failed");
    assert_eq!(terminal["commits"].as_array().unwrap().len(), 7);
    assert_eq!(
        serde_json::to_value(&app.native_projection_stats).unwrap()["pendingBytes"],
        0
    );
    assert!(app.projection_deadline().is_none());
    assert_eq!(app.tick, 0);
    assert_eq!(app.interaction.audit.report()["applied"], 1);
    identity_cleanup(app, root);
}

#[test]
fn player_projection_bounds_exact_deadline_latches_and_late_response_cannot_revive() {
    let (mut app, root, response) = pending();
    let deadline = app.projection_deadline().unwrap();
    app.check_projection_deadline(deadline - Duration::from_nanos(1))
        .unwrap();
    assert_eq!(app.projection_deadline(), Some(deadline));
    assert_eq!(
        app.check_projection_deadline(deadline).unwrap_err(),
        "NATIVE_REFRESH_TIMEOUT"
    );
    assert_eq!(
        app.receive_projection_refresh(response).unwrap_err(),
        "NATIVE_REFRESH_TIMEOUT"
    );
    let terminal = app.terminate_projection_refresh().unwrap();
    assert_eq!(terminal["commits"].as_array().unwrap().len(), 3);
    assert_eq!(terminal["code"], "NATIVE_REFRESH_TIMEOUT");
    assert_eq!(app.tick, 0);
    assert!(app.check_projection_deadline(Instant::now()).is_err());
    identity_cleanup(app, root);
}

#[test]
fn player_projection_bounds_rejected_persistence_preserves_result_without_payload_copy() {
    let (mut app, root, response) = pending();
    let base = response.identity;
    let identity = base
        .next(
            &base.session,
            &base.execution_revision,
            base.tick,
            ai_game_runtime::commit::CommitKind::Control,
        )
        .unwrap();
    let receipt = ai_game_presentation::frame::PersistenceReceipt {
        game_pause: None,
        identity,
        controller: None,
        ui: None,
        audio: None,
        receipt: json!({"requestId":"probe:saved","status":"saved","slot":"campaign","checkpoint":"x".repeat(10*1024*1024)}),
        tick: base.tick,
        snapshot: None,
        input_actions: None,
    };
    assert_eq!(
        app.receive_native_persistence(receipt).unwrap_err(),
        "NATIVE_DELIVERY_MESSAGE_BYTES"
    );
    let terminal = app.terminate_projection_refresh().unwrap();
    assert_eq!(
        terminal["rejected"]["persistenceReceipt"]["status"],
        "saved"
    );
    assert_eq!(
        terminal["rejected"]["persistenceReceipt"]["requestId"],
        "probe:saved"
    );
    assert!(terminal.to_string().len() < 8192);
    assert_eq!(app.tick, 0);
    identity_cleanup(app, root);
}
