//! Project/device residency policy. Untrusted file and semantic safety limits remain separate.
use serde::{Deserialize, Serialize};

const MIB: usize = 1024 * 1024;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present_usize")]
    pub animation_source_entries: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present_usize")]
    pub presentation_frame_bytes: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present_usize")]
    pub catalog_source_bytes: Option<usize>,
    pub animation_source_resident_bytes: usize,
    pub animation_model_resident_bytes: usize,
    pub animation_decoded_resident_bytes: usize,
    pub gpu_resident_bytes: u64,
}
fn present_usize<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<usize>, D::Error> {
    usize::deserialize(input).map(Some)
}
impl Default for Limits {
    fn default() -> Self {
        Self {
            animation_source_entries: None,
            presentation_frame_bytes: None,
            catalog_source_bytes: None,
            animation_source_resident_bytes: 64 * MIB,
            animation_model_resident_bytes: 64 * MIB,
            animation_decoded_resident_bytes: 128 * MIB,
            gpu_resident_bytes: 768 * MIB as u64,
        }
    }
}
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Policy {
    pub version: String,
    pub project_scale: String,
    pub target_device: String,
    pub limits: Limits,
}
impl Default for Policy {
    fn default() -> Self {
        Self {
            version: "resource-budget/1".into(),
            project_scale: "small".into(),
            target_device: "integrated".into(),
            limits: Limits::default(),
        }
    }
}
impl Policy {
    pub fn validate(&self) -> Result<(), String> {
        let version_matches = match self.version.as_str() {
            "resource-budget/1" => self.limits.animation_source_entries.is_none() && self.limits.presentation_frame_bytes.is_none() && self.limits.catalog_source_bytes.is_none(),
            "resource-budget/2" => self.limits.animation_source_entries.is_some() && self.limits.presentation_frame_bytes.is_none() && self.limits.catalog_source_bytes.is_none(),
            "resource-budget/3" => self.limits.animation_source_entries.is_some() && self.limits.presentation_frame_bytes.is_some(),
            _ => false,
        };
        if !version_matches
            || !matches!(self.project_scale.as_str(), "small" | "medium" | "large")
            || !matches!(self.target_device.as_str(), "integrated" | "discrete")
        {
            return Err("RESOURCE_BUDGET_POLICY_INVALID".into());
        }
        self.limits.validate()
    }
    /// Cold configuration only. A selected policy is immutable for a render session.
    pub fn install(&self, renderer: &mut crate::Renderer) -> Result<(), String> {
        self.validate()?;
        renderer
            .scene
            .resources
            .content
            .selected_animation_resources
            .configure(self.limits)?;
        renderer.scene.resources.gpu.static_mesh_budget = self.limits.gpu_resident_bytes;
        Ok(())
    }
}

impl Limits {
    pub(crate) fn validate(&self) -> Result<(), String> {
        if self.animation_source_entries.is_some_and(|n| !(1..=32).contains(&n))
            || self.catalog_source_bytes.is_some_and(|bytes| !(256 * MIB..=1024 * MIB).contains(&bytes))
            || self.presentation_frame_bytes.is_some_and(|bytes| !(crate::input_charge::OUTPUT_BYTES..=32 * MIB).contains(&bytes))
            || [self.animation_source_resident_bytes, self.animation_model_resident_bytes, self.animation_decoded_resident_bytes]
                .into_iter().any(|v| v == 0 || v as u64 > 4 * 1024 * MIB as u64)
            || self.gpu_resident_bytes == 0 || self.gpu_resident_bytes > 16 * 1024 * MIB as u64
        {
            return Err("RESOURCE_BUDGET_POLICY_INVALID".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn expanded_presentation_requires_package_selection_and_checked_sizes() {
        let mut policy = Policy::default();
        policy.version = "resource-budget/3".into();
        policy.limits.animation_source_entries = Some(20);
        assert!(policy.validate().is_err());
        for (bytes, ok) in [(8*MIB-1,false),(8*MIB,true),(32*MIB,true),(32*MIB+1,false)] {
            policy.limits.presentation_frame_bytes = Some(bytes);
            assert_eq!(policy.validate().is_ok(),ok);
        }
        policy.limits.presentation_frame_bytes = Some(16*MIB);
        for (bytes, ok) in [(256*MIB-1,false),(256*MIB,true),(1024*MIB,true),(1024*MIB+1,false)] {
            policy.limits.catalog_source_bytes = Some(bytes);
            assert_eq!(policy.validate().is_ok(),ok);
        }
        policy.version = "resource-budget/2".into();
        policy.limits.catalog_source_bytes = Some(512*MIB);
        assert!(policy.validate().is_err());
    }
    #[test]
    fn selected_source_entries_require_the_matching_budget_version() {
        let mut p = Policy::default();
        p.limits.animation_source_entries = Some(17);
        assert!(p.validate().is_err());
        p.version = "resource-budget/2".into();
        assert!(p.validate().is_ok());
        p.limits.animation_source_entries = Some(33);
        assert!(p.validate().is_err());
        p.limits.animation_source_entries = None;
        assert!(p.validate().is_err());
        let mut v = serde_json::to_value(Policy::default()).unwrap();
        v["limits"]["animationSourceEntries"] = serde_json::Value::Null;
        assert!(serde_json::from_value::<Policy>(v).is_err());
    }
    #[test]
    fn project_device_budget_is_strict_and_independent_of_source_safety() {
        let default = Policy::default();
        assert!(default.validate().is_ok());
        let mut value = serde_json::to_value(default).unwrap();
        for (field, wrong) in [
            ("version", "resource-budget/2"),
            ("projectScale", "unlimited"),
            ("targetDevice", "auto"),
        ] {
            let mut altered = value.clone();
            altered[field] = wrong.into();
            assert!(
                serde_json::from_value::<Policy>(altered)
                    .unwrap()
                    .validate()
                    .is_err()
            );
        }
        for field in [
            "animationSourceResidentBytes",
            "animationModelResidentBytes",
            "animationDecodedResidentBytes",
            "gpuResidentBytes",
        ] {
            let mut altered = value.clone();
            altered["limits"][field] = 0.into();
            assert!(
                serde_json::from_value::<Policy>(altered)
                    .unwrap()
                    .validate()
                    .is_err()
            );
            altered = value.clone();
            altered["limits"][field] = (-1).into();
            assert!(serde_json::from_value::<Policy>(altered).is_err());
        }
        value["limits"]["animationSourceResidentBytes"] = 128_usize.saturating_mul(MIB).into();
        let selected: Policy = serde_json::from_value(value.clone()).unwrap();
        assert!(selected.validate().is_ok());
        assert_eq!(crate::animation_resource::SOURCE_SAFETY_BYTES, 64 * MIB);
        value["limits"]["unsafeSourceBytes"] = 1024.into();
        assert!(serde_json::from_value::<Policy>(value).is_err());
    }
}
