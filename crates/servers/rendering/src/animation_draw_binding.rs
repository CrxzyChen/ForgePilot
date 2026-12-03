//! Immutable wire admission shared by the consumers of one prepared draw.
use super::AnimationDraw;
use crate::animation_instance::Instance;
use serde::Deserialize;
use serde_json::Value;
use std::{
    ops::Deref,
    sync::{Arc, OnceLock},
};

/// The JSON document remains the external boundary. Internal consumers borrow
/// typed admission; cloning a draw never clones or reparses its binding tree.
#[derive(Clone)]
pub struct AnimationBinding {
    admission: Arc<Admission>,
    controller: bool,
}
struct Admission {
    wire: Value,
    scene: OnceLock<Result<SceneBinding, String>>,
    validation: OnceLock<Result<(), String>>,
    control: OnceLock<Result<Control, String>>,
}
pub struct Control {
    pub state: Arc<Instance>,
    pub identity: String,
}
impl From<Value> for AnimationBinding {
    fn from(wire: Value) -> Self {
        Self {
            admission: Arc::new(Admission {
                wire,
                scene: OnceLock::new(),
                validation: OnceLock::new(),
                control: OnceLock::new(),
            }),
            controller: false,
        }
    }
}
impl std::fmt::Debug for AnimationBinding {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.admission.wire.fmt(f)
    }
}
impl PartialEq for AnimationBinding {
    fn eq(&self, other: &Self) -> bool {
        self.controller == other.controller && self.admission.wire == other.admission.wire
    }
}
impl Deref for AnimationBinding {
    type Target = Value;
    fn deref(&self) -> &Value {
        &self.admission.wire
    }
}
impl AnimationBinding {
    pub fn schema_version(&self) -> Option<&str> {
        if self.controller {
            Some(crate::native_controller_presentation::BINDING)
        } else {
            self.admission.wire["schemaVersion"].as_str()
        }
    }
    pub fn is_selected(&self) -> bool {
        self.schema_version() == Some("1.9.0")
    }
    pub fn same_control(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.admission, &other.admission)
            || ["sourcePath", "sourceHash", "state"]
                .iter()
                .all(|&field| self.admission.wire[field] == other.admission.wire[field])
    }
    /// Controller ownership is an internal fact, not a rewrite of the protocol.
    pub fn mark_controller(&mut self) {
        self.controller = true;
    }
    fn scene(&self) -> Result<&SceneBinding, &String> {
        self.admission
            .scene
            .get_or_init(|| {
                let _cost = crate::render_timeline::sum_cpu_scope("animation.binding-admit");
                SceneBinding::deserialize(&self.admission.wire).map_err(|e| e.to_string())
            })
            .as_ref()
    }
    pub fn control(&self) -> Result<&Control, String> {
        self.admission
            .control
            .get_or_init(|| {
                let _cost = crate::render_timeline::sum_cpu_scope("animation.control-admit");
                let state = match self.scene().ok().and_then(|scene| scene.state.as_ref()) {
                    Some(state) => Arc::clone(state),
                    // Cadence historically accepts the playback boundary alone.
                    // Preserve that error order for malformed/legacy envelopes;
                    // ordinary admitted bindings share the already typed Instance.
                    None => Arc::new(
                        Instance::deserialize(&self.admission.wire["state"])
                            .map_err(|e| format!("NATIVE_ANIMATION_CADENCE_INPUT_INVALID: {e}"))?,
                    ),
                };
                let identity = serde_json::to_string(&(
                    &self.admission.wire["sourcePath"],
                    &self.admission.wire["sourceHash"],
                    &self.admission.wire["state"],
                ))
                .map_err(|e| e.to_string())?;
                Ok(Control { state, identity })
            })
            .as_ref()
            .map_err(Clone::clone)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct SceneBinding {
    pub(super) schema_version: String,
    pub(super) descriptor_path: Option<String>,
    pub(super) source_path: String,
    pub(super) source_hash: Option<String>,
    pub(super) skin_id: String,
    #[serde(default, deserialize_with = "shared_state")]
    pub(super) state: Option<Arc<Instance>>,
    pub(super) machine: Option<MachineBinding>,
    pub(super) layer_stack: Option<LayerBinding>,
    pub(super) retarget: Option<Value>,
}
fn shared_state<'de, D: serde::Deserializer<'de>>(
    de: D,
) -> Result<Option<Arc<Instance>>, D::Error> {
    Option::<Instance>::deserialize(de).map(|state| state.map(Arc::new))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct MachineBinding {
    pub(super) path: String,
    pub(super) checkpoint: Value,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct LayerBinding {
    pub(super) path: String,
    pub(super) source_hash: String,
    pub(super) stack_hash: String,
    pub(super) state: Value,
}

pub struct SelectedBinding<'a> {
    pub source_path: &'a str,
    pub source_hash: &'a str,
    pub skin_id: &'a str,
    pub state: &'a Arc<Instance>,
}
pub fn selected_input(input: &AnimationDraw) -> Result<SelectedBinding<'_>, String> {
    let binding = validated_binding(input)?;
    if binding.schema_version != "1.9.0" {
        return Err("NATIVE_ANIMATION_PREPARE_VERSION".into());
    }
    Ok(SelectedBinding {
        source_path: &binding.source_path,
        source_hash: binding
            .source_hash
            .as_deref()
            .ok_or("NATIVE_ANIMATION_PREPARE_FIELD:sourceHash")?,
        skin_id: &binding.skin_id,
        state: binding.state.as_ref().ok_or("Missing animation playback")?,
    })
}
pub(super) fn validated_binding(input: &AnimationDraw) -> Result<&SceneBinding, String> {
    let binding = input
        .binding
        .scene()
        .map_err(|e| format!("Invalid animation draw: {e}"))?;
    input
        .binding
        .admission
        .validation
        .get_or_init(|| validate_static(&input.binding, binding))
        .as_ref()
        .map_err(Clone::clone)?;
    if input.binding.controller {
        return Err("Invalid animation scene binding version/path".into());
    }
    if binding.schema_version == "1.9.0"
        && (input.root_motion.is_some()
            || input.constraints.is_some()
            || input.morph.is_some()
            || input.lod.is_some()
            || input.bone_lod.is_some())
    {
        return Err("NATIVE_ANIMATION_SELECTED_ADVANCED_UNAVAILABLE".into());
    }
    Ok(binding)
}
fn validate_static(raw: &Value, binding: &SceneBinding) -> Result<(), String> {
    let native_binding = matches!(binding.schema_version.as_str(), "1.8.0" | "1.9.0");
    if binding.schema_version == "1.9.0"
        && (binding.source_path.len() > 512
            || !binding.source_path.starts_with("animations/")
            || !binding.source_path.ends_with(".animation.json")
            || binding.source_path.split('/').any(|part| {
                part.is_empty()
                    || part == ".."
                    || !part
                        .bytes()
                        .all(|v| v.is_ascii_alphanumeric() || b"_-.".contains(&v))
            }))
    {
        return Err("Invalid animation scene binding version/path".into());
    }
    if !matches!(
        binding.schema_version.as_str(),
        "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0" | "1.4.0" | "1.8.0" | "1.9.0"
    ) || (native_binding && binding.source_hash.is_none())
        || (!native_binding && raw.get("sourceHash").is_some())
        || ((binding.schema_version == "1.4.0") != binding.retarget.is_some())
        || (binding.schema_version != "1.4.0" && raw.get("retarget").is_some())
        || (binding.schema_version != "1.2.0"
            && (binding.state.is_none() || raw.get("layerStack").is_some()))
        || (binding.schema_version == "1.2.0"
            && (binding.layer_stack.is_none()
                || raw.get("state").is_some()
                || raw.get("machine").is_some()))
        || (matches!(
            binding.schema_version.as_str(),
            "1.0.0" | "1.3.0" | "1.4.0" | "1.8.0" | "1.9.0"
        ) && raw.get("machine").is_some())
        || (binding.schema_version == "1.1.0" && binding.machine.is_none())
        || if matches!(
            binding.schema_version.as_str(),
            "1.3.0" | "1.4.0" | "1.8.0" | "1.9.0"
        ) {
            raw.get("descriptorPath") != Some(&Value::Null)
        } else {
            !binding.descriptor_path.as_ref().is_some_and(|path| {
                path.starts_with("models/imports/animation-")
                    && path.ends_with("/animation.import.json")
            })
        }
    {
        return Err("Invalid animation scene binding version/path".into());
    }
    Ok(())
}

#[cfg(test)]
#[path = "animation_draw_binding_tests.rs"]
mod tests;
