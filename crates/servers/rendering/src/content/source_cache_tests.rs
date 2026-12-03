use crate::content::animation_resource::AnimationResource;
use ai_game_resources::source_cache::SourceCache as Cache;
use std::sync::Arc;
type SourceCache = Cache<AnimationResource>;
const MAX_ENTRIES: usize = 16;
const MAX_BYTES: usize = 16 * 1024 * 1024;
mod tests {
    use super::*;
    fn bytes(id: usize) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({
            "schemaVersion":"1.2.0", "animationId":format!("animation:{id}"), "ticksPerSecond":60,
            "nodes":[], "skeletons":[], "skins":[],
            "clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]}]
        }))
        .unwrap()
    }
    #[test]
    #[ignore = "requires neutral two-actor four-material fixture and GPU"]
    fn animation_source_cache_neutral_pixels_and_validation() {
        use crate::{
            Renderer, visual::snapshot::snapshot_camera, visual::snapshot::snapshot_render_items,
            visual::snapshot::snapshot_scene3d,
        };
        use std::path::PathBuf;
        let root = PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_FIXTURE").unwrap());
        let output = PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_OUTPUT").unwrap());
        std::fs::create_dir_all(&output).unwrap();
        let mut renderer = pollster::block_on(Renderer::offscreen(1280, 720)).unwrap();
        for tick in [0, 30] {
            let snapshot: serde_json::Value = serde_json::from_slice(
                &std::fs::read(root.join(format!("tick-{tick}.json"))).unwrap(),
            )
            .unwrap();
            assert_eq!(
                snapshot["payload"]["drawables"].as_array().unwrap().len(),
                8
            );
            let items = snapshot_render_items(&snapshot).unwrap();
            let cached = output.join(format!("cached-{tick}.png"));
            for frame in 0..9 {
                assert!(
                    renderer
                        .render(
                            &items,
                            snapshot_camera(&snapshot, 1280, 720),
                            snapshot_scene3d(&snapshot, 1280, 720).unwrap(),
                            &root,
                            (frame == 8).then_some(cached.as_path())
                        )
                        .unwrap()
                );
            }
            assert_eq!(renderer.scene.resources.gpu.animation_gpu.bindings.len(), 4);
            assert_eq!(
                renderer.scene.resources.gpu.animation_gpu.uploads,
                if tick == 0 { 4 } else { 8 }
            );
            assert!(
                renderer
                    .scene
                    .resources
                    .gpu
                    .animation_gpu
                    .bindings
                    .values()
                    .all(|binding| {
                        binding
                            .parts
                            .iter()
                            .all(|part| part.animated_bounds.is_none())
                    })
            );
            assert!(
                renderer
                    .scene
                    .resources
                    .gpu
                    .mesh_cache
                    .values()
                    .all(|binding| {
                        binding
                            .parts
                            .iter()
                            .any(|part| part.animated_bounds.is_some())
                    })
            );
            let prototype_bytes: u64 = renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .values()
                .map(|binding| binding.gpu_bytes)
                .sum();
            assert_eq!(
                renderer.scene.static_gpu_payload_bytes().unwrap(),
                prototype_bytes
            );
            let reference = output.join(format!("reference-{tick}.png"));
            crate::animation_frame_batch::ENABLED.with(|v| v.set(false));
            let rendered = renderer.render(
                &items,
                snapshot_camera(&snapshot, 1280, 720),
                snapshot_scene3d(&snapshot, 1280, 720).unwrap(),
                &root,
                Some(&reference),
            );
            crate::animation_frame_batch::ENABLED.with(|v| v.set(true));
            assert!(rendered.unwrap());
            // Uncached frame evicts the unused resident source, so the next tick reloads once.
            assert_eq!(
                image::open(cached).unwrap().to_rgba8(),
                image::open(reference).unwrap().to_rgba8()
            );
        }
        assert_eq!(
            (
                renderer.scene.resources.content.animation_sources.parses,
                renderer.scene.resources.content.animation_sources.hits
            ),
            (2, 16)
        );
        assert_eq!(
            (
                renderer.scene.resources.content.animation_models.decodes,
                renderer.scene.resources.content.animation_models.hits
            ),
            (8, 64)
        );
        assert_eq!(
            (
                renderer.scene.resources.gpu.animation_gpu.uploads,
                renderer.scene.resources.gpu.animation_gpu.hits,
                renderer.scene.resources.gpu.animation_gpu.uncached_uploads
            ),
            (8, 136, 16)
        );
        let mut snapshot: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join("tick-0.json")).unwrap()).unwrap();
        let render = |renderer: &mut Renderer, snapshot: &serde_json::Value| {
            renderer.render(
                &snapshot_render_items(snapshot).unwrap(),
                snapshot_camera(snapshot, 1280, 720),
                snapshot_scene3d(snapshot, 1280, 720).unwrap(),
                &root,
                None,
            )
        };
        assert!(render(&mut renderer, &snapshot).unwrap());
        snapshot["payload"]["drawables"][0]["animation"]["state"]["animationId"] =
            "animation:wrong".into();
        assert!(render(&mut renderer, &snapshot).is_err());
        let path = root.join("animations/source.animation.json");
        let original = std::fs::read(&path).unwrap();
        std::fs::write(&path, b"{}").unwrap();
        let error = render(&mut renderer, &snapshot);
        std::fs::write(&path, &original).unwrap();
        assert!(error.is_err());
        let model_path = root.join("part-0.glb");
        let original_model = std::fs::read(&model_path).unwrap();
        let mut changed_model = original_model.clone();
        changed_model[0] ^= 1;
        std::fs::write(&model_path, changed_model).unwrap();
        // Restore valid instance state so rejection must concern the changed resource.
        let valid: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join("tick-0.json")).unwrap()).unwrap();
        let error = render(&mut renderer, &valid);
        std::fs::write(&model_path, original_model).unwrap();
        assert!(error.is_err());
        renderer.release_presentation_resources();
        assert_eq!(
            renderer.scene.resources.content.animation_models.retained(),
            (0, 0, 0)
        );
        assert!(
            renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .is_empty()
        );
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
        assert_eq!(
            (
                renderer
                    .scene
                    .resources
                    .content
                    .animation_sources
                    .retained()
                    .0,
                renderer
                    .scene
                    .resources
                    .content
                    .animation_sources
                    .retained()
                    .1
            ),
            (0, 0)
        );
        assert!(render(&mut renderer, &valid).unwrap());
        let old_allocation = std::sync::Arc::downgrade(
            &renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .values()
                .next()
                .unwrap()
                .static_allocation,
        );
        renderer.graphics.health.destroy(&renderer.graphics.device);
        let mut recovery = crate::device_recovery::Recovery::default();
        recovery.begin(renderer).unwrap();
        assert!(old_allocation.upgrade().is_none());
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
        let mut renderer = loop {
            if let Some(renderer) = recovery.poll().unwrap() {
                break renderer;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "animation device recovery timed out"
            );
            std::thread::sleep(std::time::Duration::from_millis(10));
        };
        assert_eq!(renderer.graphics.device_generation, 2);
        assert!(
            renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .is_empty()
        );
        let recovered = output.join("recovered.png");
        assert!(
            renderer
                .render(
                    &snapshot_render_items(&valid).unwrap(),
                    snapshot_camera(&valid, 1280, 720),
                    snapshot_scene3d(&valid, 1280, 720).unwrap(),
                    &root,
                    Some(&recovered)
                )
                .unwrap()
        );
        assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 4);
        assert_eq!(
            image::open(recovered).unwrap().to_rgba8(),
            image::open(output.join("cached-0.png")).unwrap().to_rgba8()
        );
        std::fs::write(output.join("gpu-result.json"), serde_json::to_vec_pretty(&serde_json::json!({
            "result":"PASS", "actors":2, "materialsPerActor":4, "width":1280, "height":720,
            "cachedFrames":18, "warmParses":0, "coldParses":2, "residentHits":16,
            "pixelDifference":0, "invalidInstanceRejected":true, "changedSourceRejected":true,
            "coldModelDecodes":8, "warmModelDecodes":0, "residentModelHits":64,
            "changedModelRejected":true, "releaseModels":[0,0,0],
            "coldStaticUploads":8, "warmStaticUploads":0, "staticPrototypeHits":136,
            "uncachedStaticUploads":16, "prototypeCountPerCachedFrame":4,
            "drawBoundsIsolated":true, "payloadDeduplicated":true,
            "recoveryGeneration":2, "recoveryUploads":4, "recoveryPixelDifference":0,
            "releaseEntries":0, "releaseSourceBytes":0,
            "qualification":"partial correctness and work counters, not timing or memory qualification"
        })).unwrap()).unwrap();
    }
    #[test]
    fn animation_source_cache_exact_pressure_and_release() {
        let mut cache = SourceCache::default();
        let a = bytes(0);
        let first = cache.source(&a).unwrap();
        for _ in 0..8 {
            cache.begin_frame();
            assert!(Arc::ptr_eq(&first, &cache.source(&a).unwrap()));
            cache.end_frame();
        }
        assert_eq!((cache.parses, cache.hits), (1, 8));
        assert!(cache.source(b"{}").is_err());
        for id in 1..MAX_ENTRIES {
            cache.source(&bytes(id)).unwrap();
        }
        let extra = bytes(17);
        assert!(!Arc::ptr_eq(
            &cache.source(&extra).unwrap(),
            &cache.source(&extra).unwrap()
        ));
        assert_eq!(cache.retained().0, MAX_ENTRIES);
        assert_eq!(cache.skipped, 2);
        cache.begin_frame();
        assert!(!Arc::ptr_eq(&first, &cache.source(&extra).unwrap()));
        cache.end_frame();
        assert_eq!(cache.retained().0, 1);
        assert_eq!(cache.retained().1, extra.len());
        cache.clear();
        assert_eq!((cache.retained().0, cache.retained().1), (0, 0));
        // Saturate the source-byte budget with syntactically valid whitespace.
        for id in 0..4 {
            let mut large = bytes(id);
            large.resize(4 * 1024 * 1024, b' ');
            cache.source(&large).unwrap();
        }
        assert_eq!(cache.retained().1, MAX_BYTES);
        cache.source(&a).unwrap();
        assert_eq!(cache.retained().0, 4);
        assert_eq!(cache.skipped, 3);
        cache.begin_frame();
        cache.end_frame();
        assert_eq!(cache.retained().1, 0);
    }
}
