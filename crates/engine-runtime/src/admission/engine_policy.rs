use super::{ComponentKey, ExecutionError, error};
use serde::Deserialize;
use std::collections::BTreeSet;

/// Trusted compiled-source selection, never a checkpoint or guest capability.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "version", deny_unknown_fields)]
pub enum EngineWritePolicy {
    #[serde(rename = "native-engine-write-policy/1")]
    V1 { components: Vec<ComponentKey> },
    #[serde(rename = "native-engine-write-policy/2")]
    V2 {
        components: Vec<ComponentKey>,
        component_types: Vec<String>,
    },
}

#[derive(Debug, Default)]
pub struct EnginePolicy {
    pub components: BTreeSet<ComponentKey>,
    pub component_types: BTreeSet<String>,
}

/// Validate and canonicalize the complete trusted source policy.
/// # Errors
/// Rejects duplicate/invalid IDs and bounded policy limits.
pub fn engine_policy(policy: Option<EngineWritePolicy>) -> Result<EnginePolicy, ExecutionError> {
    let (components, component_types) = match policy {
        None => return Ok(EnginePolicy::default()),
        Some(EngineWritePolicy::V1 { components }) => (components, Vec::new()),
        Some(EngineWritePolicy::V2 {
            components,
            component_types,
        }) => (components, component_types),
    };
    if component_types.len() > 256
        || component_types
            .iter()
            .any(|id| !crate::native_components::semantic_id(id))
    {
        return Err(error(
            "SDK_ENGINE_OWNERSHIP_INVALID",
            "Invalid engine-owned component types".into(),
        ));
    }
    let count = component_types.len();
    let component_types: BTreeSet<_> = component_types.into_iter().collect();
    if component_types.len() != count {
        return Err(error(
            "SDK_ENGINE_OWNERSHIP_INVALID",
            "Duplicate engine-owned component type".into(),
        ));
    }
    let components = canonical_keys(components)?;
    Ok(EnginePolicy {
        components,
        component_types,
    })
}

/// Canonicalize once at admission; duplicates are errors, not silently deduplicated.
/// # Errors
/// Rejects duplicate keys and policies larger than the resident component limit.
pub fn engine_owned_keys(
    policy: Option<EngineWritePolicy>,
) -> Result<BTreeSet<ComponentKey>, ExecutionError> {
    let policy = engine_policy(policy)?;
    if !policy.component_types.is_empty() {
        return Err(error(
            "SDK_ENGINE_OWNERSHIP_INVALID",
            "Key-only API cannot discard type authority".into(),
        ));
    }
    Ok(policy.components)
}

fn canonical_keys(components: Vec<ComponentKey>) -> Result<BTreeSet<ComponentKey>, ExecutionError> {
    if components.len() > crate::native_components::MAX_COMPONENTS {
        return Err(error(
            "SDK_ENGINE_OWNERSHIP_INVALID",
            "Engine policy exceeds component limit".into(),
        ));
    }
    let count = components.len();
    let keys: BTreeSet<_> = components.into_iter().collect();
    if keys.len() != count {
        return Err(error(
            "SDK_ENGINE_OWNERSHIP_INVALID",
            "Duplicate engine-owned component".into(),
        ));
    }
    Ok(keys)
}
