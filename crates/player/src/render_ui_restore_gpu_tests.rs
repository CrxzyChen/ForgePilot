//! Actual device resources across the real RenderOwner replacement boundary.
//! Saved world receipts use the ordinary persistence fixture; UI uses neutral
//! admitted UI2 source. This is not live-window performance qualification.
use super::*;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

fn ui(text: &str, size: u32) -> crate::ui_context::UiContext {
    let document = json!({"version":"native-ui-document/2",
        "font":{"face":"font:noto-sans-sc","missingFace":"reject","missingGlyph":"replacement"},
        "nodes":[{"id":"label","parent":null,"kind":"label","anchors_min":[0,0],"anchors_max":[0,0],
            "offsets":[12,12,300,80],"visible":true,"enabled":true,"clip_children":false,
            "text":text,"text_style":{"size":size,"align":"left"},"image":null,"fixed_list":null}]})
    .to_string();
    let program = json!({"ui":{"version":"native-ui-bundle/3","entry":"ui:restore",
        "documents":[{"id":"ui:restore","bytes":document.len(),"sha256":format!("{:x}",Sha256::digest(document.as_bytes())),
            "text":document,"bindings":[],"stateBindings":[]}],
        "font":{"id":"font:noto-sans-sc","sha256":ai_game_text::font::FONT_SHA256,
            "bytes":ai_game_text::font::FONT_BYTES,"weight":400},"images":[]},
        "program":{"input_actions":{},"registry":{"schemaVersion":"native-registry/3",
            "uiBindings":[{"id":"ui:restore","staticTextBytes":text.len(),"bindings":[]}]}},
        "resources":[],"state":[]});
    let mut ui = crate::ui_context::UiContext::open::<crate::ui_files::UiFiles>(&program, Path::new("."), true)
        .unwrap()
        .unwrap();
    ui.resize([320, 180], 1.).unwrap();
    ui
}

fn context(snapshot: Value, ui: &mut crate::ui_context::UiContext) -> Frame {
    Frame {
        tick: snapshot["tick"].as_u64().unwrap(),
        snapshot: Some(snapshot.into()),
        update: None,
        invalidations: 0,
        visible: true,
        smoke_ready: true,
        applied_inputs: 0,
        ui: Some(ui.paint_frame().unwrap()),
        host_cpu: Duration::ZERO,
        queued: Instant::now(),
        viewport: PhysicalSize::new(320, 180),
    }
}

fn fixture(name: &str) -> (GameHost, PathBuf, State, ai_game_presentation::frame::PersistenceReceipt) {
    let (mut host, save_root, _) = crate::native_persistence_window::tests::app_with_code(
        "exports.movement={onFixedUpdate(){}};",
    );
    let saved =
        crate::native_persistence_window::tests::identity_receipt(&mut host, "save:ui", false);
    assert_eq!(saved.receipt["status"], "saved");
    host.commit_native_persistence(saved).unwrap();
    let restored =
        crate::native_persistence_window::tests::identity_receipt(&mut host, "load:ui", true);
    assert_eq!(restored.receipt["status"], "loaded");
    let mut state = host.make_render_state();
    *state.output.server.inspect_renderer_mut() =
        Some(pollster::block_on(Renderer::offscreen(320, 180)).unwrap());
    assert_ne!(
        state
            .output
            .server
            .inspect_renderer()
            .as_ref()
            .unwrap()
            .inspect_graphics()
            .adapter_info
            .device_type,
        wgpu::DeviceType::Cpu
    );
    let out =
        PathBuf::from(std::env::var_os("AIGAME_UI_RESTORE_TRANSFER_ARTIFACTS").unwrap()).join(name);
    fs::create_dir_all(&out).unwrap();
    // Keep the real save directory for the neutral worker, independently of GPU artifacts.
    fs::write(
        out.join("fixture.json"),
        serde_json::to_vec_pretty(&json!({"saveRoot":save_root,
        "from":state.render_snapshot.as_ref().unwrap().header(),"to":restored.identity}))
        .unwrap(),
    )
    .unwrap();
    (host, save_root, state, restored)
}

fn capture(state: &mut State, snapshot: &Value, path: &Path) -> Vec<u8> {
    let renderer = state.output.server.inspect_renderer_mut().as_mut().unwrap();
    assert!(
        renderer
            .render(
                &state.ui_items,
                snapshot_camera(snapshot, 320, 180),
                snapshot_scene3d(snapshot, 320, 180).unwrap(),
                Path::new("."),
                Some(path)
            )
            .unwrap()
    );
    let bytes = fs::read(path).unwrap();
    let image = image::load_from_memory(&bytes).unwrap().into_rgba8();
    let background = image.get_pixel(0, 0);
    assert!(
        image.pixels().filter(|pixel| *pixel != background).count() > 30,
        "fixture must draw real glyphs"
    );
    bytes
}

