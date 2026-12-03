//! Domain-owned implementation extracted from the former application root.
use bytemuck::Pod;
use bytemuck::Zeroable;
use glam::Mat4;
use serde::Serialize;
use std::sync::Arc;

pub use crate::draw_types::*;
use crate::native_material_images;

#[derive(Debug, Clone)]
pub struct TextureBinding {
    pub view: wgpu::TextureView,
    pub sampler: wgpu::Sampler,
    pub _texture: wgpu::Texture,
    pub bind_group: wgpu::BindGroup,
    pub dimensions: [u32; 2],
}

#[derive(Debug, Clone)]
pub struct MeshBinding {
    pub gpu_bytes: u64,
    pub static_allocation: Arc<()>,
    /// Payload shared with another binding, retained even if its cache entry retires.
    pub shared_allocations: Vec<(Arc<()>, u64)>,
    pub parts: Vec<MeshPartBinding>,
    pub textures: Vec<Arc<crate::static_mesh_gpu::textures::Binding>>,
}

impl MeshBinding {
    pub fn payload_allocations(&self) -> impl Iterator<Item = (&Arc<()>, u64)> {
        std::iter::once((&self.static_allocation, self.gpu_bytes)).chain(
            self.shared_allocations
                .iter()
                .map(|(id, bytes)| (id, *bytes)),
        )
    }
}

#[derive(Debug, Clone)]
pub struct MeshGeometry {
    pub(crate) survey: Option<Arc<crate::static_glb::surface_grid_bounds::Bounds>>,
    pub(crate) clusters: Option<Arc<[crate::static_glb::TriangleCluster]>>,
    pub(crate) corner_order: Option<Arc<[u32]>>,
    pub raster_indices: Option<std::ops::Range<u64>>,
    pub buffer: wgpu::Buffer,
    pub bytes: std::ops::Range<u64>,
}
impl MeshGeometry {
    pub fn whole(buffer: wgpu::Buffer) -> Self {
        let bytes = 0..buffer.size();
        Self { buffer, bytes, survey:None, raster_indices: None, corner_order: None, clusters: None }
    }
    pub fn index_slice(&self) -> Option<wgpu::BufferSlice<'_>> {
        self.raster_indices.clone().map(|r| self.buffer.slice(r))
    }
    pub fn slice(&self) -> wgpu::BufferSlice<'_> {
        self.buffer.slice(self.bytes.clone())
    }
}

#[derive(Debug, Clone)]
pub struct MeshPartBinding {
    pub(crate) cover_bounds: Option<[f32; 4]>,
    pub(crate) ray_surface: Option<Arc<[[u8;8]]>>,
    pub(crate) mobile_skin: Option<Arc<super::render_pipeline::mobile_skin::Binding>>,
    pub water: Option<crate::material::water::Water>,
    pub graph: Option<Arc<crate::material::graph::Program>>,
    pub static_bounds: [[f32; 3]; 2],
    pub max_blade_height: f32,
    pub(crate) waterline: Option<Box<crate::waterline::Sections>>,
    pub material_data_sources: native_material_images::ImportedSources,
    pub animated_bounds: Option<[[f32; 3]; 2]>,
    pub alpha_blend: bool,
    pub sort_center: [f32; 3],
    pub data_bind_group: wgpu::BindGroup,
    pub geometry: MeshGeometry,
    pub vertex_count: u32,
    pub color: [f32; 4],
    pub texture: Option<usize>,
    pub emissive_texture: Option<usize>,
    pub normal_scale: f32,
    pub pbr_factors: [f32; 2],
    pub double_sided: bool,
    pub alpha_cutoff: f32,
    pub toon: [f32; 3],
    pub toon_shadow: [f32; 3],
    pub outline: [f32; 4],
    pub emissive: [f32; 3],
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct CameraUniform {
    pub origin: [f32; 2],
    pub extent: [f32; 2],
    pub basis: [f32; 4],
}

pub fn create_depth_target(
    device: &wgpu::Device,
    config: &wgpu::SurfaceConfiguration,
    sampled: bool,
) -> (wgpu::Texture, wgpu::TextureView) {
    let mut usage = wgpu::TextureUsages::RENDER_ATTACHMENT;
    if sampled {
        usage |= wgpu::TextureUsages::TEXTURE_BINDING;
    } else if cfg!(target_os = "android") && device.adapter_info().backend == wgpu::Backend::Vulkan {
        usage |= wgpu::TextureUsages::TRANSIENT_ATTACHMENT;
    }
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("generic-player-depth"),
        size: wgpu::Extent3d {
            width: config.width.max(1),
            height: config.height.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: crate::SAMPLE_COUNT,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth32Float,
        usage,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

pub fn painter_depth_state() -> wgpu::DepthStencilState {
    // 2D/UI shares the 3D depth attachment but keeps authored painter order.
    wgpu::DepthStencilState {
        format: wgpu::TextureFormat::Depth32Float,
        depth_write_enabled: Some(false),
        depth_compare: Some(wgpu::CompareFunction::Always),
        stencil: wgpu::StencilState::default(),
        bias: wgpu::DepthBiasState::default(),
    }
}

pub fn sprite_uv_region(region: [f32; 4], dimensions: [u32; 2]) -> [f32; 4] {
    if region.iter().all(|value| (0.0..=1.0).contains(value)) {
        return region;
    }
    [
        region[0] / dimensions[0].max(1) as f32,
        region[1] / dimensions[1].max(1) as f32,
        region[2] / dimensions[0].max(1) as f32,
        region[3] / dimensions[1].max(1) as f32,
    ]
}
pub fn sprite_uv_pixels(region: [f32; 4], dimensions: [u32; 2]) -> Result<[f32; 4], String> {
    if dimensions.iter().any(|v| *v == 0 || *v > 4096)
        || region
            .iter()
            .any(|v| !v.is_finite() || *v < 0. || *v > 4096. || v.fract() != 0.)
        || region[2] < 1.
        || region[3] < 1.
        || region[0] + region[2] > dimensions[0] as f32
        || region[1] + region[3] > dimensions[1] as f32
    {
        return Err("RUNTIME_SPRITE_ATLAS_INVALID: pixel rectangle exceeds decoded image".into());
    }
    Ok([
        region[0] / dimensions[0] as f32,
        region[1] / dimensions[1] as f32,
        region[2] / dimensions[0] as f32,
        region[3] / dimensions[1] as f32,
    ])
}

pub fn create_white_texture(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    layout: &wgpu::BindGroupLayout,
) -> TextureBinding {
    let size = wgpu::Extent3d {
        width: 1,
        height: 1,
        depth_or_array_layers: 1,
    };
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("generic-player-white-material"),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    queue.write_texture(
        texture.as_image_copy(),
        &[255, 255, 255, 255],
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(4),
            rows_per_image: Some(1),
        },
        size,
    );
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("generic-player-white-material"),
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        address_mode_u: wgpu::AddressMode::Repeat,
        address_mode_v: wgpu::AddressMode::Repeat,
        ..Default::default()
    });
    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("generic-player-white-material"),
        layout,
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

pub fn default_scene3d_uniform() -> Scene3DUniform {
    Scene3DUniform {
        view_projection: Mat4::IDENTITY.to_cols_array_2d(),
        light_direction: [0.35, -1.0, 0.25, 0.0],
        light_color: [1.0, 1.0, 1.0, 1.0],
        ambient_and_intensity: [0.22, 0.9, 0.0, 0.0],
        camera_position: [0.0, 6.0, 12.0, 1.0],
    }
}
