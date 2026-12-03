use super::*;

#[test]
fn native_ui_recovery_close_drains_receipt_without_resuming() {
    use ai_game_ui::interaction::{Input, Key};
    for paused in [true, false] {
        for valid in [true, false] {
            let (mut app, root, wakes) = ui_app();
            app.application.schedule.step(false).unwrap();
            until(&mut app, |a| a.tick == 1 && idle(a));
            assert_eq!(
                app.application.persistence.receipts.back().unwrap()["status"],
                "saved"
            );
            if !paused {
                app.application.schedule
                    .resume(Instant::now(), &mut app.last_tick)
                    .unwrap();
            }
            assert!(app.enqueue_player_input("input:move", 9.));
            if paused {
                app.application.schedule.step(false).unwrap();
            } else {
                app.last_tick = Instant::now() - INTERVAL;
            }
            until(&mut app, |a| a.application.replacement.failure().is_some());
            let ui = app.view.ui.as_mut().unwrap();
            ui.input(Input::KeyDown {
                key: Key::Tab,
                shift: false,
            })
            .unwrap();
            ui.input(Input::KeyUp(Key::Tab)).unwrap();
            app.interaction.shift = true;
            let previous_ui = ui.report();
            let slot = root.join("campaign.json");
            if !valid {
                fs::write(&slot, "{").unwrap();
            }
            let bytes = fs::read(&slot).unwrap();
            // Account for each prior reply, including a wake that arrives just
            // after its receipt was polled; the next wake must be recovery.
            for _ in 0..3 {
                wakes.recv_timeout(Duration::from_secs(5)).unwrap();
            }
            app.request_native_recovery().unwrap();
            wakes.recv_timeout(Duration::from_secs(5)).unwrap();
            assert!(app.application.replacement.recovery_id().is_some());
            assert!(app.native_worker.as_ref().unwrap().in_flight());
            let id = app.application.replacement.recovery_id().unwrap().to_owned();
            app.begin_native_close(Instant::now()).unwrap();
            let deadline = Instant::now() + Duration::from_secs(5);
            while !app.poll_native_cancel().unwrap() {
                assert!(Instant::now() < deadline, "close did not drain recovery");
                std::thread::sleep(Duration::from_millis(1));
            }
            assert!(app.native_worker.is_none());
            assert!(app.application.replacement.recovery_id().is_none());
            assert_eq!(app.tick, 1);
            assert!(app.interaction.pending.is_empty());
            assert!(app.native_submitted_inputs.is_empty());
            let receipts: Vec<_> = app
                .application.persistence
                .receipts
                .iter()
                .filter(|r| r["requestId"] == id)
                .collect();
            assert_eq!(receipts.len(), 1);
            assert_eq!(
                receipts[0]["status"],
                if valid { "loaded" } else { "failed" }
            );
            let ui = app.view.ui.as_ref().unwrap().report();
            if valid {
                assert_eq!(ui["state"][0]["text"], "saved UI");
                assert!(ui["focus"].is_null());
                assert!(!app.interaction.shift);
            } else {
                assert_eq!(ui, previous_ui);
            }
            assert_eq!(fs::read(&slot).unwrap(), bytes);
            assert!(
                app.application.schedule.paused(),
                "terminal close resumed scheduling: paused={paused}, valid={valid}"
            );
            app.begin_native_close(Instant::now()).unwrap();
            assert_eq!(app.application.close_receipt.as_ref().unwrap()["ok"], true);
            fs::remove_dir_all(root).unwrap();
        }
    }
}

