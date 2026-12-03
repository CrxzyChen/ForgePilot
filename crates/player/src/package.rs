//! Player package admission; no host or device execution.

use ai_game_platform_api::system::System;
use serde::Deserialize;
use serde_json::Value;
use std::io::Read;
use std::path::Path;
use std::path::PathBuf;
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlayerPackage {
    #[serde(default)]
    pub(crate) scene_entry: Option<ai_game_rendering::scene_entry::Policy>,
    #[serde(default)]
    pub(crate) camera_surface: Option<ai_game_rendering::camera_surface::CameraSurface>,
    #[serde(default)]
    pub(crate) shadow_focus: Option<ai_game_rendering::shadow::CameraFocus>,
    #[serde(default)]
    pub(crate) mesh_lod_preparation: Option<crate::content::mesh_lod_delivery::Selection>,
    #[serde(default)]
    pub(crate) texture_preparation: Option<crate::content::texture_delivery::Selection>,
    #[serde(default)]
    pub(crate) sdk_version: String,
    pub(crate) schema_version: String,
    pub(crate) kind: String,
    pub(crate) project: PlayerProject,
    pub(crate) scene: Value,
    pub(crate) runtime: PlayerRuntime,
    #[serde(default)]
    pub(crate) input_actions: Vec<InputAction>,
    #[serde(default)]
    pub(crate) audio_buses: Vec<AudioBusConfig>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlayerProject {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) version: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlayerRuntime {
    #[serde(default, deserialize_with = "present_resource_budget")]
    pub(crate) resource_budget: Option<crate::resource_budget::Policy>,
    #[serde(
        default,
        deserialize_with = "ai_game_application::source::deserialize_native"
    )]
    pub(crate) native: Option<Value>,
    pub(crate) tick_rate: u32,
    pub(crate) memory_bytes: usize,
    pub(crate) stack_bytes: usize,
}
fn present_resource_budget<'de, D: serde::Deserializer<'de>>(
    de: D,
) -> Result<Option<crate::resource_budget::Policy>, D::Error> {
    crate::resource_budget::Policy::deserialize(de).map(Some)
}
impl PlayerRuntime {
    pub(crate) fn enter_presentation_budget(&self) -> impl Drop + use<> {
        crate::delivery_budget::enter_frame_limit(
            self.resource_limits().presentation_frame_bytes.unwrap_or(crate::delivery_budget::OUTPUT_BYTES)
        )
    }
    pub(crate) fn resource_limits(&self) -> crate::resource_budget::Limits {
        self.resource_budget
            .as_ref()
            .map_or_else(Default::default, |p| p.limits)
    }
}
fn validate_resource_budget(
    version: &str,
    policy: &Option<crate::resource_budget::Policy>,
) -> Result<(), String> {
    match (version, policy) {
        ("3.0.0", None) => Ok(()),
        ("3.1.0", Some(policy)) => policy.validate(),
        _ => Err("RESOURCE_BUDGET_PACKAGE_VERSION_INVALID".into()),
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InputAction {
    pub(crate) id: String,
    #[serde(default)]
    pub(crate) keys: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioBusConfig {
    pub(crate) id: String,
    pub(crate) volume: f32,
    pub(crate) muted: bool,
}

pub(crate) fn package_path(explicit: Option<&Path>) -> Result<PathBuf, String> {
    if let Some(path) = explicit {
        return Ok(path.to_path_buf());
    }
    ai_game_platform_drivers::system::NativeSystem::executable()
        .map_err(|error| error.to_string())?
        .parent()
        .map(|directory| directory.join("game/player-package.json"))
        .ok_or_else(|| "player executable has no parent directory".to_owned())
}

pub(crate) fn load_package(path: &Path) -> Result<PlayerPackage, String> {
    let mut source = String::new();
    ai_game_resources::source::open::<ai_game_platform_drivers::files::NativePackageFiles>(path)
        .and_then(|mut reader| reader.read_to_string(&mut source))
        .map_err(|error| format!("failed to read {}: {error}", path.display()))?;
    let package: PlayerPackage = serde_json::from_str(&source)
        .map_err(|error| format!("invalid player package: {error}"))?;
    validate_resource_budget(&package.schema_version, &package.runtime.resource_budget)?;
    if let Some(entry) = &package.scene_entry { entry.validate()?; }
    if package.runtime.native.is_some()
        && (package.runtime.tick_rate != 60
            || package.runtime.memory_bytes != 256 * 1024 * 1024
            || package.runtime.stack_bytes != 1024 * 1024)
    {
        return Err(
            "NATIVE_PLAYER_BUDGET_UNSUPPORTED: expected 60Hz, 256MiB VM and 1MiB stack".into(),
        );
    }
    if !matches!(
        (
            package.schema_version.as_str(),
            package.runtime.native.is_some()
        ),
        ("3.0.0" | "3.1.0", true)
    ) || package.sdk_version != "game-sdk/2"
        || package.kind != "ai-game-studio/player-package"
        || package.project.id.is_empty()
        || package.project.name.is_empty()
        || !matches!(
            package.scene.get("space").and_then(Value::as_str),
            Some("2d" | "3d" | "ui" | "mixed")
        )
        || !package.scene.get("objects").is_some_and(Value::is_array)
    {
        return Err("unsupported or incomplete player package".to_owned());
    }
    if let Some(native)=&package.runtime.native {
        for a in &package.input_actions {for key in &a.keys {
            if ai_game_interaction::devices::is_device_binding(key) && !ai_game_interaction::devices::valid_binding(key,native["program"]["input_actions"][&a.id].as_str()) {
                // Scene-wide number admission is handled by the compiler; a
                // current non-number scene may retain a known axis binding.
                if !ai_game_interaction::devices::valid_binding(key,Some("number")){return Err("NATIVE_DEVICE_BINDING".into());}
            }
        }}
    }
    Ok(package)
}

#[cfg(test)]
mod budget_tests {
    use super::*;
    #[test]
    fn explicit_budget_requires_new_package_and_cannot_be_null_or_ignored() {
        let policy = Some(crate::resource_budget::Policy::default());
        assert!(validate_resource_budget("3.0.0", &None).is_ok());
        assert!(validate_resource_budget("3.1.0", &policy).is_ok());
        assert!(validate_resource_budget("3.0.0", &policy).is_err());
        assert!(validate_resource_budget("3.1.0", &None).is_err());
        assert!(validate_resource_budget("3.2.0", &policy).is_err());
        let mut runtime =
            serde_json::json!({"tickRate":60,"memoryBytes":268435456,"stackBytes":1048576});
        assert!(
            serde_json::from_value::<PlayerRuntime>(runtime.clone())
                .unwrap()
                .resource_budget
                .is_none()
        );
        runtime["resourceBudget"] = serde_json::Value::Null;
        assert!(serde_json::from_value::<PlayerRuntime>(runtime.clone()).is_err());
        runtime["resourceBudget"] = serde_json::to_value(policy.unwrap()).unwrap();
        assert!(serde_json::from_value::<PlayerRuntime>(runtime.clone()).is_ok());
        runtime["resourceBudget"]["limits"]["extra"] = 1.into();
        assert!(serde_json::from_value::<PlayerRuntime>(runtime).is_err());
    }
}
