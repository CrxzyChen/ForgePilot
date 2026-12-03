use crate::visual::{
    draw::RenderItem, snapshot::snapshot_mesh_draw, sprite_surface::SpriteSurface,
};
use glam::Mat4;
use glam::Vec3;
use serde_json::json;
use std::sync::Arc;
#[test]
#[ignore = "actual GPU; explicit artifact root"]
fn depth_scale_lighting_resize_retirement() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_MEDIUM_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    image::RgbaImage::from_pixel(4, 4, image::Rgba([255, 255, 255, 255]))
        .save(root.join("white.png"))
        .unwrap();
    image::RgbaImage::from_pixel(16, 8, image::Rgba([128, 128, 128, 255]))
        .save(root.join("sky.png"))
        .unwrap();
    use sha2::{Digest, Sha256};
    let sky = json!({"id":"neutral:sky","kind":"image","projectPath":"sky.png","sourceHash":format!("{:x}",Sha256::digest(std::fs::read(root.join("sky.png")).unwrap()))});
    let mut r = pollster::block_on(crate::Renderer::offscreen(96, 96)).unwrap();
    r.clear_color = wgpu::Color::BLACK;
    let mut results = vec![];
    for (name, soft, scale, ortho, near, far, lit, light, point) in [
        ("hard", 0., 1., false, 0.1, 100., false, 0., false),
        ("soft", 1., 1., false, 0.1, 100., false, 0., false),
        ("scaled", 10., 10., false, 1., 1000., false, 0., false),
        ("clip", 1., 1., false, 0.5, 50., false, 0., false),
        ("orthographic", 1., 1., true, 0.1, 100., false, 0., false),
        ("dark-smoke", 0., 1., false, 0.1, 100., true, 0., false),
        ("sun-smoke", 0., 1., false, 0.1, 100., true, 1., false),
        ("point-smoke", 0., 1., false, 0.1, 100., true, 0., true),
        ("shadow-smoke", 0., 1., false, 0.1, 100., true, 1., false),
        (
            "environment-smoke",
            0.,
            1.,
            false,
            0.1,
            100.,
            true,
            0.,
            false,
        ),
        ("additive", 0., 1., false, 0.1, 100., false, 0., false),
    ] {
        let mut particle=snapshot_mesh_draw(&json!({"id":"neutral:particle","primitive":"mesh3d","tint":[0.5,0.5,0.5,0.65],"texture":{"id":"neutral:white","kind":"image","projectPath":"white.png"}}),0).unwrap();
        particle.gpu.model =
            Mat4::from_scale(Vec3::new(2. * scale, 2. * scale, 0.001 * scale)).to_cols_array_2d();
        particle.sprite_surface = Some(SpriteSurface {
            uv: [0., 0., 1., 1.],
            next_uv: [0., 0., 1., 1.],
            blend: 0.,
            lit: false,
            additive: name == "additive",
            medium: [soft, 1., 0.2, if lit { 2. } else { 1. }],
        });
        let mut wall = snapshot_mesh_draw(
            &json!({"id":"neutral:wall","primitive":"mesh3d","tint":[0.,0.,0.,1.]}),
            0,
        )
        .unwrap();
        wall.gpu.model = Mat4::from_scale_rotation_translation(
            Vec3::new(4. * scale, 4. * scale, 0.01 * scale),
            glam::Quat::IDENTITY,
            Vec3::new(0., 0., -0.1 * scale),
        )
        .to_cols_array_2d();
        let s = json!({"payload":{"resources":[sky],"lights":if point {vec![json!({"id":"neutral:point","objectId":"neutral:p","kind":"point","position":[0,0,2],"radius":10,"color":[1,0.3,0.1,1],"intensity":8,"ambientIntensity":0})]}else if name=="environment-smoke" {vec![json!({"id":"neutral:sun","kind":"directional","direction":[-1,0,-1],"color":[1,1,1,1],"intensity":0,"ambientIntensity":0,"environment":{"version":"native-environment/1","image":sky,"intensity":1,"rotationDegrees":0,"tint":[1,1,1]}})]}else{vec![]}}});
        r.configure_scene_output(Some(&s)).unwrap();
        let mut scene = crate::gpu_wgpu::drawing::default_scene3d_uniform();
        let projection = if ortho {
            Mat4::orthographic_rh(-2. * scale, 2. * scale, -2. * scale, 2. * scale, near, far)
        } else {
            Mat4::perspective_rh(0.8, 1., near, far)
        };
        scene.view_projection = (projection
            * Mat4::look_at_rh(Vec3::new(0., 0., 5. * scale), Vec3::ZERO, Vec3::Y))
        .to_cols_array_2d();
        scene.light_direction = [-1., 0., -1., 0.];
        scene.light_color = [1., 1., 1., 1.];
        scene.ambient_and_intensity = [0., light, 0., 0.];
        scene.camera_position = [0., 0., 5. * scale, 1.];
        r.scene_pipeline.shadow.settings = if name == "shadow-smoke" {
            Some(crate::shadow::ShadowSettings {
                version: 1,
                center: [0.; 3],
                radius: 4.,
                resolution: 512,
                bias: 0.002,
            })
        } else {
            None
        };
        let mut blocker = snapshot_mesh_draw(
            &json!({"id":"neutral:blocker","primitive":"mesh3d","tint":[0.,0.,0.,1.]}),
            0,
        )
        .unwrap();
        blocker.gpu.model = Mat4::from_scale_rotation_translation(
            Vec3::new(0.6, 2., 0.6),
            glam::Quat::IDENTITY,
            Vec3::new(1.5, 0., 1.5),
        )
        .to_cols_array_2d();
        let path = root.join(format!("{name}.png"));
        assert!(
            r.render(
                &[
                    RenderItem::Mesh3D(Arc::new(wall)),
                    RenderItem::Mesh3D(Arc::new(blocker)),
                    RenderItem::Mesh3D(Arc::new(particle))
                ],
                crate::visual::snapshot::snapshot_camera(&s, 96, 96),
                scene,
                &root,
                Some(&path)
            )
            .unwrap()
        );
        let pixel = image::open(path).unwrap().into_rgba8().get_pixel(48, 48).0;
        results.push((name, pixel));
    }
    let get = |name: &str| results.iter().find(|r| r.0 == name).unwrap().1;
    assert!(get("hard")[0] > get("soft")[0] + 50, "{results:?}");
    for name in ["scaled", "clip", "orthographic"] {
        assert!(
            (get(name)[0] as i32 - get("soft")[0] as i32).abs() <= 3,
            "{results:?}"
        );
    }
    assert!(get("dark-smoke")[0] < 3);
    assert!(get("sun-smoke")[0] > 60, "{results:?}");
    assert!(
        get("point-smoke")[0] > get("point-smoke")[2] + 10,
        "{results:?}"
    );
    assert!(
        get("shadow-smoke")[0] + 30 < get("sun-smoke")[0],
        "{results:?}"
    );
    assert!(get("environment-smoke")[0] > 40, "{results:?}");
    assert!(get("additive")[0] > get("soft")[0] + 50);
    let old = r.scene_pipeline.particle_depth.texture.clone().unwrap();
    r.resize(winit::dpi::PhysicalSize::new(128, 64));
    r.render(
        &[],
        crate::visual::snapshot::snapshot_camera(&json!({}), 128, 64),
        crate::gpu_wgpu::drawing::default_scene3d_uniform(),
        &root,
        None,
    )
    .unwrap();
    assert_ne!(r.scene_pipeline.particle_depth.texture.as_ref(), Some(&old));
    r.scene_pipeline.retire(&r.graphics.queue, true);
    assert!(
        r.scene_pipeline.particle_depth.texture.is_none()
            && r.scene_pipeline.particle_depth.binding.is_none()
    );
    assert!(
        r.scene_pipeline
            .particle_depth
            .prepare(
                &r.graphics.device,
                &r.graphics.queue,
                &r.depth_texture,
                Mat4::ZERO.to_cols_array_2d()
            )
            .is_err()
    );
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","pixels":results,"scaleInvariant":true,"resizeRebound":true,"retired":true,"invalidCameraRejected":true})).unwrap()).unwrap();
}
