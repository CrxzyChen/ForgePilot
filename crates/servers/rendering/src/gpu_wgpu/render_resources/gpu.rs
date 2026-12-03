//! Device-generation allocations and upload admission; no immutable CPU cache owner.
use super::*;
#[derive(Debug)]
pub struct DeviceResources {
    pub(super) residency: crate::residency::Residency,
    pub demand: crate::gpu_wgpu::resource_demand::Demand,
    pub(super) streamed_meshes: BTreeSet<String>,
    pub(super) streamed_textures: BTreeSet<String>,
    pub scene_texture_keys: BTreeSet<String>,
    pub(super) previous_scene_texture_keys: BTreeSet<String>,
    pub texture_cache: BTreeMap<String, TextureBinding>,
    pub ui_texture_work: ui_raster_v2::Work,
    pub(crate) glyph_atlas: crate::glyph_atlas::Atlas,
    pub mesh_cache: crate::gpu_wgpu::mesh_resources::MeshBindings,
    pub static_mesh_budget: u64,
    pub(super) mesh_requests: BTreeMap<String, MeshRequest>,
    pub(super) texture_request: Option<TextureRequest>,
    pub(super) pending_meshes: BTreeMap<String, uploads::Mesh>,
    pub(super) pending_texture: Option<uploads::Texture>,
    pub(super) upload_budget: static_mesh_gpu::upload::Budget,
    pub(super) upload_work: uploads::Work,
    pub(super) shared_textures: static_mesh_gpu::textures::Pool,
    pub static_texture_work: static_texture_source::Work,
    pub static_resource_work: StaticResourceWork,
    pub bone_lod_cache: animation_bone_lod::DrawCache,
    pub animation_gpu: animation_gpu_cache::GpuCache,
}
impl Default for DeviceResources {
    fn default() -> Self {
        Self {
            residency: crate::residency::Residency::default(),
            demand: Default::default(),
            streamed_meshes: BTreeSet::new(),
            streamed_textures: BTreeSet::new(),
            texture_cache: BTreeMap::new(),
            scene_texture_keys: BTreeSet::new(),
            previous_scene_texture_keys: BTreeSet::new(),
            ui_texture_work: ui_raster_v2::Work::default(),
            glyph_atlas: Default::default(),
            mesh_cache: crate::gpu_wgpu::mesh_resources::MeshBindings::default(),
            static_mesh_budget: static_mesh_gpu::STATIC_MESH_GPU_BUDGET,
            mesh_requests: BTreeMap::new(),
            texture_request: None,
            pending_meshes: BTreeMap::new(),
            pending_texture: None,
            upload_budget: Default::default(),
            upload_work: Default::default(),
            shared_textures: Default::default(),
            static_texture_work: static_texture_source::Work::default(),
            static_resource_work: StaticResourceWork::default(),
            bone_lod_cache: animation_bone_lod::DrawCache::default(),
            animation_gpu: animation_gpu_cache::GpuCache::default(),
        }
    }
}

impl DeviceResources {
    pub fn upload_quota(&mut self) -> &mut crate::static_mesh_gpu::upload::Budget {
        &mut self.upload_budget
    }
}
