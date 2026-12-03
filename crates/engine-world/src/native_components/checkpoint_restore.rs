use super::*;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod owned_tests;
/// Cold candidate data port. Runtime retains session, state and solver ownership.
pub trait WorldRestoreSource {
    fn objects(&self) -> &Vec<String>;
    fn components(&self) -> &Vec<(ComponentKey, ComponentData)>;
    fn object_metadata(
        &self,
    ) -> Option<&BTreeMap<String, crate::native_object_graph::ObjectRecord>>;
    fn tick(&self) -> u64;
    fn scene_instances(&self) -> Option<&crate::scene::SceneSnapshot> { None }
}

/// Independent decoded world data transferred by Runtime into a cold candidate.
/// Script state, solver and source authority remain outside World.
pub struct OwnedWorldRestore {
    pub objects: Vec<String>,
    pub components: Vec<(ComponentKey, ComponentData)>,
    pub object_metadata: Option<BTreeMap<String, crate::native_object_graph::ObjectRecord>>,
    pub tick: u64,
    pub scene_instances: Option<crate::scene::SceneSnapshot>,
}

/// Immutable source policy. No records, indexes, transactions or live world.
#[derive(Debug)]
pub struct WorldRestoreDefinition<V: ComponentValidator> {
    validator: Rc<V>,
    engine_owned: BTreeSet<ComponentKey>,
    engine_owned_types: BTreeSet<String>,
    object_revision: Option<String>,
    spatial2d: bool, spatial3d: bool, transforms3d: bool,
    scene: Option<Rc<BTreeSet<String>>>,
}
impl<V: ComponentValidator> ResidentComponents<V> {
    pub fn restore_definition(&self) -> WorldRestoreDefinition<V> {
        WorldRestoreDefinition {scene:self.scene.as_ref().map(|s|s.selected.clone()),validator: self.validator.clone(), engine_owned:self.engine_owned.clone(),
            engine_owned_types:self.engine_owned_types.clone(), object_revision:self.object_revision.clone(),
            spatial2d:self.has_spatial_index2d(),spatial3d:self.has_spatial_index3d(),transforms3d:self.has_transforms3d()}
    }

    /// Cold candidate reconstruction from a trusted source store's immutable
    /// validator and ownership policy. Additional keys come only from the
    /// validated engine-issued physics driver, never a saved permission list.
    pub fn restore_candidate(
        &self,
        saved: &impl WorldRestoreSource,
        physical_keys: &BTreeSet<ComponentKey>,
    ) -> Result<Self, StorageError> {
        self.restore_candidate_observed(saved,physical_keys,&mut |_|{})
    }
    /// Host-supplied cold-stage observer; no clock or backend enters world state.
    pub fn restore_candidate_observed(&self,saved:&impl WorldRestoreSource,physical_keys:&BTreeSet<ComponentKey>,observed:&mut dyn FnMut(&'static str))->Result<Self,StorageError>{
        self.restore_definition().restore_records(saved,physical_keys,Some(&self.records),observed)
    }
}
impl<V: ComponentValidator> WorldRestoreDefinition<V> {
    pub fn prefab_definition(&self,id:&str)->Option<&crate::scene::SceneDefinition>{self.validator.prefab(id)}
    pub fn restore_candidate_observed(&self,saved:&impl WorldRestoreSource,physical_keys:&BTreeSet<ComponentKey>,observed:&mut dyn FnMut(&'static str))->Result<ResidentComponents<V>,StorageError>{
        self.restore_records(saved,physical_keys,None,observed)
    }
    pub fn restore_owned_candidate_observed(&self,saved:OwnedWorldRestore,physical_keys:&BTreeSet<ComponentKey>,observed:&mut dyn FnMut(&'static str))->Result<ResidentComponents<V>,StorageError>{
        let OwnedWorldRestore {objects,components,object_metadata,tick,scene_instances}=saved;
        observed("restore-world-object-transfer");
        self.restore_parts(objects,components.into_iter().map(|(key,data)|(key,Cow::Owned(data))),
            object_metadata.map(Cow::Owned),scene_instances.map(Cow::Owned),tick,physical_keys,None,observed)
    }
    fn restore_records(&self,saved:&impl WorldRestoreSource,physical_keys:&BTreeSet<ComponentKey>,admitted:Option<&BTreeMap<ComponentKey,Record>>,observed:&mut dyn FnMut(&'static str))->Result<ResidentComponents<V>,StorageError>{
        let objects=saved.objects().clone();
        observed("restore-world-object-copy");
        self.restore_parts(objects,saved.components().iter().map(|(key,data)|(key.clone(),Cow::Borrowed(data))),
            saved.object_metadata().map(Cow::Borrowed),saved.scene_instances().map(Cow::Borrowed),saved.tick(),physical_keys,admitted,observed)
    }
    fn restore_parts<'a>(&self,objects:Vec<String>,components:impl ExactSizeIterator<Item=(ComponentKey,Cow<'a,ComponentData>)>,
        metadata:Option<Cow<'a,BTreeMap<String,crate::native_object_graph::ObjectRecord>>>,scene:Option<Cow<'a,crate::scene::SceneSnapshot>>,tick:u64,
        physical_keys:&BTreeSet<ComponentKey>,admitted:Option<&BTreeMap<ComponentKey,Record>>,observed:&mut dyn FnMut(&'static str))->Result<ResidentComponents<V>,StorageError>{
        // Both ports use the same complete record admission. Owned decoded values
        // move only after their schema and charge checks; borrowed callers retain
        // their independent checkpoint and exact same-validator reuse policy.
        let mut candidate = ResidentComponents::open_records(objects,components,Rc::clone(&self.validator),admitted)?;
        observed("restore-world-schema-and-records");
        if let Some(metadata) = metadata {
            candidate = candidate.with_object_records(metadata.into_owned())?;
        }
        observed("restore-world-hierarchy-and-2d-transforms");
        if self.spatial2d && self.spatial3d {
            candidate = candidate.with_mixed_spatial_indexes()?;
        } else if self.spatial3d {
            candidate = candidate.with_transforms3d()?.with_spatial_index3d()?;
        } else if self.transforms3d {
            candidate = candidate.with_transforms3d()?;
        } else if self.spatial2d {
            candidate = candidate.with_spatial_index2d()?;
        }
        observed("restore-world-spatial-indexes");
        let mut owned: BTreeSet<_> = candidate
            .records
            .iter()
            .filter(|(key, record)| {
                self.engine_owned.contains(*key)
                    || record
                        .component_type
                        .as_ref()
                        .is_some_and(|kind| self.engine_owned_types.contains(kind))
            })
            .map(|(key, _)| key.clone())
            .collect();
        owned.extend(physical_keys.iter().cloned());
        candidate = candidate.with_engine_owned_types(owned, self.engine_owned_types.clone())?;
        match (&self.scene, scene) {
            (Some(source),Some(saved)) => candidate=candidate.with_scene_instances(source.clone(),saved.into_owned())?,
            (None,None) => {},
            _ => return Err(error("SDK_SCENE_MODEL_CONFLICT")),
        }
        // Runtime births/removals change installed keys, not the source policy identity.
        candidate.object_revision = self.object_revision.clone();
        candidate.restore_tick(tick);
        observed("restore-world-ownership");
        Ok(candidate)
    }
}
