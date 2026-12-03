//! Cold compilation of physics templates. Registry components remain the pose source.
use super::{component_pose::ComponentBody, *};
use ai_game_world::scene::SceneDefinition;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(tag = "version", deny_unknown_fields)]
pub enum PhysicsPrefabSource {
    #[serde(rename = "native-physics-prefabs/1")]
    V1 { catalog: PhysicsPrefabCatalog },
}
#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(tag = "dimension", deny_unknown_fields)]
pub enum PhysicsPrefabCatalog {
    #[serde(rename = "2d")]
    Two {
        prefabs: BTreeMap<String, Vec<ComponentBody<2>>>,
    },
    #[serde(rename = "3d")]
    Three {
        prefabs: BTreeMap<String, Vec<ComponentBody<3>>>,
    },
}
#[derive(Clone)]
pub(crate) struct CompiledPrefab<const N: usize> {
    pub root: String,
    pub bodies: Vec<(ComponentKey, ai_game_physics::BodyInit<N>)>,
    pub owned: BTreeSet<ComponentKey>,
}
pub(crate) enum CompiledPrefabs {
    Two(BTreeMap<String, CompiledPrefab<2>>),
    Three(BTreeMap<String, CompiledPrefab<3>>),
}
fn invalid() -> ExecutionError {
    error(
        "SDK_PHYSICS_PREFAB_INVALID",
        "Invalid physical prefab or binding".into(),
    )
}
fn ownership(
    definition: &SceneDefinition,
    bound: &BTreeSet<ComponentKey>,
    reserved: &BTreeSet<String>,
) -> Result<BTreeSet<ComponentKey>, ExecutionError> {
    let mut owned = bound.clone();
    for object in &definition.objects {
        for (id, component) in &object.components {
            if component
                .component_type
                .as_ref()
                .is_some_and(|t| reserved.contains(t))
            {
                if !bound.iter().any(|key| key.object == object.id) {
                    return Err(invalid());
                }
                owned.insert(ComponentKey {
                    object: object.id.clone(),
                    component: id.clone(),
                });
            }
        }
    }
    Ok(owned)
}
impl PhysicsPrefabSource {
    pub(crate) fn compile<V: ComponentValidator>(
        self,
        registry: &V,
        reserved: &BTreeSet<String>,
    ) -> Result<CompiledPrefabs, ExecutionError> {
        macro_rules! compile {
            ($prefabs:expr, $dimension:ident, $variant:ident) => {{
                let prefabs = $prefabs;
                if prefabs.is_empty() || prefabs.len() > 256 { return Err(invalid()); }
                let mut result = BTreeMap::new();
                for (id, bodies) in prefabs {
                    let definition = registry.prefab(&id).ok_or_else(invalid)?;
                    if bodies.is_empty() || bodies.len() > 256 { return Err(invalid()); }
                    let mut compiled = Vec::new();
                    let mut bound = BTreeSet::new();
                    let mut objects = BTreeSet::new();
                    for body in bodies {
                        let key = body.transform.clone();
                        let object = definition.objects.iter().find(|o| o.id == key.object).ok_or_else(invalid)?;
                        if !object.state.as_ref().is_some_and(|s| s.enabled && s.parent.is_none())
                            || !bound.insert(key.clone()) || !objects.insert(key.object.clone()) {
                            return Err(invalid());
                        }
                        let component = object.components.get(&key.component).ok_or_else(invalid)?;
                        let component = crate::native_components::observation::CommittedComponent {
                            enabled:component.enabled,component_type:component.component_type.as_deref(),value:&component.value,
                        };
                        let (body, _) = body.compile(component, ai_game_physics::$dimension::canonical_orientation)?;
                        if matches!(body.shape, PhysicsShape::Heightfield {..}) {return Err(error("TERRAIN_PREFAB_UNSUPPORTED",body.id));}
                        // One semantic body per physical object; remapping never exposes backend IDs.
                        if body.id != key.object { return Err(invalid()); }
                        let (_, commands) = body.commands(true,false)?;
                        let Command::InsertConfigured(body) = commands.into_iter().next().expect("one configured insert") else { unreachable!() };
                        compiled.push((key, body));
                    }
                    if !objects.contains(&definition.root) { return Err(invalid()); }
                    compiled.sort_by(|a,b| a.0.cmp(&b.0));
                    let commands: Vec<_> = compiled.iter().map(|(_, b)| Command::InsertConfigured(b.clone())).collect();
                    let probe = ai_game_physics::$dimension::World::new([0.; $dimension::N], 256).map_err(backend)?;
                    probe.validate_commands(&commands).map_err(backend)?;
                    result.insert(id, CompiledPrefab { root: definition.root.clone(), owned: ownership(definition, &bound, reserved)?, bodies: compiled });
                }
                Ok(CompiledPrefabs::$variant(result))
            }};
        }
        // Local dimensions avoid exposing backend-specific vector representations.
        mod two {
            pub const N: usize = 2;
        }
        mod three {
            pub const N: usize = 3;
        }
        let Self::V1 { catalog } = self;
        match catalog {
            PhysicsPrefabCatalog::Two { prefabs } => compile!(prefabs, two, Two),
            PhysicsPrefabCatalog::Three { prefabs } => compile!(prefabs, three, Three),
        }
    }
}

impl PhysicsPrefabSource {
    pub(crate) fn contains_template(&self, id: &str) -> bool {
        match self {
            Self::V1 {catalog:PhysicsPrefabCatalog::Two {prefabs}} => prefabs.contains_key(id),
            Self::V1 {catalog:PhysicsPrefabCatalog::Three {prefabs}} => prefabs.contains_key(id),
        }
    }
}
