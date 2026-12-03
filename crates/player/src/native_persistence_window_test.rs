use super::*;
use crate::execution_host::{SaveConfiguration, SimulationRunner};
use std::{fs, path::PathBuf, sync::mpsc, time::Duration};

#[path = "native_physical_release_test.rs"]
mod physical_release_tests;

const INTERVAL: Duration = Duration::from_millis(16);

#[cfg(target_os = "windows")]
#[test]
fn paused_window_drains_coalesced_commits_without_new_worker_notification() {
    use winit::{
        application::ApplicationHandler,
        event::WindowEvent,
        event_loop::{ActiveEventLoop, ControlFlow, EventLoop},
        platform::windows::EventLoopBuilderExtWindows,
        window::WindowId,
    };
    const CHILD: &str = "AIGAME_WINDOW_CONSUMER_WAKE_CHILD";
    if std::env::var_os(CHILD).is_none() {
        let output=std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact","native_persistence_window::tests::paused_window_drains_coalesced_commits_without_new_worker_notification","--nocapture"])
            .env(CHILD,"1").output().unwrap();
        assert!(
            output.status.success(),
            "isolated consumer check: {} {}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        return;
    }
    let (mut app, root, _) = app_with_code(
        "exports.movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')||0);}};",
    );
    let control = app
        .native_worker
        .as_mut()
        .unwrap()
        .activate_dispatch(0, app.interaction.audit.clone())
        .unwrap();
    app.application.schedule.bind(control.clone());
    let until = Instant::now() + Duration::from_secs(3);
    for tick in 1..=6 {
        control
            .input("input:move", tick as f64, "automation")
            .unwrap();
        control.step().unwrap();
        while control.report()["tick"] != tick || control.tick_in_flight() {
            assert!(Instant::now() < until);
            std::thread::sleep(Duration::from_millis(1));
        }
        if tick == 4 {
            control.save("save:consumer", "consumer", false).unwrap();
            while control.report()["queuedDeliveries"] != 5 {
                assert!(Instant::now() < until);
                std::thread::sleep(Duration::from_millis(1));
            }
        }
    }
    assert_eq!(control.report()["queuedDeliveries"], 7);
    assert_eq!(app.tick, 0);
    assert!(control.paused());
    struct Quiet {
        app: GameHost,
        starved: bool,
        flows: Vec<ControlFlow>,
        ticks: Vec<u64>,
    }
    impl ApplicationHandler for Quiet {
        fn resumed(&mut self, _: &ActiveEventLoop) {}
        fn window_event(&mut self, _: &ActiveEventLoop, _: WindowId, _: WindowEvent) {}
        fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
            if event_loop.exiting() {
                return;
            }
            self.app.about_to_wait(event_loop);
            let flow = event_loop.control_flow();
            self.flows.push(flow);
            self.ticks.push(self.app.tick);
            if self.app.tick == 6 || self.app.fatal_error.is_some() {
                crate::window_exit::request(event_loop);
            } else if flow == ControlFlow::Wait {
                self.starved = true;
                crate::window_exit::request(event_loop);
            }
        }
    }
    let event_loop = EventLoop::builder().with_any_thread(true).build().unwrap();
    let mut quiet = Quiet {
        app,
        starved: false,
        flows: vec![],
        ticks: vec![],
    };
    event_loop.run_app(&mut quiet).unwrap();
    let result = (
        quiet.starved,
        quiet.ticks.clone(),
        quiet.app.tick,
        quiet.app.view.snapshot.clone(),
        quiet.app.application.persistence.receipts.clone(),
        control.report(),
        quiet.app.fatal_error.clone(),
    );
    quiet.app.close_native_window().unwrap();
    let temp = std::env::temp_dir().canonicalize().unwrap();
    let resolved = root.canonicalize().unwrap();
    assert!(resolved.starts_with(&temp) && resolved != temp);
    fs::remove_dir_all(resolved).unwrap();
    assert!(
        !result.0,
        "paused ordinary consumer stranded queued commits: {result:?}"
    );
    assert_eq!(result.1, vec![6]);
    assert_eq!(result.2, 6);
    assert!(result.6.is_none());
    let snapshot = result.3.unwrap().observe();
    assert_eq!(snapshot["tick"], 6);
    assert_eq!(snapshot["commitIdentity"]["tick"], 6);
    let actor = snapshot["payload"]["drawables"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["objectId"] == "fixture:actor")
        .unwrap();
    assert_eq!(actor["transform2d"]["position"], json!([6., 0.]));
    assert_eq!(result.4.len(), 1);
    assert_eq!(result.4[0]["status"], "saved");
    assert_eq!(result.4[0]["tick"], 4);
    assert_eq!(result.5["queuedDeliveries"], 0);
    assert_eq!(quiet.flows.last(), Some(&ControlFlow::Wait));
    let audit = quiet.app.interaction.audit.report();
    assert_eq!(audit["accepted"], 6);
    assert_eq!(audit["applied"], 6);
    assert_eq!(audit["cancelled"], 0);
    let applied: Vec<_> = audit["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["stage"] == "applied")
        .map(|e| (e["sequence"].as_u64().unwrap(), e["tick"].as_u64().unwrap()))
        .collect();
    assert_eq!(applied, (1..=6).map(|n| (n, n)).collect::<Vec<_>>());
}

#[test]
fn player_commit_identity_rejects_foreign_worker_before_any_presentation_mutation() {
    let (mut app, root, _) = app();
    let before = app.view.snapshot.clone();
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let mut foreign = SimulationRunner::open(program, scene).unwrap();
    assert_ne!(
        foreign.take_initial().unwrap()["sessionId"],
        before.as_ref().unwrap().header()["sessionId"]
    );
    foreign.submit(&[]).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    let frame = loop {
        if let Some(frame) = foreign.poll().unwrap() {
            break frame;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    };
    let result = app.commit_native_frame(frame);
    let actual = (app.tick, app.view.snapshot.clone());
    foreign.close().unwrap();
    drop(app);
    let temp = std::env::temp_dir().canonicalize().unwrap();
    let resolved = root.canonicalize().unwrap();
    assert!(resolved.starts_with(&temp) && resolved != temp);
    fs::remove_dir_all(&resolved).unwrap();
    assert!(
        result.is_err(),
        "foreign committed world was admitted: {result:?}"
    );
    assert_eq!(
        actual,
        (0, before),
        "rejection must precede presentation mutation"
    );
}

fn identity_frame(app: &mut GameHost) -> CommittedFrame {
    let worker = app.native_worker.as_mut().unwrap();
    worker.submit(&[]).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(frame) = worker.poll().unwrap() {
            return frame;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
}
pub(crate) fn identity_receipt(app: &mut GameHost, id: &str, load: bool) -> PersistenceReceipt {
    let worker = app.native_worker.as_mut().unwrap();
    worker.submit_persistence(id, "identity", load).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(receipt) = worker.poll_persistence().unwrap() {
            return receipt;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn identity_cleanup(app: GameHost, root: PathBuf) {
    drop(app);
    let temp = std::env::temp_dir().canonicalize().unwrap();
    let resolved = root.canonicalize().unwrap();
    assert!(resolved.starts_with(&temp) && resolved != temp);
    fs::remove_dir_all(resolved).unwrap();
}

#[test]
fn player_commit_identity_rejects_conflicts_before_any_presentation_mutation() {
    for fault in 0..9 {
        let (mut app, root, _) = app_with_code("exports.movement={onFixedUpdate(){}};");
        let before = app.view.snapshot.clone();
        let mut frame = identity_frame(&mut app);
        assert!(
            frame.snapshot.is_none(),
            "neutral unchanged world must reuse its baseline"
        );
        match fault {
            0 => frame.identity.execution_revision = "revision:foreign".into(),
            1 => frame.identity.generation += 1,
            2 => frame.identity.sequence += 1,
            3 => frame.identity.tick += 1,
            4 => frame.identity.session = "session:foreign".into(),
            5 => frame.render_base.as_mut().unwrap().sequence += 1,
            6 => {
                frame.audio = Some(
                    json!({"session":"session:foreign","execution":frame.identity.execution_revision,"tick":frame.identity.tick}),
                )
            }
            7 => app.application.force_closed_for_test(),
            8 => frame.identity.sequence = 0,
            _ => unreachable!(),
        }
        let outcome = app.commit_native_frame(frame);
        let actual = (
            app.tick,
            app.view.snapshot.clone(),
            app.native_commit_identity.clone(),
        );
        identity_cleanup(app, root);
        assert!(outcome.is_err(), "fault {fault} accepted");
        assert_eq!(
            actual,
            (0, before, None),
            "fault {fault} partially mutated output"
        );
    }
}

#[test]
fn player_commit_identity_contiguous_controls_reuse_and_load_generation() {
    let (mut app, root, _) = app_with_code("exports.movement={onFixedUpdate(){}};");
    let initial = crate::commit_identity::snapshot_identity(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap(),
    )
    .unwrap();
    let frame = identity_frame(&mut app);
    assert!(frame.snapshot.is_none());
    assert_eq!(frame.render_base.as_ref(), Some(&initial));
    app.commit_native_frame(frame).unwrap();
    let saved = identity_receipt(&mut app, "identity:save", false);
    assert_eq!(saved.receipt["status"], "saved");
    assert_eq!((saved.identity.sequence, saved.identity.tick), (2, 1));
    app.commit_native_persistence(saved).unwrap();
    let frame = identity_frame(&mut app);
    assert_eq!(
        frame.render_base.as_ref().unwrap().sequence,
        1,
        "control receipt must not invent a render baseline"
    );
    let old_identity = frame.identity.clone();
    let old_base = frame.render_base.clone();
    let old_snapshot = frame.snapshot.clone();
    app.commit_native_frame(frame).unwrap();
    let loaded = identity_receipt(&mut app, "identity:load", true);
    assert_eq!(loaded.receipt["status"], "loaded");
    assert_eq!(
        (
            loaded.identity.generation,
            loaded.identity.sequence,
            loaded.identity.tick
        ),
        (2, 4, 1)
    );
    assert_ne!(loaded.identity.session, initial.session);
    app.commit_native_persistence(loaded).unwrap();
    let restored = app.view.snapshot.clone();
    for sequence in [old_identity.sequence, 5] {
        let mut identity = old_identity.clone();
        identity.sequence = sequence;
        let stale = CommittedFrame {
            reliable: ai_game_presentation::frame::ReliableOutput {
                game_pause: None,
                input_rejections: vec![],
                ui: Default::default(),
                persistence_requests: vec![],
                persistence_inputs: vec![],
            },
            visual: None,
            preparation: None,
            shared_snapshot: None,
            render_versions: None,
            identity,
            render_base: old_base.clone(),
            controller: None,
            audio: None,
            snapshot: old_snapshot.clone(),
        };
        assert!(
            app.commit_native_frame(stale).is_err(),
            "late old-world frame with matching Tick was admitted"
        );
        assert_eq!(app.tick, 1);
        assert_eq!(app.view.snapshot, restored);
    }
    let frame = identity_frame(&mut app);
    assert_eq!(frame.render_base.as_ref().unwrap().generation, 2);
    app.commit_native_frame(frame).unwrap();
    assert_eq!(app.native_commit_identity.as_ref().unwrap().sequence, 5);
    assert_eq!(
        crate::commit_identity::snapshot_identity(
            app.view.snapshot
                .as_ref()
                .map(ai_game_presentation::snapshot::Snapshot::header)
                .unwrap()
        )
        .unwrap(),
        *app.native_commit_identity.as_ref().unwrap()
    );
    identity_cleanup(app, root);
}

#[test]
fn player_commit_identity_missing_base_rejects_without_partial_tick_or_audio() {
    let (mut app, root, _) = app_with_code("exports.movement={onFixedUpdate(){}};");
    let initial = crate::commit_identity::snapshot_identity(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap(),
    )
    .unwrap();
    app.native_commit_identity = Some(initial.clone());
    let frame = identity_frame(&mut app);
    app.view.snapshot = None;
    assert_eq!(
        app.commit_native_frame(frame).unwrap_err(),
        "NATIVE_COMMIT_REFRESH_REQUIRED"
    );
    assert_eq!(app.tick, 0);
    assert_eq!(app.native_commit_identity, Some(initial));
    assert!(app.view.snapshot.is_none());
    identity_cleanup(app, root);
}

#[test]
fn player_projection_refresh_ordinary_dispatch_restores_without_replaying_ticks() {
    let (mut app, root, _) = app_with_code("exports.movement={onFixedUpdate(){}};");
    let initial = crate::commit_identity::snapshot_identity(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap(),
    )
    .unwrap();
    app.native_commit_identity = Some(initial);
    let control = app
        .native_worker
        .as_mut()
        .unwrap()
        .activate_dispatch(0, app.interaction.audit.clone())
        .unwrap();
    app.application.schedule.bind(control.clone());
    control.stop_at(Some(3));
    control.resume().unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while control.report()["tick"] != 3 {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
    app.view.snapshot = None;
    let mut result = Ok(false);
    while app.tick < 3 || app.view.snapshot.is_none() {
        result = app.poll_native_window(INTERVAL);
        if result.is_err() {
            break;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
    let observed = (app.tick, app.view.snapshot.clone(), control.report());
    identity_cleanup(app, root);
    assert!(
        result.is_ok(),
        "ordinary window did not repair its projection: {result:?}"
    );
    assert_eq!(observed.0, 3);
    assert_eq!(observed.1.unwrap().header()["tick"], 3);
    assert_eq!(
        observed.2["tick"], 3,
        "refresh must not replay or advance simulation"
    );
}

#[test]
fn player_projection_refresh_rejects_wrong_response_then_continues_input_and_ticks() {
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
    assert_eq!(
        app.tick, 0,
        "buffered commits must not partially advance the window"
    );
    let bad = ai_game_presentation::frame::ProjectionRefresh {
        pending_scene: None,
        request: response.request + 1,
        identity: response.identity.clone(),
        snapshot: response.snapshot.clone(),
        controller: None,
    };
    assert_eq!(
        app.receive_projection_refresh(bad).unwrap_err(),
        "NATIVE_REFRESH_RESPONSE_IDENTITY"
    );
    assert!(app.view.snapshot.is_none());
    assert_eq!(app.tick, 0);
    for fault in 0..3 {
        let mut bad = ai_game_presentation::frame::ProjectionRefresh {
            pending_scene: None,
            request: response.request,
            identity: response.identity.clone(),
            snapshot: response.snapshot.clone(),
            controller: None,
        };
        match fault {
            0 => bad.identity.generation -= 1,
            1 => bad.identity.sequence -= 1,
            _ => bad.snapshot["tick"] = json!(99),
        }
        assert!(app.receive_projection_refresh(bad).is_err());
        assert!(app.view.snapshot.is_none());
        assert_eq!(app.tick, 0);
    }
    // Correlation precedes content failure: unrelated diagnostics or private
    // unfinished objects cannot terminate the actual in-flight repair.
    for pending in [false, true] {
        for foreign_request in [false, true] {
            let mut bad = ai_game_presentation::frame::ProjectionRefresh {
                request: response.request,
                identity: response.identity.clone(),
                snapshot: response.snapshot.clone(),
                controller: None,
                pending_scene: None,
            };
            if foreign_request {
                bad.request += 1;
            } else {
                bad.identity.sequence -= 1;
            }
            if pending {
                bad.pending_scene = Some(crate::projection_packet::Packet {
                    prepared: None,
                    display: None,
                    parts: vec![],
                    order: None,
                    selected: false,
                    attachments: None,
                    observer: None,
                });
            } else {
                bad.snapshot = json!({"status":"failed","code":"NATIVE_DELIVERY_MESSAGE_BYTES"});
            }
            ai_game_presentation::frame::stamp(&mut bad.snapshot, &bad.identity);
            assert_eq!(
                app.receive_projection_refresh(bad).unwrap_err(),
                "NATIVE_REFRESH_RESPONSE_IDENTITY"
            );
            assert!(app.view.snapshot.is_none());
            assert_eq!(app.tick, 0);
            assert!(
                serde_json::to_value(&app.native_projection_stats).unwrap()["failure"].is_null()
            );
        }
    }
    app.receive_projection_refresh(response).unwrap();
    let stats = serde_json::to_value(&app.native_projection_stats).unwrap();
    assert_eq!(stats["completed"], 1);
    assert_eq!(stats["frames"], 3);
    assert_eq!(stats["peakPending"], 3);
    assert_eq!(app.interaction.audit.report()["applied"], 1);
    control.step().unwrap();
    until(&mut app, |a| a.tick == 4);
    assert_eq!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["tick"],
        4
    );
    identity_cleanup(app, root);
}

#[test]
fn player_projection_refresh_scene_replacement_keeps_receipts_and_new_generation() {
    let (mut app, root, _) = app();
    let (program, scene) = crate::application_scene_tests::tests::fixture();
    app.package.runtime.native = Some(program.clone());
    app.package.scene = scene.clone();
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
        None,
        None,
        Some(SaveConfiguration {
            root: root.clone(),
            game_id: "fixture:game".into(),
        }),
    )
    .unwrap();
    app.native_commit_identity = Some(worker.initial_identity().clone());
    app.view.snapshot = worker.take_initial().map(Into::into);
    let control = worker
        .activate_dispatch(0, app.interaction.audit.clone())
        .unwrap();
    app.native_worker = Some(worker);
    app.application.schedule.bind(control.clone());
    control.step().unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while control.report()["awaitingRestore"] != true {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
    app.view.snapshot = None;
    until(&mut app, |a| {
        a.native_projection_recovery.is_none()
            && a.native_commit_identity
                .as_ref()
                .is_some_and(|i| i.generation == 2)
    });
    assert_eq!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["payload"]["activeSceneId"],
        "fixture:second"
    );
    assert_eq!(
        app.application.persistence
            .receipts
            .iter()
            .filter(|r| r["status"] == "switched")
            .count(),
        1
    );
    assert_eq!(
        serde_json::to_value(&app.native_projection_stats).unwrap()["completed"],
        1
    );
    assert_eq!(control.report()["awaitingRestore"], false);
    assert!(control.paused());
    identity_cleanup(app, root);
}

#[test]
fn player_projection_refresh_cancel_terminates_buffer_without_reviving_owner() {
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
    let frame = app.native_worker.as_mut().unwrap().poll().unwrap().unwrap();
    app.receive_native_frame(frame).unwrap();
    app.request_native_cancel().unwrap();
    while !app.poll_native_cancel().unwrap() {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
    let stats = serde_json::to_value(&app.native_projection_stats).unwrap();
    assert_eq!(stats["completed"], 0);
    assert_eq!(stats["terminal"]["status"], "cancelled");
    assert_eq!(stats["terminal"]["commits"].as_array().unwrap().len(), 3);
    assert!(app.application.is_closed() && app.native_projection_recovery.is_none());
    assert_eq!(app.interaction.audit.report()["applied"], 1);
    assert!(control.resume().is_err());
    identity_cleanup(app, root);
}
#[path = "native_projection_bounds_test.rs"]
mod projection_bounds_tests;
#[path = "native_window_recovery_test.rs"]
mod recovery_tests;

#[test]
fn player_scenes_window_replaces_declarations_cancels_inputs_and_preserves_pause() {
    let (mut app, root, _) = app();
    let (program, scene) = crate::application_scene_tests::tests::fixture();
    app.package.runtime.native = Some(program.clone());
    app.package.scene = scene.clone();
    app.package.input_actions = serde_json::from_value(json!([
        {"id":"input:move","keys":["KeyW"]},
        {"id":"input:old","keys":["KeyO"]},
        {"id":"input:new","keys":["KeyN"]}
    ]))
    .unwrap();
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
        None,
        None,
        Some(SaveConfiguration {
            root: root.clone(),
            game_id: "fixture:game".into(),
        }),
    )
    .unwrap();
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.native_worker = Some(worker);
    assert_eq!(app.action_for_key(&ai_game_platform_drivers::window::key_code(winit::keyboard::KeyCode::KeyN)), None);
    assert!(!app.enqueue_player_input("input:new", 1.));
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.application.persistence.in_flight.is_some());
    assert!(app.enqueue_player_input("input:old", 9.));
    app.interaction.hold("input:old", "input:old", 9.);
    app.interaction.hold("input:move", "input:move", 3.);
    until(&mut app, |a| a.tick == 0 && idle(a));
    assert!(app.application.schedule.paused());
    assert_eq!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["payload"]["activeSceneId"],
        "fixture:second"
    );
    assert!(!app.interaction.held("input:old"));
    assert!(
        app.interaction
            .pending
            .iter()
            .all(|i| i["action"] != "input:old")
    );
    assert_eq!(app.action_for_key(&ai_game_platform_drivers::window::key_code(winit::keyboard::KeyCode::KeyO)), None);
    assert_eq!(
        app.action_for_key(&ai_game_platform_drivers::window::key_code(winit::keyboard::KeyCode::KeyN))
            .as_deref(),
        Some("input:new")
    );
    assert!(
        app.package.runtime.native.as_ref().unwrap()["program"]["input_actions"]
            .get("input:new")
            .is_none(),
        "presentation metadata must not mutate the compiled source bundle"
    );
    let switched = app.application.persistence.receipts.back().unwrap();
    assert_eq!(switched["status"], "switched");
    assert_eq!(switched["cancelledInputs"][0]["action"], "input:old");
    assert_eq!(switched["cancelled"].as_array().unwrap().len(), 2);
    assert_eq!(std::fs::read_dir(&root).unwrap().count(), 0);
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 1 && idle(a));
    assert!(app.enqueue_player_input("input:new", 1.));
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 0 && idle(a));
    assert_ne!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["payload"]["activeSceneId"],
        "fixture:second"
    );
    drop(app);
    std::fs::remove_dir_all(root).unwrap();
}
const CODE: &str = r#"exports.movement={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({save:ctx.requestSave('campaign')});
 if(ctx.tick===1){
  const r=ctx.takePersistenceResult(ctx.getState().save);
  if(r?.outcome.status!=='saved')throw Error('missing save result');
  if(ctx.readInput('input:move')===1)ctx.requestLoad('campaign');
 }
 const n=ctx.readInput('input:move')||0;
 ctx.writeField('fixture:actor','instance:transform','/position/x',n);
}};"#;