fn ui_app() -> (GameHost, PathBuf, mpsc::Receiver<()>) {
    let (mut app, root, _) = app();
    let (mut program, scene) = crate::ui_projection_tests::fixture();
    program["program"]["persistence"] = json!("native-persistence-mailbox/1");
    program["program"]["input_actions"] = json!({"input:move":"number"});
    program["program"]["modules"][0]["code"] = json!(
        r#"exports.run={onFixedUpdate(ctx){
      if(ctx.readInput('input:move')===9){
        ctx.writeField('actor:a','instance:ui','/text','uncommitted');
        throw Error('UI failure');
      }
      ctx.writeField('actor:a','instance:ui','/text',ctx.tick===0?'saved UI':'continued UI');
      if(ctx.tick===0)ctx.requestSave('campaign');
    }};"#
    );
    app.package.runtime.native = Some(program.clone());
    app.package.scene = scene.clone();
    let (sender, wakes) = mpsc::channel();
    app.interaction = ai_game_interaction::actions::Actions::new(
        app.package
            .input_actions
            .iter()
            .map(|a| (a.id.clone(), a.keys.clone()))
            .collect(),
        app.package
            .runtime
            .native
            .as_ref()
            .map(|p| p["program"]["input_actions"].clone()),
    );
    let mut worker = SimulationRunner::open_with_persistence(
        program,
        scene,
        Some(Box::new(move || {
            let _ = sender.send(());
        })),
        None,
        Some(SaveConfiguration {
            root: root.clone(),
            game_id: "fixture:game".into(),
        }),
    )
    .unwrap();
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.view.ui = crate::ui_context::UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().unwrap(),
        &app.asset_root,
        false,
    )
    .unwrap();
    app.native_worker = Some(worker);
    (app, root, wakes)
}

