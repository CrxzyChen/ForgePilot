use crate::gpu_wgpu::drawing::{CameraUniform, GpuPrimitive, Scene3DUniform};
use crate::gpu_wgpu::drawing::{GpuMesh3D, GpuSprite};
use crate::visual::draw::{MeshDraw, RenderItem, SpriteDraw};
use winit::dpi::PhysicalSize;

use super::*;

#[test]
#[ignore = "requires local GPU; run explicitly for render-target changes"]
fn multisample_resize_capture_and_mixed_pipelines() {
    let root = std::env::temp_dir().join(format!(
        "forgepilot-msaa-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir(&root).unwrap();
    image::RgbaImage::from_pixel(2, 2, image::Rgba([255, 255, 255, 255]))
        .save(root.join("white.png"))
        .unwrap();
    let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
    let identity = [
        [1., 0., 0., 0.],
        [0., 1., 0., 0.],
        [0., 0., 1., 0.],
        [0., 0., 0., 1.],
    ];
    let scene = Scene3DUniform {
        view_projection: identity,
        light_direction: [0., 0., -1., 0.],
        light_color: [1.; 4],
        ambient_and_intensity: [0.22, 1., 0., 0.],
        camera_position: [0., 0., 3., 1.],
    };
    let items = vec![
        RenderItem::Mesh3D(std::sync::Arc::new(MeshDraw {
            stream_cell: None,
            terrain: None,
            sprite_surface: None,
            lod_coverage: 0,
            lod_mesh_keys: Vec::new(),
            variant_meshes: vec![],
            semantic_id: None,
            material: None,
            texture_expected_hash: None,
            expected_hash: None,
            animation: None,
            gpu: GpuMesh3D {
                model: identity,
                color: [0.3, 0.4, 0.5, 1.],
                alpha_cutoff: -1.,
                toon: [-1., 0., 0.],
                toon_shadow: [0.; 3],
                outline: [0.; 4],
                emissive: [0.; 3],
                material_factors: [0., -1., 1.],
            },
            project_path: None,
            cache_key: "test-cube".into(),
            texture_project_path: None,
            texture_cache_key: None,
        })),
        RenderItem::Primitive(GpuPrimitive {
            position: [0.05, 0.05],
            size: [0.2, 0.2],
            layer: 1.,
            color: [1., 0., 0., 1.],
            basis: [1., 0., 0., 1.],
        }),
        RenderItem::Sprite(SpriteDraw {
            upload_identity: None,
            ui_raster: None,
            expected_hash: None,
            gpu: GpuSprite {
                position: [0.7, 0.7],
                size: [0.2, 0.2],
                layer: 2.,
                rotation: 0.3,
                tint: [0., 1., 0., 1.],
                pivot: [0.5, 0.5],
                uv_origin: [0., 0.],
                uv_size: [1., 1.],
            },
            project_path: "white.png".into(),
            cache_key: "test-white".into(),
            filter: wgpu::FilterMode::Nearest,
            atlas_region: None,
            atlas_pixels: false,
            affine_basis: None,
            screen_space: false,
        }),
        RenderItem::UiPrimitive(GpuPrimitive {
            position: [0.45, 0.45],
            size: [0.1, 0.1],
            layer: 3.,
            color: [0., 0., 1., 1.],
            basis: [1., 0., 0., 1.],
        }),
    ];
    for (width, height) in [(128, 128), (257, 129), (64, 256)] {
        renderer.resize(PhysicalSize::new(width, height));
        renderer.resize(PhysicalSize::new(0, 0)); // Minimization retains valid targets.
        assert_eq!(
            (
                renderer.graphics.config.width,
                renderer.graphics.config.height
            ),
            (width, height)
        );
        assert_eq!(renderer.depth_texture.sample_count(), crate::SAMPLE_COUNT);
        let path = root.join(format!("{width}-{height}.png"));
        assert!(
            renderer
                .render(
                    &items,
                    CameraUniform {
                        basis: [1., 0., 0., 1.],
                        origin: [0., 0.],
                        extent: [1., 1.]
                    },
                    scene,
                    &root,
                    Some(&path)
                )
                .unwrap()
        );
        let output = image::open(&path).unwrap().into_rgba8();
        assert_eq!(output.dimensions(), (width, height));
        assert!(
            output.pixels().any(|p| p[0] > 240 && p[1] < 5),
            "red primitive missing"
        );
        assert!(
            output.pixels().any(|p| p[1] > 240 && p[0] < 5),
            "green sprite missing"
        );
    }
    println!("MSAA resize/capture evidence: {}", root.display());
}