fn app() -> (GameHost, PathBuf, mpsc::Receiver<()>) {
    app_with_code(CODE)
}
pub(crate) fn app_with_code(code: &str) -> (GameHost, PathBuf, mpsc::Receiver<()>) {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let root = std::env::temp_dir().join(format!(
        "r10-window-save-{}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos(),
        NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    fs::create_dir(&root).unwrap();
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    program["program"]["persistence"] = json!("native-persistence-mailbox/1");
    program["program"]["modules"][0]["code"] = json!(code);
    let package=serde_json::from_value(json!({
        "schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
        "project":{"id":"fixture:game","name":"Fixture","version":"1"},"scene":scene,
        "inputActions":[{"id":"input:move","keys":["KeyW"]}],
        "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":program}
    })).unwrap();
    let mut app = GameHost::new(package, PathBuf::new());
    let (sender, receiver) = mpsc::channel();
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
    app.native_worker = Some(worker);
    app.application.schedule.pause(Instant::now());
    app.interaction.audit.enable_capture();
    (app, root, receiver)
}
fn until(app: &mut GameHost, predicate: impl Fn(&GameHost) -> bool) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while !predicate(app) {
        assert!(Instant::now() < deadline, "window controller timed out");
        app.poll_native_window(INTERVAL).unwrap();
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn idle(app: &GameHost) -> bool {
    !app.native_worker.as_ref().unwrap().in_flight() && app.application.persistence.pending.is_empty()
}

#[test]
fn window_persistence_restores_input_and_clock_without_extra_tick() {
    let (mut app, root, _) = app();
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 1 && idle(a));
    assert_eq!(
        app.application.persistence.receipts.back().unwrap()["status"],
        "saved"
    );
    let saved_frontier = app.last_tick;
    for _ in 0..4 {
        app.poll_native_window(INTERVAL).unwrap();
    }
    assert_eq!(app.tick, 1);
    assert_eq!(app.last_tick, saved_frontier);
    let original_session = app.view.snapshot
        .as_ref()
        .map(ai_game_presentation::snapshot::Snapshot::header)
        .unwrap()["sessionId"]
        .clone();
    assert!(app.enqueue_player_input("input:move", 1.));
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.application.persistence.in_flight.is_some());
    assert_eq!(app.tick, 2);
    assert!(!app.native_worker.as_ref().unwrap().tick_in_flight());
    assert!(app.enqueue_player_input("input:move", 7.));
    assert_eq!(app.interaction.pending[0]["tick"], 2);
    let discarded = app.interaction.pending.clone();
    app.interaction.hold("input:move", "input:move", 3.);
    app.last_tick = Instant::now() - Duration::from_secs(10);
    let restore_start = Instant::now();
    until(&mut app, |a| a.tick == 1 && idle(a));
    assert!(app.last_tick >= restore_start);
    assert!(app.application.schedule.paused());
    assert_ne!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["sessionId"],
        original_session
    );
    let loaded = app.application.persistence.receipts.back().unwrap();
    assert_eq!(loaded["status"], "loaded");
    assert_eq!(loaded["cancelledInputs"], json!(discarded));
    assert_eq!(app.interaction.pending.len(), 1);
    assert_eq!(app.interaction.pending[0]["value"], 3.);
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 2 && idle(a));
    let audit = app.interaction.audit.report();
    assert_eq!(audit["accepted"], 3);
    assert_eq!(audit["applied"], 2);
    assert_eq!(audit["cancelled"], 1);
    assert!(app.interaction.pending.is_empty());
    assert!(app.native_submitted_inputs.is_empty());
    assert_eq!(app.application.persistence.receipts.len(), 2);
    let observed = app.view.snapshot.as_ref().unwrap().observe();
    let drawables = observed["payload"]["drawables"].as_array().unwrap();
    let actor = drawables
        .iter()
        .find(|v| v["objectId"] == "fixture:actor")
        .unwrap();
    assert_eq!(actor["transform2d"]["position"], json!([3., 0.]));
    app.close_native_window().unwrap();
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn window_persistence_close_drains_committed_save() {
    let (mut app, root, wakes) = app();
    app.application.schedule.step(false).unwrap();
    app.poll_native_window(INTERVAL).unwrap();
    wakes.recv_timeout(Duration::from_secs(5)).unwrap();
    app.poll_native_window(INTERVAL).unwrap(); // Tick receipt dispatches save.
    assert!(app.application.persistence.in_flight.is_some());
    wakes.recv_timeout(Duration::from_secs(5)).unwrap(); // Save committed, receipt unconsumed.
    app.begin_native_close(Instant::now()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while !app.poll_native_cancel().unwrap() {
        assert!(Instant::now() < deadline);
        std::thread::yield_now();
    }
    assert_eq!(app.tick, 1);
    assert_eq!(
        app.application.persistence.receipts.back().unwrap()["status"],
        "saved"
    );
    assert!(app.application.persistence.in_flight.is_none());
    assert!(app.native_worker.is_none());
    assert_eq!(
        app.application.close_receipt.as_ref().unwrap()["status"],
        "completed"
    );
    app.begin_native_close(Instant::now()).unwrap();
    assert_eq!(app.application.close_receipt.as_ref().unwrap()["ok"], true);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn window_persistence_cancel_queued_request_without_dispatch() {
    let (mut app, root, wakes) = app();
    app.application.schedule.step(false).unwrap();
    app.poll_native_window(INTERVAL).unwrap();
    wakes.recv_timeout(Duration::from_secs(5)).unwrap();
    app.poll_native_commits().unwrap();
    assert_eq!(app.application.persistence.pending.len(), 1);
    app.begin_native_close(Instant::now()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    while !app.poll_native_cancel().unwrap() {
        assert!(Instant::now() < deadline);
        std::thread::yield_now();
    }
    assert_eq!(
        app.application.persistence.receipts.back().unwrap()["code"],
        "NATIVE_SAVE_CANCELLED"
    );
    assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn player_scenes_ui_controller_replaces_held_focus_and_binding() {
    use ai_game_ui::interaction::{Input, Key};
    for target_ui in [true, false] {
        let (mut app, root, _) = app();
        let (program, scene) = crate::application_scene_tests::tests::ui_fixture(target_ui);
        app.package.runtime.native = Some(program.clone());
        app.package.scene = scene.clone();
        let mut worker = SimulationRunner::open(program, scene).unwrap();
        app.view.snapshot = worker.take_initial().map(Into::into);
        app.view.ui = crate::ui_context::UiContext::open::<crate::ui_files::UiFiles>(
            &worker.take_initial_ui().unwrap(),
            &app.asset_root,
            false,
        )
        .unwrap();
        app.native_worker = Some(worker);
        let ui = app.view.ui.as_mut().unwrap();
        let view = match ui {
            crate::ui_context::UiContext::V1(ui) => ui.paint_input().view,
            crate::ui_context::UiContext::V2(ui) => ui.paint_input().unwrap().view,
        };
        ui.presented(&view).unwrap();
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
        app.application.schedule.step(false).unwrap();
        until(&mut app, |a| {
            a.tick == 0
                && idle(a)
                && a.view.snapshot.as_ref().unwrap().header()["payload"]["activeSceneId"]
                    == "fixture:second"
        });
        assert!(!app.interaction.shift);
        if target_ui {
            let ui = app.view.ui.as_mut().unwrap();
            // A replacement UI receives input only after its own view is shown.
            let view = match ui {
                crate::ui_context::UiContext::V1(ui) => ui.paint_input().view,
                crate::ui_context::UiContext::V2(ui) => {
                    ui.paint_input().unwrap().view
                }
            };
            ui.presented(&view).unwrap();
            assert_eq!(
                ui.input(Input::KeyUp(Key::Enter)).unwrap().1,
                None,
                "old held key must not activate new UI"
            );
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
            assert_eq!(
                ui.input(Input::KeyUp(Key::Enter)).unwrap().1.as_deref(),
                Some("input:new")
            );
        } else {
            assert!(app.view.ui.is_none());
        }
        drop(app);
        std::fs::remove_dir_all(root).unwrap();
    }
}

// Production scheduled facade, with the same App input/receipt/recovery paths.
fn bind_independent(app: &mut GameHost) -> crate::dispatch_host::Control {
    let c = app
        .native_worker
        .as_mut()
        .unwrap()
        .activate_dispatch(app.tick, app.interaction.audit.clone())
        .unwrap();
    app.application.schedule.bind(c.clone());
    c
}
fn clean_dispatch_fixture(root: PathBuf) {
    let root = root.canonicalize().unwrap();
    assert!(root.starts_with(std::env::temp_dir().canonicalize().unwrap()));
    assert!(
        root.file_name()
            .unwrap()
            .to_str()
            .unwrap()
            .starts_with(&format!("r10-window-save-{}-", std::process::id()))
    );
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn scheduled_window_input_sdk_save_restore_and_close_use_host_owner() {
    let (mut app, root, _) = app();
    let c = bind_independent(&mut app);
    app.application.schedule.step(false).unwrap();
    // The SDK save completes while the window consumes nothing.
    let deadline = Instant::now() + Duration::from_secs(3);
    while c.report()["queuedDeliveries"] != 2 {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
    assert_eq!(app.tick, 0);
    until(&mut app, |a| a.tick == 1 && idle(a));
    assert_eq!(
        app.application.persistence.receipts.back().unwrap()["status"],
        "saved"
    );
    assert!(app.enqueue_player_input("input:move", 1.));
    app.interaction.hold("input:move", "input:move", 3.);
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| {
        a.application.persistence
            .receipts
            .back()
            .is_some_and(|r| r["status"] == "loaded")
    });
    assert_eq!(app.tick, 1);
    assert!(app.application.schedule.paused());
    assert!(app.interaction.pending.is_empty());
    assert_eq!(c.report()["pendingInputs"], 1);
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 2 && idle(a));
    assert_eq!(app.interaction.audit.report()["applied"], 2);
    assert!(app.enqueue_player_input("input:move", 4.));
    app.begin_native_close(Instant::now()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(3);
    while !app.poll_native_cancel().unwrap() {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
    let audit = app.interaction.audit.report();
    assert_eq!(audit["accepted"], 3);
    assert_eq!(audit["cancelled"], 1);
    assert_eq!(app.application.close_receipt.as_ref().unwrap()["ok"], true);
    drop(app);
    clean_dispatch_fixture(root);
}
#[test]
fn scheduled_window_failed_session_loads_explicitly_and_resumes_once() {
    let code = r#"exports.movement={onFixedUpdate(ctx){
      if(ctx.readInput('input:move')===9)throw Error('expected failure');
      if(ctx.tick===0)ctx.requestSave('campaign');
    }};"#;
    let (mut app, root, _) = app_with_code(code);
    let c = bind_independent(&mut app);
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 1 && idle(a));
    assert!(app.enqueue_player_input("input:move", 9.));
    app.application.schedule
        .resume(Instant::now(), &mut app.last_tick)
        .unwrap();
    until(&mut app, |a| a.application.replacement.failure().is_some());
    assert_eq!(app.tick, 1);
    assert!(app.application.schedule.paused());
    assert!(
        app.application.schedule
            .resume(Instant::now(), &mut app.last_tick)
            .is_err()
    );
    assert!(!app.enqueue_player_input("input:move", 0.));
    app.request_native_recovery().unwrap();
    until(&mut app, |a| a.application.replacement.failure().is_none());
    assert!(!app.application.schedule.paused());
    until(&mut app, |a| a.tick >= 2);
    c.pause();
    drop(app);
    clean_dispatch_fixture(root);
}

#[test]
fn scheduled_scene_replacement_retires_old_sdk_queue_before_new_tick() {
    let (mut app, root, _) = app();
    let (program, scene) = crate::application_scene_tests::tests::fixture();
    app.package.runtime.native = Some(program.clone());
    app.package.scene = scene.clone();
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
        None,
        None,
        Some(SaveConfiguration {
            root: root.clone(),
            game_id: "fixture:game".into(),
        }),
    )
    .unwrap();
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.native_worker = Some(worker);
    let c = bind_independent(&mut app);
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| {
        a.application.persistence
            .receipts
            .back()
            .is_some_and(|r| r["status"] == "switched")
    });
    assert_eq!(app.tick, 0);
    assert!(app.application.schedule.paused());
    assert_eq!(
        app.application.persistence.receipts.back().unwrap()["cancelled"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["payload"]["activeSceneId"],
        "fixture:second"
    );
    assert!(app.action_for_key(&ai_game_platform_drivers::window::key_code(winit::keyboard::KeyCode::KeyW)).is_some());
    app.application.schedule.step(false).unwrap();
    until(&mut app, |a| a.tick == 1 && idle(a));
    assert_eq!(c.report()["failed"], false);
    assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
    drop(app);
    clean_dispatch_fixture(root);
}

#[test]
fn cancellation_after_commit_preserves_input_and_rejects_other_or_stale_failures() {
    use ai_game_runtime::commit::{CommitIdentity, CommitKind};
    for mode in 0..6 {
        let (mut app, root, _) = app_with_code("exports.movement={onFixedUpdate(){}};");
        let initial = app
            .native_worker
            .as_ref()
            .unwrap()
            .initial_identity()
            .clone();
        app.native_commit_identity = Some(initial.clone());
        let mut identity = initial
            .next(
                &initial.session,
                &initial.execution_revision,
                1,
                CommitKind::Tick,
            )
            .unwrap();
        let cause = if mode == 1 {
            "SDK_EXECUTION_FAILED"
        } else {
            "SDK_EXECUTION_CANCELLED"
        };
        if mode == 2 {
            identity.session = "session:foreign".into();
        }
        if mode == 3 {
            identity.sequence += 1;
        }
        if mode == 4 {
            identity = CommitIdentity::initial(&initial.session, &initial.execution_revision, 0);
        }
        let mut rejection: Value = serde_json::from_str(&crate::delivery_budget::rejected(
            &identity,
            "tick",
            &json!({"code":cause,"detail":"execution cancelled before pose presentation"})
                .to_string(),
            0,
            false,
            None,
            vec![],
        ))
        .unwrap();
        rejection["inputRejections"] = json!([]);
        let error = rejection.to_string();
        let sequence = app.interaction.audit.accept("input:move", 1., 0, 0, "test");
        app.native_submitted_inputs =
            vec![json!({"action":"input:move","value":1.,"auditSequence":sequence})];
        if mode != 5 {
            app.request_native_cancel().unwrap();
        }
        let result = app.record_native_cancellation(&error);
        if mode == 0 {
            result.unwrap();
            assert_eq!(
                app.application.cancel_receipt.as_ref().unwrap()["unpublishedCommit"],
                rejection
            );
            assert_eq!(app.interaction.audit.report()["applied"], 1);
            assert_eq!(app.interaction.audit.report()["cancelled"], 0);
            assert_eq!(app.tick, 0, "no fabricated presented frame");
        } else {
            assert_eq!(result.unwrap_err(), error);
        }
        app.close_native_window().unwrap();
        identity_cleanup(app, root);
    }
}

#[test]
fn unfinished_refresh_cannot_install_a_valid_header_in_the_window() {
    for failed in [false, true] {
        let (mut app, root, _) = app_with_code("exports.movement={onFixedUpdate(){}};");
        let before = app.view.snapshot.as_ref().unwrap().observe();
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
        control.step().unwrap();
        app.view.snapshot = None;
        let deadline = Instant::now() + Duration::from_secs(5);
        let response = loop {
            if let Some(frame) = app.native_worker.as_mut().unwrap().poll().unwrap() {
                app.receive_native_frame(frame).unwrap();
            }
            if let Some(response) = app
                .native_worker
                .as_mut()
                .unwrap()
                .poll_projection_refresh()
                .unwrap()
            {
                break response;
            }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(1));
        };
        // Retain the previous visible picture while the real repair is pending;
        // a matching rejected result must neither install nor clear that picture.
        app.view.snapshot = Some(before.clone().into());
        let identity = response.identity;
        let snapshot = response.snapshot;
        let request = response.request;
        let mut pending = ai_game_presentation::frame::ProjectionRefresh {
            request,
            identity,
            snapshot,
            controller: None,
            pending_scene: Some(crate::projection_packet::Packet {
                prepared: None,
                display: None,
                parts: vec![],
                order: None,
                selected: false,
                attachments: None,
                observer: None,
            }),
        };
        let expected = if failed {
            pending.pending_scene = None;
            pending.snapshot = json!({"status":"failed","code":"NATIVE_DELIVERY_MESSAGE_BYTES"});
            ai_game_presentation::frame::stamp(&mut pending.snapshot, &pending.identity);
            "NATIVE_DELIVERY_MESSAGE_BYTES"
        } else {
            "NATIVE_REFRESH_SCENE_OWNER_REQUIRED"
        };
        assert_eq!(
            app.receive_projection_refresh(pending).unwrap_err(),
            expected
        );
        assert_eq!(app.view.snapshot.as_ref().unwrap().observe(), before);
        assert_eq!(app.tick, 0);
        identity_cleanup(app, root);
    }
}
