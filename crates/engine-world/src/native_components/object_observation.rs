use super::{ComponentValidator, ResidentComponents, StorageError, error, semantic_id};
use crate::native_object_graph::ObjectRecord;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ObjectPresentation {
    pub metadata: ObjectRecord,
    pub matrix: [f64; 6],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matrix3d: Option<[f64; 12]>,
}
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ObservedObject {
    pub object: String,
    pub exists: bool,
    pub presentation: Option<ObjectPresentation>,
}
#[derive(Debug, Serialize)]
pub struct ObjectObservationData {
    pub object_state_model: bool,
    pub transform3d_model: bool,
    pub objects: Vec<ObservedObject>,
}
impl<V: ComponentValidator> ResidentComponents<V> {
    /// Bounded committed metadata and cached matrices. No graph traversal or recomputation.
    /// # Errors
    /// Rejects active/closed storage, invalid IDs, more than 256 IDs or inconsistent indexes.
    pub fn observe_objects(&self, ids: &[String]) -> Result<ObjectObservationData, StorageError> {
        if self.closed || self.undo.is_some() || self.scope.is_some() {
            return Err(error("SDK_OBSERVATION_STATE"));
        }
        if ids.len() > 256 {
            return Err(error("SDK_OBSERVATION_LIMIT"));
        }
        if ids.iter().any(|id| !semantic_id(id)) {
            return Err(error("SDK_OBSERVATION_KEY"));
        }
        let objects = ids
            .iter()
            .map(|id| {
                let exists = self.objects.contains(id);
                let presentation = if exists {
                    if let Some(graph) = &self.object_graph {
                        Some(ObjectPresentation {
                            metadata: graph
                                .committed(id)
                                .cloned()
                                .ok_or_else(|| error("SDK_OBSERVATION_STATE"))?,
                            matrix: self
                                .transforms2d
                                .as_ref()
                                .and_then(|cache| cache.world(id))
                                .ok_or_else(|| error("SDK_OBSERVATION_STATE"))?,
                            matrix3d: self
                                .transforms3d
                                .as_ref()
                                .map(|cache| {
                                    cache
                                        .world(id)
                                        .ok_or_else(|| error("SDK_OBSERVATION_STATE"))
                                })
                                .transpose()?,
                        })
                    } else {
                        None
                    }
                } else {
                    None
                };
                Ok(ObservedObject {
                    object: id.clone(),
                    exists,
                    presentation,
                })
            })
            .collect::<Result<Vec<_>, StorageError>>()?;
        Ok(ObjectObservationData {
            object_state_model: self.object_graph.is_some(),
            transform3d_model: self.transforms3d.is_some(),
            objects,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{native_components::ComponentKey, native_object_graph::ObjectState};
    use serde_json::Value;
    #[derive(Debug)]
    struct Allow;
    impl ComponentValidator for Allow {
        fn schema_revision(&self) -> &str {
            "fixture:allow"
        }
        fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
            Ok(())
        }
    }
    #[test]
    fn native_object_observation_is_bounded_committed_and_owned() {
        let id = "fixture:object".to_owned();
        let mut world = ResidentComponents::open_objects(vec![id.clone()], vec![], Allow).unwrap();
        let flat = world.observe_objects(std::slice::from_ref(&id)).unwrap();
        assert!(!flat.object_state_model);
        assert!(flat.objects[0].exists);
        assert!(flat.objects[0].presentation.is_none());
        world = world
            .with_object_states(vec![(
                id.clone(),
                ObjectState {
                    name: "Object".into(),
                    parent: None,
                    enabled: true,
                    visible: false,
                    order: 0,
                },
            )])
            .unwrap();
        let mut observed = world
            .observe_objects(&[id.clone(), "fixture:missing".into(), id.clone()])
            .unwrap();
        assert!(observed.object_state_model);
        assert!(!observed.transform3d_model);
        assert!(!observed.objects[1].exists);
        assert_eq!(observed.objects[0], observed.objects[2]);
        observed.objects[0]
            .presentation
            .as_mut()
            .unwrap()
            .metadata
            .local
            .name = "changed".into();
        assert_eq!(
            world
                .observe_objects(std::slice::from_ref(&id))
                .unwrap()
                .objects[0]
                .presentation
                .as_ref()
                .unwrap()
                .metadata
                .local
                .name,
            "Object"
        );
        assert_eq!(
            world
                .observe_objects(&vec![id.clone(); 257])
                .unwrap_err()
                .code,
            "SDK_OBSERVATION_LIMIT"
        );
        assert_eq!(
            world.observe_objects(&["invalid".into()]).unwrap_err().code,
            "SDK_OBSERVATION_KEY"
        );
        world.begin_tick(0).unwrap();
        assert_eq!(
            world
                .observe_objects(std::slice::from_ref(&id))
                .unwrap_err()
                .code,
            "SDK_OBSERVATION_STATE"
        );
        world.rollback_tick().unwrap();
        assert_eq!(
            world.observe_objects(&vec![id; 256]).unwrap().objects.len(),
            256
        );
        world.close();
        assert_eq!(
            world.observe_objects(&[]).unwrap_err().code,
            "SDK_OBSERVATION_STATE"
        );
    }
}
