//! Immutable compiled templates; instance creation uses the existing atomic queue.
use super::{
    ComponentValidator, ResidentComponents, StorageError, StructuralChange, error,
    semantic_id,
};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

use crate::scene::SceneDefinition;

pub(super) fn member_id(definition: &SceneDefinition, instance: &str, local: &str) -> String {
    if local == definition.root {
        instance.to_owned()
    } else {
        format!("{instance}/{:x}", Sha256::digest(local.as_bytes()))
    }
}
#[cfg(test)]
mod tests;
#[derive(Debug)]
pub struct InstancePlan {
    provenance: (String, String, (u64,u64)),
    pub changes: Vec<StructuralChange>,
    pub mapping: BTreeMap<String, String>,
    pub states: Vec<(String, crate::native_object_graph::ObjectState)>,
}

impl<V: ComponentValidator> ResidentComponents<V> {
    pub fn prefab_definition(&self, id: &str) -> Option<&SceneDefinition> {
        self.validator.prefab(id)
    }

    pub fn prepare_prefab(
        &self,
        prefab: &str,
        instance: &str,
    ) -> Result<InstancePlan, StorageError> {
        let scope = self
            .scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        if !semantic_id(prefab) || !semantic_id(instance) {
            return Err(error("SDK_ID_INVALID"));
        }
        if !super::structure::owns(scope.namespace.as_deref(), instance) {
            return Err(error("SDK_STRUCTURE_DENIED"));
        }
        let definition = self
            .validator
            .prefab(prefab)
            .ok_or_else(|| error("SDK_PREFAB_MISSING"))?;
        if self.object_graph.is_none() && definition.objects.iter().any(|o| o.state.is_some()) {
            return Err(error("SDK_OBJECT_STATE_UNAVAILABLE"));
        }
        if definition
            .objects
            .len()
            .saturating_add(scope.pending.operations)
            > 256
        {
            return Err(error("SDK_STRUCTURE_LIMIT"));
        }
        let mut mapping = BTreeMap::new();
        let mut changes = Vec::with_capacity(definition.objects.len());
        for object in &definition.objects {
            let id = member_id(definition, instance, &object.id);
            if !semantic_id(&id) {
                return Err(error("SDK_ID_INVALID"));
            }
            mapping.insert(object.id.clone(), id.clone());
        }
        let mut states = Vec::new();
        for object in &definition.objects {
            let id = mapping[&object.id].clone();
            if let Some(source) = &object.state {
                let mut state = source.clone();
                state.parent = source.parent.as_ref().map(|parent| mapping[parent].clone());
                states.push((id.clone(), state));
            }
            changes.push(StructuralChange::SpawnTyped {
                object: id,
                components: object
                    .components
                    .iter()
                    .map(|(key, value)| (key.clone(), value.clone()))
                    .collect(),
            });
        }
        Ok(InstancePlan {
            provenance: (prefab.into(), instance.into(), self.scope_token()?),
            changes,
            mapping,
            states,
        })
    }
}

impl<V: ComponentValidator> ResidentComponents<V> {
    pub fn queue_prefab(&mut self, plan: InstancePlan) -> Result<BTreeMap<String,String>, StorageError> {
        self.queue_prepared_prefab(plan, None)
    }
    pub fn queue_engine_prefab(&mut self, plan: InstancePlan, owned: std::collections::BTreeSet<super::ComponentKey>) -> Result<BTreeMap<String,String>, StorageError> {
        self.queue_prepared_prefab(plan, Some(owned))
    }
    fn queue_prepared_prefab(&mut self, plan: InstancePlan, owned: Option<std::collections::BTreeSet<super::ComponentKey>>) -> Result<BTreeMap<String,String>, StorageError> {
        let (prefab,instance,scope)=plan.provenance;
        self.check_scope(scope)?;
        // The token is private, scope-bound and produced only by prepare_prefab.
        // Validate mutable plan shape before granting any provenance.
        let definition=self.validator.prefab(&prefab).ok_or_else(||error("SDK_PREFAB_MISSING"))?;
        let expected:BTreeMap<_,_>=definition.objects.iter().map(|o|(o.id.clone(), member_id(definition,&instance,&o.id))).collect();
        let spawned:std::collections::BTreeSet<_>=plan.changes.iter().filter_map(|c|if let StructuralChange::SpawnTyped{object,..}=c {Some(object)}else{None}).collect();
        if expected!=plan.mapping || spawned!=expected.values().collect() || plan.changes.len()!=expected.len() {
            return Err(error("SDK_PREFAB_INVALID"));
        }
        if let Some(owned)=owned {self.queue_engine_structure(plan.changes,plan.states,owned)?;}
        else {self.queue_structure_with_states(plan.changes,plan.states)?;}
        if self.lifetimes.as_ref().is_some_and(|s|s.selectors.is_some()) {
            let pending=&mut self.scope.as_mut().expect("checked scope").pending.origins;
            for (local,id) in &expected {pending.insert(id.clone(),super::lifetimes::PrefabOrigin{prefab:prefab.clone(),object:local.clone(),instance:instance.clone()});}
        }
        Ok(expected)
    }
}
