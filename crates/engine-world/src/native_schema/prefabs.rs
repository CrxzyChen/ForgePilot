use super::{ComponentSchemas, SceneCatalog, SchemaError, error};
use crate::native_components::{semantic_id, value_charge};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

impl ComponentSchemas {
    pub(super) fn install_prefabs(
        &mut self,
        mut prefabs: SceneCatalog,
        metadata: bool,
    ) -> Result<(), SchemaError> {
        if prefabs.len() > 256 {
            return Err(error("SDK_PREFAB_LIMIT", None, None));
        }
        for (id, prefab) in &mut prefabs {
            if !semantic_id(id) || prefab.objects.is_empty() || prefab.objects.len() > 256 {
                return Err(error("SDK_PREFAB_INVALID", None, None));
            }
            let mut ids = BTreeSet::new();
            for object in &prefab.objects {
                if !semantic_id(&object.id)
                    || object.state.is_some() != metadata
                    || !ids.insert(&object.id)
                    || object.components.len() > 256
                {
                    return Err(error("SDK_PREFAB_INVALID", None, None));
                }
                for (component, data) in &object.components {
                    if !semantic_id(component) {
                        return Err(error("SDK_PREFAB_INVALID", None, None));
                    }
                    let kind = data
                        .component_type
                        .as_deref()
                        .ok_or_else(|| error("SDK_COMPONENT_TYPE_REQUIRED", None, None))?;
                    self.validate_type(kind, &data.value)?;
                    value_charge(&data.value).map_err(|_| error("SDK_PREFAB_LIMIT", None, None))?;
                }
            }
            if !ids.contains(&prefab.root) {
                return Err(error("SDK_PREFAB_INVALID", None, None));
            }
            if metadata {
                let graph = crate::native_object_graph::ObjectGraph::open(
                    prefab
                        .objects
                        .iter()
                        .map(|o| (o.id.clone(), o.state.clone().expect("validated metadata")))
                        .collect(),
                )
                .map_err(|code| error(code, None, None))?;
                if graph
                    .get(&prefab.root)
                    .expect("validated root")
                    .local
                    .parent
                    .is_some()
                {
                    return Err(error("SDK_PREFAB_INVALID", None, None));
                }
                let mut objects: BTreeMap<_, _> = std::mem::take(&mut prefab.objects)
                    .into_iter()
                    .map(|o| (o.id.clone(), o))
                    .collect();
                prefab.objects = graph
                    .parent_first_ids()
                    .into_iter()
                    .map(|id| objects.remove(&id).expect("validated graph"))
                    .collect();
            }
        }
        let bytes = serde_json::to_vec(&("native-prefab-catalog-v1", &self.revision, &prefabs))
            .map_err(|_| error("SDK_PREFAB_INVALID", None, None))?;
        self.revision = format!("{:x}", Sha256::digest(bytes));
        self.prefabs = prefabs;
        Ok(())
    }
}
