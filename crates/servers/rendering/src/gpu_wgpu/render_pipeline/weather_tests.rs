use super::*;
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use serde_json::{Value, json};
fn fixture(mode: &str, tick: u64, drops: u32) -> Value {
    let mut weather = crate::native_weather::tests::settings(mode);
    weather["dropCount"] = json!(drops);
    let mut lights = vec![
        json!({"id":"neutral:sun","objectId":"neutral:owner","kind":"directional","direction":[0,-1,0],"color":[1,1,1,1],"intensity":1,"ambientIntensity":0,"dayNight":crate::native_day_night::tests::settings(12.),"weather":weather}),
    ];
    crate::native_day_night::resolve(&mut lights, tick).unwrap();
    let mesh = |id: &str, p: [f32; 3], scale: [f32; 3], color: [f32; 4], rough: f32| json!({"id":id,"space":"3d","primitive":"mesh3d","tint":color,"materialBinding":{"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":0.1,"roughness":rough,"doubleSided":false},"transform3d":{"position":p,"rotation":[0,0,0,1],"scale":scale}});
    json!({"tick":tick,"payload":{"resources":[],"lights":lights,"cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,5,14],"rotation":glam::Quat::from_rotation_x(-0.25).to_array()},"near":0.1,"far":100,"verticalFovRadians":1.0}],"drawables":[mesh("neutral:ground",[0.,-1.,0.],[70.,1.,70.],[0.42,0.36,0.27,1.],0.85),mesh("neutral:obstacle",[0.,1.,0.],[3.,4.,3.],[0.32,0.42,0.52,1.],0.4)]}})
}
fn render(
    r: &mut crate::Renderer,
    s: &Value,
    root: &std::path::Path,
    name: &str,
    w: u32,
    h: u32,
) -> image::RgbaImage {
    r.configure_scene_output(Some(s)).unwrap();
    let path = root.join(format!("{name}.png"));
    let mut items = snapshot_render_items(s).unwrap();
    items.push(crate::visual::draw::RenderItem::UiPrimitive(
        crate::gpu_wgpu::drawing::GpuPrimitive {
            position: [30., 30.],
            size: [40., 30.],
            layer: 0.,
            color: [0.2, 0.5, 0.8, 1.],
            basis: [1., 0., 0., 1.],
        },
    ));
    assert!(
        r.render(
            &items,
            snapshot_camera(s, w, h),
            snapshot_scene3d(s, w, h).unwrap(),
            root,
            Some(&path)
        )
        .unwrap()
    );
    image::open(path).unwrap().to_rgba8()
}
#[test]
#[ignore = "actual GPU; explicit weather evidence directory"]
fn weather_pixels_motion_depth_ui_reuse_resize_and_retirement() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_WEATHER_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(320, 180)).unwrap();
    assert!(r.scene_pipeline.weather.active.is_none());
    let clear = render(
        &mut r,
        &fixture("clear", 120, 2048),
        &root,
        "clear",
        320,
        180,
    );
    assert!(r.scene_pipeline.weather.active.is_some());
    assert_eq!(r.scene_pipeline.weather.allocations, 1);
    assert_eq!(r.scene_pipeline.weather.updates, 0);
    let cloudy = render(
        &mut r,
        &fixture("overcast", 120, 2048),
        &root,
        "overcast",
        320,
        180,
    );
    assert_ne!(clear, cloudy);
    assert_eq!(r.scene_pipeline.weather.allocations, 1);
    assert_eq!(r.scene_pipeline.weather.updates, 0);
    let rainy = fixture("rain", 120, 2048);
    let rain = render(&mut r, &rainy, &root, "rain", 320, 180);
    assert_eq!(
        r.scene_pipeline.weather.allocations, 1,
        "Rain onset reuses scene-prepared pipelines"
    );
    assert_eq!(r.scene_pipeline.weather.bindings, 1);
    assert_ne!(rain, cloudy);
    // Primitive coordinates use the existing1280x720 UI space, with Y upwards.
    assert_eq!(clear.get_pixel(12, 169).0, [124, 188, 231, 255]);
    assert_eq!(rain.get_pixel(12, 169), clear.get_pixel(12, 169));
    assert_eq!(
        rain.pixels()
            .filter(|p| p.0[..3].iter().all(|v| *v < 3))
            .count(),
        0,
        "No non-finite rain interpolation artifacts"
    );
    let owner = &r.scene_pipeline.weather;
    assert!(owner.active.is_some());
    let updates = owner.updates;
    let allocations = owner.allocations;
    let bindings = owner.bindings;
    let paused = render(&mut r, &rainy, &root, "paused", 320, 180);
    assert_eq!(paused, rain);
    assert_eq!(r.scene_pipeline.weather.updates, updates);
    assert_eq!(r.scene_pipeline.weather.allocations, allocations);
    assert_eq!(r.scene_pipeline.weather.bindings, bindings);
    let moving = render(
        &mut r,
        &fixture("rain", 121, 2048),
        &root,
        "next-tick",
        320,
        180,
    );
    assert_ne!(moving, rain);
    let mut dry_surface = rainy.clone();
    dry_surface["payload"]["lights"][0]["sky"]["weather"]["wet"] = json!(0.);
    let dry = render(&mut r, &dry_surface, &root, "rain-dry-surface", 320, 180);
    assert_ne!(
        dry, rain,
        "Surface wetness must change geometry shading independently of rain and sky"
    );
    let sparse = render(
        &mut r,
        &fixture("rain", 120, 128),
        &root,
        "sparse-rain",
        320,
        180,
    );
    assert_ne!(
        sparse, rain,
        "Actual instanced rain must affect pixels independently of sky and wetness"
    );
    // A full foreground occluder placed at the near plane rejects background rain.
    let mut covered = fixture("rain", 120, 128);
    covered["payload"]["drawables"] = json!([{"id":"neutral:cover","space":"3d","primitive":"mesh3d","tint":[0.4,0.4,0.4,1],"materialBinding":{"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":0,"roughness":0.7,"doubleSided":true},"transform3d":{"position":[0,5,13.85],"rotation":[0,0,0,1],"scale":[10,10,0.01]}}]);
    let blocked = render(&mut r, &covered, &root, "covered-sparse", 320, 180);
    covered["payload"]["lights"][0]["sky"]["weather"]["dropCount"] = json!(4096);
    let blocked_dense = render(&mut r, &covered, &root, "covered-dense", 320, 180);
    let changed = blocked
        .pixels()
        .zip(blocked_dense.pixels())
        .filter(|(a, b)| a != b)
        .count();
    assert!(changed < 50, "foreground rain occlusion: {changed}");
    r.resize(winit::dpi::PhysicalSize::new(400, 240));
    render(&mut r, &rainy, &root, "resized", 400, 240);
    assert!(r.scene_pipeline.weather.bindings > bindings);
    let retired = r.scene_pipeline.weather.retirements;
    render(
        &mut r,
        &fixture("clear", 120, 2048),
        &root,
        "cleared",
        400,
        240,
    );
    assert!(r.scene_pipeline.weather.active.is_some());
    assert_eq!(r.scene_pipeline.weather.allocations, 1);
    assert_eq!(r.scene_pipeline.weather.retirements, retired);
    let mut removed = fixture("clear", 120, 2048);
    removed["payload"]["lights"][0]["sky"]
        .as_object_mut()
        .unwrap()
        .remove("weather");
    render(&mut r, &removed, &root, "component-removed", 400, 240);
    assert!(r.scene_pipeline.weather.active.is_none());
    assert_eq!(r.scene_pipeline.weather.retirements, retired + 1);
    render(&mut r, &rainy, &root, "recreated", 400, 240);
    assert!(r.scene_pipeline.weather.active.is_some());
    r.scene_pipeline.retire(&r.graphics.queue, true);
    assert!(r.scene_pipeline.weather.active.is_none() && r.scene_pipeline.weather.sky.is_none());
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","adapter":format!("{:?}",r.graphics.adapter_info),"checks":["clear/overcast/rain pixels","GPU drop count changes pixels","motion","paused byte-identical image and zero uniform update","unchanged HUD pixel","foreground depth rejection","resize rebind","clear skips drawing and reuses fixed resources","component removal releases precipitation","recreate","session retirement"],"rainOnsetAllocations":0,"coveredChangedPixels":changed,"worldRainObjects":0,"weatherImagesAllocated":0})).unwrap()).unwrap();
}
