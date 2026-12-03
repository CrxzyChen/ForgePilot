use crate::{ExecutionOwner, ui_context::UiContext};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

#[test]
fn player_projection_refresh_delivers_original_ui2_updates_after_full_repair() {
    let (bundle, scene) = fixture();
    let package=serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
        "project":{"id":"fixture:refresh-ui","name":"Refresh UI","version":"1"},"scene":scene,"inputActions":[],
        "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":bundle}})).unwrap();
    let mut app = crate::GameHost::new(package, ".".into());
    let mut worker = crate::execution_host::SimulationRunner::open(bundle, scene).unwrap();
    app.view.ui = UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().unwrap(),
        std::path::Path::new("."),
        true,
    )
    .unwrap();
    app.view.snapshot = worker.take_initial().map(Into::into);
    let control = worker
        .activate_dispatch(0, app.interaction.audit.clone())
        .unwrap();
    app.native_worker = Some(worker);
    app.application.schedule.bind(control.clone());
    control.stop_at(Some(3));
    control.resume().unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while control.report()["tick"] != 3 {
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    app.view.snapshot = None;
    while app.tick < 3 || app.native_projection_recovery.is_some() {
        app.poll_native_window(std::time::Duration::from_nanos(16_666_667))
            .unwrap();
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    let stats = serde_json::to_value(&app.native_projection_stats).unwrap();
    assert_eq!(stats["completed"], 1);
    assert_eq!(stats["uiUpdates"], 2);
    let ui = app.view.ui.as_mut().unwrap();
    ui.append(&mut vec![]).unwrap();
    let report = ui.report();
    let title = report["retained"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == "menu:title")
        .unwrap();
    assert_eq!(title["text"], "得分1");
    assert_eq!(app.tick, 3);
    app.close_native_window().unwrap();
}

pub(crate) fn fixture() -> (Value, Value) {
    let (mut bundle, mut scene) = crate::ui_projection_tests::fixture();
    let camera = json!({"zoom":1,"primary":true,"clearColor":"#000000"});
    bundle["program"]["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"render:camera2d","label":"Camera","fields":[
        {"name":"zoom","type":"number","default":1},{"name":"primary","type":"boolean","default":true},{"name":"clearColor","type":"color","default":"#000000"}]}));
    bundle["program"]["components"].as_array_mut().unwrap().push(json!([{"object":"actor:a","component":"instance:camera"},{"component_type":"render:camera2d","value":camera}]));
    scene["objects"][0]["components"]
        .as_array_mut()
        .unwrap()
        .push(
            json!({"id":"instance:camera","type":"render:camera2d","enabled":true,"data":camera}),
        );
    let mut document: Value =
        serde_json::from_str(bundle["ui"]["documents"][0]["text"].as_str().unwrap()).unwrap();
    document["version"] = json!("native-ui-document/2");
    document["font"] =
        json!({"face":"font:noto-sans-sc","missingFace":"reject","missingGlyph":"reject"});
    for node in document["nodes"].as_array_mut().unwrap() {
        node["text_style"] = if node["kind"] == "panel" {
            Value::Null
        } else {
            json!({"size":16,"align":"left"})
        };
        node["image"] = Value::Null;
        node["fixed_list"] = Value::Null;
    }
    let text = document.to_string();
    bundle["version"] = json!("native-player/15");
    bundle["rendering"] = json!({"version":"native-scene-render/1"});
    bundle["program"]["registry"]["schemaVersion"] = json!("native-registry/4");
    bundle["ui"]["version"] = json!("native-ui-bundle/3");
    bundle["ui"]["font"] = json!({"id":"font:noto-sans-sc","sha256":ai_game_text::font::FONT_SHA256,"bytes":ai_game_text::font::FONT_BYTES,"weight":400});
    bundle["ui"]["images"] = json!([]);
    let row = &mut bundle["ui"]["documents"][0];
    row["sha256"] = json!(format!("{:x}", Sha256::digest(text.as_bytes())));
    row["bytes"] = json!(text.len());
    row["text"] = json!(text);
    (bundle, scene)
}

