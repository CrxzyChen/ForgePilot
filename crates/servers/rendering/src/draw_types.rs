//! Detached packed draw input; no device, queue, cache or World ownership.
use bytemuck::{Pod, Zeroable};
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct Vertex {
    pub position: [f32; 2],
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct GpuPrimitive {
    pub position: [f32; 2],
    pub size: [f32; 2],
    pub layer: f32,
    pub color: [f32; 4],
    pub basis: [f32; 4],
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct GpuSprite {
    pub position: [f32; 2],
    pub size: [f32; 2],
    pub layer: f32,
    pub rotation: f32,
    pub tint: [f32; 4],
    pub pivot: [f32; 2],
    pub uv_origin: [f32; 2],
    pub uv_size: [f32; 2],
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct Vertex3D {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub outline_normal: [f32; 3],
    pub tangent: [f32; 4],
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct GpuMesh3D {
    pub model: [[f32; 4]; 4],
    pub color: [f32; 4],
    pub alpha_cutoff: f32,
    pub toon: [f32; 3],
    pub toon_shadow: [f32; 3],
    pub outline: [f32; 4],
    pub emissive: [f32; 3],
    // Location 15: normal strength (negative for rooted blades, below -2 for a meadow wave), metalness, perceptual roughness.
    // Negative metalness keeps the existing diffuse/Toon path until PBR is authored.
    pub material_factors: [f32; 3],
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct Scene3DUniform {
    pub view_projection: [[f32; 4]; 4],
    pub light_direction: [f32; 4],
    pub light_color: [f32; 4],
    // Ambient, direct intensity, committed presentation seconds, reserved.
    pub ambient_and_intensity: [f32; 4],
    pub camera_position: [f32; 4],
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct StaticResourceWork {
    pub streamed_meshes_released: u64,
    pub streamed_textures_released: u64,
    pub read_attempts: u64,
    pub decoded_models: u64,
    pub gpu_uploads: u64,
    pub cache_hits: u64,
}