#[test]
fn native_ui_window_recovery_preserves_committed_paint_and_resets_focus() {
    use ai_game_ui::interaction::{Input, Key};
    let (mut app, root, _) = ui_app();
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 1 && idle(a));
    assert_eq!(
        app.application.persistence.receipts.back().unwrap()["status"],
        "saved"
    );
    let paint = |app: &mut GameHost| {
        let mut items = vec![];
        app.view.ui.as_mut().unwrap().append(&mut items).unwrap();
        let pieces: Vec<_> = items
            .into_iter()
            .map(|item| match item {
                crate::projection::draw::RenderItem::UiPrimitive(piece) => piece,
                _ => panic!("unexpected non-UI render item"),
            })
            .collect();
        bytemuck::cast_slice::<_, u8>(&pieces).to_vec()
    };
    let ui = app.view.ui.as_mut().unwrap();
    ui.input(Input::KeyDown {
        key: Key::Tab,
        shift: false,
    })
    .unwrap();
    ui.input(Input::KeyUp(Key::Tab)).unwrap();
    ui.input(Input::KeyDown {
        key: Key::Enter,
        shift: false,
    })
    .unwrap();
    app.interaction.shift = true;
    let committed = paint(&mut app);
    let identity = app.view.snapshot
        .as_ref()
        .map(ai_game_presentation::snapshot::Snapshot::header)
        .unwrap()["sessionId"]
        .clone();
    assert!(app.enqueue_player_input("input:move", 9.));
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.application.replacement.failure().is_some());
    assert_eq!(app.tick, 1);
    assert_eq!(
        app.view.ui.as_ref().unwrap().report()["state"][0]["text"],
        "saved UI"
    );
    assert_eq!(paint(&mut app), committed);
    let slot = root.join("campaign.json");
    let saved = fs::read(&slot).unwrap();
    fs::write(&slot, "{").unwrap();
    app.request_native_recovery().unwrap();
    until(&mut app, |a| a.application.replacement.recovery_id().is_none());
    assert!(app.application.replacement.failure().is_some());
    assert!(app.application.replacement.recovery_failed());
    assert_eq!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["sessionId"],
        identity
    );
    assert_eq!(paint(&mut app), committed);
    fs::write(&slot, &saved).unwrap();
    app.request_native_recovery().unwrap();
    until(&mut app, |a| a.application.replacement.recovery_id().is_none());
    assert!(app.application.replacement.failure().is_none());
    assert_ne!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["sessionId"],
        identity
    );
    assert!(!app.interaction.shift);
    let ui = app.view.ui.as_mut().unwrap();
    assert_eq!(ui.report()["state"][0]["text"], "saved UI");
    assert!(ui.report()["focus"].is_null());
    assert_eq!(
        ui.input(Input::KeyUp(Key::Enter)).unwrap().0.activated,
        None
    );
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 2 && idle(a));
    assert_eq!(
        app.view.ui.as_ref().unwrap().report()["state"][0]["text"],
        "continued UI"
    );
    assert_ne!(paint(&mut app), committed);
    assert_eq!(fs::read(&slot).unwrap(), saved);
    app.close_native_window().unwrap();
    assert!(app.native_worker.is_none());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn window_recovery_preserves_picture_and_recovers_explicitly() {
    let code = CODE.replace(
        "const n=ctx.readInput('input:move')||0;",
        "const n=ctx.readInput('input:move')||0;if(n===9)throw Error('recoverable failure');",
    );
    for paused in [true, false] {
        let (mut app, root, _) = app_with_code(&code);
        app.application.schedule.step(false).unwrap();
        until(&mut app, |a| a.tick == 1 && idle(a));
        assert_eq!(app.application.replacement.recovery_slot(), Some("campaign"));
        let previous = app.view.snapshot.clone().unwrap();
        if !paused {
            app.application.schedule
                .resume(Instant::now(), &mut app.last_tick)
                .unwrap();
        }
        assert!(app.enqueue_player_input("input:move", 9.));
        app.interaction.hold("input:move", "input:move", 9.);
        if paused {
            app.application.schedule.step(false).unwrap();
        } else {
            app.last_tick = Instant::now() - INTERVAL;
        }
        until(&mut app, |a| a.application.replacement.failure().is_some());
        assert_eq!(app.tick, 1);
        assert_eq!(
            app.view.snapshot.as_ref().unwrap().observe(),
            previous.observe()
        );
        assert!(app.application.schedule.paused());
        assert!(app.native_recovery_title().contains("F9: load campaign"));
        assert!(app.native_submitted_inputs.is_empty());
        assert!(app.interaction.pending.is_empty());
        assert_eq!(app.interaction.audit.report()["cancelled"], 1);
        assert!(!app.enqueue_player_input("input:move", 9.));
        assert_eq!(app.interaction.rejections, 1);
        assert!(!app.native_worker.as_ref().unwrap().is_finished());
        let path = root.join("campaign.json");
        let saved = fs::read(&path).unwrap();
        fs::write(&path, "{").unwrap();
        app.request_native_recovery().unwrap();
        assert_eq!(
            app.request_native_recovery().unwrap_err(),
            "NATIVE_WORKER_BUSY"
        );
        until(&mut app, |a| a.application.replacement.recovery_id().is_none());
        assert!(app.application.replacement.failure().is_some());
        assert_eq!(
            app.view.snapshot.as_ref().unwrap().observe(),
            previous.observe()
        );
        assert!(
            app.native_recovery_title()
                .contains("Save could not be loaded")
        );
        fs::write(&path, saved).unwrap();
        app.request_native_recovery().unwrap();
        until(&mut app, |a| a.application.replacement.recovery_id().is_none());
        assert!(app.application.replacement.failure().is_none());
        assert_eq!(app.application.schedule.paused(), paused);
        assert_eq!(app.native_recovery_title(), app.package.project.name);
        assert_eq!(app.tick, 1);
        assert_ne!(
            app.view.snapshot
                .as_ref()
                .map(ai_game_presentation::snapshot::Snapshot::header)
                .unwrap()["sessionId"],
            previous.header()["sessionId"]
        );
        assert!(app.interaction.held_count() == 0);
        if paused {
            app.application.schedule.step(false).unwrap();
        } else {
            app.last_tick = Instant::now() - INTERVAL;
        }
        until(&mut app, |a| a.tick == 2 && idle(a));
        assert!(app.application.replacement.failure().is_none());
        assert!(app.application.persistence.pending.is_empty());
        drop(app);
        fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn window_recovery_without_save_can_close_and_protocol_errors_stay_fatal() {
    let (mut app, root, _) =
        app_with_code("exports.movement={onFixedUpdate(){throw Error('no save')}};");
    assert!(!app.suspend_native_failure("NATIVE_WORKER_EXIT"));
    assert!(!app.suspend_native_failure("NATIVE_WORKER_TICK_ORDER"));
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.application.replacement.failure().is_some());
    assert_eq!(app.tick, 0);
    assert_eq!(
        app.request_native_recovery().unwrap_err(),
        "NATIVE_RECOVERY_NO_SAVE"
    );
    assert!(app.native_recovery_title().contains("no save completed"));
    app.begin_native_close(Instant::now()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(3);
    while !app.application.is_closed() {
        assert!(Instant::now() < deadline);
        app.poll_native_cancel().unwrap();
        std::thread::yield_now();
    }
    drop(app);
    fs::remove_dir_all(root).unwrap();
}