#[test]
fn ordinary_player_app_close_retires_ui2_owner_and_glyph_leases() {
    let (bundle, scene) = fixture();
    let package = serde_json::from_value(json!({
        "schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
        "project":{"id":"fixture:ui-close","name":"UI close","version":"1"},"scene":scene,
        "inputActions":[],
        "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":bundle}
    })).unwrap();
    let mut app = crate::GameHost::new(package, std::path::PathBuf::from("."));
    let mut worker = crate::execution_host::SimulationRunner::open(bundle, scene).unwrap();
    app.view.ui = UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().unwrap(),
        std::path::Path::new("."),
        true,
    )
    .unwrap();
    app.native_worker = Some(worker);
    let mut frame = vec![];
    app.view.ui.as_mut().unwrap().append(&mut frame).unwrap();
    let leases: Vec<_> = frame
        .iter()
        .filter_map(|item| match item {
            crate::projection::draw::RenderItem::Sprite(sprite) => sprite
                .ui_raster
                .as_ref()
                .map(crate::ui_raster_v2::Source::weak),
            _ => None,
        })
        .collect();
    assert!(!leases.is_empty());
    assert!(leases.iter().all(crate::ui_raster_v2::WeakSource::alive));
    drop(frame);
    app.close_native_window().unwrap();
    assert!(app.application.is_closed());
    assert!(app.native_worker.is_none());
    assert!(
        app.view.ui.is_none(),
        "Closed GameHost still owns the UI2 view"
    );
    assert!(
        leases.iter().all(|lease| !lease.alive()),
        "Closed UI2 glyph cache still owns frame resources"
    );
    app.close_native_window().unwrap();
    let report = app.native_ui_retirement.as_ref().unwrap();
    assert_eq!(report["status"], "completed");
    assert_eq!(report["after"]["closed"], true);
    assert_eq!(report["after"]["glyphResidency"]["entries"], 0);
}

#[test]
fn ordinary_player15_worker_commits_reach_window_owner_and_idle_frames_reuse_paint() {
    let (bundle, scene) = fixture();
    let mut worker = crate::execution_host::SimulationRunner::open(bundle, scene).unwrap();
    let mut ui = UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().unwrap(),
        std::path::Path::new("."),
        true,
    )
    .unwrap()
    .unwrap();
    ui.append(&mut vec![]).unwrap();
    let built = ui.report()["paintNodesBuilt"].as_u64().unwrap();
    for tick in 0..122 {
        worker.submit(&[]).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
        let frame = loop {
            if let Some(frame) = worker.poll().unwrap() {
                break frame;
            }
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(std::time::Duration::from_millis(1));
        };
        assert_eq!(frame.reliable.ui.len(), usize::from(tick < 2));
        ui.commit(&frame.reliable.ui).unwrap();
        ui.append(&mut vec![]).unwrap();
        let report = ui.report();
        assert_eq!(report["paintNodesBuilt"], built + (tick + 1).min(2));
        let title = report["retained"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == "menu:title")
            .unwrap();
        assert_eq!(title["text"], format!("得分{}", tick.min(1)));
    }
    assert_eq!(ui.close().unwrap()["closed"], true);
}

#[test]
fn player15_rejects_mixed_versions_audio_unavailable_and_tampered_source() {
    let (bundle, scene) = fixture();
    ExecutionOwner::open(&bundle, &scene).unwrap();
    let mut bad = bundle.clone();
    bad["ui"]["version"] = json!("native-ui-bundle/2");
    assert!(
        ExecutionOwner::open(&bad, &scene)
            .err()
            .unwrap()
            .contains("NATIVE_UI_BUNDLE_VERSION")
    );
    for audio in [
        Value::Null,
        json!({"version":"native-audio-controls/1"}),
        json!({"version":"native-audio-controls/2"}),
    ] {
        let mut bad = bundle.clone();
        bad["program"]["audio"] = audio;
        assert!(
            ExecutionOwner::open(&bad, &scene)
                .err()
                .unwrap()
                .contains("NATIVE_AUDIO_V2_UNAVAILABLE")
        );
    }
    let mut bad = bundle.clone();
    bad.as_object_mut().unwrap().remove("ui");
    assert!(ExecutionOwner::open(&bad, &scene).is_err());
    let mut bad = bundle.clone();
    bad.as_object_mut().unwrap().remove("rendering");
    assert!(ExecutionOwner::open(&bad, &scene).is_err());
    let mut bad = bundle.clone();
    bad["program"]["registry"]["schemaVersion"] = json!("native-registry/3");
    assert!(ExecutionOwner::open(&bad, &scene).is_err());
    let mut bad = bundle.clone();
    bad["ui"]["documents"][0]["bytes"] = json!(1);
    assert!(
        ExecutionOwner::open(&bad, &scene)
            .err()
            .unwrap()
            .contains("NATIVE_UI_BUNDLE_HASH")
    );
    let mut bad = bundle.clone();
    bad["controller"] = Value::Null;
    assert!(ExecutionOwner::open(&bad, &scene).is_err());
    let mut bad = bundle.clone();
    bad["version"] = json!("native-player/13");
    assert!(ExecutionOwner::open(&bad, &scene).is_err());
    let mut bad = bundle;
    bad["program"]["registry"]["uiBindings"][0]["bindings"][0]["maxTextBytes"] = json!(65536);
    assert!(
        ExecutionOwner::open(&bad, &scene)
            .err()
            .unwrap()
            .contains("NATIVE_UI_STATE_REGISTRY")
    );
}

