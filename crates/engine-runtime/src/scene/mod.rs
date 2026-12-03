//! Scene source admission and scoped commands. Instance membership lives only in World.
use crate::native_components::{ComponentValidator, ResidentComponents};
use ai_game_core::execution::{ExecutionError, execution_failure as failure};
pub use ai_game_world::scene::{SceneInstance, SceneReference, SceneSnapshot};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, rc::Rc};
mod binding;
#[cfg(test)]
mod tests;
pub(crate) use binding::bind;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SceneSource {
    pub version: String,
    pub definitions: Vec<String>,
}
impl SceneSource {
    pub(crate) fn selected(&self) -> Result<Rc<BTreeSet<String>>, ExecutionError> {
        let ids: BTreeSet<_> = self.definitions.iter().cloned().collect();
        if self.version != "native-scene-composition/1"
            || ids.is_empty()
            || ids.len() > 256
            || ids.len() != self.definitions.len()
            || ids.iter().any(|id| !ai_game_core::semantic_id(id))
        {
            return Err(failure(
                "SDK_SCENE_SOURCE_INVALID",
                "Version or selected definition IDs",
            ));
        }
        Ok(Rc::new(ids))
    }
    pub(crate) fn install<V: ComponentValidator>(
        &self,
        world: ResidentComponents<V>,
        saved: SceneSnapshot,
    ) -> Result<ResidentComponents<V>, ExecutionError> {
        world
            .with_scene_instances(self.selected()?, saved)
            .map_err(|e| failure(e.code, e.detail))
    }
}
pub(crate) fn revision(
    scene: Option<&SceneSource>,
    behavior: Option<&crate::behavior::BehaviorSource>,
    prior: &str,
    object_model: bool,
    regions: bool,
) -> Result<String, ExecutionError> {
    if scene.is_none() && behavior.is_none() {
        return Ok(prior.into());
    }
    if !object_model {
        return Err(failure(
            "SDK_OBJECT_MODEL_CONFLICT",
            "Scene/Behavior requires the explicit object model",
        ));
    }
    if scene.is_some() && regions {
        return Err(failure(
            "SDK_SCENE_REGIONS_UNSUPPORTED",
            "Scene instance membership requires whole-World persistence",
        ));
    }
    if let Some(source) = scene {
        source.selected()?;
    }
    if let Some(source) = behavior {
        source.validate()?;
    }
    serde_json::to_vec(&(prior, scene, behavior))
        .map(|bytes| format!("{:x}", Sha256::digest(bytes)))
        .map_err(|e| failure("SDK_REVISION_ERROR", e))
}
