use super::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use serde_json::{Value, json};
#[test]
#[ignore = "actual GPU and frozen neutral water fixture; explicit output root"]
fn water_rings_freeze_expire_resize_retire_and_variant_residency() {
    let root = std::path::PathBuf::from(std::env::var("AIGAME_INTERACTION_EVIDENCE").unwrap());
    let workspace = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let base: Value = serde_json::from_slice(
        &std::fs::read(workspace.join("artifacts/water-surface-20261026/neutral-full.json"))
            .unwrap(),
    )
    .unwrap();
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(480, 270)).unwrap();
    let mut images = vec![];
    let mut bindings_warm = None;
    for (name, tick, enabled) in [
        ("base", 30, false),
        ("ring", 30, true),
        ("paused", 30, true),
        ("expanded", 65, true),
        ("expired", 130, true),
    ] {
        let mut s = base.clone();
        s["tick"] = json!(tick);
        if enabled {
            let d = &mut s["payload"]["drawables"][0];
            d["waterInteraction"] = json!({"version":"native-water-interaction/1","startTick":10,"durationTicks":120,"radius":0.6,"speed":3,"strength":0.8,"foam":1,"surfaceY":0.025,"maxImpulses":4});
            d["waterImpulses"] = json!([{"settings":d["waterInteraction"],"origin":[0,2]}]);
        }
        r.configure_scene_output(Some(&s)).unwrap();
        let mut scene = snapshot_scene3d(&s, 480, 270).unwrap();
        scene.ambient_and_intensity[2] = 0.;
        let items = snapshot_render_items(&s).unwrap();
        let path = root.join(format!("{name}.png"));
        assert!(
            r.render(
                &items,
                snapshot_camera(&s, 480, 270),
                scene,
                &workspace,
                Some(&path)
            )
            .unwrap()
        );
        if let Some(count) = bindings_warm {
            assert_eq!(
                r.scene_pipeline.bindings.rebuilds, count,
                "uniform-only water update must not rebind"
            );
        } else {
            bindings_warm = Some(r.scene_pipeline.bindings.rebuilds);
        }
        images.push(image::open(path).unwrap().to_rgba8());
    }
    assert_eq!(
        images[1], images[2],
        "same committed tick freezes interaction"
    );
    assert_eq!(
        images[0], images[4],
        "expired impulse restores baseline water"
    );
    // Same dimensions are not the same resource. Preserve imported-resource
    // replacement even when no effect settings or target size changed.
    let groups = r.scene_pipeline.bindings.rebuilds;
    r.scene_pipeline.shadow.depth = super::shadow_depth::ShadowDepth::new(
        &r.graphics.device,
        &r.sprite_bind_group_layout,
        r.scene_pipeline.shadow.depth.texture.width(),
    )
    .unwrap();
    r.configure_scene_output(Some(&base)).unwrap();
    assert!(
        r.render(
            &snapshot_render_items(&base).unwrap(),
            snapshot_camera(&base, 480, 270),
            snapshot_scene3d(&base, 480, 270).unwrap(),
            &workspace,
            None
        )
        .unwrap()
    );
    assert_eq!(
        r.scene_pipeline.bindings.rebuilds,
        groups + 1,
        "same-sized shadow replacement must invalidate common/capture groups"
    );
    let changed = |a: &image::RgbaImage, b: &image::RgbaImage| {
        a.pixels()
            .zip(b.pixels())
            .filter(|(a, b)| {
                a.0[..3]
                    .iter()
                    .zip(&b.0[..3])
                    .any(|(a, b)| a.abs_diff(*b) > 5)
            })
            .count()
    };
    assert!(
        changed(&images[0], &images[1]) > 80,
        "visible world-space ring"
    );
    assert!(changed(&images[1], &images[3]) > 80, "ring expands");
    let uploads = r.scene_pipeline.water.test_state().0;
    let mut bad = base.clone();
    bad["tick"] = json!(10);
    bad["payload"]["drawables"][0]["waterInteraction"] = json!({"version":"native-water-interaction/1","startTick":10,"durationTicks":120,"radius":1,"speed":3,"strength":1,"foam":1,"surfaceY":3,"maxImpulses":1});
    bad["payload"]["drawables"][0]["waterImpulses"] =
        json!([{"settings":bad["payload"]["drawables"][0]["waterInteraction"],"origin":[0,0]}]);
    r.configure_scene_output(Some(&bad)).unwrap();
    assert!(
        r.render(
            &snapshot_render_items(&bad).unwrap(),
            snapshot_camera(&bad, 480, 270),
            snapshot_scene3d(&bad, 480, 270).unwrap(),
            &workspace,
            None
        )
        .unwrap_err()
        .contains("SURFACE_MISMATCH")
    );
    r.configure_scene_output(None).unwrap();
    r.resize(winit::dpi::PhysicalSize::new(640, 360));
    r.render(
        &snapshot_render_items(&base).unwrap(),
        snapshot_camera(&base, 640, 360),
        snapshot_scene3d(&base, 640, 360).unwrap(),
        &workspace,
        None,
    )
    .unwrap();
    r.scene_pipeline.retire(&r.graphics.queue, true);
    assert_eq!(r.scene_pipeline.water.test_state().1, 0);
    assert!(!r.scene_pipeline.water.test_state().2);
    assert!(r.scene_pipeline.bindings.get("main").is_err());
    let game = std::path::PathBuf::from(std::env::var("AIGAME_INTERACTION_GAME_ROOT").unwrap());
    let mut s: Value =
        serde_json::from_slice(&std::fs::read(root.join("variants-snapshot.json")).unwrap())
            .unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(480, 270)).unwrap();
    let mut warm: Option<Value> = None;
    for state in [0, 1, 2, 0] {
        for d in s["payload"]["drawables"].as_array_mut().unwrap() {
            if d.get("meshVariants").is_some() {
                d["asset"] = d["meshVariants"]["resources"][state].clone();
            }
        }
        r.configure_scene_output(Some(&s)).unwrap();
        let items = snapshot_render_items(&s).unwrap();
        assert!(
            items
                .iter()
                .any(|i| matches!(i,RenderItem::MeshResource(d) if d.sprite_surface.is_none()))
        );
        assert!(
            r.render(
                &items,
                snapshot_camera(&s, 480, 270),
                snapshot_scene3d(&s, 480, 270).unwrap(),
                &game,
                None
            )
            .unwrap()
        );
        let work = serde_json::to_value(r.scene.resources.gpu.static_resource_work).unwrap();
        if let Some(w) = &warm {
            for k in ["read_attempts", "decoded_models", "gpu_uploads"] {
                assert_eq!(work[k], w[k], "variant {state} reload {k}");
            }
        } else {
            warm = Some(work);
        }
    }
    r.configure_scene_output(None).unwrap();
    r.render(
        &[],
        snapshot_camera(&s, 480, 270),
        snapshot_scene3d(&s, 480, 270).unwrap(),
        &game,
        None,
    )
    .unwrap();
    assert!(r.scene.resources.gpu.mesh_cache.is_empty());
    assert!(r.scene.resources.gpu.texture_cache.is_empty());
    std::fs::write(root.join("gpu-checks.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","waterCases":5,"waterUniformBytes":std::mem::size_of::<crate::visual::water_interaction::Uniform>(),"waterUploadsBeforeMismatch":uploads,"changedPixels":changed(&images[0],&images[1]),"planeMismatchRejected":true,"resizeAndRetire":true,"variantStates":[0,1,2,0],"variantWorkAfterPreload":warm,"noSwitchReadsDecodesUploads":true,"allResourcesReleased":true})).unwrap()).unwrap();
}