#[test]
fn player16_admits_exact_scene_versions_and_rejects_bad_nonentry_ui() {
    let (single, scene) = fixture();
    let mut bundle = single.clone();
    bundle["version"] = json!("native-player/16");
    bundle["scene_catalog"] = json!({"scene:next":{"native":single,"scene":scene}});
    ExecutionOwner::open(&bundle, &scene).unwrap();
    let (base, catalog) = ai_game_application::source::scenes::admit(&bundle, &scene).unwrap();
    assert_eq!(base["version"], "native-player/15");
    assert!(catalog.is_some());
    let mut bad = bundle.clone();
    bad["scene_catalog"]["scene:next"]["native"]["version"] = json!("native-player/13");
    assert!(
        ExecutionOwner::open(&bad, &scene)
            .err()
            .unwrap()
            .contains("NATIVE_SCENE_CATALOG_VERSION")
    );
    let mut bad = bundle.clone();
    bad["scene_catalog"]["scene:next"]["native"]["ui"]["documents"][0]["sha256"] =
        json!("0".repeat(64));
    assert!(
        ExecutionOwner::open(&bad, &scene)
            .err()
            .unwrap()
            .contains("NATIVE_UI_BUNDLE_HASH")
    );
    let mut bad = bundle.clone();
    bad["scene_catalog"]["scene:next"]["native"]["program"]["audio"] =
        json!({"version":"native-audio-controls/2"});
    assert!(
        ExecutionOwner::open(&bad, &scene)
            .err()
            .unwrap()
            .contains("NATIVE_AUDIO_V2_UNAVAILABLE")
    );
    let mut bad = bundle;
    bad["version"] = json!("native-player/14");
    assert!(
        ExecutionOwner::open(&bad, &scene)
            .err()
            .unwrap()
            .contains("NATIVE_SCENE_CATALOG_VERSION")
    );
}

#[test]
fn player15_failed_guest_tick_keeps_committed_ui_and_fails_session() {
    let (mut bundle, scene) = fixture();
    bundle["program"]["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){ctx.writeField('actor:a','instance:ui','/text','失败');throw Error('rollback')}};"
    );
    let mut player = ExecutionOwner::open(&bundle, &scene).unwrap();
    let before = player.ui.presentation(&player.input_declarations());
    assert!(player.step(&[]).is_err());
    assert!(player.ui.take().is_empty());
    assert_eq!(player.ui.presentation(&player.input_declarations()), before);
    assert!(player.step(&[]).is_err());
}

