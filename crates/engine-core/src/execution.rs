//! Existing compiled module/schedule DTOs and execution diagnostic data.
use crate::ComponentKey;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, rc::Rc};
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeModule {
    pub id: String,
    pub source: String,
    pub code: String,
}

#[derive(Debug, Clone)]
pub struct NativeSystem {
    pub id: String,
    pub module: String,
    pub export: String,
    pub writable: Rc<BTreeSet<ComponentKey>>,
    pub object_namespace: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ExecutionError {
    pub code: &'static str,
    pub system: Option<String>,
    pub source: Option<String>,
    pub detail: String,
}
#[allow(clippy::needless_pass_by_value)] // Accept owned VM errors and literal diagnostics uniformly.
pub fn execution_failure(code: &'static str, detail: impl ToString) -> ExecutionError {
    ExecutionError {
        code,
        system: None,
        source: None,
        detail: detail.to_string(),
    }
}

/// Owned host presentation request. No guest capability or live storage handle.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnimationPoseSelection {
    pub instance: String,
    pub source_hash: String,
}

/// Complete sampled-world input for the existing pose oracle.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnimationPoseRequest {
    pub instance: String,
    pub source_hash: String,
    pub actor_world: [f64; 16],
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnimationLocalPose {
    pub translation: [f64; 3],
    pub rotation: [f64; 4],
    pub scale: [f64; 3],
}
/// Disposable semantic poses. Root motion remains exclusively solver-owned.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnimationPoseSnapshot {
    pub version: String,
    pub instance: String,
    pub source_hash: String,
    pub committed_tick: u64,
    pub poses: std::collections::BTreeMap<String, AnimationLocalPose>,
    pub bone_worlds: std::collections::BTreeMap<String, [f64; 16]>,
    pub node_worlds: std::collections::BTreeMap<String, [f64; 16]>,
    pub socket_id: String,
    pub socket_world: [f64; 16],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deformation: Option<AnimationDeformation>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnimationDeformation {
    pub constraint_hash: String,
    pub morph_hash: String,
    pub morph_base_hash: String,
    pub morph_weights: std::collections::BTreeMap<String, f64>,
}
