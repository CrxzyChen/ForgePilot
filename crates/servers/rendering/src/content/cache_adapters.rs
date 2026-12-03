use super::{
    animation_resource::AnimationResource,
    static_glb::{StaticModel, StaticPart},
};
impl ai_game_resources::source_cache::Parse for AnimationResource {
    fn parse(bytes: &[u8]) -> Result<Self, String> {
        Self::parse(bytes)
    }
}
impl ai_game_resources::model_cache::Decode for StaticModel {
    const CHANGED_ERROR: &'static str =
        "Published animation mesh changed; refresh runtime snapshot";
    fn validate_hash(expected: &str) -> Result<(), String> {
        crate::static_mesh_gpu::validate_hash(expected)
    }
    fn decode(bytes: &[u8]) -> Result<Self, String> {
        super::static_glb::decode(bytes)
    }
    fn allocation_bytes(&self) -> usize {
        allocation_bytes(self)
    }
}
// Account for retained heap capacities rather than encoded size or vertex count alone.
pub fn allocation_bytes(model: &StaticModel) -> usize {
    let mut size = std::mem::size_of::<StaticModel>() + 2 * std::mem::size_of::<usize>();
    size += model.parts.capacity() * std::mem::size_of::<StaticPart>();
    size += model.images.capacity() * std::mem::size_of::<image::RgbaImage>();
    size += model.texture_mips.allocation_bytes();
    for image in &model.images {
        size += image.as_raw().capacity();
    }
    for part in &model.parts {
        size +=
            part.vertices.capacity() * std::mem::size_of::<crate::gpu_wgpu::drawing::Vertex3D>();
        if let Some(mapping) = &part.vertex_mapping {
            size += mapping.part_id.capacity() + mapping.source_part_id.capacity();
            size += mapping.vertex_ids.capacity() * std::mem::size_of::<String>();
            size += mapping
                .vertex_ids
                .iter()
                .map(String::capacity)
                .sum::<usize>();
        }
    }
    size
}
