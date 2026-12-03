//! Cold admission over immutable provider facts. No World, device or service owner.
use ai_game_core::capabilities::*;
use ai_game_core::capabilities::PlatformSnapshot as Snapshot;
use serde_json::Value;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{collections::{BTreeMap, BTreeSet}, sync::Arc};

/// Constructed by composition from providers, never deserialized from a project.
#[derive(Debug)]
pub struct Installed {
    profile: Profile,
    digest: String,
}

pub fn parse(value: &Value) -> Result<Requirements, String> {
    // Bound borrowed input before allocating its typed copy.
    let fields = value.as_object().filter(|v| v.len() == 2 && v.contains_key("version") && v.contains_key("features"))
        .ok_or("ENGINE_CAPABILITY_REQUIREMENTS_INVALID")?;
    if fields["version"] != REQUIREMENTS_VERSION { return Err("ENGINE_CAPABILITY_REQUIREMENTS_VERSION".into()); }
    if let Some(features) = value.get("features").and_then(Value::as_array) {
        if features.len() > MAX_REQUIREMENTS { return Err("ENGINE_CAPABILITY_REQUIREMENTS_LIMIT".into()); }
        if features.iter().any(|f| f.get("id").and_then(Value::as_str).is_some_and(|id| id.len() > 96)) {
            return Err("ENGINE_CAPABILITY_REQUIREMENTS_INVALID".into());
        }
    }
    let requirements = Requirements::deserialize(value)
        .map_err(|_| "ENGINE_CAPABILITY_REQUIREMENTS_INVALID")?;
    validate(&requirements)?;
    Ok(requirements)
}

fn validate(requirements: &Requirements) -> Result<(), String> {
    if requirements.version != REQUIREMENTS_VERSION {
        return Err("ENGINE_CAPABILITY_REQUIREMENTS_VERSION".into());
    }
    if requirements.features.len() > MAX_REQUIREMENTS {
        return Err("ENGINE_CAPABILITY_REQUIREMENTS_LIMIT".into());
    }
    let mut ids = BTreeSet::new();
    for feature in &requirements.features {
        if feature.id.len() > 96 || feature.id.is_empty()
            || !feature.id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b":-_.".contains(&b))
            || feature.id.split_once(':').is_none_or(|(a,b)| a.is_empty() || b.is_empty())
            || feature.contract == 0 || feature.contract > 65535 || !ids.insert(&feature.id) {
            return Err("ENGINE_CAPABILITY_REQUIREMENTS_INVALID".into());
        }
    }
    Ok(())
}

