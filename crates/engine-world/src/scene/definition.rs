use ai_game_core::ComponentData;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SceneObjectDefinition {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<crate::native_object_graph::ObjectState>,
    pub components: BTreeMap<String, ComponentData>,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SceneDefinition {
    pub root: String,
    pub objects: Vec<SceneObjectDefinition>,
}
pub type SceneCatalog = BTreeMap<String, SceneDefinition>;