fn replace(
    state: &mut State,
    receipt: ai_game_presentation::frame::PersistenceReceipt,
    old_ui: crate::ui_context::UiContext,
) -> (Value, Value) {
    let mut transaction = ai_game_application::replacement::Replacement::default();
    let ticket = transaction.begin(&receipt, true).unwrap();
    let Message::Replacement(ticket, receipt, retired, paint) =
        state.replace_scene(ticket, receipt).unwrap()
    else {
        panic!("replacement completion");
    };
    transaction.rendered(&ticket, &receipt).unwrap();
    assert_eq!(
        retired, 0,
        "replacement did not free the retained GPU entries"
    );
    assert!(!state.context_ready && state.context_identity.is_none());
    assert!(
        state.render_snapshot.is_none()
            && state.ui_items.is_empty()
            && state.output.server.inspect_draws().is_none()
    );
    assert!(state.ui_painter.is_none());
    let paint = paint.unwrap();
    assert_eq!(paint["paintClosed"], true);
    assert_eq!(paint["glyphResidency"]["entries"], 0);
    assert_eq!(
        paint["glyphResidency"]["leasedEntries"].as_u64().unwrap(),
        0
    );
    let mut old_ui = old_ui;
    old_ui.painted(paint.clone());
    let closed = old_ui.close().unwrap();
    assert_eq!(closed["closed"], true);
    transaction.installed(&ticket).unwrap();
    (receipt.snapshot.unwrap(), paint)
}

fn retire(state: State) -> State {
    // Exercise the actual render thread's finally path, not a manually imitated clear.
    let owner = RenderOwner::start(state, Arc::new(|| {})).unwrap();
    let state = owner.join().unwrap();
    assert!(state.work.retired);
    assert!(state.fatal_error.is_none());
    let renderer = state.output.server.inspect_renderer().as_ref().unwrap();
    assert!(
        renderer
            .inspect_scene()
            .resources
            .content
            .ui_texture_sources
            .is_empty()
    );
    assert!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .texture_cache
            .is_empty()
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .owned_resource_gpu_payload_bytes()
            .unwrap(),
        0
    );
    state
}

fn cleanup(mut host: GameHost, save_root: PathBuf) {
    host.close_native_window().unwrap();
    drop(host);
    let absolute = save_root.canonicalize().unwrap();
    let temporary = std::env::temp_dir().canonicalize().unwrap();
    assert!(absolute.starts_with(&temporary) && absolute != temporary);
    fs::remove_dir_all(absolute).unwrap();
}

#[test]
#[ignore = "actual GPU: RenderOwner UI restore transfer, immutable identity and budgets"]
fn replacement_transfers_admitted_ui_textures_without_upload_or_old_cpu_leases() {
    let (host, save_root, mut state, receipt) = fixture("transfer");
    let out = PathBuf::from(std::env::var_os("AIGAME_UI_RESTORE_TRANSFER_ARTIFACTS").unwrap())
        .join("transfer");
    let before_snapshot = state.render_snapshot.as_ref().unwrap().observe();
    let mut old_ui = ui("中文", 24);
    state
        .apply_context(context(before_snapshot.clone(), &mut old_ui))
        .unwrap();
    let cold = capture(&mut state, &before_snapshot, &out.join("before.png"));
    let weak: Vec<_> = state
        .ui_items
        .iter()
        .filter_map(|item| match item {
            RenderItem::Sprite(s) => s.ui_raster.as_ref().map(crate::ui_raster_v2::Source::weak),
            _ => None,
        })
        .collect();
    assert!(!weak.is_empty() && weak.iter().all(crate::ui_raster_v2::WeakSource::alive));
    let renderer = state.output.server.inspect_renderer().as_ref().unwrap();
    let uploaded = renderer.inspect_scene().resources.gpu.ui_texture_work;
    let textures: BTreeSet<_> = renderer
        .inspect_scene()
        .resources
        .content
        .ui_texture_sources
        .keys()
        .cloned()
        .collect();
    let payload = renderer
        .inspect_scene()
        .owned_resource_gpu_payload_bytes()
        .unwrap();
    assert!(uploaded.uploads > 0 && payload > 0);
    let (next_snapshot, _) = replace(&mut state, receipt, old_ui);
    assert!(
        weak.iter().all(|v| !v.alive()),
        "old CPU owners must actually expire"
    );
    let renderer = state.output.server.inspect_renderer_mut().as_mut().unwrap();
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .content
            .ui_texture_sources
            .keys()
            .cloned()
            .collect::<BTreeSet<_>>(),
        textures
    );
    let held = renderer
        .inspect_scene()
        .owned_resource_gpu_payload_bytes()
        .unwrap();
    assert!(
        held >= uploaded.uploaded_bytes,
        "retained textures remain charged"
    );
    let old_budget = renderer.inspect_scene().resources.gpu.static_mesh_budget;
    renderer
        .inspect_scene_mut()
        .resources
        .gpu
        .static_mesh_budget = held;
    assert_eq!(
        renderer
            .inspect_preparation()
            .reserve_static_gpu_payload(1)
            .unwrap_err(),
        "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED"
    );
    renderer
        .inspect_scene_mut()
        .resources
        .gpu
        .static_mesh_budget = old_budget;
    let mut next_ui = ui("中文", 24);
    state
        .apply_context(context(next_snapshot.clone(), &mut next_ui))
        .unwrap();
    let warm = capture(&mut state, &next_snapshot, &out.join("after.png"));
    assert_eq!(
        cold, warm,
        "same admitted UI must preserve actual GPU output"
    );
    let renderer = state.output.server.inspect_renderer_mut().as_mut().unwrap();
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .ui_texture_work
            .uploads,
        uploaded.uploads
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .ui_texture_work
            .uploaded_bytes,
        uploaded.uploaded_bytes
    );
    assert!(
        renderer
            .inspect_scene()
            .resources
            .content
            .ui_texture_sources
            .values()
            .all(crate::ui_raster_v2::WeakSource::alive)
    );
    let source = state
        .ui_items
        .iter()
        .find_map(|item| match item {
            RenderItem::Sprite(s) => s.ui_raster.clone(),
            _ => None,
        })
        .unwrap();
    assert_eq!(
        crate::ui_raster_v2::load(
            &mut renderer.inspect_preparation(),
            &source,
            "foreign",
            wgpu::FilterMode::Linear
        )
        .unwrap_err(),
        "NATIVE_UI_TEXTURE_IDENTITY"
    );
    assert_eq!(
        crate::ui_raster_v2::load(
            &mut renderer.inspect_preparation(),
            &source,
            source.key(),
            wgpu::FilterMode::Nearest
        )
        .unwrap_err(),
        "NATIVE_UI_TEXTURE_IDENTITY"
    );
    drop(source);
    let state = retire(state);
    next_ui.painted(state.ui_paint_retirement.clone().unwrap());
    assert_eq!(next_ui.close().unwrap()["closed"], true);
    cleanup(host, save_root);
}

