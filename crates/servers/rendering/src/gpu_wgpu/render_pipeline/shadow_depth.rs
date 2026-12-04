//! Depth-only GPU implementation owned by the scene pipeline shadow feature.
#![allow(dead_code)]

use crate::gpu_wgpu::drawing::GpuMesh3D;
use crate::gpu_wgpu::drawing::Vertex3D;
use std::mem::size_of;
use wgpu::util::DeviceExt;

pub use super::depth_geometry::Caster;

#[cfg(test)]
mod tests {
    use super::{Caster, DeviceExt, ShadowDepth};
    use crate::{Renderer, gpu_wgpu::drawing::GpuMesh3D, gpu_wgpu::drawing::Vertex3D};
    #[test]
    #[ignore = "requires local GPU; explicit final-color shadow acceptance"]
    fn native_shadow_receiver_direct_light_only() {
        use crate::{
            gpu_wgpu::drawing::CameraUniform, gpu_wgpu::drawing::Scene3DUniform,
            visual::draw::MeshDraw, visual::draw::RenderItem,
        };
        let root = std::env::temp_dir().join(format!(
            "forgepilot-shadow-receiver-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&root).unwrap();
        let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
        let pipelines = renderer
            .scene_pipeline
            .shadow
            .depth
            .raster
            .pipeline_identities();
        let projection_buffer = renderer
            .scene_pipeline
            .shadow
            .depth
            .projection
            .matrix
            .clone();
        let projection_group = renderer
            .scene_pipeline
            .shadow
            .depth
            .projection
            .group_identity();
        let mut observed_pipelines = Vec::new();
        let mut check_retained = |r: &Renderer| {
            let depth = &r.scene_pipeline.shadow.depth;
            let actual = depth.raster.pipeline_identities();
            for pipeline in &actual {
                if !observed_pipelines.contains(pipeline) {
                    observed_pipelines.push(pipeline.clone());
                }
            }
            assert_eq!(
                observed_pipelines.len(),
                3,
                "resolution must not create replacement pipelines"
            );
            assert_eq!(actual, pipelines);
            assert_eq!(depth.projection.matrix, projection_buffer);
            assert_eq!(depth.projection.group_identity(), projection_group);
        };
        check_retained(&renderer);
        let view = glam::camera::rh::view::look_at_mat4(
            glam::Vec3::new(0., 0., 4.),
            glam::Vec3::ZERO,
            glam::Vec3::Y,
        );
        let projection =
            glam::camera::rh::proj::directx::orthographic(-1.5, 1.5, -1.5, 1.5, 0.1, 10.);
        let items: Vec<_> = [
            ([0., 0., -0.2], [2.5, 2.5, 0.1]),
            ([-0.4, 0., 0.6], [0.4, 0.8, 0.2]),
        ]
        .into_iter()
        .map(|(position, scale)| {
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
                    model: (glam::Mat4::from_translation(position.into())
                        * glam::Mat4::from_scale(scale.into()))
                    .to_cols_array_2d(),
                    color: [0.7, 0.6, 0.5, 1.],
                    alpha_cutoff: -1.,
                    toon: [-1., 0., 0.],
                    toon_shadow: [0.; 3],
                    outline: [0.; 4],
                    emissive: [0.1, 0.05, 0.02],
                    material_factors: [0., -1., 1.],
                },
                project_path: None,
                cache_key: "shadow-cube".into(),
                texture_project_path: None,
                texture_cache_key: None,
            }))
        })
        .collect();
        let mut outputs = Vec::new();
        for (name, enabled, intensity) in [
            ("off", false, 1.),
            ("on", true, 1.),
            ("ambient-off", false, 0.),
            ("ambient-on", true, 0.),
            ("off-again", false, 1.),
        ] {
            renderer.scene_pipeline.shadow.settings =
                enabled.then_some(crate::shadow::ShadowSettings {
                    version: 1,
                    center: [0.; 3],
                    radius: 2.,
                    resolution: 1024,
                    bias: 0.002,
                });
            let scene = Scene3DUniform {
                view_projection: (projection * view).to_cols_array_2d(),
                light_direction: [1., 0., -1., 0.],
                light_color: [1.; 4],
                ambient_and_intensity: [0.22, intensity, 0., 0.],
                camera_position: [0., 0., 4., 1.],
            };
            let path = root.join(format!("{name}.png"));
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
            outputs.push(image::open(path).unwrap().into_rgba8());
            check_retained(&renderer);
        }
        let darkened = outputs[0]
            .pixels()
            .zip(outputs[1].pixels())
            .filter(|(a, b)| i16::from(a[0]) - i16::from(b[0]) > 20)
            .count();
        assert!(
            darkened > 500,
            "receiver has no substantial shadow: {darkened}"
        );
        assert_eq!(
            outputs[2].as_raw(),
            outputs[3].as_raw(),
            "shadow altered ambient/emission"
        );
        assert_eq!(
            outputs[0].as_raw(),
            outputs[4].as_raw(),
            "disabling shadow left stale shading"
        );
        let settings = crate::shadow::ShadowSettings {
            version: 1,
            center: [0.; 3],
            radius: 2.,
            resolution: 1024,
            bias: 0.002,
        };
        let scene = Scene3DUniform {
            view_projection: (projection * view).to_cols_array_2d(),
            light_direction: [1., 0., -1., 0.],
            light_color: [1.; 4],
            ambient_and_intensity: [0.22, 1., 0., 0.],
            camera_position: [0., 0., 4., 1.],
        };
        let draw = |r: &mut Renderer, name: &str| {
            let path = root.join(format!("{name}.png"));
            r.render(
                &items,
                CameraUniform {
                    basis: [1., 0., 0., 1.],
                    origin: [0., 0.],
                    extent: [1., 1.],
                },
                scene,
                &root,
                Some(&path),
            )
            .map(|_| path)
        };
        // Invalid settings must not become a successful empty frame or replace
        // a valid target. A caller may repair settings for this isolated test;
        // ordinary sessions retain their existing fail/retire policy.
        let identity = renderer.scene_pipeline.shadow.depth.texture.clone();
        for (name, bad) in [
            (
                "invalid-resolution",
                crate::shadow::ShadowSettings {
                    resolution: 4096,
                    ..settings
                },
            ),
            (
                "invalid-bias",
                crate::shadow::ShadowSettings {
                    bias: f64::NAN,
                    ..settings
                },
            ),
        ] {
            renderer.scene_pipeline.shadow.settings = Some(bad);
            assert!(
                draw(&mut renderer, name)
                    .unwrap_err()
                    .contains("invalid bounded")
            );
            assert!(!root.join(format!("{name}.png")).exists());
            assert_eq!(renderer.scene_pipeline.shadow.depth.texture, identity);
            check_retained(&renderer);
        }
        for resolution in [256, 1024] {
            let previous_target = renderer.scene_pipeline.shadow.depth.texture.clone();
            renderer.scene_pipeline.shadow.settings = Some(crate::shadow::ShadowSettings {
                resolution,
                ..settings
            });
            let path = draw(&mut renderer, &format!("resize-{resolution}")).unwrap();
            assert_eq!(
                renderer.scene_pipeline.shadow.depth.texture.width(),
                resolution
            );
            if resolution == 1024 {
                assert_eq!(image::open(path).unwrap().into_rgba8(), outputs[1]);
            }
            assert_ne!(
                renderer.scene_pipeline.shadow.depth.texture,
                previous_target
            );
            check_retained(&renderer);
            let inventory = renderer.scene_pipeline.inventory().unwrap();
            let exported = inventory
                .textures
                .iter()
                .find(|t| t.role == "shadow-depth")
                .unwrap();
            assert_eq!(
                *exported.texture,
                renderer.scene_pipeline.shadow.depth.texture
            );
            assert_eq!(
                crate::renderer_frame_targets::describe(
                    exported.role,
                    exported.texture,
                    exported.resource_budget
                )
                .unwrap()["payloadBytes"],
                u64::from(resolution) * u64::from(resolution) * 4
            );
        }
        let same_target = renderer.scene_pipeline.shadow.depth.texture.clone();
        let same_path = draw(&mut renderer, "resize-unchanged").unwrap();
        assert_eq!(renderer.scene_pipeline.shadow.depth.texture, same_target);
        assert_eq!(image::open(same_path).unwrap().into_rgba8(), outputs[1]);
        check_retained(&renderer);
        // Exercise the attachment helper's own failure transaction as well as
        // the original authored-settings rejection above.
        assert_eq!(
            renderer
                .scene_pipeline
                .shadow
                .depth
                .resize(&renderer.graphics.device, 4096)
                .unwrap_err(),
            "unsupported shadow map resolution"
        );
        assert_eq!(renderer.scene_pipeline.shadow.depth.texture, same_target);
        check_retained(&renderer);
        renderer.release_presentation_resources();
        assert!(renderer.scene_pipeline.shadow.settings.is_none());
        let path = draw(&mut renderer, "retired-off").unwrap();
        assert_eq!(image::open(path).unwrap().into_rgba8(), outputs[0]);
        check_retained(&renderer);
        renderer.scene_pipeline.shadow.settings = Some(settings);
        let path = draw(&mut renderer, "reopened-on").unwrap();
        assert_eq!(image::open(path).unwrap().into_rgba8(), outputs[1]);
        check_retained(&renderer);
        println!(
            "native receiver evidence: {}; darkened pixels: {darkened}",
            root.display()
        );
    }
    #[test]
    #[ignore = "requires local GPU; explicit shadow-depth acceptance"]
    fn native_shadow_depth_mask_culling_and_mirror() {
        let root = std::env::temp_dir().join(format!(
            "forgepilot-shadow-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&root).unwrap();
        let mut image = image::RgbaImage::new(2, 1);
        image.put_pixel(0, 0, image::Rgba([255, 255, 255, 0]));
        image.put_pixel(1, 0, image::Rgba([255, 255, 255, 255]));
        image.save(root.join("mask.png")).unwrap();
        let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
        renderer
            .preparation()
            .load_texture("mask", "mask.png", wgpu::FilterMode::Nearest, &root, None)
            .unwrap();
        let vertices: Vec<Vertex3D> = [
            [-0.8, -0.8, 0., 0., 0.],
            [0.8, -0.8, 0., 1., 0.],
            [0.8, 0.8, 0., 1., 1.],
            [-0.8, -0.8, 0., 0., 0.],
            [0.8, 0.8, 0., 1., 1.],
            [-0.8, 0.8, 0., 0., 1.],
        ]
        .iter()
        .map(|v| Vertex3D {
            position: [v[0], v[1], v[2]],
            normal: [0., 0., 1.],
            uv: [v[3], v[4]],
            outline_normal: [0., 0., 1.],
            tangent: [1., 0., 0., 1.],
        })
        .collect();
        let buffer =
            renderer
                .graphics
                .device
                .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("shadow-fixture"),
                    contents: bytemuck::cast_slice(&vertices),
                    usage: wgpu::BufferUsages::VERTEX,
                });
        let shadow = ShadowDepth::new(
            &renderer.graphics.device,
            &renderer.sprite_bind_group_layout,
            256,
        )
        .unwrap();
        assert!(
            ShadowDepth::new(
                &renderer.graphics.device,
                &renderer.sprite_bind_group_layout,
                65536
            )
            .is_err()
        );
        let extent = 1. / (1. - 2. / 256.);
        let matrix = [
            -1. / extent,
            0.,
            0.,
            0.,
            0.,
            1. / extent,
            0.,
            0.,
            0.,
            0.,
            1. / (2. * extent),
            0.,
            0.,
            0.,
            0.5,
            1.,
        ];
        for (name, cutoff, alpha, double_sided, mirror) in [
            ("opaque", -1., 1., true, false),
            ("mask", 0.5, 1., true, false),
            ("factor-hidden", 0.5, 0.2, true, false),
            ("back-culled", -1., 1., false, false),
            ("mirror-back", -1., 1., false, true),
        ] {
            let gpu = GpuMesh3D {
                model: glam::Mat4::from_scale(glam::Vec3::new(
                    if mirror { -1. } else { 1. },
                    1.,
                    1.,
                ))
                .to_cols_array_2d(),
                color: [1., 1., 1., alpha],
                alpha_cutoff: cutoff,
                toon: [-1., 0., 0.],
                toon_shadow: [0.; 3],
                outline: [0.; 4],
                emissive: [0.; 3],
                material_factors: [0., -1., 1.],
            };
            let mut encoder = renderer
                .graphics
                .device
                .create_command_encoder(&Default::default());
            shadow
                .render(
                    &renderer.graphics.device,
                    &renderer.graphics.queue,
                    &mut encoder,
                    matrix,
                    &[Caster {
                        first: 0,
                        indices: None,
                        skin: None,
                        prepared_instance: None,
                        vertices: buffer.slice(..),
                        count: 6,
                        material: &renderer.scene.resources.gpu.texture_cache["mask"].bind_group,
                        instance: gpu,
                        double_sided,
                    }],
                )
                .unwrap();
            let readback = renderer
                .graphics
                .device
                .create_buffer(&wgpu::BufferDescriptor {
                    label: Some("shadow-depth-readback"),
                    size: 256 * 256 * 4,
                    usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                    mapped_at_creation: false,
                });
            encoder.copy_texture_to_buffer(
                wgpu::TexelCopyTextureInfo {
                    texture: &shadow.texture,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::DepthOnly,
                },
                wgpu::TexelCopyBufferInfo {
                    buffer: &readback,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(1024),
                        rows_per_image: Some(256),
                    },
                },
                wgpu::Extent3d {
                    width: 256,
                    height: 256,
                    depth_or_array_layers: 1,
                },
            );
            renderer.graphics.queue.submit(Some(encoder.finish()));
            let (sender, receiver) = std::sync::mpsc::channel();
            readback
                .slice(..)
                .map_async(wgpu::MapMode::Read, move |result| {
                    let _ = sender.send(result);
                });
            renderer
                .graphics
                .device
                .poll(wgpu::PollType::wait_indefinitely())
                .unwrap();
            receiver
                .recv_timeout(std::time::Duration::from_secs(5))
                .unwrap()
                .unwrap();
            let mapped = readback.slice(..).get_mapped_range().unwrap();
            let depths: &[f32] = bytemuck::cast_slice(&mapped);
            let left = depths[128 * 256 + 80];
            let right = depths[128 * 256 + 176];
            match name {
                "opaque" => assert!((left - 0.5).abs() < 1e-5 && (right - 0.5).abs() < 1e-5),
                "mask" => assert!((left - 0.5).abs() < 1e-5 && right == 1.),
                _ => assert!(left == 1. && right == 1., "{name}: {left} {right}"),
            };
            let bytes: Vec<u8> = depths
                .iter()
                .flat_map(|v| {
                    let gray = (v * 255.).round() as u8;
                    [gray, gray, gray, 255]
                })
                .collect();
            image::RgbaImage::from_raw(256, 256, bytes)
                .unwrap()
                .save(root.join(format!("{name}.png")))
                .unwrap();
            drop(mapped);
            readback.unmap();
        }
        println!("native shadow evidence: {}", root.display());
    }
}
#[derive(Debug)]
pub struct ShadowDepth {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
    pub projection: super::depth_geometry::Projection,
    pub raster: super::depth_geometry::DepthRaster,
}
impl ShadowDepth {
    pub(super) fn target(
        device: &wgpu::Device,
        resolution: u32,
    ) -> Result<(wgpu::Texture, wgpu::TextureView), String> {
        Self::layered_target(device,resolution,1)
    }
    fn layered_target(device:&wgpu::Device,resolution:u32,layers:u32) -> Result<(wgpu::Texture,wgpu::TextureView),String> {
        if ![256, 512, 1024, 2048].contains(&resolution)
            || resolution > device.limits().max_texture_dimension_2d
        {
            return Err("unsupported shadow map resolution".into());
        }
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("player-shadow-depth"),
            size: wgpu::Extent3d {
                width: resolution,
                height: resolution,
                depth_or_array_layers: layers,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = Self::layer_view(&texture,0);
        Ok((texture, view))
    }
    pub(super) fn layer_view(texture:&wgpu::Texture,layer:u32)->wgpu::TextureView {
        texture.create_view(&wgpu::TextureViewDescriptor {dimension:Some(wgpu::TextureViewDimension::D2),
            base_array_layer:layer,array_layer_count:Some(1),..Default::default()})
    }
    pub fn new(
        device: &wgpu::Device,
        material_layout: &wgpu::BindGroupLayout,
        resolution: u32,
    ) -> Result<Self, String> {
        let (texture, view) = Self::target(device, resolution)?;
        let raster = super::depth_geometry::DepthRaster::new(device, material_layout);
        let projection = raster.projection(device);
        Ok(Self {
            texture,
            view,
            projection,
            raster,
        })
    }
    /// The owner stays on one device/layout. Resolution changes only attachments;
    /// the scene binding observes the new texture identity in the existing path.
    pub fn resize(&mut self, device: &wgpu::Device, resolution: u32) -> Result<(), String> {
        self.resize_layers(device,resolution,1)
    }
    pub(super) fn resize_layers(&mut self,device:&wgpu::Device,resolution:u32,layers:u32)->Result<(),String>{
        if self.texture.width() == resolution && self.texture.depth_or_array_layers()==layers {
            return Ok(());
        }
        let (texture, view) = Self::layered_target(device, resolution,layers)?;
        self.texture = texture;
        self.view = view;
        Ok(())
    }
    pub fn render(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        matrix: [f32; 16],
        casters: &[Caster<'_>],
    ) -> Result<(), String> {
        self.render_observed(device, queue, encoder, matrix, casters, None)
    }
    pub fn render_observed(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        matrix: [f32; 16],
        casters: &[Caster<'_>],
        timestamp_writes: Option<wgpu::RenderPassTimestampWrites<'_>>,
    ) -> Result<(), String> {
        self.render_upload_observed(
            device,
            queue,
            encoder,
            matrix,
            casters,
            timestamp_writes,
            None,
        )
    }
    pub fn render_upload_observed(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        matrix: [f32; 16],
        casters: &[Caster<'_>],
        timestamp_writes: Option<wgpu::RenderPassTimestampWrites<'_>>,
        mut trace: Option<&mut crate::frame_upload_events::Capture>,
    ) -> Result<(), String> {
        self.raster.encode(
            device,
            queue,
            encoder,
            &self.projection,
            &self.view,
            matrix,
            casters,
            timestamp_writes,
            trace,
        )
    }
}

#[cfg(feature = "inspection")]
/// Unprepared rigid geometry for the upload observation fixture. The mobile
/// skin binding stays inside the rendering backend.
pub fn unprepared_rigid_caster<'a>(
    vertices: wgpu::BufferSlice<'a>,
    count: u32,
    material: &'a wgpu::BindGroup,
    instance: crate::gpu_wgpu::drawing::GpuMesh3D,
    double_sided: bool,
) -> Caster<'a> {
    Caster {
        first: 0,
        indices: None,
        skin: None,
        prepared_instance: None,
        vertices,
        count,
        material,
        instance,
        double_sided,
    }
}
