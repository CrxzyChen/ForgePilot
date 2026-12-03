use super::*;
use crate::package::PlayerPackage;
use crate::projection::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use std::sync::mpsc;

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn streamed_static_resources_leave_return_and_preserve_shared_owners() {
    use sha2::Digest;
    let root =
        PathBuf::from(std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").expect("artifact root"));
    fs::create_dir_all(&root).unwrap();
    let bytes = "v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n";
    fs::write(root.join("cell.obj"), bytes).unwrap();
    let hash = format!("{:x}", sha2::Sha256::digest(bytes));
    let key = static_mesh_gpu::versioned_key("cell.obj", &hash).unwrap();
    let snapshot = json!({"payload":{"drawables":[{"id":"neutral:draw","objectId":"neutral:actor","space":"3d","primitive":"mesh3d","visible":true,"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],"asset":{"id":"neutral:mesh","kind":"mesh","projectPath":"cell.obj","sourceHash":hash},"streamCell":{"version":"native-static-stream-cell/1","cell":"neutral:cell"}}],"cameras":[],"lights":[]}});
    let selected = snapshot_render_items(&snapshot).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    // An absent cell contributes no selected resource and issues no file request.
    renderer
        .inspect_scene_mut()
        .resources
        .retain_static_resources(&[]);
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .read_attempts,
        0
    );
    renderer
        .inspect_scene_mut()
        .resources
        .retain_static_resources(&selected);
    assert!(
        renderer
            .inspect_preparation()
            .load_mesh(&key, "cell.obj", &root, Some(&hash))
            .unwrap()
    );
    let payload = renderer.inspect_scene().static_gpu_payload_bytes().unwrap();
    assert!(payload > 0);
    let cold = renderer.inspect_scene().resources.gpu.static_resource_work;
    assert!(
        renderer
            .inspect_preparation()
            .load_mesh(&key, "cell.obj", &root, Some(&hash))
            .unwrap()
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .read_attempts,
        cold.read_attempts
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        1
    );
    let mut shared = selected.clone();
    if let crate::projection::draw::RenderItem::Mesh3D(mesh) = &mut shared[0] {
        Arc::make_mut(mesh).stream_cell = None;
    }
    renderer
        .inspect_scene_mut()
        .resources
        .retain_static_resources(&shared);
    assert_eq!(
        renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
        payload
    );
    // Reacquire the cell ownership, then leave with no global owner.
    renderer
        .inspect_scene_mut()
        .resources
        .retain_static_resources(&selected);
    renderer
        .inspect_scene_mut()
        .resources
        .retain_static_resources(&[]);
    assert_eq!(
        renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
        0
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .streamed_meshes_released,
        1
    );
    renderer
        .inspect_scene_mut()
        .resources
        .retain_static_resources(&selected);
    assert!(
        renderer
            .inspect_preparation()
            .load_mesh(&key, "cell.obj", &root, Some(&hash))
            .unwrap()
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        2
    );
    renderer
        .inspect_scene_mut()
        .resources
        .retain_static_resources(&[]);
    fs::write(root.join("cell.obj"), "invalid replacement").unwrap();
    renderer
        .inspect_scene_mut()
        .resources
        .retain_static_resources(&selected);
    assert!(
        renderer
            .inspect_preparation()
            .load_mesh(&key, "cell.obj", &root, Some(&hash))
            .is_err()
    );
    assert_eq!(
        renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
        0
    );
    let work = renderer.inspect_scene().resources.gpu.static_resource_work;
    renderer.release_presentation_resources();
    assert_eq!(
        renderer
            .inspect_scene()
            .owned_resource_gpu_payload_bytes()
            .unwrap(),
        0
    );
    fs::write(root.join("streamed-resource-result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","work":work,"payloadBytes":payload,"scope":"neutral static mesh actual GPU, cold/hot requests, shared ownership, unload/reentry, invalid version and retirement; no full-world streaming or cadence qualification"})).unwrap()).unwrap();
}

fn static_asset_and_owned_output_payload_scopes_keep_full_budget() {
    let package_path =
        PathBuf::from(std::env::var_os("AIGAME_SCENE_RESOURCE_PACKAGE").expect("compiled package"));
    let root = package_path.parent().unwrap().to_owned();
    let package: PlayerPackage = serde_json::from_slice(&fs::read(&package_path).unwrap()).unwrap();
    let program = package.runtime.native.as_ref().unwrap().clone();
    let mut worker =
        execution_host::SimulationRunner::open(program, package.scene.clone()).unwrap();
    let mut app = GameHost::new(package, root.clone());
    app.view.snapshot = worker.take_initial().map(Into::into);
    let (wake, ready) = mpsc::channel();
    let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
    let mut lane = crate::content::ReadLane::default();
    lane.wake = Some(Arc::new(move || {
        let _ = wake.send(());
    }));
    renderer.inspect_scene_mut().resources.content.mesh_reads = Some(lane);
    *app.render_output
        .as_mut()
        .unwrap()
        .server
        .inspect_renderer_mut() = Some(renderer);
    finish_render(&mut app, &ready, None);
    let renderer = app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .inspect_renderer_mut()
        .as_mut()
        .unwrap();
    assert_eq!(
        renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
        392
    );
    assert_eq!(renderer.inspect_scene().mesh_instances.payload_bytes(), 296);
    assert_eq!(
        renderer
            .inspect_scene()
            .owned_resource_gpu_payload_bytes()
            .unwrap(),
        688
    );
    renderer
        .inspect_scene_mut()
        .resources
        .gpu
        .static_mesh_budget = 392;
    assert_eq!(
        renderer.inspect_preparation().reserve_static_gpu_payload(0),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    renderer
        .inspect_scene_mut()
        .resources
        .gpu
        .static_mesh_budget = 688;
    assert!(
        renderer
            .inspect_preparation()
            .reserve_static_gpu_payload(0)
            .is_ok()
    );
    assert_eq!(
        renderer.inspect_preparation().reserve_static_gpu_payload(1),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    renderer.release_presentation_resources();
    assert_eq!(
        renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
        0
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .owned_resource_gpu_payload_bytes()
            .unwrap(),
        0
    );
    fs::write(root.join("gpu-payload-scopes-result.json"), serde_json::to_vec_pretty(&json!({
        "status":"PASS", "staticAssetBytes":392, "instanceBytes":296, "ownedResourceBytes":688,
        "narrowBudgetRejected":392, "exactOwnedBudgetAccepted":688, "oneExtraByteRejected":true,
        "releasedStaticBytes":0, "releasedOwnedBytes":0,
        "scope":"actual offscreen GPU and original native scene package; complete owned budget preserved; no physical VRAM or performance qualification"
    })).unwrap()).unwrap();
}

fn wait_until(app: &mut GameHost, done: impl Fn(&GameHost) -> bool) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while !done(app) {
        assert!(Instant::now() < deadline, "scene dispatch did not complete");
        app.poll_native_window(Duration::from_millis(16)).unwrap();
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn idle(app: &GameHost) -> bool {
    !app.native_worker.as_ref().unwrap().in_flight() && app.application.persistence.pending.is_empty()
}
fn render(app: &mut GameHost, capture: Option<&Path>) -> bool {
    let observed = app.view.snapshot.as_ref().unwrap().observe();
    let snapshot = &observed;
    let items = snapshot_render_items(snapshot).unwrap();
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .inspect_renderer_mut()
        .as_mut()
        .unwrap()
        .render(
            &items,
            snapshot_camera(snapshot, 256, 256),
            snapshot_scene3d(snapshot, 256, 256).unwrap(),
            &app.asset_root,
            capture,
        )
        .unwrap()
}
fn finish_render(app: &mut GameHost, ready: &mpsc::Receiver<()>, capture: Option<&Path>) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while !render(app, capture) {
        assert!(Instant::now() < deadline, "resource completion stalled");
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
    }
}
fn mesh_key(resource: &Value) -> String {
    static_mesh_gpu::versioned_key(
        resource["projectPath"].as_str().unwrap(),
        resource["sourceHash"].as_str().unwrap(),
    )
    .unwrap()
}

#[test]
#[ignore = "requires exported scene package and actual GPU; run check-r10-native-scene-resources.ts"]
fn native_scene_resource_commit_cancels_and_retains_across_100_switches() {
    let package_path =
        PathBuf::from(std::env::var_os("AIGAME_SCENE_RESOURCE_PACKAGE").expect("compiled package"));
    let root = package_path.parent().unwrap().to_owned();
    let package: PlayerPackage = serde_json::from_slice(&fs::read(&package_path).unwrap()).unwrap();
    let program = package.runtime.native.as_ref().unwrap().clone();
    let resources = program["resources"].as_array().unwrap();
    let shared = resources
        .iter()
        .find(|r| r["id"] == "fixture:shared")
        .unwrap()
        .clone();
    let old = resources
        .iter()
        .find(|r| r["id"] == "fixture:a-mesh")
        .unwrap()
        .clone();
    let shared_key = mesh_key(&shared);
    let old_key = mesh_key(&old);
    let mut worker =
        execution_host::SimulationRunner::open(program, package.scene.clone()).unwrap();
    let mut app = GameHost::new(package, root.clone());
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.native_worker = Some(worker);
    app.application.schedule.pause(Instant::now());
    let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
    assert!(
        renderer
            .inspect_preparation()
            .load_mesh(
                &shared_key,
                shared["projectPath"].as_str().unwrap(),
                &root,
                shared["sourceHash"].as_str()
            )
            .unwrap()
    );
    let shared_allocation = renderer.inspect_scene().resources.gpu.mesh_cache[&shared_key]
        .static_allocation
        .clone();
    let (wake, ready) = mpsc::channel();
    let mut lane = crate::content::ReadLane::default();
    lane.wake = Some(Arc::new(move || {
        let _ = wake.send(());
    }));
    // Hold a real old-scene decode across the commit boundary. Only the delay is
    // injected; delivery, GPU admission and cancellation use production code.
    let (release, released) = mpsc::channel();
    let (entered, started) = mpsc::channel();
    let load_root = root.clone();
    let old_source = old.clone();
    lane.poll(&old_key, move || {
        entered.send(()).unwrap();
        released.recv_timeout(Duration::from_secs(10)).unwrap();
        static_mesh_gpu::read_model(
            old_source["projectPath"].as_str().unwrap(),
            &load_root,
            old_source["sourceHash"].as_str(),
        )
    })
    .unwrap();
    started.recv_timeout(Duration::from_secs(5)).unwrap();
    renderer
        .inspect_scene_mut()
        .resources
        .gpu
        .static_resource_work
        .read_attempts += 1;
    renderer.inspect_scene_mut().resources.content.mesh_reads = Some(lane);
    *app.render_output
        .as_mut()
        .unwrap()
        .server
        .inspect_renderer_mut() = Some(renderer);
    assert!(!render(&mut app, None));
    let old_session = app.view.snapshot
        .as_ref()
        .map(ai_game_presentation::snapshot::Snapshot::header)
        .unwrap()["sessionId"]
        .clone();
    assert!(app.enqueue_player_input("input:scene", 2.));
    app.application.schedule.step(false).unwrap();
    wait_until(&mut app, |a| a.tick == 1 && idle(a));
    assert_eq!(
        app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["sessionId"],
        old_session
    );
    assert_eq!(
        app.application.persistence.receipts.back().unwrap()["code"],
        "NATIVE_SCENE_UNKNOWN"
    );
    assert_eq!(
        app.render_output
            .as_mut()
            .unwrap()
            .server
            .inspect_renderer()
            .as_ref()
            .unwrap()
            .inspect_scene()
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .cancelled,
        0
    );
    let mut released = Some(release);
    let mut reports = Vec::new();
    for cycle in 0..100 {
        let previous = app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .unwrap()["sessionId"]
            .clone();
        assert!(app.enqueue_player_input("input:scene", 1.));
        app.application.schedule.step(false).unwrap();
        wait_until(&mut app, |a| {
            a.tick == 0
                && idle(a)
                && a.view.snapshot.as_ref().unwrap().header()["sessionId"] != previous
        });
        assert!(app.application.schedule.paused());
        let target = if cycle % 2 == 0 {
            "fixture:b"
        } else {
            "fixture:a"
        };
        assert_eq!(
            app.view.snapshot
                .as_ref()
                .map(ai_game_presentation::snapshot::Snapshot::header)
                .unwrap()["payload"]["activeSceneId"],
            target
        );
        let receipt = app.application.persistence.receipts.back().unwrap().clone();
        assert_eq!(receipt["status"], "switched");
        assert_eq!(
            receipt["sceneResources"]["residentMeshes"], 1,
            "unreferenced GPU allocations must be reclaimed before redraw"
        );
        let renderer = app
            .render_output
            .as_mut()
            .unwrap()
            .server
            .inspect_renderer()
            .as_ref()
            .unwrap();
        assert!(Arc::ptr_eq(
            &shared_allocation,
            &renderer.inspect_scene().resources.gpu.mesh_cache[&shared_key].static_allocation
        ));
        if let Some(release) = released.take() {
            assert_eq!(receipt["sceneResources"]["meshReadsCancelled"], 1);
            assert_eq!(
                renderer
                    .inspect_scene()
                    .resources
                    .content
                    .mesh_reads
                    .as_ref()
                    .unwrap()
                    .work
                    .cancelled,
                1
            );
            assert!(
                !renderer
                    .inspect_scene()
                    .resources
                    .gpu
                    .mesh_cache
                    .contains_key(&old_key)
            );
            release.send(()).unwrap();
            ready.recv_timeout(Duration::from_secs(5)).unwrap();
        }
        let capture = root.join("final.png");
        finish_render(&mut app, &ready, (cycle == 99).then_some(capture.as_path()));
        let renderer = app
            .render_output
            .as_mut()
            .unwrap()
            .server
            .inspect_renderer()
            .as_ref()
            .unwrap();
        assert_eq!(renderer.inspect_scene().resources.gpu.mesh_cache.len(), 2);
        assert_eq!(
            renderer
                .inspect_scene()
                .resources
                .gpu
                .static_resource_work
                .gpu_uploads,
            cycle + 2
        );
        assert_eq!(
            renderer
                .inspect_scene()
                .resources
                .gpu
                .static_resource_work
                .decoded_models,
            cycle + 2
        );
        assert_eq!(
            renderer.inspect_scene().static_gpu_payload_bytes().unwrap(),
            392
        );
        reports.push(json!({"cycle":cycle+1,"scene":target,"receipt":receipt,"uploads":renderer.inspect_scene().resources.gpu.static_resource_work.gpu_uploads,"bytes":renderer.inspect_scene().static_gpu_payload_bytes().unwrap()}));
    }
    let captured = image::open(root.join("final.png")).unwrap().to_rgba8();
    let foreground = captured
        .pixels()
        .filter(|p| p.0[1] > 60 && p.0[1] > p.0[0])
        .count();
    assert!(foreground > 100, "expected visible green shared geometry");
    let renderer = app
        .render_output
        .as_mut()
        .unwrap()
        .server
        .inspect_renderer()
        .as_ref()
        .unwrap();
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .discarded,
        1
    );
    fs::write(root.join("scene-resources-result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","pid":std::process::id(),"cycles":reports,"foregroundPixels":foreground,"work":renderer.inspect_scene().resources.gpu.static_resource_work,"lane":renderer.inspect_scene().resources.content.mesh_reads.as_ref().unwrap().work,"scope":"actual native worker/window controller, offscreen GPU, delayed old decode; no OS input or process memory qualification"})).unwrap()).unwrap();
    // Extend the existing explicit-device case without altering its identities,
    // original assertions or the frozen generic ignored-test catalog.
    static_asset_and_owned_output_payload_scopes_keep_full_budget();
}

#[test]
#[ignore = "requires actual GPU and explicit artifact directory"]
fn native_scene_resource_identical_key_discards_old_error() {
    let root =
        PathBuf::from(std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").expect("artifact root"));
    fs::create_dir_all(&root).unwrap();
    let bytes = "v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n";
    fs::write(root.join("same.obj"), bytes).unwrap();
    use sha2::Digest;
    let hash = format!("{:x}", sha2::Sha256::digest(bytes));
    let key = static_mesh_gpu::versioned_key("same.obj", &hash).unwrap();
    let snapshot = json!({"payload":{"drawables":[{"id":"fixture:draw","objectId":"fixture:actor","space":"3d","primitive":"mesh3d","visible":true,"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],"asset":{"id":"fixture:same","kind":"mesh","projectPath":"same.obj","sourceHash":hash}}],"cameras":[],"lights":[]}});
    let items = snapshot_render_items(&snapshot).unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
    image::RgbaImage::from_pixel(2, 2, image::Rgba([20, 180, 100, 255]))
        .save(root.join("same.png"))
        .unwrap();
    let texture_hash = format!(
        "{:x}",
        sha2::Sha256::digest(fs::read(root.join("same.png")).unwrap())
    );
    let texture_key =
        static_texture_source::key("same.png", &texture_hash, wgpu::FilterMode::Nearest).unwrap();
    let texture_snapshot = json!({"payload":{"drawables":[{"id":"fixture:sprite","space":"2d","primitive":"sprite2d","visible":true,"filter":"nearest","tint":[1,1,1,1],"size":[1,1],"transform2d":{"position":[0,0]},"asset":{"id":"fixture:texture","projectPath":"same.png","sourceHash":texture_hash}}]}});
    let mut items = items;
    items.extend(snapshot_render_items(&texture_snapshot).unwrap());
    let (texture_wake, texture_ready) = mpsc::channel();
    let mut texture_lane = crate::content::ReadLane::default();
    texture_lane.wake = Some(Arc::new(move || {
        let _ = texture_wake.send(());
    }));
    texture_lane
        .poll(&texture_key, || Err("OLD_SCENE_TEXTURE_FAILURE".into()))
        .unwrap();
    texture_ready.recv_timeout(Duration::from_secs(5)).unwrap();
    renderer.inspect_scene_mut().resources.content.texture_reads = Some(texture_lane);
    let (wake, ready) = mpsc::channel();
    let mut lane = crate::content::ReadLane::default();
    lane.wake = Some(Arc::new(move || {
        let _ = wake.send(());
    }));
    lane.poll(&key, || Err("OLD_SCENE_FAILURE".into())).unwrap();
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    renderer.inspect_scene_mut().resources.content.mesh_reads = Some(lane);
    let cancelled = renderer
        .inspect_scene_mut()
        .replace_native_scene_resources(&items);
    assert_eq!(cancelled["meshReadsCancelled"], 1);
    assert_eq!(cancelled["textureReadsCancelled"], 1);
    assert!(
        !renderer
            .inspect_preparation()
            .load_mesh(&key, "same.obj", &root, Some(&hash))
            .unwrap()
    );
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(
        renderer
            .inspect_preparation()
            .load_mesh(&key, "same.obj", &root, Some(&hash))
            .unwrap()
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .discarded,
        1
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .content
            .mesh_reads
            .as_ref()
            .unwrap()
            .work
            .delivered,
        1
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        1
    );
    assert!(
        !renderer
            .inspect_preparation()
            .load_texture(
                &texture_key,
                "same.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&texture_hash)
            )
            .unwrap()
    );
    texture_ready.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(
        renderer
            .inspect_preparation()
            .load_texture(
                &texture_key,
                "same.png",
                wgpu::FilterMode::Nearest,
                &root,
                Some(&texture_hash)
            )
            .unwrap()
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .content
            .texture_reads
            .as_ref()
            .unwrap()
            .work
            .discarded,
        1
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .content
            .texture_reads
            .as_ref()
            .unwrap()
            .work
            .delivered,
        1
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_texture_work
            .gpu_uploads,
        1
    );
    fs::write(root.join("identical-key-result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","work":renderer.inspect_scene().resources.gpu.static_resource_work,"lane":renderer.inspect_scene().resources.content.mesh_reads.as_ref().unwrap().work,"textureWork":renderer.inspect_scene().resources.gpu.static_texture_work,"textureLane":renderer.inspect_scene().resources.content.texture_reads.as_ref().unwrap().work})).unwrap()).unwrap();
}
