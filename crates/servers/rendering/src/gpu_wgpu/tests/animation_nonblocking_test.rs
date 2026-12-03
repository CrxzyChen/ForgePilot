//! Real GPU comparison of nonblocking opaque preparation and exact bounds fallback.
use crate::animation_draw::{BOUNDS_MAPS, BOUNDS_WAITS, FORCE_GPU_BOUNDS};

#[test]
#[ignore = "requires R10 animation frames and GPU"]
fn opaque_draws_do_not_map_or_wait_and_keep_exact_pixels() {
    let input = std::path::PathBuf::from(std::env::var("R10_NONBLOCKING_FIXTURE").unwrap());
    let output = std::path::PathBuf::from(std::env::var("R10_NONBLOCKING_OUTPUT").unwrap());
    let fixture: serde_json::Value =
        serde_json::from_slice(&std::fs::read(input).unwrap()).unwrap();
    let mut records = Vec::new();
    for (index, frame) in fixture["frames"].as_array().unwrap().iter().enumerate() {
        let root = std::path::Path::new(frame["root"].as_str().unwrap());
        let mut images = Vec::new();
        let mut reference = std::collections::BTreeMap::new();
        for force in [true, false] {
            FORCE_GPU_BOUNDS.with(|v| v.set(force));
            BOUNDS_MAPS.with(|v| v.set(0));
            BOUNDS_WAITS.with(|v| v.set(0));
            let path = output.join(format!("frame-{index}-exact-{force}.png"));
            let mut renderer = pollster::block_on(crate::Renderer::offscreen(1280, 720)).unwrap();
            let snapshot = &frame["snapshot"];
            let items = crate::visual::snapshot::snapshot_render_items(snapshot).unwrap();
            renderer
                .render(
                    &items,
                    crate::visual::snapshot::snapshot_camera(snapshot, 1280, 720),
                    crate::visual::snapshot::snapshot_scene3d(snapshot, 1280, 720).unwrap(),
                    root,
                    Some(&path),
                )
                .unwrap();
            let maps = BOUNDS_MAPS.with(|v| v.get());
            let waits = BOUNDS_WAITS.with(|v| v.get());
            if force || frame["transparent"] == true {
                assert!(maps > 0 && waits > 0);
            } else {
                assert_eq!((maps, waits), (0, 0));
            }
            for (key, mesh) in &renderer.scene.resources.gpu.mesh_cache {
                for (part, value) in mesh.parts.iter().enumerate() {
                    let bound = value.animated_bounds.unwrap();
                    if force {
                        reference.insert((key.clone(), part), bound);
                    } else {
                        let expected = reference[&(key.clone(), part)];
                        for axis in 0..3 {
                            assert!(
                                bound[0][axis] <= expected[0][axis]
                                    && bound[1][axis] >= expected[1][axis]
                            );
                        }
                        if frame["transparent"] == true {
                            assert_eq!(bound, expected);
                        }
                    }
                }
            }
            images.push(image::open(path).unwrap().to_rgba8());
            records.push(serde_json::json!({"case":index,"mode":frame["mode"],"transparent":frame["transparent"],"forceExact":force,"boundsMaps":maps,"boundsWaits":waits}));
        }
        assert_eq!(images[0], images[1]);
    }
    FORCE_GPU_BOUNDS.with(|v| v.set(false));
    std::fs::write(output.join("native-result.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","records":records,"pixelsExact":true,"boundsEncloseGpuExtrema":true})).unwrap()).unwrap();
}