impl Installed {
    pub fn new(platform: Option<Snapshot>) -> Result<Arc<Self>, String> {
        let mut declarations = ai_game_runtime::capabilities::declarations().to_vec();
        declarations.extend([
            ai_game_networking::capability_declaration(),
            ai_game_audio::routing_capability_declaration(),
            ai_game_audio::advanced_capability_declaration(), ai_game_audio::input_capability_declaration(),
            ai_game_media::declaration(), ai_game_media::camera_declaration(),
            ai_game_rendering::capability_declaration(),
        ai_game_rendering::feature_capability_declaration(), ai_game_rendering::post_capability_declaration(), ai_game_rendering::mobile2d_capability_declaration(), ai_game_rendering::mobile3d_capability_declaration(), ai_game_resources::capability_declaration(),
            ai_game_text::capability_declaration(), ai_game_text::project_capability_declaration(), ai_game_audio::capability_declaration(),
            ai_game_storage::capability_declaration(),
        ]);
        let (target, backend, device_observation) = if let Some(snapshot) = platform {
            declarations.extend(snapshot.ports);
            (snapshot.platform, snapshot.backend, snapshot.device_observation)
        } else { ("NO_PLATFORM_PROVIDER".into(), "NONE".into(), "NOT_PROBED".into()) };
        if declarations.len() > MAX_CAPABILITIES { return Err("ENGINE_CAPABILITY_PROFILE_LIMIT".into()); }
        let mut providers = BTreeMap::new();
        for d in declarations {
            if providers.insert(d.id, d).is_some() { return Err("ENGINE_CAPABILITY_PROVIDER_CONFLICT".into()); }
        }
        fn available(id: &str, providers: &BTreeMap<&str, Declaration>, visiting: &mut BTreeSet<String>) -> Result<bool, String> {
            if !visiting.insert(id.into()) { return Err("ENGINE_CAPABILITY_DEPENDENCY_CYCLE".into()); }
            let Some(d) = providers.get(id) else { visiting.remove(id); return Ok(false); };
            for (dependency, version) in d.requires {
                if providers.get(dependency).is_none_or(|d| d.contract != *version)
                    || !available(dependency, providers, visiting)? {
                    visiting.remove(id); return Ok(false);
                }
            }
            visiting.remove(id); Ok(true)
        }
        let mut capabilities = Vec::new();
        for d in providers.values() {
            let active = available(d.id, &providers, &mut BTreeSet::new())?;
            capabilities.push(Capability {
                id: d.id.into(), contract: d.contract, provider: d.provider.into(), scope: d.scope.into(),
                available: active, unavailable_reason: (!active).then(|| "PROVIDER_DEPENDENCY_UNAVAILABLE".into()),
                requires: d.requires.iter().map(|(id,v)| ((*id).into(), *v)).collect(),
                support: Support { implementation: "LIMITED".into(), admission: "SUPPORTED_CONTRACT".into(), sdk: d.sdk,
                    ordinary_validation: "NOT_RUN".into(), performance: "NOT_QUALIFIED".into(), device_validation: "NOT_QUALIFIED".into() },
            });
        }
        let profile = Profile {
            version: PROFILE_VERSION.into(),
            build: BuildIdentity { engine_version: env!("CARGO_PKG_VERSION").into(),
                source_sha256: env!("ENGINE_CAPABILITY_SOURCE_SHA256").into(),
                target: env!("ENGINE_CAPABILITY_TARGET").into(), configuration: env!("ENGINE_CAPABILITY_CONFIGURATION").into() },
            platform: target, backend, device_observation, capabilities,
        };
        let digest = format!("{:x}", Sha256::digest(serde_json::to_vec(&profile).map_err(|_| "ENGINE_CAPABILITY_PROFILE_INVALID")?));
        Ok(Arc::new(Self { profile, digest }))
    }
    pub fn profile(&self) -> &Profile { &self.profile }
    pub fn digest(&self) -> &str { &self.digest }
    pub fn admit(&self, requirements: &Requirements, source_revision: &str) -> Result<Admission, String> {
        // Public typed callers receive the same validation as JSON callers.
        validate(requirements)?;
        let mut selections = Vec::with_capacity(requirements.features.len());
        for request in &requirements.features {
            let feature = self.profile.capabilities.iter().find(|f| f.id == request.id);
            let reason = match feature {
                None => "UNKNOWN",
                Some(f) if f.contract != request.contract => "VERSION_CONFLICT",
                Some(f) if !f.available => "UNAVAILABLE",
                Some(_) => "SELECTED",
            };
            let enabled = reason == "SELECTED";
            if !enabled && request.fallback == Fallback::Reject {
                return Err(format!("ENGINE_CAPABILITY_{reason}: {}@{}", request.id, request.contract));
            }
            selections.push(Selection { id: request.id.clone(), requested_contract: request.contract,
                selected_contract: feature.filter(|_| enabled).map(|f| f.contract), enabled, reason: reason.into() });
        }
        Ok(Admission { version: "engine-capability-admission/1".into(), profile_sha256: self.digest.clone(),
            source_revision: source_revision.into(), selections })
    }
}

/// Validate every candidate before a catalog can be installed. No inactive VM executes.
pub fn validate_bundle(value: &Value, installed: &Installed) -> Result<(), String> {
    if let Some(requirements) = value.get("capabilities") {
        installed.admit(&parse(requirements)?, value.pointer("/program/project_revision").and_then(Value::as_str).unwrap_or(""))?;
    }
    if let Some(catalog) = value.get("scene_catalog").and_then(Value::as_object) {
        if catalog.len() > 256 { return Err("NATIVE_SCENE_CATALOG_LIMIT".into()); }
        for entry in catalog.values() {
            if let Some(requirements) = entry["native"].get("capabilities") {
                installed.admit(&parse(requirements)?, entry["native"]["program"]["project_revision"].as_str().unwrap_or(""))?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
