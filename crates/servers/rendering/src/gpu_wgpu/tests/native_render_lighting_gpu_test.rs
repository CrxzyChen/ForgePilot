//! Explicit actual-device partial evidence. This fixture exercises the ordinary
//! Player mesh pipeline, not source admission or complete P82 qualification.

use super::*;
use crate::visual::draw::RenderItem;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};

#[test]
#[ignore = "requires actual GPU; run explicitly for R15 point-light partial evidence"]
fn actual_point_light_pixels_changes_cache_shadow_resize_and_device_recreation() {
    let run = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let workspace = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let output = workspace.join(format!(
        "artifacts/engine-functional/r15-point-light-gpu/run-{run}"
    ));
    fs::create_dir_all(&output).unwrap();
    let mut snapshot = json!({"payload":{
      "cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,5],"rotation":[0,0,0,1]},"near":0.1,"far":100,"verticalFovRadians":1.0}],
      "drawables":[{"id":"render:cube","space":"3d","primitive":"mesh3d","tint":[1,1,1,1],"roughness":0.7,
         "transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[2,2,2]}}],
      "lights":[{"id":"light:key","kind":"directional","direction":[0,0,-1],"intensity":0,"ambientIntensity":0,"color":[1,1,1,1]},
         {"id":"light:point","kind":"point","position":[0,0,3],"radius":6,"intensity":8,"ambientIntensity":0,"color":[1,0,0,1]}]
    }});
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let adapter = format!("{:?}", renderer.graphics.adapter_info);
    let mut samples = Vec::new();
    // Include each BRDF branch and verify colour changes through the same live
    // GPU buffer without replacing static geometry or pipeline state.
    for mode in ["pbr", "lambert", "toon"] {
        let mut items = snapshot_render_items(&snapshot).unwrap();
        assert_eq!(items.len(), 1);
        let RenderItem::Mesh3D(mesh) = &mut items[0] else {
            panic!("actual mesh required")
        };
        let mesh = std::sync::Arc::make_mut(mesh);
        if mode != "pbr" {
            mesh.gpu.material_factors[1] = -1.;
        }
        if mode == "toon" {
            mesh.gpu.toon = [0.5, 0., 3.];
            mesh.gpu.toon_shadow = [0.1; 3];
        }
        for (name, color, expected) in [
            ("red", [1, 0, 0, 1], 0usize),
            ("green", [0, 1, 0, 1], 1usize),
        ] {
            snapshot["payload"]["lights"][1]["color"] = json!(color);
            let before = renderer.point_lighting_cache.uploads;
            renderer.configure_scene_output(Some(&snapshot)).unwrap();
            let changed = renderer.point_lighting_cache.uploads;
            assert_eq!(changed, before + 1);
            renderer.configure_scene_output(Some(&snapshot)).unwrap();
            assert_eq!(renderer.point_lighting_cache.uploads, changed);
            let path = output.join(format!("{mode}-{name}.png"));
            renderer
                .render(
                    &items,
                    snapshot_camera(&snapshot, 128, 128),
                    snapshot_scene3d(&snapshot, 128, 128).unwrap(),
                    Path::new("."),
                    Some(&path),
                )
                .unwrap();
            let pixels = image::open(&path).unwrap().to_rgba8();
            let center = pixels.get_pixel(64, 64).0;
            assert!(
                center[expected] > 80,
                "{mode}/{name}: actual center {center:?}"
            );
            for channel in 0..3 {
                if channel != expected {
                    assert!(center[channel] < 8, "{center:?}");
                }
            }
            samples.push(
                json!({"mode":mode,"color":name,"center":center,"path":path,"uploads":changed}),
            );
        }
    }
    // Four independent slots contribute, including the fourth, rather than
    // merely admitting a four-element source array.
    let mut point = snapshot["payload"]["lights"][1].clone();
    point["color"] = json!([0, 0, 1, 1]);
    let mut lights = vec![snapshot["payload"]["lights"][0].clone()];
    for index in 0..4 {
        let mut p = point.clone();
        p["id"] = json!(format!("light:slot-{index}"));
        p["intensity"] = json!(if index == 3 { 8 } else { 0 });
        lights.push(p);
    }
    snapshot["payload"]["lights"] = json!(lights);
    renderer.configure_scene_output(Some(&snapshot)).unwrap();
    let items = snapshot_render_items(&snapshot).unwrap();
    let camera = snapshot_camera(&snapshot, 128, 128);
    let scene = snapshot_scene3d(&snapshot, 128, 128).unwrap();
    let path = output.join("slot-four.png");
    // This also exercises recreation of the scene bind group during a shadow
    // map resize, which must retain the independent point-light binding.
    renderer.scene_pipeline.shadow.settings = Some(crate::shadow::ShadowSettings {
        version: 1,
        center: [0.; 3],
        radius: 6.,
        resolution: 1024,
        bias: 0.001,
    });
    renderer
        .render(&items, camera, scene, Path::new("."), Some(&path))
        .unwrap();
    let blue = image::open(&path).unwrap().to_rgba8().get_pixel(64, 64).0;
    assert!(blue[2] > 80 && blue[0] < 8 && blue[1] < 8, "{blue:?}");
    snapshot["payload"]["lights"][4]["position"] = json!([0, 0, 20]);
    renderer.configure_scene_output(Some(&snapshot)).unwrap();
    let outside_path = output.join("outside-radius.png");
    renderer
        .render(&items, camera, scene, Path::new("."), Some(&outside_path))
        .unwrap();
    let outside = image::open(&outside_path)
        .unwrap()
        .to_rgba8()
        .get_pixel(64, 64)
        .0;
    assert!(
        outside[..3].iter().all(|channel| *channel < 8),
        "{outside:?}"
    );
    snapshot["payload"]["lights"][4]["position"] = json!([0, 0, 3]);
    renderer.configure_scene_output(Some(&snapshot)).unwrap();
    let mut invalid = snapshot.clone();
    invalid["payload"]["lights"][1]["radius"] = json!(0);
    let uploads = renderer.point_lighting_cache.uploads;
    assert!(renderer.configure_scene_output(Some(&invalid)).is_err());
    assert_eq!(renderer.point_lighting_cache.uploads, uploads);
    snapshot["payload"]["lights"] = json!([]);
    renderer.configure_scene_output(Some(&snapshot)).unwrap();
    // Remove implicit legacy directional illumination for this internal test.
    let mut dark = scene;
    dark.ambient_and_intensity = [0.; 4];
    let path = output.join("removed-dark.png");
    renderer
        .render(&items, camera, dark, Path::new("."), Some(&path))
        .unwrap();
    let dark_pixel = image::open(&path).unwrap().to_rgba8().get_pixel(64, 64).0;
    assert!(
        dark_pixel[..3].iter().all(|channel| *channel < 8),
        "{dark_pixel:?}"
    );
    let mut recreated = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    recreated
        .configure_scene_output(Some(&invalid))
        .unwrap_err();
    assert_eq!(recreated.point_lighting_cache.uploads, 0);
    invalid["payload"]["lights"][1]["radius"] = json!(6);
    recreated.configure_scene_output(Some(&invalid)).unwrap();
    assert_eq!(recreated.point_lighting_cache.uploads, 1);
    let path = output.join("device-recreated.png");
    recreated
        .render(&items, camera, scene, Path::new("."), Some(&path))
        .unwrap();
    assert_eq!(
        image::open(&path).unwrap().to_rgba8().get_pixel(64, 64).0,
        blue
    );
    let report = json!({"identity":"r15-point-light-gpu/1","scope":"INTERNAL_PIPELINE_PARTIAL_NOT_ACCEPTED", "status":"PASS",
        "adapter":adapter,"samples":samples,"slotFour":blue,"removed":dark_pixel,"uploads":uploads,
        "renderedFrames":10,"outsideRadius":outside,"sourceAdmission":"NOT_IMPLEMENTED","complete600FrameQualification":"NOT_RUN"});
    fs::write(
        output.join("result.json"),
        serde_json::to_vec_pretty(&report).unwrap(),
    )
    .unwrap();
    println!("R15_POINT_LIGHT_GPU {}", output.display());
}
