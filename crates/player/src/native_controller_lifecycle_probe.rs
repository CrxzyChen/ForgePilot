//! Bounded diagnostic using the actual Worker, GameHost persistence commit and GPU consumer.
//! Offscreen captures are evidence for lifecycle correctness, not window performance.
use crate::GameHost;
use crate::Renderer;
use crate::execution_host::SaveConfiguration;
use crate::execution_host::SimulationRunner;
use crate::package::PlayerPackage;
use serde_json::{Value, json};
use std::{
    path::Path,
    sync::Arc,
    time::{Duration, Instant},
};
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_LIFECYCLE_INVALID".into()
}
fn drain(app: &mut GameHost) -> Result<(), String> {
    let until = Instant::now() + Duration::from_secs(30);
    while app.native_worker.as_ref().unwrap().in_flight() {
        app.poll_native_commits()?;
        if Instant::now() > until {
            return Err("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_WORKER_TIMEOUT".into());
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    Ok(())
}
fn tick(app: &mut GameHost, inputs: &[Value]) -> Result<(), String> {
    app.native_worker.as_mut().unwrap().submit(inputs)?;
    drain(app)
}
fn persist(app: &mut GameHost, id: &str, slot: &str, load: bool) -> Result<Value, String> {
    app.native_worker
        .as_mut()
        .unwrap()
        .submit_persistence(id, slot, load)?;
    drain(app)?;
    app.application.persistence
        .receipts
        .back()
        .cloned()
        .ok_or_else(invalid)
}
fn checkpoint(root: &Path, game: &str, slot: &str) -> Result<Value, String> {
    let r = ai_game_storage::container::execute::<crate::persistence::Context>(
        Some(root),
        game,
        &[json!({"requestId":"audit:checkpoint","slot":slot,"operation":"read","tick":0})],
    )?;
    if r[0]["status"] != "loaded" {
        return Err(invalid());
    }
    let data = r[0]["data"].clone();
    if data["physicsCheckpoint"]["version"] != "native-physics-transfer/1" {
        return Err("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_FULL_SOLVER_CHECKPOINT_REQUIRED".into());
    }
    Ok(data)
}
fn draw(app: &mut GameHost, capture: Option<&Path>) -> Result<Value, String> {
    let observed = app.view.snapshot.as_ref().ok_or_else(invalid)?.observe();
    ai_game_rendering::diagnostics::controller_lifecycle::draw(
        &mut app.render_output.as_mut().unwrap().server,
        &observed,
        &app.asset_root,
        app.tick,
        capture,
    )
}
pub(crate) fn observe(
    package: PlayerPackage,
    root: &Path,
    request: &Value,
    output: &Path,
) -> Result<Value, String> {
    if request == &json!({"version":"engine-player-late-publication/1"}) {
        return observe_late_publication(package, root);
    }
    if request == &json!({"version":"engine-player-candidate-retirement/1"}) {
        return observe_retirement(package, root, output);
    }
    if request != &json!({"ticks":600,"savedTick":480}) {
        return Err(invalid());
    }
    let parent = output.parent().ok_or_else(invalid)?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let storage = parent.join("save-slots");
    std::fs::create_dir(&storage).map_err(|e| e.to_string())?;
    let bundle = package.runtime.native.as_ref().ok_or_else(invalid)?;
    let cold = Arc::new(
        crate::native_controller_resources::verify_bundle(
            root,
            bundle,
            || {
                ai_game_application::source::scenes::admit(bundle, &package.scene)
                    .map(|(active, _)| active)
            },
            package.runtime.resource_limits(),
        )?
        .ok_or_else(invalid)?,
    );
    let mut worker = SimulationRunner::open_with_controller_observation(
        bundle.clone(),
        package.scene.clone(),
        None,
        None,
        Some(SaveConfiguration {
            root: storage.clone(),
            game_id: package.project.id.clone(),
        }),
        Some(cold.clone()),
    )?;
    let mut app = GameHost::new(package, root.to_owned());
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .install_frame(worker.take_initial_controller().map(std::sync::Arc::new));
    app.view.ui = crate::ui_context::UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().ok_or_else(invalid)?,
        &app.asset_root,
        crate::ui_configuration::observe_from_environment()?,
    )?;
    app.native_worker = Some(worker);
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .install_controller(Some(cold.clone()));
    app.save_root = Some(storage.clone());
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .initialize_offscreen(1280, 720, false)?;
    if app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .adapter_info()
        .unwrap()
        .device_type
        == wgpu::DeviceType::Cpu
    {
        return Err("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_HARDWARE_REQUIRED".into());
    }
    let mut rows = vec![draw(&mut app, None)?];
    for _ in 0..480 {
        tick(&mut app, &[])?;
    }
    for _ in 0..4 {
        draw(&mut app, None)?;
    }
    rows.push(draw(&mut app, Some(&parent.join("saved480.png")))?);
    let saved_projection = app.view.snapshot.clone();
    let saved = persist(&mut app, "save:480", "saved480", false)?;
    if saved["status"] != "saved" || app.tick != 480 {
        return Err(invalid());
    }
    let saved_checkpoint = checkpoint(&storage, &app.package.project.id, "saved480")?;
    let saved_session = app.view.snapshot
        .as_ref()
        .map(ai_game_presentation::snapshot::Snapshot::header)
        .unwrap()["sessionId"]
        .clone();
    for _ in 480..600 {
        tick(&mut app, &[])?;
    }
    rows.push(draw(&mut app, None)?);
    let original = persist(&mut app, "save:original600", "original600", false)?;
    if original["status"] != "saved" {
        return Err(invalid());
    }
    let original_checkpoint = checkpoint(&storage, &app.package.project.id, "original600")?;
    let loaded = persist(&mut app, "load:480", "saved480", true)?;
    if loaded["status"] != "loaded"
        || app.tick != 480
        || app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["sessionId"]
            == saved_session
    {
        return Err(invalid());
    }
    for _ in 0..4 {
        draw(&mut app, None)?;
    }
    rows.push(draw(&mut app, Some(&parent.join("restored480.png")))?);
    let png_equal = std::fs::read(parent.join("saved480.png")).map_err(|e| e.to_string())?
        == std::fs::read(parent.join("restored480.png")).map_err(|e| e.to_string())?;
    if !png_equal {
        let detail = json!({"status":"FAIL","code":"NATIVE_CONTROLLER_PLAYER_LIFECYCLE_RESTORE_PIXELS_DIFFER",
            "rows":rows,"savedProjection":saved_projection,"restoredProjection":app.view.snapshot});
        std::fs::write(
            parent.join("restore-pixels-failure.json"),
            serde_json::to_vec(&detail).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        return Err("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_RESTORE_PIXELS_DIFFER".into());
    }
    for _ in 480..600 {
        tick(&mut app, &[])?;
    }
    let resumed = persist(&mut app, "save:resumed600", "resumed600", false)?;
    if resumed["status"] != "saved" {
        return Err(invalid());
    }
    let resumed_checkpoint = checkpoint(&storage, &app.package.project.id, "resumed600")?;
    if original_checkpoint != resumed_checkpoint {
        return Err("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_CONTINUATION_DIFFERS".into());
    }
    rows.push(draw(&mut app, None)?);
    for command in [2, 1] {
        tick(
            &mut app,
            &[json!({"action":"fixture:lifecycle","value":command})],
        )?;
        if app.application.persistence.pending.len() != 1 {
            return Err("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_SDK_INTENT_MISSING".into());
        }
        app.dispatch_native_persistence()?;
        drain(&mut app)?;
        if app.application.persistence.receipts.back().unwrap()["status"] != "switched" || app.tick != 0
        {
            return Err(invalid());
        }
        rows.push(draw(&mut app, None)?);
    }
    let presentation = app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .controller_presentation_report()
        .ok_or_else(invalid)?;
    if presentation["work"]["coldVertexUploads"] != 4 || presentation["scopeChanges"] != 3 {
        return Err("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_COLD_REUSE_FAILED".into());
    }
    let adapter = app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .adapter_info()
        .unwrap()
        .clone();
    let mut report = json!({"version":"native-controller-player-lifecycle/1","rows":rows,"saved":saved,"loaded":loaded,
        "savedCheckpoint":saved_checkpoint,"originalCheckpoint":original_checkpoint,"resumedCheckpoint":resumed_checkpoint,
        "actualRestoredPngBytesEqual":png_equal,"actualCompleteContinuationEqual":true,"controllerResources":cold.report,
        "presentation":presentation,"adapter":{"name":adapter.name,"deviceType":format!("{:?}",adapter.device_type),"backend":format!("{:?}",adapter.backend)},"sceneReceipts":app.application.persistence.receipts,
        "scope":"Actual normal compiler14; Worker physical save/load and SDK scene mailbox through GameHost commit; same device/version GPU consumer and main/shadow offscreen captures. No window timing, pixel-reference or performance qualification."});
    app.close_native_window()?;
    report["close"] =
        json!({"workerFinished":app.native_worker.as_ref().is_none_or(|w|w.is_finished())});
    report["residentOutputsAfterClose"] = json!(
        app.render_output
            .as_mut()
            .unwrap()
            .server
            .controller_output_count()
    );
    drop(app);
    drop(cold);
    Ok(report)
}

fn arm(app: &mut GameHost) -> Result<Instant, String> {
    // Preserve normal 1/2/4 presentation cadence. An unchanged/held frame is
    // actually drawn before trying the next display frame; never force a pose.
    for _ in 0..4 {
        let observed = app.view.snapshot.as_ref().ok_or_else(invalid)?.observe();
        let snapshot = &observed;
        let output = app.render_output.as_mut().unwrap();
        if let Some(deadline) =
            ai_game_rendering::diagnostics::controller_lifecycle::arm(&mut output.server, snapshot)?
        {
            return Ok(deadline);
        }
        draw(app, None)?;
    }
    Err(format!(
        "NATIVE_CANDIDATE_PROBE_PENDING_REQUIRED:tick={},frame={}",
        app.tick,
        app.render_output.as_mut().unwrap().server.draw_frame()
    ))
}
fn retired(app: &mut GameHost, deadline: Instant) -> Value {
    ai_game_rendering::diagnostics::controller_lifecycle::retired(
        &mut app.render_output.as_mut().unwrap().server,
        deadline,
    )
}
fn observe_late_publication(package: PlayerPackage, root: &Path) -> Result<Value, String> {
    let bundle = package.runtime.native.as_ref().ok_or_else(invalid)?;
    let cold = Arc::new(
        crate::native_controller_resources::verify_bundle(
            root,
            bundle,
            || {
                ai_game_application::source::scenes::admit(bundle, &package.scene)
                    .map(|(active, _)| active)
            },
            package.runtime.resource_limits(),
        )?
        .ok_or_else(invalid)?,
    );
    let mut worker = SimulationRunner::open_with_controller(
        bundle.clone(),
        package.scene.clone(),
        None,
        None,
        None,
        Some(cold.clone()),
    )?;
    let mut app = GameHost::new(package, root.to_owned());
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .install_frame(worker.take_initial_controller().map(std::sync::Arc::new));
    app.view.ui = crate::ui_context::UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().ok_or_else(invalid)?,
        root,
        crate::ui_configuration::observe_from_environment()?,
    )?;
    app.native_worker = Some(worker);
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .install_controller(Some(cold));
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .initialize_offscreen(1280, 720, true)?;
    if app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .adapter_info()
        .unwrap()
        .device_type
        == wgpu::DeviceType::Cpu
    {
        return Err("NATIVE_LATE_PUBLICATION_HARDWARE_REQUIRED".into());
    }
    draw(&mut app, None)?;
    let old_frame = app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .controller_frame()
        .unwrap()
        .frame
        .clone();
    tick(&mut app, &[])?;
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    let observer = std::thread::spawn(move || {
        crate::renderer_diagnostics::Port::default().request(|r| tx.send(r).map_err(|_| ()))
    });
    let request = rx
        .recv_timeout(Duration::from_secs(1))
        .map_err(|e| e.to_string())?;
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .observe_controller_gpu(request);
    arm(&mut app)?;
    let source = &app.view.snapshot;
    let mut cases = ai_game_rendering::diagnostics::controller_lifecycle::late_publication(
        &mut app.render_output.as_mut().unwrap().server,
        old_frame,
        || {
            observer
                .join()
                .map_err(|_| "NATIVE_LATE_PUBLICATION_QUERY_PANIC".to_owned())?
        },
        || source.as_ref().unwrap().observe(),
    )?;
    // Complete the draw whose candidate was manually published above before
    // advancing the presentation cadence to another candidate.
    draw(&mut app, None)?;
    for _ in 0..4 {
        tick(&mut app, &[])?;
    }
    arm(&mut app)?;
    cases.push(
        ai_game_rendering::diagnostics::controller_lifecycle::collect_ready(
            &mut app.render_output.as_mut().unwrap().server,
        )?,
    );
    draw(&mut app, None)?;
    for _ in 0..4 {
        tick(&mut app, &[])?;
    }
    let deadline = arm(&mut app)?;
    cases.push(
        ai_game_rendering::diagnostics::controller_lifecycle::detach_ready(
            &mut app.render_output.as_mut().unwrap().server,
            deadline,
        )?,
    );
    draw(&mut app, None)?;
    for _ in 0..4 {
        tick(&mut app, &[])?;
    }
    let deadline = arm(&mut app)?;
    cases.push(
        ai_game_rendering::diagnostics::controller_lifecycle::expire_ready(
            &mut app.render_output.as_mut().unwrap().server,
            deadline,
        )?,
    );
    let adapter = app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .adapter_info()
        .unwrap()
        .clone();
    app.close_native_window()?;
    if app.native_worker.is_some()
        || app
            .render_output
            .as_mut()
            .unwrap()
            .server
            .has_controller_presentation()
        || !app
            .render_output
            .as_mut()
            .unwrap()
            .server
            .controller_output_count()
            .eq(&0)
    {
        return Err("NATIVE_LATE_PUBLICATION_CLOSE_INCOMPLETE".into());
    }
    cases.push(
        json!({"id":"failed-owner-closes-with-no-worker-or-controller-output","status":"PASS"}),
    );
    Ok(
        json!({"version":"engine-player-late-publication/1","status":"PASS","cases":cases,
        "adapter":{"name":adapter.name,"backend":format!("{:?}",adapter.backend)},
        "scope":"Actual GPU completion, validated publication and failure retirement; diagnostic-only device waits, not ordinary input/frame timing."}),
    )
}

fn observe_retirement(package: PlayerPackage, root: &Path, output: &Path) -> Result<Value, String> {
    let parent = output.parent().ok_or_else(invalid)?;
    let storage = parent.join("retirement-slots");
    std::fs::create_dir(&storage).map_err(|e| e.to_string())?;
    let bundle = package.runtime.native.as_ref().ok_or_else(invalid)?;
    let cold = Arc::new(
        crate::native_controller_resources::verify_bundle(
            root,
            bundle,
            || {
                ai_game_application::source::scenes::admit(bundle, &package.scene)
                    .map(|(active, _)| active)
            },
            package.runtime.resource_limits(),
        )?
        .ok_or_else(invalid)?,
    );
    let mut worker = SimulationRunner::open_with_controller_observation(
        bundle.clone(),
        package.scene.clone(),
        None,
        None,
        Some(SaveConfiguration {
            root: storage.clone(),
            game_id: package.project.id.clone(),
        }),
        Some(cold.clone()),
    )?;
    let mut app = GameHost::new(package, root.to_owned());
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .install_frame(worker.take_initial_controller().map(std::sync::Arc::new));
    if {
        let frame = app
            .render_output
            .as_ref()
            .unwrap()
            .server
            .controller_frame()
            .unwrap();
        frame.frame.actors(&cold.version(&frame.catalog)?.palette)?
    } != 32
    {
        return Err(invalid());
    }
    app.view.ui = crate::ui_context::UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().ok_or_else(invalid)?,
        root,
        crate::ui_configuration::observe_from_environment()?,
    )?;
    app.native_worker = Some(worker);
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .install_controller(Some(cold.clone()));
    app.save_root = Some(storage);
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .initialize_offscreen(1280, 720, false)?;
    if app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .adapter_info()
        .unwrap()
        .device_type
        == wgpu::DeviceType::Cpu
    {
        return Err("NATIVE_CANDIDATE_PROBE_HARDWARE_REQUIRED".into());
    }
    draw(&mut app, None)?;
    persist(&mut app, "save:initial", "initial", false)?;
    tick(&mut app, &[])?;
    let resize_deadline = arm(&mut app)?;
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .resize(winit::dpi::PhysicalSize::new(640, 360));
    if app.render_output.as_mut().unwrap().server.deadline() != Some(resize_deadline) {
        return Err("NATIVE_CANDIDATE_RESIZE_IDENTITY".into());
    }
    let resized = draw(&mut app, Some(&parent.join("resized.png")))?;
    let mut cases = vec![
        json!({"id":"pending-geometry-survives-resize-without-tick-replay","status":"PASS","draw":resized}),
    ];
    tick(&mut app, &[])?;
    let old = arm(&mut app)?;
    let session = app.view.snapshot
        .as_ref()
        .map(ai_game_presentation::snapshot::Snapshot::header)
        .unwrap()["sessionId"]
        .clone();
    let loaded = persist(&mut app, "load:initial", "initial", true)?;
    if loaded["status"] != "loaded"
        || app.tick != 0
        || app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["sessionId"]
            == session
    {
        return Err(invalid());
    }
    let restore = retired(&mut app, old);
    cases.push(json!({"id":"load-retires-unconsumed-old-candidate-before-new-world","status":restore["status"],"detail":restore}));
    if cases.last().unwrap()["status"] == "PASS" {
        draw(&mut app, None)?;
        tick(&mut app, &[])?;
        let old = arm(&mut app)?;
        tick(&mut app, &[json!({"action":"fixture:lifecycle","value":2})])?;
        app.dispatch_native_persistence()?;
        drain(&mut app)?;
        if app
            .render_output
            .as_mut()
            .unwrap()
            .server
            .controller_frame()
            .is_some()
        {
            return Err("NATIVE_CANDIDATE_BASIC_REQUIRED".into());
        }
        let basic = retired(&mut app, old);
        cases.push(json!({"id":"basic-scene-does-not-inherit-old-candidate-timeout","status":basic["status"],"detail":basic}));
        if cases.last().unwrap()["status"] == "PASS" {
            draw(&mut app, None)?;
            tick(&mut app, &[json!({"action":"fixture:lifecycle","value":1})])?;
            app.dispatch_native_persistence()?;
            drain(&mut app)?;
            let returned = draw(&mut app, None)?;
            tick(&mut app, &[])?;
            arm(&mut app)?;
            let work = app
                .render_output
                .as_mut()
                .unwrap()
                .server
                .controller_work()
                .unwrap();
            if work.cold_vertex_uploads != 4 {
                return Err("NATIVE_CANDIDATE_COLD_REUSE".into());
            }
            app.close_native_window()?;
            let closed = app
                .render_output
                .as_mut()
                .unwrap()
                .server
                .has_controller_presentation()
                .eq(&false)
                && app
                    .render_output
                    .as_mut()
                    .unwrap()
                    .server
                    .controller_output_count()
                    .eq(&0);
            cases.push(json!({"id":"new-scene-presents-and-close-drops-pending-owner","status":if closed{"PASS"}else{"FAIL"},"returned":returned,"work":work}));
        }
    }
    let status = if cases.len() == 4 && cases.iter().all(|c| c["status"] == "PASS") {
        "PASS"
    } else {
        "FAIL"
    };
    app.close_native_window()?;
    Ok(
        json!({"version":"engine-player-candidate-retirement/1","status":status,"cases":cases,"actors":32,"parts":4,
        "scope":"Actual GPU/worker/GameHost persistence and geometry owner, offscreen resize; old deadline injected after replacement, not physical GPU failure or ordinary window timing."}),
    )
}
