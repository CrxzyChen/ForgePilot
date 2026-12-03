use super::{Mat4, dimensions};
use crate::visual::{
    draw::RenderItem,
    snapshot::{snapshot_camera, snapshot_mesh_draw},
};
use glam::{Quat, Vec3};
use serde_json::{Value, json};
use std::sync::Arc;

#[test]
fn bounded_targets() {
    use crate::quality::Tier::{High, Low};
    assert_eq!(dimensions(1280, 720, High).unwrap(), (640, 360));
    assert_eq!(dimensions(1, 1, High).unwrap(), (1, 1));
    assert!(dimensions(3841, 2160, High).is_err());
    assert!(dimensions(1280, 0, High).is_err());
    assert_eq!(dimensions(1281, 721, Low).unwrap(), (321, 181));
    assert!(dimensions(7681, 4320, Low).is_err());
}
#[test]
#[ignore = "actual GPU: neutral spatial occlusion, bounce, disable and retirement"]
fn spatial_pixels_versions_and_lifecycle() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_SPATIAL_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(192, 192)).unwrap();
    r.clear_color = wgpu::Color::BLACK;
    let mesh = |id: &str, color: [f32; 4], size: Vec3, pos: Vec3| {
        let mut m =
            snapshot_mesh_draw(&json!({"id":id,"primitive":"mesh3d","tint":color}), 0).unwrap();
        m.gpu.model =
            Mat4::from_scale_rotation_translation(size, Quat::IDENTITY, pos).to_cols_array_2d();
        RenderItem::Mesh3D(Arc::new(m))
    };
    let items = vec![
        mesh(
            "neutral:ground",
            [0.6, 0.6, 0.6, 1.],
            Vec3::new(8., 0.2, 8.),
            Vec3::new(0., -0.1, 0.),
        ),
        mesh(
            "neutral:red-wall",
            [1., 0.03, 0.03, 1.],
            Vec3::new(3., 2.5, 0.3),
            Vec3::new(0., 1.25, -1.),
        ),
        mesh(
            "neutral:block",
            [0.6, 0.6, 0.6, 1.],
            Vec3::new(0.7, 0.7, 0.7),
            Vec3::new(-1.8, 0.35, 0.5),
        ),
    ];
    let mut scene = crate::gpu_wgpu::drawing::default_scene3d_uniform();
    let eye = Vec3::new(3., 2.7, 5.);
    scene.view_projection = (Mat4::perspective_rh(0.85, 1., 0.1, 50.)
        * Mat4::look_at_rh(eye, Vec3::new(0., 0.5, 0.), Vec3::Y))
    .to_cols_array_2d();
    scene.camera_position = [eye.x, eye.y, eye.z, 1.];
    scene.light_direction = [-0.3, -0.8, -0.5, 0.];
    scene.light_color = [1.; 4];
    scene.ambient_and_intensity = [0.45, 0.8, 0., 0.];
    let setting = |ao: f32, gi: f32| json!({"payload":{"cameras":[{"space":"3d","primary":true,"spatialLighting":{"version":"native-spatial-lighting/1","radius":2.,"occlusionStrength":ao,"indirectStrength":gi}}],"resources":[],"lights":[]}});
    let render = |r: &mut crate::Renderer,
                  s: &Value,
                  scene: crate::gpu_wgpu::drawing::Scene3DUniform,
                  name: &str| {
        r.configure_scene_output(Some(s)).unwrap();
        let path = root.join(format!("{name}.png"));
        assert!(
            r.render(
                &items,
                snapshot_camera(s, 192, 192),
                scene,
                &root,
                Some(&path)
            )
            .unwrap()
        );
        image::open(path).unwrap().into_rgba8()
    };
    let off = setting(0., 0.);
    let ao = setting(1., 0.);
    let gi = setting(0., 1.);
    let a = render(&mut r, &off, scene, "disabled");
    assert!(r.scene_pipeline.spatial.targets.is_none());
    let b = render(&mut r, &ao, scene, "occlusion");
    let c = render(&mut r, &gi, scene, "bounce");
    let dark = a
        .pixels()
        .zip(b.pixels())
        .filter(|(a, b)| a[0] > 40 && a[0].abs_diff(a[1]) < 3 && a[0] > b[0].saturating_add(3))
        .count();
    let red = a
        .pixels()
        .zip(c.pixels())
        .filter(|(a, c)| {
            a[0].abs_diff(a[1]) < 3
                && c[0] > a[0].saturating_add(2)
                && c[0] > c[1].saturating_add(2)
        })
        .count();
    std::fs::write(
        root.join("pixels.json"),
        serde_json::to_vec_pretty(
            &json!({"contactPixelsDarkened":dark,"neutralPixelsReceivingRedBounce":red}),
        )
        .unwrap(),
    )
    .unwrap();
    assert!(dark > 100, "no contact occlusion: {dark}");
    assert!(red > 50, "no spatially colored bounce: {red}");
    let mut direct = scene;
    direct.ambient_and_intensity[0] = 0.;
    assert_eq!(
        render(&mut r, &off, direct, "direct-off"),
        render(&mut r, &ao, direct, "direct-ao"),
        "AO must not dim direct light"
    );
    let both = setting(0.8, 0.5);
    let first = render(&mut r, &both, scene, "combined");
    let allocations = r.scene_pipeline.spatial.work.allocations;
    let parameters = r.scene_pipeline.spatial.work.parameter_updates;
    let resources = serde_json::to_value(&r.scene.resources.gpu.static_resource_work).unwrap();
    for i in 0..3 {
        assert_eq!(render(&mut r, &both, scene, &format!("repeat-{i}")), first);
    }
    assert_eq!(r.scene_pipeline.spatial.work.allocations, allocations);
    assert_eq!(r.scene_pipeline.spatial.work.parameter_updates, parameters);
    assert_eq!(
        serde_json::to_value(&r.scene.resources.gpu.static_resource_work).unwrap(),
        resources
    );
    let inventory = r.scene_pipeline.inventory().unwrap();
    assert_eq!(
        inventory
            .textures
            .iter()
            .filter(|t| t.role.starts_with("spatial-") && t.auxiliary)
            .map(|t| t.texture.width() as u64
                * t.texture.height() as u64
                * if t.texture.format() == wgpu::TextureFormat::Depth32Float {
                    4
                } else {
                    8
                })
            .sum::<u64>(),
        96 * 96 * 20
    );
    let mut moved = scene;
    moved.view_projection = (Mat4::perspective_rh(0.85, 1., 0.1, 50.)
        * Mat4::look_at_rh(eye + Vec3::X, Vec3::new(0., 0.5, 0.), Vec3::Y))
    .to_cols_array_2d();
    moved.camera_position[0] += 1.;
    let changed = render(&mut r, &both, moved, "camera-moved");
    assert_ne!(changed, first);
    assert_eq!(r.scene_pipeline.spatial.work.allocations, allocations);
    assert_eq!(render(&mut r, &off, scene, "disabled-again"), a);
    assert!(r.scene_pipeline.spatial.targets.is_none());
    render(&mut r, &both, scene, "reentry");
    r.resize(winit::dpi::PhysicalSize::new(128, 96));
    render(&mut r, &both, scene, "resized");
    assert_eq!(
        r.scene_pipeline.spatial.targets.as_ref().unwrap().textures[0].width(),
        64
    );
    r.release_presentation_resources();
    assert!(r.scene_pipeline.spatial.targets.is_none());
    assert!(r.scene_pipeline.spatial.compute_binding.is_none());
    let allocations = r.scene_pipeline.spatial.work.allocations;
    r.scene_pipeline.retire(&r.graphics.queue, false);
    assert_eq!(r.scene_pipeline.spatial.work.allocations, allocations);
    assert_eq!(r.scene.static_gpu_payload_bytes().unwrap(), 0);
    std::fs::write(
        root.join("work.json"),
        serde_json::to_vec_pretty(&r.scene_pipeline.spatial.work).unwrap(),
    )
    .unwrap();
}
