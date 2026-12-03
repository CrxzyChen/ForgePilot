//! Bounded, neutral wire values. Providers own facts; Application owns admission.
use serde::{Deserialize, Serialize};

pub const PROFILE_VERSION: &str = "engine-capability-profile/1";
pub const REQUIREMENTS_VERSION: &str = "engine-capability-requirements/1";
pub const MAX_REQUIREMENTS: usize = 32;
pub const MAX_CAPABILITIES: usize = 128;

/// Internal immutable declaration, supplied by the implementing domain.
#[derive(Clone, Copy, Debug)]
pub struct Declaration {
    pub id: &'static str,
    pub contract: u32,
    pub provider: &'static str,
    pub scope: &'static str,
    pub sdk: SdkAccess,
    pub requires: &'static [(&'static str, u32)],
}

/// Neutral, trusted composition input. Never accepted from project JSON.
#[derive(Clone, Debug)]
pub struct PlatformSnapshot {
    pub platform: String,
    pub backend: String,
    pub device_observation: String,
    pub ports: Vec<Declaration>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SdkAccess { EngineConsumed, Exposed }

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Fallback { Reject, Disable }

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Requirement {
    pub id: String,
    pub contract: u32,
    pub fallback: Fallback,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Requirements {
    pub version: String,
    pub features: Vec<Requirement>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BuildIdentity {
    pub engine_version: String,
    pub source_sha256: String,
    pub target: String,
    pub configuration: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Support {
    pub implementation: String,
    pub admission: String,
    pub sdk: SdkAccess,
    pub ordinary_validation: String,
    pub performance: String,
    pub device_validation: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Capability {
    pub id: String,
    pub contract: u32,
    pub provider: String,
    pub scope: String,
    pub available: bool,
    pub unavailable_reason: Option<String>,
    pub requires: Vec<(String, u32)>,
    pub support: Support,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Profile {
    pub version: String,
    pub build: BuildIdentity,
    pub platform: String,
    pub backend: String,
    pub device_observation: String,
    pub capabilities: Vec<Capability>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Selection {
    pub id: String,
    pub requested_contract: u32,
    pub selected_contract: Option<u32>,
    pub enabled: bool,
    pub reason: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Admission {
    pub version: String,
    pub profile_sha256: String,
    pub source_revision: String,
    pub selections: Vec<Selection>,
}
