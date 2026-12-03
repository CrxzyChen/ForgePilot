use super::super::{DrawResources, EncodeWork, frame, plan::Access};
use super::{Mat4, Variant};
use crate::gpu_wgpu::drawing::{
    CameraUniform, MeshBinding, MeshPartBinding, default_scene3d_uniform,
};
use crate::visual::draw::{MeshDraw, RenderItem};
use glam::Vec3;
use std::{sync::Arc, time::Duration};

fn items() -> Vec<RenderItem> {
    let rows = [
        ([0., 0., 0.5], [0.35, 0.35, 0.35]),
        ([3., 0., 0.5], [0.2; 3]),
        ([-3., 0., 0.5], [0.2; 3]),
        ([1.05, 0.3, 0.5], [0.2; 3]),
        ([-0.4, 0.4, 0.04], [-0.2, 0.2, 0.2]),
        ([0., 1.4, 0.5], [0.3; 3]),
    ]
    .into_iter()
    .enumerate()
    .map(|(i, (position, scale))| {
        serde_json::json!({
            "id":format!("render:aux-{i}"),"space":"3d","primitive":"mesh3d","visible":true,
            "tint":[0.2+ i as f32 *0.1,0.7,0.3,1.],
            "transform3d":{"position":position,"rotation":[0,0,0,1],"scale":scale}
        })
    })
    .collect::<Vec<_>>();
    crate::visual::snapshot::snapshot_render_items(
        &serde_json::json!({"payload":{"drawables":rows}}),
    )
    .unwrap()
}
fn mesh_mut(items: &mut [RenderItem], index: usize) -> &mut MeshDraw {
    let RenderItem::Mesh3D(m) = &mut items[index] else {
        unreachable!()
    };
    Arc::make_mut(m)
}
fn imported(r: &crate::Renderer) -> MeshBinding {
    MeshBinding {
        gpu_bytes: 0,
        static_allocation: Arc::new(()),
        shared_allocations: vec![],
        textures: vec![],
        parts: vec![MeshPartBinding {
            cover_bounds: None,
            mobile_skin: None, ray_surface: None,
            water: None,
            graph: None,
            static_bounds: [[-0.5; 3], [0.5; 3]],
            max_blade_height: 0.,
            waterline: None,
            animated_bounds: None,
            material_data_sources: crate::native_material_images::ImportedSources {
                auxiliary: None,
                water: false,
                normal: None,
                pbr: None,
                occlusion: None,
                strength: 1.,
                direction: [0.; 3],
            },
            alpha_blend: false,
            sort_center: [0.; 3],
            data_bind_group: r.white_data_bind_group.clone(),
            geometry: crate::gpu_wgpu::drawing::MeshGeometry::whole(r.mesh_vertex_buffer.clone()),
            vertex_count: r.mesh_vertex_count,
            color: [1.; 4],
            texture: None,
            emissive_texture: None,
            normal_scale: 1.,
            pbr_factors: [-1., 1.],
            double_sided: false,
            alpha_cutoff: -1.,
            toon: [-1., 0., 0.],
            toon_shadow: [0.; 3],
            outline: [0.; 4],
            emissive: [0.; 3],
        }],
    }
}
fn prepare(r: &mut crate::Renderer, items: &[RenderItem]) {
    r.scene
        .mesh_instances
        .prepare(
            items,
            &r.scene.resources.gpu.mesh_cache,
            &r.graphics.device,
            &r.graphics.queue,
            65536,
        )
        .unwrap();
}
fn draw_resources(r: &crate::Renderer) -> DrawResources<'_> {
    DrawResources {
        environment: r.scene.environment.as_ref(),
        light_probes: r.scene.resources.content.light_probes.prepared(),
        resources: &r.scene.resources,
        material_images: &r.scene.material_images,
        white_texture: &r.white_texture,
        white_data_bind_group: &r.white_data_bind_group,
        mesh_vertex_buffer: &r.mesh_vertex_buffer,
        mesh_vertex_count: r.mesh_vertex_count,
        primitive_instances: &r.scene.primitive_instances,
        sprite_instances: &r.scene.sprite_instances,
        pipeline: &r.pipeline,
        sprite_pipeline: &r.sprite_pipeline,
        glyph_pipeline: &r.glyph_pipeline,
        vertex_buffer: &r.vertex_buffer,
        bind_group: &r.bind_group,
        ui_bind_group: &r.ui_bind_group,
    }
}
// The reference uses the existing already-selected/main encoding contract (None).
// The candidate goes through the actual auxiliary Color::Meshes entry point.
fn capture(
    r: &crate::Renderer,
    items: &[RenderItem],
    view: Mat4,
    candidate: bool,
    samples: u32,
) -> Result<(Vec<u8>, [u64; 3]), String> {
    let device = &r.graphics.device;
    let mut scene = default_scene3d_uniform();
    scene.view_projection = view.to_cols_array_2d();
    r.graphics
        .queue
        .write_buffer(&r.scene3d_buffer, 0, bytemuck::bytes_of(&scene));
    let texture = |format| {
        device.create_texture(&wgpu::TextureDescriptor {
            label: Some("aux-view-test"),
            size: wgpu::Extent3d {
                width: 32,
                height: 32,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        })
    };
    let color = texture(super::super::SCENE_FORMAT);
    let depth = texture(wgpu::TextureFormat::Depth32Float);
    let cv = color.create_view(&Default::default());
    let dv = depth.create_view(&Default::default());
    let rows = items
        .iter()
        .enumerate()
        .map(|(slot, item)| {
            let RenderItem::Mesh3D(m) = item else {
                unreachable!()
            };
            let imported = m
                .project_path
                .as_ref()
                .map(|_| r.scene.resources.gpu.mesh_cache.get(&m.cache_key).unwrap());
            (
                m.as_ref(),
                0,
                imported,
                r.scene.mesh_instances.get(m, slot, 0).unwrap(),
            )
        })
        .collect::<Vec<_>>();
    let group = r.scene_pipeline.bindings.get("main").unwrap();
    let draw = draw_resources(r);
    let mut encoder = device.create_command_encoder(&Default::default());
    let mut work = EncodeWork::default();
    if candidate {
        frame::Color {
            label: "aux-view-test",
            access: Access {
                reads: vec![],
                writes: vec![],
            },
            color: frame::Attachment::View(&cv),
            depth: frame::Attachment::View(&dv),
            resolve: None,
            load: false,
            read_only_depth: false,
            clear: Some(wgpu::Color::TRANSPARENT),
            samples,
            scene: frame::Scene::Ready(group),
            depth_binding: None,
            matrix: view.to_cols_array_2d(),
            draws: frame::Draws::Meshes(rows.into()),
            fullscreen: None,
            sample_boundary: None,
        }
        .encode(
            &mut encoder,
            None,
            &frame::Targets::default(),
            wgpu::Color::TRANSPARENT,
            &draw,
            &r.scene_pipeline.mesh,
            &[],
            None,
            None,
            false,
            false,
            &mut work,
        )?;
    } else {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("aux-uncropped-reference"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &cv,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: &dv,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Clear(1.),
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        let mut bindings = super::super::pass_bindings::Bindings::default();
        for (m, index, imported, instance) in rows {
            assert!(r.scene_pipeline.mesh.encode(
                &draw,
                &mut pass,
                m,
                index,
                imported,
                instance,
                view.determinant() > 0.,
                group,
                samples,
                None,
                &mut bindings,
                None
            )?);
            work.auxiliary_candidates += 1;
            work.auxiliary_submissions += 1;
        }
    }
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("aux-color-depth-readback"),
        size: 16384,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    for (t, offset, aspect) in [
        (&color, 0, wgpu::TextureAspect::All),
        (&depth, 8192, wgpu::TextureAspect::DepthOnly),
    ] {
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: t,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset,
                    bytes_per_row: Some(256),
                    rows_per_image: Some(32),
                },
            },
            wgpu::Extent3d {
                width: 32,
                height: 32,
                depth_or_array_layers: 1,
            },
        );
    }
    let submission = r.graphics.queue.submit(Some(encoder.finish()));
    let (send, receive) = std::sync::mpsc::channel();
    buffer.slice(..).map_async(wgpu::MapMode::Read, move |v| {
        send.send(v).unwrap();
    });
    device
        .poll(wgpu::PollType::Wait {
            submission_index: Some(submission),
            timeout: Some(Duration::from_secs(10)),
        })
        .unwrap();
    receive
        .recv_timeout(Duration::from_secs(10))
        .unwrap()
        .unwrap();
    let bytes = buffer.slice(..).get_mapped_range().unwrap().to_vec();
    buffer.unmap();
    // Compare all real color/depth bytes, excluding unused depth row padding.
    let mut pixels = bytes[..8192].to_vec();
    for row in 0..32 {
        pixels.extend_from_slice(&bytes[8192 + row * 256..8192 + row * 256 + 128]);
    }
    Ok((
        pixels,
        [
            work.auxiliary_candidates,
            work.auxiliary_culled,
            work.auxiliary_submissions,
        ],
    ))
}
fn pair(r: &crate::Renderer, items: &[RenderItem], view: Mat4, expected: [u64; 3]) -> Vec<u8> {
    let (reference, reference_work) = capture(r, items, view, false, 1).unwrap();
    let (candidate, work) = capture(r, items, view, true, 1).unwrap();
    assert_eq!(reference_work, [items.len() as u64, 0, items.len() as u64]);
    assert_eq!(work, expected);
    assert_eq!(candidate, reference);
    candidate
}
fn rejects(r: &crate::Renderer, items: &[RenderItem], samples: u32, expected: &str) {
    assert_eq!(
        capture(r, items, Mat4::IDENTITY, false, samples).unwrap_err(),
        expected
    );
    assert_eq!(
        capture(r, items, Mat4::IDENTITY, true, samples).unwrap_err(),
        expected
    );
}
#[test]
#[ignore = "actual GPU color/depth equivalence and prerequisite admission; root runs explicitly"]
fn auxiliary_views_preserve_pixels_counts_and_prerequisite_errors() {
    let mut r = pollster::block_on(crate::Renderer::offscreen(32, 32)).unwrap();
    let camera = CameraUniform {
        origin: [0.; 2],
        extent: [32.; 2],
        basis: [1., 0., 0., 1.],
    };
    assert!(
        r.render(
            &[],
            camera,
            default_scene3d_uniform(),
            std::path::Path::new("."),
            None
        )
        .unwrap()
    );
    let mut rows = items();
    prepare(&mut r, &rows);
    let main = pair(&r, &rows, Mat4::IDENTITY, [6, 3, 3]);
    assert!(
        main[..8192].iter().any(|b| *b != 0),
        "equality must contain real geometry"
    );
    let reflection =
        Mat4::from_translation(Vec3::new(0., 1.6, 0.)) * Mat4::from_scale(Vec3::new(1., -1., 1.));
    let reflected = pair(&r, &rows, reflection, [6, 5, 1]);
    assert!(
        reflected[..8192].iter().any(|b| *b != 0),
        "off-main sentinel survives its reflection view"
    );
    assert_ne!(reflected, main);
    // Same identity, changed transform and mirrored/sheared model: no aux history.
    let moved = mesh_mut(&mut rows, 1);
    let mut model = Mat4::from_scale_rotation_translation(
        Vec3::new(-0.2, 0.2, 0.2),
        glam::Quat::IDENTITY,
        Vec3::new(-0.6, -0.3, 0.5),
    );
    model.y_axis.x = 0.15;
    moved.gpu.model = model.to_cols_array_2d();
    prepare(&mut r, &rows);
    pair(&r, &rows, Mat4::IDENTITY, [6, 2, 4]);
    // Unknown animation bounds must not cull an outside part. Published current
    // bounds become usable without changing its semantic/cache identity.
    let animated = mesh_mut(&mut rows, 2);
    animated.project_path = Some("neutral-aux.glb".into());
    animated.cache_key = "neutral-aux".into();
    animated.animation = Some(crate::animation_draw::AnimationDraw {
        binding:
            serde_json::json!({"schemaVersion":crate::native_controller_presentation::BINDING})
                .into(),
        root_motion: None,
        constraints: None,
        morph: None,
        lod: None,
        bone_lod: None,
        mesh_id: "neutral-aux".into(),
        mesh_hash: "neutral-aux".into(),
        tick: 1,
    });
    let model = imported(&r);
    r.scene
        .resources
        .gpu
        .mesh_cache
        .insert("neutral-aux".into(), model);
    prepare(&mut r, &rows);
    pair(&r, &rows, Mat4::IDENTITY, [6, 1, 5]);
    r.scene
        .resources
        .gpu
        .mesh_cache
        .get_mut("neutral-aux")
        .unwrap()
        .parts[0]
        .animated_bounds = Some([[-0.5; 3], [0.5; 3]]);
    pair(&r, &rows, Mat4::IDENTITY, [6, 2, 4]);
    // Culled invalid candidates retain exactly the original prerequisite errors.
    let mut bad = vec![rows[2].clone()];
    mesh_mut(&mut bad, 0).animation = None;
    prepare(&mut r, &bad);
    let graph=crate::material::graph::compile(&serde_json::json!({"version":1,"nodes":[{"id":"c","op":"constant","value":[0.2,0.3,0.4]}],"outputs":{"baseColor":"c"}})).unwrap();
    r.scene
        .resources
        .gpu
        .mesh_cache
        .get_mut("neutral-aux")
        .unwrap()
        .parts[0]
        .graph = Some(Arc::new(graph));
    rejects(&r, &bad, 1, "MATERIAL_GRAPH_PIPELINE_MISSING");
    r.scene
        .resources
        .gpu
        .mesh_cache
        .get_mut("neutral-aux")
        .unwrap()
        .parts[0]
        .graph = None;
    let key = Variant::surface(false, true, false, true);
    let variant = r
        .scene_pipeline
        .mesh
        .default
        .pipelines
        .remove(&key)
        .unwrap();
    rejects(&r, &bad, 1, "MESH_PIPELINE_VARIANT_MISSING");
    r.scene_pipeline.mesh.default.pipelines.insert(key, variant);
    mesh_mut(&mut bad, 0).material = Some(crate::native_material_selected::Parameters {
        mode: "pbr".into(),
        alpha: "opaque".into(),
        cutoff: 0.,
        metallic: 0.,
        roughness: 1.,
        double_sided: false,
        normal_texture: Some(
            serde_json::json!({"id":"image:missing","kind":"image","projectPath":"missing.png","sourceHash":"0".repeat(64)}),
        ),
        metallic_roughness_texture: None,
    });
    rejects(&r, &bad, 1, "NATIVE_MATERIAL_DATA_BINDING_MISSING");
    mesh_mut(&mut bad, 0).material = None;
    mesh_mut(&mut bad, 0).sprite_surface = Some(crate::visual::sprite_surface::SpriteSurface {
        uv: [0., 0., 1., 1.],
        next_uv: [0., 0., 1., 1.],
        blend: 0.,
        lit: true,
        additive: false,
        medium: [0.; 4],
    });
    rejects(&r, &bad, 1, "SPRITE_SURFACE_INSTANCE_MISSING");
    prepare(&mut r, &bad);
    rejects(&r, &bad, 1, "SPRITE_SURFACE_TEXTURE_MISSING");
    mesh_mut(&mut bad, 0).texture_cache_key = Some("aux-white".into());
    r.scene
        .resources
        .gpu
        .texture_cache
        .insert("aux-white".into(), r.white_texture.clone());
    mesh_mut(&mut bad, 0).sprite_surface.as_mut().unwrap().uv[2] = 0.01;
    rejects(&r, &bad, 1, "SPRITE_SURFACE_ATLAS_RESOLUTION");
    mesh_mut(&mut bad, 0).sprite_surface.as_mut().unwrap().uv[2] = 1.;
    rejects(&r, &bad, 1, "SPRITE_SURFACE_SAMPLE_COUNT");
    rejects(&r, &bad, crate::SAMPLE_COUNT, "PARTICLE_DEPTH_MISSING");
    r.release_presentation_resources();
    assert_eq!(r.scene.mesh_instances.live_outputs(), 0);
    assert_eq!(r.scene.primitive_instances.live_outputs(), 0);
}
