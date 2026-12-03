//! Shared semantic IDs, component DTOs and existing error records. No world or VM ownership.
pub mod accessibility;
use serde::{Deserialize, Serialize};
use serde_json::Value;
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ComponentKey {
    pub object: String,
    pub component: String,
}

fn default_enabled() -> bool {
    true
}
#[allow(clippy::trivially_copy_pass_by_ref)] // serde skip_serializing_if requires a borrowed field.
fn is_enabled(value: &bool) -> bool {
    *value
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ComponentData {
    #[serde(default = "default_enabled", skip_serializing_if = "is_enabled")]
    pub enabled: bool,
    pub component_type: Option<String>,
    pub value: Value,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorageError {
    pub code: &'static str,
    pub operation: Option<usize>,
    pub key: Option<ComponentKey>,
    pub detail: String,
}

pub fn error(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}

pub type Affine2D = [f64; 6];
pub type Affine3D = [f64; 12];
pub mod physics;
pub mod terrain;
pub mod text;
pub mod media;
pub mod text_project;
pub mod capabilities;
pub mod network;

pub const MAX_COMPONENTS: usize = 65_536;
pub const MAX_BATCH: usize = 256;
pub fn semantic_id(value: &str) -> bool {
    value.len() <= 256
        && value.split_once(':').is_some_and(|(namespace, name)| {
            !namespace.is_empty()
                && !name.is_empty()
                && value
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b":_-./".contains(&b))
        })
}

// Conservative JSON-sized charge, computed without serialization. Bound both
// tree size and depth; small scalar strings cannot conceal a huge object graph.

pub mod execution;

mod semantic_id;
pub use semantic_id::canonical_semantic_id;
/// Existing fixed Tick unit shared by execution and detached display conversion.
pub const TICK_PERIOD_NS: i128 = 16_666_667;
