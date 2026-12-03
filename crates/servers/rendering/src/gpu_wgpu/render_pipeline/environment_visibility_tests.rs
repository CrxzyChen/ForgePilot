use super::{Mat4, Parameters, Vec3, parameters};
use crate::visual::{
    draw::RenderItem,
    snapshot::{snapshot_camera, snapshot_mesh_draw},
};
use serde_json::{Value, json};
use std::sync::Arc;
#[cfg(feature = "inspection")]
pub fn environment_visibility_versions_bounds_and_projection(
    admit: impl Fn(&[u8]) -> Result<(), ()>,
) {
    assert_eq!(std::mem::offset_of!(Parameters, matrices), 0);
    assert_eq!(std::mem::offset_of!(Parameters, center_radius), 6 * 64);
    let descriptor: Value = serde_json::from_str(include_str!(
        "../../../../../../schemas/native-environment-visibility-component.json"
    ))
    .unwrap();
    let registry = json!({"schemaVersion":"native-registry/4","components":[descriptor],"prefabs":{},"uiBindings":[]});
    admit(&serde_json::to_vec(&registry).unwrap()).unwrap();
    let mut invalid_registry = registry.clone();
    invalid_registry["components"][0]["fields"][5]["constraints"] = json!({"enum":[256,512,1024]});
    assert!(admit(&serde_json::to_vec(&invalid_registry).unwrap()).is_err());
    let v = json!({"version":"native-environment-visibility/1","centerX":0,"centerY":0,"centerZ":0,"radius":8,"resolution":256,"strength":1});
    let s = crate::native_environment_visibility::settings(&v).unwrap();
    let p = parameters(Some(s));
    for m in p.matrices {
        let m = Mat4::from_cols_array_2d(&m);
        let c = m.transform_point3(Vec3::ZERO);
        assert!(c.x.abs() < 0.0001 && c.y.abs() < 0.0001 && (c.z - 0.5).abs() < 0.0001);
        assert!(m.determinant().abs() > 0.);
    }
    for (key, value) in [
        ("version", json!("/2")),
        ("radius", json!(129)),
        ("centerX", json!(100001)),
        ("resolution", json!(768)),
        ("strength", json!(-1)),
        ("extra", json!(0)),
    ] {
        let mut bad = v.clone();
        bad[key] = value;
        assert!(crate::native_environment_visibility::settings(&bad).is_err());
    }
    assert!(
        crate::native_environment_visibility::snapshot(Some(
            &json!({"payload":{"cameras":[{"space":"2d","environmentVisibility":v}]}})
        ))
        .is_err()
    );
    assert_eq!(
        crate::native_environment_visibility::snapshot(None).unwrap(),
        None
    );
}
#[test]
#[ignore = "actual GPU; world-space offscreen geometry and lifecycle"]
fn environment_visibility_offscreen_roof_pixels_and_retirement() {
    let root =
        std::path::PathBuf::from(std::env::var_os("AIGAME_WORLD_VISIBILITY_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(192, 128)).unwrap();
    r.clear_color = wgpu::Color::BLACK;
    let mesh = |id: &str, scale: Vec3, at: Vec3| {
        let mut m = snapshot_mesh_draw(
            &json!({"id":id,"primitive":"mesh3d","tint":[0.6,0.6,0.6,1.]}),
            0,
        )
        .unwrap();
        m.gpu.model = Mat4::from_scale_rotation_translation(scale, glam::Quat::IDENTITY, at)
            .to_cols_array_2d();
        RenderItem::Mesh3D(Arc::new(m))
    };
    let ground = mesh(
        "neutral:floor",
        Vec3::new(12., 0.2, 12.),
        Vec3::new(0., -0.1, 0.),
    );
    let roof = mesh(
        "neutral:roof",
        Vec3::new(8., 0.2, 8.),
        Vec3::new(0., 2.6, 0.),
    );
    let mut scene = crate::gpu_wgpu::drawing::default_scene3d_uniform();
    scene.light_direction = [0., -1., 0., 0.];
    scene.light_color = [1.; 4];
    scene.ambient_and_intensity = [1., 0., 0., 0.];
    let camera = |scene: &mut crate::gpu_wgpu::drawing::Scene3DUniform, x: f32| {
        let eye = Vec3::new(x, 0.8, 4.);
        scene.camera_position = [eye.x, eye.y, eye.z, 1.];
        scene.view_projection = (Mat4::perspective_rh(0.65, 1.5, 0.1, 50.)
            * Mat4::look_at_rh(eye, Vec3::ZERO, Vec3::Y))
        .to_cols_array_2d();
    };
    camera(&mut scene, 0.);
    let settings = |strength: f32, center: f32| json!({"payload":{"cameras":[{"space":"3d","primary":true,"environmentVisibility":{"version":"native-environment-visibility/1","centerX":center,"centerY":0,"centerZ":0,"radius":8,"resolution":256,"strength":strength}}]}});
    let render = |r: &mut crate::Renderer,
                  s: &Value,
                  scene: crate::gpu_wgpu::drawing::Scene3DUniform,
                  items: &[RenderItem],
                  name: &str| {
        r.configure_scene_output(Some(s)).unwrap();
        let path = root.join(format!("{name}.png"));
        assert!(
            r.render(
                items,
                snapshot_camera(s, 192, 128),
                scene,
                &root,
                Some(&path)
            )
            .unwrap()
        );
        image::open(path).unwrap().into_rgba8()
    };
    let both = vec![ground.clone(), roof];
    let floor = vec![ground];
    let off = render(&mut r, &settings(0., 0.), scene, &both, "off-roof");
    let no_roof = render(&mut r, &settings(0., 0.), scene, &floor, "off-no-roof");
    assert_eq!(
        off, no_roof,
        "roof must be completely outside camera pixels"
    );
    let on = render(&mut r, &settings(1., 0.), scene, &both, "on-roof");
    let dark = off
        .pixels()
        .zip(on.pixels())
        .filter(|(a, b)| i32::from(a[0]) - i32::from(b[0]) > 20)
        .count();
    assert!(dark > 2000, "{dark}");
    let allocations = r.scene_pipeline.environment_visibility.work.allocations;
    let reads = r.scene.resources.gpu.static_resource_work;
    let params = r
        .scene_pipeline
        .environment_visibility
        .work
        .parameter_updates;
    for i in 0..2 {
        assert_eq!(
            on,
            render(
                &mut r,
                &settings(1., 0.),
                scene,
                &both,
                &format!("repeat-{i}")
            )
        );
    }
    assert_eq!(
        allocations,
        r.scene_pipeline.environment_visibility.work.allocations
    );
    assert_eq!(
        params,
        r.scene_pipeline
            .environment_visibility
            .work
            .parameter_updates
    );
    assert_eq!(reads, r.scene.resources.gpu.static_resource_work);
    let active =
        crate::renderer_diagnostics::snapshot_with_frame_targets(&r, &[], 1, 1, None).unwrap();
    let t = active["frameTargets"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["role"] == "environment-visibility-depth")
        .unwrap();
    assert_eq!(t["payloadBytes"], 6 * 256 * 256 * 4);
    assert_eq!(
        off,
        render(&mut r, &settings(1., 0.), scene, &floor, "removed-roof")
    );
    assert_eq!(
        off,
        render(&mut r, &settings(1., 40.), scene, &both, "outside-volume")
    );
    camera(&mut scene, 1.);
    let turn_off = render(&mut r, &settings(0., 0.), scene, &both, "turned-off");
    let turn_on = render(&mut r, &settings(1., 0.), scene, &both, "turned-on");
    assert!(
        turn_off
            .pixels()
            .zip(turn_on.pixels())
            .filter(|(a, b)| i32::from(a[0]) - i32::from(b[0]) > 20)
            .count()
            > 2000
    );
    scene.ambient_and_intensity = [0., 1., 0., 0.];
    let direct_off = render(&mut r, &settings(0., 0.), scene, &both, "direct-off");
    let direct_on = render(&mut r, &settings(1., 0.), scene, &both, "direct-on");
    assert_eq!(direct_off, direct_on);
    let mut resized = settings(1., 0.);
    resized["payload"]["cameras"][0]["environmentVisibility"]["resolution"] = json!(512);
    render(&mut r, &resized, scene, &both, "resolution-change");
    assert_eq!(
        r.scene_pipeline
            .environment_visibility
            .targets
            .as_ref()
            .unwrap()
            .texture
            .width(),
        512
    );
    render(&mut r, &settings(0., 0.), scene, &both, "disabled");
    assert!(r.scene_pipeline.environment_visibility.targets.is_none());
    render(&mut r, &settings(1., 0.), scene, &both, "reentry");
    r.scene_pipeline.retire(&r.graphics.queue, true);
    assert!(r.scene_pipeline.environment_visibility.targets.is_none());
    assert!(r.scene_pipeline.environment_visibility.raster.is_none());
    let before = r.scene_pipeline.environment_visibility.work.allocations;
    r.scene_pipeline.retire(&r.graphics.queue, false);
    assert_eq!(
        before,
        r.scene_pipeline.environment_visibility.work.allocations
    );
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"offscreenPixelsDarkened":dark,"work":r.scene_pipeline.environment_visibility.work,"scope":"Actual GPU, offscreen roof, camera turn, source removal, direct unchanged, version/size change, disable/reentry/retire; no timing qualification"})).unwrap()).unwrap();
}
