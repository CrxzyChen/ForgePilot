//! Device/surface requests contain no rendering algorithm or scene policy.
#[derive(Clone, Copy, Debug)]
pub struct SurfaceRequest {
    pub size: [u32; 2],
    pub capture: bool,
}

#[derive(Clone, Copy, Debug)]
pub enum DeviceStage {
    Adapter,
    Device,
    SurfaceConfiguration,
}

/// Copied adapter facts. Rendering assigns meaning, tiers and effect budgets.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Facts {
    pub backend: String,
    pub cube_arrays: bool,
    pub compute: bool,
    pub hdr_render: bool, pub hdr_sample: bool, pub hdr_storage: bool,
    pub hdr_msaa4: bool, pub hdr_resolve: bool, pub hdr_filter: bool, pub hdr_blend: bool,
    pub depth_render: bool, pub depth_sample: bool, pub depth_msaa4: bool,
    pub max_texture_dimension_2d: u32,
    pub max_compute_invocations: u32, pub max_compute_size_x: u32,
    pub max_compute_size_y: u32, pub max_compute_groups: u32,
}