#[test]
#[ignore = "actual GPU: changed UI pruning and terminal retirement without a new context"]
fn replacement_retires_changed_ui_and_closes_retained_textures_without_new_context() {
    for variant in ["changed", "empty", "no-context"] {
        let name = variant;
        let (host, save_root, mut state, receipt) = fixture(name);
        let out = PathBuf::from(std::env::var_os("AIGAME_UI_RESTORE_TRANSFER_ARTIFACTS").unwrap())
            .join(name);
        let snapshot = state.render_snapshot.as_ref().unwrap().observe();
        let mut old_ui = ui("中文", 24);
        state
            .apply_context(context(snapshot.clone(), &mut old_ui))
            .unwrap();
        capture(&mut state, &snapshot, &out.join("before.png"));
        let old: BTreeSet<_> = state
            .output
            .server
            .inspect_renderer()
            .as_ref()
            .unwrap()
            .inspect_scene()
            .resources
            .content
            .ui_texture_sources
            .keys()
            .cloned()
            .collect();
        let uploads = state
            .output
            .server
            .inspect_renderer()
            .as_ref()
            .unwrap()
            .inspect_scene()
            .resources
            .gpu
            .ui_texture_work
            .uploads;
        let (snapshot, _) = replace(&mut state, receipt, old_ui);
        if variant != "no-context" {
            let mut next = ui(if variant == "changed" { "AB" } else { "" }, 32);
            state
                .apply_context(context(snapshot.clone(), &mut next))
                .unwrap();
            if variant == "changed" {
                capture(&mut state, &snapshot, &out.join("changed.png"));
            } else {
                let renderer = state.output.server.inspect_renderer_mut().as_mut().unwrap();
                assert!(
                    renderer
                        .render(
                            &state.ui_items,
                            snapshot_camera(&snapshot, 320, 180),
                            snapshot_scene3d(&snapshot, 320, 180).unwrap(),
                            Path::new("."),
                            None
                        )
                        .unwrap()
                );
            }
            let renderer = state.output.server.inspect_renderer().as_ref().unwrap();
            if variant == "changed" {
                assert!(
                    renderer
                        .inspect_scene()
                        .resources
                        .gpu
                        .ui_texture_work
                        .uploads
                        > uploads
                );
            } else {
                assert_eq!(
                    renderer
                        .inspect_scene()
                        .resources
                        .gpu
                        .ui_texture_work
                        .uploads,
                    uploads
                );
                assert!(
                    renderer
                        .inspect_scene()
                        .resources
                        .content
                        .ui_texture_sources
                        .is_empty()
                );
            }
            assert!(old.iter().all(|key| {
                !renderer
                    .inspect_scene()
                    .resources
                    .gpu
                    .texture_cache
                    .contains_key(key)
            }));
            let state = retire(state);
            next.painted(state.ui_paint_retirement.clone().unwrap());
            assert_eq!(next.close().unwrap()["closed"], true);
        } else {
            assert!(!state.context_ready && state.ui_painter.is_none());
            let state = retire(state);
            assert_eq!(state.ui_retired_entries, Some(old.len()));
        }
        cleanup(host, save_root);
    }
}
