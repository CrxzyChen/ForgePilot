//! Explicit detached data and CPU operations. GPU allocation owners stay private.
//! Re-exports name individual reviewed items; no backend module or wildcard export.
pub mod ui_texture {
    pub use crate::ui_raster_v2::{Source, Work, GPU_LIMIT, payload};
}
pub mod controller {
    pub use crate::native_controller_residency::{Identity, Work};
}
pub mod environment {
    pub use crate::native_environment::{Binding, TYPE, apply, snapshot, validate_descriptor};
}
pub mod asset {
    pub use ai_game_resources::identity::{artifact_hash, validate_hash, versioned_key};
    pub use crate::static_mesh_gpu::{read_model, read_upload_model, STATIC_MESH_GPU_BUDGET};
}
