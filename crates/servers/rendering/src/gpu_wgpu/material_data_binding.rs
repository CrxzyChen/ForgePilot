//! One data group with independent normal and metallic/roughness samplers.

use crate::gpu_wgpu::drawing::TextureBinding;
use wgpu::util::DeviceExt;
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Settings {
    lighting: [f32; 4],
    water: crate::material::water::Uniform,
}
pub const SETTINGS_BYTES: usize = std::mem::size_of::<Settings>();
pub struct AuxiliaryBinding<'a> {
    pub water: Option<&'a crate::material::water::Water>,
    pub texture: &'a TextureBinding,
}
type Auxiliary<'a> = Option<AuxiliaryBinding<'a>>;

fn settings(
    strength: f32,
    direction: [f32; 3],
    water: Option<&crate::material::water::Water>,
) -> Settings {
    assert!(strength.is_finite() && (0.0..=1.0).contains(&strength));
    assert!(
        direction
            .iter()
            .all(|n| n.is_finite() && (-1.0..=1.0).contains(n))
    );
    Settings {
        lighting: [strength, direction[0], direction[1], direction[2]],
        water: water.map_or_else(Default::default, |w| w.uniform()),
    }
}
/// Complete GPU payload identity, including water and floating-point bit patterns.
pub fn settings_key(
    strength: f32,
    direction: [f32; 3],
    water: Option<&crate::material::water::Water>,
) -> [u8; SETTINGS_BYTES] {
    bytemuck::bytes_of(&settings(strength, direction, water))
        .try_into()
        .expect("fixed material settings layout")
}

pub fn layout(device: &wgpu::Device) -> wgpu::BindGroupLayout {
    let texture = |binding| wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    };
    let sampler = |binding| wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        count: None,
    };
    device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("material-data-layout"),
        entries: &[
            texture(0),
            sampler(1),
            texture(2),
            sampler(3),
            texture(4),
            sampler(5),
            wgpu::BindGroupLayoutEntry {
                binding: 6,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            texture(7),
            sampler(8),
        ],
    })
}

pub fn bind(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    normal: &TextureBinding,
    pbr: &TextureBinding,
) -> wgpu::BindGroup {
    bind_with_occlusion(device, layout, normal, pbr, pbr, 0.)
}

/// AO is linear red-channel data and only attenuates ambient, never direct/emission.
pub fn bind_with_occlusion(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    normal: &TextureBinding,
    pbr: &TextureBinding,
    occlusion: &TextureBinding,
    strength: f32,
) -> wgpu::BindGroup {
    bind_with_toon_direction(device, layout, normal, pbr, occlusion, strength, [0.; 3])
}

/// Packed material settings: AO strength and optional asset-root direction toward Toon light.
/// Zero direction retains scene lighting; no additional vertex attributes are required.
pub fn bind_with_toon_direction(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    normal: &TextureBinding,
    pbr: &TextureBinding,
    occlusion: &TextureBinding,
    strength: f32,
    direction: [f32; 3],
) -> wgpu::BindGroup {
    bind_observed(
        device, layout, normal, pbr, occlusion, strength, direction, None, None,
    )
}

