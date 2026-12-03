//! Cold admission of immutable authoring definitions alongside solver state.
//! Runtime poses and ordinary custom components remain independently restorable.
use super::*;
use ai_game_world::scene::SceneObjectDefinition;
use crate::native_components::{ComponentData, observation::CommittedComponent};

fn borrowed(data:&ComponentData)->CommittedComponent<'_> {
    CommittedComponent{enabled:data.enabled,component_type:data.component_type.as_deref(),value:&data.value}
}

fn is_definition(data: &CommittedComponent<'_>) -> bool {
    matches!(
        data.component_type.as_deref(),
        Some(
            "physics:collider2d"
                | "physics:rigidbody2d"
                | "physics:collider3d"
                | "physics:rigidbody3d"
        )
    )
}

type Definitions<'a> = BTreeMap<&'a str, BTreeMap<&'a str, CommittedComponent<'a>>>;

fn definitions<'a>(records:impl Iterator<Item=(&'a ComponentKey,CommittedComponent<'a>)>) -> Definitions<'a> {
    let mut result: Definitions<'_> = BTreeMap::new();
    for (key, data) in records {
        if is_definition(&data) {
            result
                .entry(&key.object)
                .or_default()
                .insert(&key.component, data);
        }
    }
    result
}

fn template_definitions(object: &SceneObjectDefinition) -> BTreeMap<&str, CommittedComponent<'_>> {
    object
        .components
        .iter()
        .filter(|(_, data)| is_definition(&borrowed(data)))
        .map(|(id, data)| (id.as_str(), borrowed(data)))
        .collect()
}

fn same_scale(a: Option<CommittedComponent<'_>>, b: Option<CommittedComponent<'_>>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => {
            a.component_type == b.component_type && a.value.get("scale") == b.value.get("scale")
        }
        _ => false,
    }
}

pub(crate) struct ComponentDefinitions {
    records:BTreeMap<ComponentKey,ComponentData>,
    value_charge_bytes:usize,
}
impl ComponentDefinitions {
    pub(crate) fn retained_charge(&self)->(usize,usize){(self.records.len(),self.value_charge_bytes)}
    pub(crate) fn capture<V:ComponentValidator>(world:&ResidentComponents<V>,keys:&BTreeSet<ComponentKey>)->Result<Self,ExecutionError>{
        let mut records=BTreeMap::new();
        let mut value_charge_bytes=0;
        for (key,data) in world.committed_components().map_err(storage)? {
            if is_definition(&data) || keys.contains(key) {
                let value=if is_definition(&data){data.value.clone()}else{data.value.get("scale").map(|s|serde_json::json!({"scale":s})).unwrap_or_else(||serde_json::json!({}))};
                value_charge_bytes+=crate::native_components::value_charge(&value).map_err(storage)?;
                records.insert(key.clone(),ComponentData{enabled:data.enabled,component_type:data.component_type.map(str::to_owned),value});
            }
        }
        Ok(Self{records,value_charge_bytes})
    }
}
impl PhysicsSystem {
    pub(crate) fn validate_definition_components<V: ComponentValidator>(
        &self,
        saved: &NativeCheckpoint,
        source_store: &crate::native_components::WorldRestoreDefinition<V>,
        source_components:&ComponentDefinitions,
    ) -> Result<(), ExecutionError> {
        let initial = definitions(source_components.records.iter().map(|(key,data)|(key,borrowed(data))));
        let restored = definitions(saved.components.iter().map(|(key,data)| (key,borrowed(data))));
        let saved_records: BTreeMap<_, _> = saved
            .components
            .iter()
            .map(|(key, data)| (key, borrowed(data)))
            .collect();
        macro_rules! validate {
            ($driver:expr, $module:ident, $n:literal) => {{
                let driver = $driver;
                if restored
                    .keys()
                    .any(|object| !driver.bodies_by_object.contains_key(*object))
                {
                    return Err(invalid("Physical definition has no restored body"));
                }
                // Build candidates once per restore, not per Tick or per material.
                let mut templates = BTreeMap::new();
                for (id, prefab) in driver.prefabs.iter().flat_map(|catalog| catalog.iter()) {
                    let definition = source_store
                        .prefab_definition(id)
                        .ok_or_else(|| invalid("Missing source prefab definition"))?;
                    for (key, body) in &prefab.bodies {
                        let object = definition
                            .objects
                            .iter()
                            .find(|object| object.id == key.object)
                            .ok_or_else(|| invalid("Missing source prefab object"))?;
                        let mut probe =
                            ai_game_physics::$module::World::new([0.; $n], 1).map_err(backend)?;
                        probe
                            .apply(&[ai_game_physics::Command::InsertConfigured(body.clone())])
                            .map_err(backend)?;
                        let fingerprint = probe
                            .body_definition_fingerprint(&body.body.id)
                            .map_err(backend)?;
                        let suffix = (object.id != prefab.root)
                            .then(|| format!("/{:x}", Sha256::digest(object.id.as_bytes())));
                        templates
                            .entry((key.component.as_str(), fingerprint))
                            .or_insert_with(Vec::new)
                            .push((
                                suffix,
                                template_definitions(object),
                                object.components.get(&key.component).map(borrowed),
                            ));
                    }
                }
                let empty = BTreeMap::new();
                for (id, key) in &driver.bindings {
                    let actual = restored.get(key.object.as_str()).unwrap_or(&empty);
                    let transform = saved_records.get(key).copied();
                    if !driver.born.contains(id) {
                        if actual != initial.get(key.object.as_str()).unwrap_or(&empty)
                            || !same_scale(transform, source_components.records.get(key).map(borrowed))
                        {
                            return Err(invalid(
                                "Initial physical component definition differs from source",
                            ));
                        }
                        continue;
                    }
                    let fingerprint = driver
                        .world
                        .body_definition_fingerprint(id)
                        .map_err(backend)?;
                    let matched = templates
                        .get(&(key.component.as_str(), fingerprint))
                        .is_some_and(|candidates| {
                            candidates
                                .iter()
                                .any(|(suffix, expected, expected_transform)| {
                                    let instance = match suffix {
                                        None => Some(id.as_str()),
                                        Some(suffix) => id.strip_suffix(suffix.as_str()),
                                    };
                                    instance.is_some_and(crate::native_components::semantic_id)
                                        && actual == expected
                                        && same_scale(transform, *expected_transform)
                                })
                        });
                    if !matched {
                        return Err(invalid(
                            "Born physical component definition differs from source prefab",
                        ));
                    }
                }
                Ok(())
            }};
        }
        match self {
            Self::Two(driver) => validate!(driver, two, 2),
            Self::Three(driver) => validate!(driver, three, 3),
        }
    }
}