#[test]
fn player16_semantic_button_requests_scene_and_restores_committed_ui_save() {
    use ai_game_ui::interaction::Input;
    let (mut bundle, scene) = fixture();
    bundle["program"]["persistence"] = json!("native-persistence-mailbox/2");
    bundle["program"]["input_actions"] = json!({"input:start":"number"});
    bundle["ui"]["documents"][0]["bindings"] =
        json!([{"node":"menu:start","action":"input:start"}]);
    let mut target = bundle.clone();
    target["program"]["components"][0][1]["value"]["text"] = json!("下一场");
    let mut target_scene = scene.clone();
    target_scene["id"] = json!("scene:next");
    target_scene["objects"][0]["components"][0]["data"]["text"] = json!("下一场");
    bundle["program"]["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){if(ctx.readInput('input:start')===1)ctx.requestScene('scene:next')}};"
    );
    bundle["version"] = json!("native-player/16");
    bundle["scene_catalog"] = json!({"scene:next":{"native":target,"scene":target_scene}});
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../artifacts/r16-ui-delivery-v2-native-tests")
        .join(format!(
            "save-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    std::fs::create_dir_all(&root).unwrap();
    let mut player = ExecutionOwner::open(&bundle, &scene).unwrap();
    let mut ui = UiContext::open::<crate::ui_files::UiFiles>(
        &player.ui.presentation(&player.input_declarations()),
        &root,
        true,
    )
    .unwrap()
    .unwrap();
    ui.resize([1280, 720], 1.).unwrap();
    // This fixture has no renderer: acknowledge its captured view explicitly,
    // just as the ordinary render completion does after presentation.
    let view = match &mut ui {
        UiContext::V1(ui) => ui.paint_input().view,
        UiContext::V2(ui) => ui.paint_input().unwrap().view,
    };
    ui.presented(&view).unwrap();
    ui.input(Input::PointerDown([150., 200.])).unwrap();
    let (_, action) = ui.input(Input::PointerUp([150., 200.])).unwrap();
    assert_eq!(action.as_deref(), Some("input:start"));
    player
        .step(&[json!({"action":action.unwrap(),"value":1})])
        .unwrap();
    let requests = player.pending_persistence_requests();
    assert_eq!(requests.len(), 1);
    let before = player.session_identity().to_owned();
    assert_eq!(
        player
            .dispatch_persistence(
                None,
                "fixture:ui2",
                &before,
                &requests[0].id,
                &bundle,
                &scene
            )
            .unwrap()["status"],
        "switched"
    );
    assert_ne!(player.session_identity(), before);
    ui.close().unwrap();
    let mut ui = UiContext::open::<crate::ui_files::UiFiles>(
        &player.ui.presentation(&player.input_declarations()),
        &root,
        true,
    )
    .unwrap()
    .unwrap();
    ui.append(&mut vec![]).unwrap();
    assert_eq!(
        player.ui.presentation(&player.input_declarations())["state"][0][1]["text"],
        "下一场"
    );
    player
        .save_persistent(&root, "fixture:ui2", "campaign", "save:ui2")
        .unwrap();
    player.step(&[]).unwrap();
    ui.commit(&player.ui.take()).unwrap();
    assert_eq!(
        player.ui.presentation(&player.input_declarations())["state"][0][1]["text"],
        "得分0"
    );
    assert!(
        player
            .load_persistent(
                &root,
                "fixture:ui2",
                "campaign",
                "load:stale",
                &bundle,
                &scene
            )
            .err()
            .unwrap()
            .contains("NATIVE_SAVE_REVISION_CONFLICT")
    );
    let (active, active_scene) = player.active_source();
    assert_eq!(
        player
            .load_persistent(
                &root,
                "fixture:ui2",
                "campaign",
                "load:ui2",
                &active,
                &active_scene
            )
            .unwrap()["status"],
        "loaded"
    );
    ui.close().unwrap();
    let mut restored = UiContext::open::<crate::ui_files::UiFiles>(
        &player.ui.presentation(&player.input_declarations()),
        &root,
        true,
    )
    .unwrap()
    .unwrap();
    restored.append(&mut vec![]).unwrap();
    assert_eq!(
        player.ui.presentation(&player.input_declarations())["state"][0][1]["text"],
        "下一场"
    );
    restored.close().unwrap();
}

#[test]
fn player16_verification_reads_inactive_ui_image_and_rejects_hash_tamper() {
    use image::{ExtendedColorType, ImageEncoder};
    let (mut bundle, scene) = fixture();
    let mut target = bundle.clone();
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(&[255, 0, 0, 255], 1, 1, ExtendedColorType::Rgba8)
        .unwrap();
    let hash = format!("{:x}", Sha256::digest(&png));
    let mut document: Value =
        serde_json::from_str(target["ui"]["documents"][0]["text"].as_str().unwrap()).unwrap();
    let mut node = document["nodes"][1].clone();
    node["id"] = json!("menu:image");
    node["kind"] = json!("image");
    node["text"] = json!("");
    node["text_style"] = Value::Null;
    node["image"] = json!({"resource":"image:next","fit":"contain"});
    document["nodes"].as_array_mut().unwrap().push(node);
    let text = document.to_string();
    let row = &mut target["ui"]["documents"][0];
    row["sha256"] = json!(format!("{:x}", Sha256::digest(text.as_bytes())));
    row["bytes"] = json!(text.len());
    row["text"] = json!(text);
    target["ui"]["images"] = json!([{"id":"image:next","sha256":hash,"width":1,"height":1,"encodedBytes":png.len(),"decodedBytes":4}]);
    target["resources"] =
        json!([{"id":"image:next","kind":"image","projectPath":"next.png","sourceHash":hash}]);
    bundle["version"] = json!("native-player/16");
    bundle["scene_catalog"] = json!({"scene:next":{"native":target,"scene":scene}});
    ExecutionOwner::open(&bundle, &scene).unwrap();
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../artifacts/r16-ui-delivery-v2-native-tests")
        .join(format!(
            "image-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    std::fs::create_dir_all(&root).unwrap();
    assert!(super::verify_images(&bundle, &root).is_err());
    std::fs::write(root.join("next.png"), &png).unwrap();
    assert_eq!(super::verify_images(&bundle, &root).unwrap(), 1);
    assert_eq!(
        crate::native_audio_validation::validate(&bundle, &root).unwrap(),
        0
    );
    *png.last_mut().unwrap() ^= 1;
    std::fs::write(root.join("next.png"), &png).unwrap();
    assert!(super::verify_images(&bundle, &root).is_err());
    assert!(
        crate::native_controller_resources::verify_bundle(
            &root,
            &bundle,
            || ai_game_application::source::scenes::admit(&bundle, &scene).map(|(active, _)| active),
            Default::default()
        )
        .unwrap()
        .is_none()
    );
}

#[test]
fn ordinary_player_app_close_keeps_live_frame_lease_failure_terminal() {
    let (bundle, scene) = fixture();
    let package = serde_json::from_value(json!({
        "schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
        "project":{"id":"fixture:ui-close","name":"UI close","version":"1"},"scene":scene,
        "inputActions":[],
        "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":bundle}
    })).unwrap();
    let mut app = crate::GameHost::new(package, std::path::PathBuf::from("."));
    let mut worker = crate::execution_host::SimulationRunner::open(bundle, scene).unwrap();
    app.view.ui = UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().unwrap(),
        std::path::Path::new("."),
        true,
    )
    .unwrap();
    app.native_worker = Some(worker);
    let mut frame = vec![];
    app.view.ui.as_mut().unwrap().append(&mut frame).unwrap();
    assert!(!frame.is_empty());
    assert_eq!(
        app.close_native_window().unwrap_err(),
        "NATIVE_UI_GLYPH_LEASES_ACTIVE"
    );
    assert!(app.application.is_closed());
    assert!(app.native_worker.is_none());
    assert!(app.view.ui.is_none());
    let report = app.native_ui_retirement.as_ref().unwrap();
    assert_eq!(report["status"], "failed");
    assert!(report.get("after").is_none());
    drop(frame);
    assert_eq!(
        app.close_native_window().unwrap_err(),
        "NATIVE_UI_GLYPH_LEASES_ACTIVE"
    );
}

fn replacement_app(next_text: &str) -> crate::GameHost {
    let (mut bundle, scene) = fixture();
    bundle["program"]["persistence"] = json!("native-persistence-mailbox/2");
    let mut target = bundle.clone();
    target["program"]["modules"][0]["code"] = json!("exports.run={onFixedUpdate(ctx){}};");
    target["program"]["components"][0][1]["value"]["text"] = json!(next_text);
    let mut target_scene = scene.clone();
    target_scene["id"] = json!("scene:next");
    target_scene["objects"][0]["components"][0]["data"]["text"] = json!(next_text);
    bundle["program"]["modules"][0]["code"] =
        json!("exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestScene('scene:next')}};");
    bundle["version"] = json!("native-player/16");
    bundle["scene_catalog"] = json!({"scene:next":{"native":target,"scene":target_scene}});
    let package = serde_json::from_value(json!({
        "schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
        "project":{"id":"fixture:ui-replacement","name":"UI replacement","version":"1"},"scene":scene,
        "inputActions":[],
        "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":bundle}
    })).unwrap();
    let mut app = crate::GameHost::new(package, std::path::PathBuf::from("."));
    let mut worker = crate::execution_host::SimulationRunner::open(bundle, scene).unwrap();
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.view.ui = UiContext::open::<crate::ui_files::UiFiles>(
        &worker.take_initial_ui().unwrap(),
        std::path::Path::new("."),
        true,
    )
    .unwrap();
    app.native_worker = Some(worker);
    app.application.schedule.pause(std::time::Instant::now());
    app.application.schedule.step(false).unwrap();
    app
}

fn run_replacement(app: &mut crate::GameHost) -> Result<(), String> {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while app.application.persistence.receipts.is_empty() {
        assert!(
            std::time::Instant::now() < deadline,
            "replacement timed out"
        );
        app.poll_native_window(std::time::Duration::from_millis(16))?;
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    Ok(())
}

#[test]
fn r16_ui_replacement_records_old_owner_retirement_before_new_view() {
    let mut app = replacement_app("下一场");
    let mut frame = vec![];
    app.view.ui.as_mut().unwrap().append(&mut frame).unwrap();
    let leases: Vec<_> = frame
        .iter()
        .filter_map(|item| match item {
            crate::projection::draw::RenderItem::Sprite(sprite) => sprite
                .ui_raster
                .as_ref()
                .map(crate::ui_raster_v2::Source::weak),
            _ => None,
        })
        .collect();
    assert!(!leases.is_empty());
    drop(frame);
    run_replacement(&mut app).unwrap();
    assert!(leases.iter().all(|lease| !lease.alive()));
    assert!(!app.application.is_closed() && app.native_worker.is_some());
    let receipt = app.application.persistence.receipts.back().unwrap();
    assert_eq!(receipt["status"], "switched");
    assert_eq!(receipt["nativeUiRetirement"]["status"], "completed");
    assert_eq!(
        receipt["nativeUiRetirement"]["after"]["glyphResidency"],
        json!({"entries":0,"leasedEntries":0,"payloadBytes":0})
    );
    let ui = app.view.ui.as_mut().unwrap();
    ui.append(&mut vec![]).unwrap();
    assert!(
        ui.report()["retained"]
            .as_array()
            .unwrap()
            .iter()
            .any(|n| n["text"] == "下一场")
    );
    app.close_native_window().unwrap();
}

#[test]
fn r16_ui_replacement_external_lease_failure_is_terminal() {
    let mut app = replacement_app("下一场");
    let mut frame = vec![];
    app.view.ui.as_mut().unwrap().append(&mut frame).unwrap();
    assert!(!frame.is_empty());
    assert_eq!(
        run_replacement(&mut app).unwrap_err(),
        "NATIVE_UI_GLYPH_LEASES_ACTIVE"
    );
    assert!(
        app.view.ui.is_none(),
        "replacement installed despite failed old lease retirement"
    );
    assert_eq!(
        app.native_ui_retirement.as_ref().unwrap()["status"],
        "failed"
    );
    assert!(
        app.native_ui_retirement
            .as_ref()
            .unwrap()
            .get("after")
            .is_none()
    );
    assert!(
        app.application.persistence.receipts.is_empty(),
        "failed host must not publish successful replacement receipt"
    );
    drop(frame);
    assert_eq!(
        app.close_native_window().unwrap_err(),
        "NATIVE_UI_GLYPH_LEASES_ACTIVE"
    );
    assert!(app.application.is_closed() && app.native_worker.is_none());
}

#[test]
fn r16_ui_replacement_rejected_next_view_preserves_old_for_cleanup() {
    let mut app = replacement_app("\u{10ffff}");
    app.view.ui.as_mut().unwrap().append(&mut vec![]).unwrap();
    let before = app.view.ui.as_ref().unwrap().report();
    assert_eq!(
        run_replacement(&mut app).unwrap_err(),
        "NATIVE_UI_GLYPH_UNAVAILABLE"
    );
    assert_eq!(app.view.ui.as_ref().unwrap().report(), before);
    assert!(app.native_ui_retirement.is_none());
    assert!(app.application.persistence.receipts.is_empty());
    app.close_native_window().unwrap();
    assert_eq!(
        app.native_ui_retirement.as_ref().unwrap()["status"],
        "completed"
    );
}

#[test]
fn two_views_share_one_world_commit_and_gpu_present_independently() {
    use ai_game_presentation::{views::View,delivery::Channel,ui::context::PaintOwner};
    use std::{sync::Arc,time::{Instant,Duration},path::Path};
    let (program, scene)=fixture();
    let mut worker=crate::execution_host::SimulationRunner::open(program,scene).unwrap();
    let ui_source=worker.take_initial_ui().unwrap();
    let channel=Channel::new(worker.take_initial().unwrap().into(),
        worker.take_initial_controller().map(Arc::new),Arc::default(),Arc::new(||{})).unwrap();
    worker.take_initial_audio();
    let initial=channel.initial_capture().unwrap();
    let initial_bytes=serde_json::to_vec(&initial.snapshot).unwrap();
    let mut views=[View::default(),View::default()];
    assert_ne!(views[0].id(),views[1].id());
    let sizes=[[640,360],[480,270]];
    let scales=[1.,1.5];
    let root=std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../artifacts/engine-product/N11/views-device")
        .join(format!("{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
    std::fs::create_dir_all(&root).unwrap();
    let mut servers=[ai_game_rendering::RenderingServer::default(),ai_game_rendering::RenderingServer::default()];
    let mut painters: [Option<PaintOwner>;2]=[None,None];
    let mut hits=vec![];
    let mut observations=vec![];
    for i in 0..2 {
        let view=&mut views[i];
        view.ui=UiContext::open::<crate::ui_files::UiFiles>(&ui_source,Path::new("."),true).unwrap();
        view.resize(sizes[i],scales[i]).unwrap();
        view.accept_visual(initial.clone()).unwrap();
        let captured=view.prepare_ui().unwrap().unwrap();
        assert!(view.visible_commit().is_none(),"Preparation cannot authorize input");
        let mut items=vec![];
        captured.append(&mut painters[i],&mut items).unwrap();
        let hit=painters[i].as_ref().unwrap().view().unwrap();
        servers[i].initialize_offscreen(sizes[i][0],sizes[i][1],false).unwrap();
        servers[i].install_shared(initial.controller.clone(),initial.versions.clone());
        let path=root.join(format!("view-{i}.png"));
        let execution=servers[i].render_frame(&initial.snapshot,&items,initial.identity.tick,
            Path::new("."),Some(&path),||None,false,||None).unwrap();
        assert!(execution.rendered.unwrap());
        let pixels=image::open(&path).unwrap().to_rgba8();
        assert_eq!([pixels.width(),pixels.height()],sizes[i]);
        assert!(pixels.pixels().filter(|p| *p!=pixels.get_pixel(0,0)).count()>30);
        drop(items);
        view.presented(&hit,Some(&initial.identity)).unwrap();
        assert_eq!(view.visible_commit(),Some(&initial.identity));
        hits.push(hit);
        observations.push(json!({"viewport":sizes[i],"scale":scales[i],"adapter":format!("{:?}",servers[i].adapter_info()),
            "ui":view.ui.as_ref().unwrap().report(),"resources":servers[i].resource_observation()}));
    }
    assert!(Arc::ptr_eq(views[0].captured().unwrap(),views[1].captured().unwrap()));
    assert!(views[0].snapshot.as_ref().unwrap().shares_header(views[1].snapshot.as_ref().unwrap()));
    assert_eq!(views[1].presented(&hits[0],Some(&initial.identity)).unwrap_err(),"NATIVE_UI_VIEW_OWNER");
    assert_ne!(views[0].viewport(),views[1].viewport());
    // Only the sole simulation owner advances. Both Views receive the same resulting capture.
    worker.submit(&[]).unwrap();
    let deadline=Instant::now()+Duration::from_secs(5);
    let mut frame=loop {
        if let Some(frame)=worker.poll().unwrap(){ break frame; }
        assert!(Instant::now()<deadline); std::thread::yield_now();
    };
    let mut preparation=ai_game_presentation::projection::prepare::Owner::default();
    frame.materialize_in(Some(&mut preparation)).unwrap();
    assert_eq!(frame.identity.tick,initial.identity.tick+1);
    for view in &mut views { view.ui.as_mut().unwrap().commit(&frame.reliable.ui).unwrap(); }
    let reliable_rows=frame.reliable.ui.clone();
    assert!(!reliable_rows.is_empty());
    channel.publish(&mut frame,1).unwrap();
    assert!(channel.initial_capture().is_err());
    assert_eq!(frame.reliable.ui,reliable_rows,"Visual publication must not consume reliable UI");
    let next=channel.take_for(Some(&frame.identity)).unwrap().unwrap();
    for view in &mut views {
        view.accept_visual(next.clone()).unwrap();
        assert!(view.accept_visual(initial.clone()).is_err());
    }
    assert_eq!(serde_json::to_vec(&initial.snapshot).unwrap(),initial_bytes);
    assert!(Arc::ptr_eq(views[0].captured().unwrap(),views[1].captured().unwrap()));
    // A local resize advances only one layout's displayed version; the sibling remains intact.
    use ai_game_ui::interaction::{Input,Key};
    assert!(views[0].ui.as_mut().unwrap().input(Input::KeyDown { key: Key::Tab, shift: false }).unwrap().1.is_none());
    views[0].ui.as_mut().unwrap().input(Input::KeyUp(Key::Tab)).unwrap();
    views[0].resize([800,450],1.).unwrap();
    servers[0].resize(winit::dpi::PhysicalSize::new(800,450));
    let mut items=vec![];
    views[0].prepare_ui().unwrap().unwrap().append(&mut painters[0],&mut items).unwrap();
    let resized=painters[0].as_ref().unwrap().view().unwrap();
    assert!(resized.version()>hits[0].version());
    servers[0].invalidate_draws();
    servers[0].install_shared(next.controller.clone(),next.versions.clone());
    servers[0].replace_ui(&items);
    let execution=servers[0].render_frame(&next.snapshot,&items,next.identity.tick,Path::new("."),
        Some(&root.join("view-0-resized.png")),||None,false,||None).unwrap();
    assert!(execution.rendered.unwrap());
    drop(items);
    views[0].presented(&resized,Some(&next.identity)).unwrap();
    assert_eq!(views[0].ui.as_ref().unwrap().report()["focus"],"menu:start");
    assert!(views[1].ui.as_ref().unwrap().report()["focus"].is_null());
    assert_eq!(views[0].presented(&hits[0],Some(&initial.identity)).unwrap_err(),"NATIVE_UI_VIEW_ORDER");
    assert_eq!(views[1].visible_commit(),Some(&initial.identity));
    worker.close().unwrap();
    channel.retire();
    for i in 0..2 {
        servers[i].invalidate_draws();
        servers[i].retire(); servers[i].retire_ui();
        servers[i].replace_ui(&[]);
        let retired=painters[i].take().unwrap().close().unwrap();
        assert_eq!(retired["glyphResidency"]["entries"],0);
        views[i].ui.as_mut().unwrap().painted(retired);
        drop(views[i].ui.take().unwrap().close().unwrap());
    }
    std::fs::write(root.join("receipt.json"),serde_json::to_vec_pretty(&json!({
        "status":"PASS","worlds":1,"ticksAdvanced":1,"viewFixedBytes":std::mem::size_of::<View>(),"resultAgeMicros":views[0].result_age(Instant::now()).map(|age|age.as_micros()),"views":observations,"sharedCapture":true,
        "staleView":"NATIVE_UI_VIEW_OWNER","staleDisplayedVersion":"NATIVE_UI_VIEW_ORDER",
        "scope":"Actual sole simulation worker, ordinary View/UI preparation and RenderingServer offscreen GPU captures; no window/input/performance qualification"})).unwrap()).unwrap();
}

#[cfg(test)]
mod accessibility_tests {
    use super::*;
    #[test]
    fn accessibility_keyboard_reveal_requests_paint_before_new_hit_authority() {
        use crate::native_display_schedule::{Decision, Schedule};
        use ai_game_ui::interaction::{Input, Key};
        use sha2::{Digest, Sha256};
        let (mut bundle, scene) = super::fixture();
        let row = &mut bundle["ui"]["documents"][0];
        let mut doc: serde_json::Value = serde_json::from_str(row["text"].as_str().unwrap()).unwrap();
        let nodes = doc["nodes"].as_array_mut().unwrap();
        let button = nodes.iter().find(|n| n["kind"] == "button").unwrap().clone();
        let mut list = button.clone();
        list["id"] = json!("accessibility:list"); list["parent"] = serde_json::Value::Null;
        list["kind"] = json!("panel"); list["text"] = json!(""); list["text_style"] = serde_json::Value::Null;
        list["anchors_min"] = json!([0,0]); list["anchors_max"] = json!([0,0]);
        list["offsets"] = json!([24,230,500,350]); list["clip_children"] = json!(true);
        list["fixed_list"] = json!({"row_height":40}); nodes.push(list);
        for i in 0..10 {
            let mut n = button.clone(); n["id"] = json!(format!("accessibility:row-{i}"));
            n["parent"] = json!("accessibility:list"); n["text"] = json!(format!("Row {i}"));
            n["anchors_min"] = json!([0,0]); n["anchors_max"] = json!([1,0]); n["offsets"] = json!([0,0,0,0]);
            nodes.push(n);
        }
        let text=doc.to_string(); row["sha256"]=json!(format!("{:x}",Sha256::digest(text.as_bytes())));
        row["bytes"]=json!(text.len()); row["text"]=json!(text);
        bundle["program"]["registry"]["uiBindings"][0]["staticTextBytes"]=json!(doc["nodes"].as_array().unwrap().iter().filter(|n|n["id"]!="menu:title").map(|n|n["text"].as_str().unwrap().len()).sum::<usize>());
        let package=serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
            "project":{"id":"fixture:a11y-demand","name":"UI demand","version":"1"},"scene":scene,"inputActions":[],
            "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":bundle}})).unwrap();
        let mut app=crate::GameHost::new(package,".".into());
        let mut worker=crate::execution_host::SimulationRunner::open(bundle,scene).unwrap();
        app.view.ui=crate::ui_context::UiContext::open::<crate::ui_files::UiFiles>(&worker.take_initial_ui().unwrap(),std::path::Path::new("."),true).unwrap();
        fn present(app:&mut crate::GameHost) {
            let ui=app.view.ui.as_mut().unwrap();
            let crate::ui_context::PaintFrame::V2(input,_) = ui.paint_frame().unwrap() else {panic!("UI2")};
            ui.presented(&input.view).unwrap();
        }
        present(&mut app);
        // Focus the first list row using the already-presented semantic tree.
        let tree=app.view.ui.as_ref().unwrap().accessibility().unwrap();
        app.view.ui.as_mut().unwrap().accessible_focus(&ai_game_core::accessibility::Request {
            owner:tree.owner,revision:tree.revision,target:"accessibility:row-0".into(),action:ai_game_core::accessibility::Action::Focus,
        }).unwrap();
        for i in 1..10 {
            app.native_display_schedule=Schedule::default();
            let now=std::time::Instant::now();
            assert_eq!(app.native_display_schedule.decision(now,true,false),Decision::Idle);
            let old=app.view.ui.as_ref().unwrap().accessibility().unwrap();
            assert!(app.route_native_ui(Input::KeyDown{key:Key::Tab,shift:false}).unwrap());
            app.route_native_ui(Input::KeyUp(Key::Tab)).unwrap();
            assert_eq!(app.native_display_schedule.decision(now,true,false),Decision::Request);
            assert_eq!(app.view.ui.as_ref().unwrap().accessibility().unwrap().revision,old.revision,
                "Prepared scrolling cannot publish hit authority before presentation");
            present(&mut app);
            assert_eq!(app.view.ui.as_ref().unwrap().report()["focus"],format!("accessibility:row-{i}"));
        }
        let tree=app.view.ui.as_ref().unwrap().accessibility().unwrap();
        assert!(tree.nodes.iter().any(|n|n.id=="accessibility:row-9"));
        assert!(!tree.nodes.iter().any(|n|n.id=="accessibility:row-0"));
        assert_eq!(app.tick,0,"View input does not advance authoritative simulation");
    }
}