pub fn bind_observed(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    normal: &TextureBinding,
    pbr: &TextureBinding,
    occlusion: &TextureBinding,
    strength: f32,
    direction: [f32; 3],
    auxiliary: Auxiliary<'_>,
    observation: Option<(
        &mut crate::static_upload_events::Capture,
        crate::static_upload_events::Resource<'_>,
    )>,
) -> wgpu::BindGroup {
    bind_all(
        device,
        layout,
        normal,
        pbr,
        occlusion,
        strength,
        direction,
        auxiliary,
        observation,
        None,
        None,
    )
}
pub fn bind_mesh_observed(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    normal: &TextureBinding,
    pbr: &TextureBinding,
    occlusion: &TextureBinding,
    strength: f32,
    direction: [f32; 3],
    observation: Option<(
        &mut crate::mesh_upload_events::Capture,
        &crate::visual::draw::MeshDraw,
    )>,
) -> wgpu::BindGroup {
    bind_all(
        device,
        layout,
        normal,
        pbr,
        occlusion,
        strength,
        direction,
        None,
        None,
        observation,
        None,
    )
}
pub fn bind_controller_observed(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    normal: &TextureBinding,
    pbr: &TextureBinding,
    occlusion: &TextureBinding,
    strength: f32,
    direction: [f32; 3],
    auxiliary: Auxiliary<'_>,
    observation: Option<(&mut crate::controller_upload_events::Capture, usize)>,
) -> wgpu::BindGroup {
    bind_all(
        device,
        layout,
        normal,
        pbr,
        occlusion,
        strength,
        direction,
        auxiliary,
        None,
        None,
        observation,
    )
}
fn bind_all(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    normal: &TextureBinding,
    pbr: &TextureBinding,
    occlusion: &TextureBinding,
    strength: f32,
    direction: [f32; 3],
    auxiliary: Auxiliary<'_>,
    observation: Option<(
        &mut crate::static_upload_events::Capture,
        crate::static_upload_events::Resource<'_>,
    )>,
    mesh_observation: Option<(
        &mut crate::mesh_upload_events::Capture,
        &crate::visual::draw::MeshDraw,
    )>,
    controller_observation: Option<(&mut crate::controller_upload_events::Capture, usize)>,
) -> wgpu::BindGroup {
    let data = settings(
        strength,
        direction,
        auxiliary.as_ref().and_then(|a| a.water),
    );
    let auxiliary = auxiliary.map_or(pbr, |a| a.texture);
    let settings = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("material-lighting-settings"),
        contents: bytemuck::bytes_of(&data),
        usage: wgpu::BufferUsages::UNIFORM,
    });
    if let Some((trace, resource)) = observation {
        trace.material(resource, SETTINGS_BYTES);
    }
    if let Some((trace, mesh)) = mesh_observation {
        trace.material(mesh, SETTINGS_BYTES);
    }
    if let Some((trace, part)) = controller_observation {
        trace.material(part, SETTINGS_BYTES, None);
    }
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("material-data-pair"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&normal.view),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::Sampler(&normal.sampler),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: wgpu::BindingResource::TextureView(&pbr.view),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: wgpu::BindingResource::Sampler(&pbr.sampler),
            },
            wgpu::BindGroupEntry {
                binding: 4,
                resource: wgpu::BindingResource::TextureView(&occlusion.view),
            },
            wgpu::BindGroupEntry {
                binding: 5,
                resource: wgpu::BindingResource::Sampler(&occlusion.sampler),
            },
            wgpu::BindGroupEntry {
                binding: 6,
                resource: settings.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 7,
                resource: wgpu::BindingResource::TextureView(&auxiliary.view),
            },
            wgpu::BindGroupEntry {
                binding: 8,
                resource: wgpu::BindingResource::Sampler(&auxiliary.sampler),
            },
        ],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Renderer, gpu_wgpu::drawing::CameraUniform, gpu_wgpu::drawing::GpuMesh3D,
        gpu_wgpu::drawing::Scene3DUniform, visual::draw::MeshDraw, visual::draw::RenderItem,
    };
    fn texture(renderer: &Renderer, rgba: [u8; 4]) -> TextureBinding {
        let size = wgpu::Extent3d {
            width: 1,
            height: 1,
            depth_or_array_layers: 1,
        };
        let texture = renderer
            .graphics
            .device
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("linear-ao-test"),
                size,
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
        renderer.graphics.queue.write_texture(
            texture.as_image_copy(),
            &rgba,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(4),
                rows_per_image: Some(1),
            },
            size,
        );
        let view = texture.create_view(&Default::default());
        let sampler = renderer.graphics.device.create_sampler(&Default::default());
        let bind_group = renderer
            .graphics
            .device
            .create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &renderer.sprite_bind_group_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::Sampler(&sampler),
                    },
                ],
            });
        TextureBinding {
            view,
            sampler,
            _texture: texture,
            bind_group,
            dimensions: [1, 1],
        }
    }
    #[test]
    #[ignore = "local GPU; verifies AO in final color"]
    fn native_occlusion_affects_only_ambient() {
        let root = std::env::temp_dir().join(format!(
            "forgepilot-ao-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&root).unwrap();
        let mut renderer = pollster::block_on(Renderer::offscreen(128, 128)).unwrap();
        let view = glam::camera::rh::view::look_at_mat4(
            glam::Vec3::new(0., 0., 4.),
            glam::Vec3::ZERO,
            glam::Vec3::Y,
        );
        let projection = glam::camera::rh::proj::directx::orthographic(-1., 1., -1., 1., 0.1, 10.);
        let mut evidence = Vec::new();
        for mode in ["diffuse", "toon", "pbr"] {
            let gpu = GpuMesh3D {
                model: glam::Mat4::IDENTITY.to_cols_array_2d(),
                color: [0.6, 0.4, 0.3, 1.],
                alpha_cutoff: -1.,
                toon: if mode == "toon" {
                    [0.5, 0.1, 2.]
                } else {
                    [-1., 0., 0.]
                },
                toon_shadow: [0.3; 3],
                outline: [0.; 4],
                emissive: [0.; 3],
                material_factors: if mode == "pbr" {
                    [0., 0.2, 0.5]
                } else {
                    [0., -1., 1.]
                },
            };
            for (label, rgba, strength, ambient, direct, emission) in [
                ("off", [0, 255, 0, 0], 0., 1., 0., 0.),
                ("black", [0, 255, 255, 0], 1., 1., 0., 0.),
                ("half", [128, 0, 0, 255], 1., 1., 0., 0.),
                ("half-other", [128, 255, 255, 0], 1., 1., 0., 0.),
                ("strength-half", [0, 255, 255, 0], 0.5, 1., 0., 0.),
                ("direct-off", [0, 0, 0, 0], 0., 0., 1., 0.),
                ("direct-on", [0, 0, 0, 0], 1., 0., 1., 0.),
                ("emission-off", [0, 0, 0, 0], 0., 0., 0., 0.2),
                ("emission-on", [0, 0, 0, 0], 1., 0., 0., 0.2),
            ] {
                let ao = texture(&renderer, rgba);
                renderer.white_data_bind_group = bind_with_occlusion(
                    &renderer.graphics.device,
                    &renderer.material_data_layout,
                    &renderer.white_texture,
                    &renderer.white_texture,
                    &ao,
                    strength,
                );
                let mut instance = gpu;
                instance.emissive = [emission; 3];
                let item = RenderItem::Mesh3D(std::sync::Arc::new(MeshDraw {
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
                    gpu: instance,
                    project_path: None,
                    cache_key: "ao-cube".into(),
                    texture_project_path: None,
                    texture_cache_key: None,
                }));
                let scene = Scene3DUniform {
                    view_projection: (projection * view).to_cols_array_2d(),
                    light_direction: [0., 0., -1., 0.],
                    light_color: [1.; 4],
                    ambient_and_intensity: [ambient, direct, 0., 0.],
                    camera_position: [0., 0., 4., 1.],
                };
                let path = root.join(format!("{mode}-{label}.png"));
                renderer
                    .render(
                        &[item],
                        CameraUniform {
                            basis: [1., 0., 0., 1.],
                            origin: [0.; 2],
                            extent: [1.; 2],
                        },
                        scene,
                        &root,
                        Some(&path),
                    )
                    .unwrap();
                let frame = image::open(&path).unwrap().into_rgba8();
                let rgb = *frame.get_pixel(64, 64);
                evidence.push((mode, label, rgb));
                if direct == 0. && emission == 0. {
                    let ao = 1. - strength + strength * f32::from(rgba[0]) / 255.;
                    let metal = if mode == "pbr" { 0.8 } else { 1. };
                    for c in 0..3 {
                        let linear = gpu.color[c] * ao * metal;
                        let srgb = if linear <= 0.0031308 {
                            linear * 12.92
                        } else {
                            1.055 * linear.powf(1. / 2.4) - 0.055
                        };
                        assert!(
                            (f32::from(rgb[c]) - srgb * 255.).abs() < 2.,
                            "{mode}/{label}: {rgb:?}"
                        );
                    }
                }
            }
            let sample = |label| {
                evidence
                    .iter()
                    .find(|(m, l, _)| *m == mode && *l == label)
                    .unwrap()
                    .2
            };
            assert_eq!(sample("half"), sample("half-other"), "AO must ignore G/B/A");
            assert_eq!(
                sample("direct-off"),
                sample("direct-on"),
                "AO altered direct light"
            );
            assert_eq!(
                sample("emission-off"),
                sample("emission-on"),
                "AO altered emission"
            );
        }
        println!("AO GPU evidence: {} (27 cases)", root.display());
    }
}
