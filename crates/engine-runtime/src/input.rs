//! Internal input port. Semantic identifiers and owned values only.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GameRoute { pub session: String, pub revision: u64 }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UiTarget {
    pub session: String,
    pub document: String,
    pub node: String,
    pub view: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeviceAction {
    pub action: String,
    pub value: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ui: Option<UiTarget>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InputRejection {
    pub index: usize,
    pub code: String,
}
