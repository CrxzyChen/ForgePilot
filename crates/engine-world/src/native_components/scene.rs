//! Checked scene operations use the existing World structural queue and Tick journal.
use super::*;
use crate::scene::{SceneInstance, SceneReference, SceneSnapshot, Store};
use sha2::{Digest, Sha256};

/// Opaque checked plan; one component copy, moved into the existing queue.
#[derive(Debug)]
pub struct SceneSpawn {
    instance: SceneInstance,
    plan: super::prefab::InstancePlan,
    id: String,
    scope: (u64, u64),
}
impl SceneSpawn {
    pub fn instance(&self) -> &SceneInstance {
        &self.instance
    }
}

impl<V: ComponentValidator> ResidentComponents<V> {
    pub fn with_scene_instances(
        mut self,
        selected: Rc<BTreeSet<String>>,
        saved: SceneSnapshot,
    ) -> Result<Self, StorageError> {
        if self.scene.is_some()
            || self.undo.is_some()
            || self.scope.is_some()
            || self.closed
            || self.object_graph.is_none()
        {
            return Err(error("SDK_SCENE_MODEL_CONFLICT"));
        }
        if selected.is_empty()
            || selected.len() > 256
            || selected.iter().any(|id| {
                !semantic_id(id)
                    || self.validator.prefab(id).is_none_or(|d| {
                        d.objects.is_empty()
                            || d.objects.len() > 256
                            || d.objects.iter().any(|o| {
                                o.state.is_none()
                                    || o.components.values().any(|c| {
                                        c.component_type
                                            .as_ref()
                                            .is_some_and(|t| self.engine_owned_types.contains(t))
                                    })
                            })
                    })
            })
        {
            return Err(error("SDK_SCENE_DEFINITION_INVALID"));
        }
        if saved.version != crate::scene::VERSION
            || saved.next_generation == 0
            || saved.next_generation > 9_007_199_254_740_991
            || saved.instances.len() > 256
        {
            return Err(error("SDK_SCENE_STATE_INVALID"));
        }
        let mut generations = BTreeSet::new();
        let mut members = BTreeSet::new();
        for (id, instance) in &saved.instances {
            if !semantic_id(id)
                || !selected.contains(&instance.definition)
                || instance.generation == 0
                || instance.generation >= saved.next_generation
                || !generations.insert(instance.generation)
            {
                return Err(error("SDK_SCENE_STATE_INVALID"));
            }
            let definition = self
                .validator
                .prefab(&instance.definition)
                .expect("selected definition admitted");
            if instance.members.len() != definition.objects.len() {
                return Err(error("SDK_SCENE_STATE_INVALID"));
            }
            for object in &definition.objects {
                let target = if object.id == definition.root {
                    id.clone()
                } else {
                    format!("{id}/{:x}", Sha256::digest(object.id.as_bytes()))
                };
                if instance.members.get(&object.id) != Some(&target)
                    || !self.objects.contains(&target)
                    || !members.insert(target)
                {
                    return Err(error("SDK_SCENE_STATE_INVALID"));
                }
            }
        }
        self.scene = Some(Store::new(selected, saved));
        Ok(self)
    }
    pub fn has_scene_instances(&self) -> bool {
        self.scene.is_some()
    }
    /// Explicit owned checkpoint, never called by a Tick or individual scene read.
    pub fn scene_snapshot(&self) -> Option<SceneSnapshot> {
        self.scene.as_ref().map(|s| s.saved.clone())
    }
    pub fn scene_instance(&self, id: &str) -> Result<Option<&SceneInstance>, StorageError> {
        self.scope_token()?;
        Ok(self
            .scene
            .as_ref()
            .ok_or_else(|| error("SDK_SCENE_UNAVAILABLE"))?
            .saved
            .instances
            .get(id))
    }
    pub fn scene_reference(
        &self,
        id: &str,
        object: &str,
    ) -> Result<Option<SceneReference>, StorageError> {
        Ok(self
            .scene_instance(id)?
            .filter(|i| i.members.contains_key(object))
            .map(|i| SceneReference {
                version: crate::scene::REFERENCE_VERSION.into(),
                instance: id.into(),
                generation: i.generation,
                object: object.into(),
            }))
    }
    pub fn resolve_scene_reference(
        &self,
        reference: &SceneReference,
    ) -> Result<Option<&str>, StorageError> {
        if reference.version != crate::scene::REFERENCE_VERSION
            || !semantic_id(&reference.instance)
            || !semantic_id(&reference.object)
            || reference.generation == 0
            || reference.generation > 9_007_199_254_740_991
        {
            return Err(error("SDK_SCENE_REFERENCE_INVALID"));
        }
        Ok(self
            .scene_instance(&reference.instance)?
            .filter(|i| i.generation == reference.generation)
            .and_then(|i| i.members.get(&reference.object))
            .map(String::as_str))
    }
    /// Return a detached plan; allocation in a VM can fail before queue mutation.
    pub fn prepare_scene_instance(
        &self,
        definition: &str,
        id: &str,
    ) -> Result<SceneSpawn, StorageError> {
        let scope = self
            .scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        let scenes = self
            .scene
            .as_ref()
            .ok_or_else(|| error("SDK_SCENE_UNAVAILABLE"))?;
        if !scenes.selected.contains(definition) {
            return Err(error("SDK_SCENE_DEFINITION_INVALID"));
        }
        if scenes.saved.instances.contains_key(id) || scope.pending.scenes.contains_key(id) {
            return Err(error("SDK_SCENE_INSTANCE_CONFLICT"));
        }
        if scenes.saved.instances.len()
            + scope
                .pending
                .scenes
                .values()
                .filter(|v| v.is_some())
                .count()
            >= 256
            || scenes.saved.next_generation >= 9_007_199_254_740_991
        {
            return Err(error("SDK_SCENE_LIMIT"));
        }
        let plan = self.prepare_prefab(definition, id)?;
        let instance = SceneInstance {
            definition: definition.into(),
            generation: scenes.saved.next_generation,
            members: plan.mapping.clone(),
        };
        Ok(SceneSpawn {
            plan,
            instance,
            id: id.into(),
            scope: self.scope_token()?,
        })
    }
    pub fn queue_scene_instance(&mut self, prepared: SceneSpawn) -> Result<(), StorageError> {
        self.check_scope(prepared.scope)?;
        let scenes = self
            .scene
            .as_ref()
            .ok_or_else(|| error("SDK_SCENE_UNAVAILABLE"))?;
        if scenes.saved.next_generation != prepared.instance.generation {
            return Err(error("SDK_SCENE_INSTANCE_CONFLICT"));
        }
        self.queue_prefab(prepared.plan)?;
        self.scene.as_mut().expect("admitted").reserve_generation();
        self.scope
            .as_mut()
            .expect("active")
            .pending
            .scenes
            .insert(prepared.id, Some(prepared.instance));
        Ok(())
    }
    pub fn unload_scene_instance(&mut self, id: &str) -> Result<(), StorageError> {
        let instance = self
            .scene_instance(id)?
            .ok_or_else(|| error("SDK_SCENE_INSTANCE_MISSING"))?;
        let members: BTreeSet<_> = instance.members.values().cloned().collect();
        let scope = self.scope.as_ref().expect("checked");
        if scope.pending.scenes.contains_key(id) {
            return Err(error("SDK_SCENE_INSTANCE_CONFLICT"));
        }
        let graph = self.object_graph.as_ref().expect("scene model");
        let roots: Vec<_> = members
            .iter()
            .filter(|id| {
                graph
                    .get(id)
                    .is_some_and(|o| o.local.parent.as_ref().is_none_or(|p| !members.contains(p)))
            })
            .cloned()
            .collect();
        for root in &roots {
            if graph
                .subtree_bounded(root, 256)
                .map_err(error)?
                .iter()
                .any(|o| !members.contains(o))
            {
                return Err(error("SDK_SCENE_FOREIGN_CHILD"));
            }
        }
        self.queue_scene_removal(
            roots
                .into_iter()
                .map(|object| StructuralChange::Destroy { object })
                .collect(),
            id,
        )?;
        self.scope
            .as_mut()
            .expect("active")
            .pending
            .scenes
            .insert(id.into(), None);
        Ok(())
    }
}
