//! Immutable source bindings; state stays in World components / the existing TickState.
use super::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BehaviorSource {
    pub version: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty", deserialize_with = "bindings")]
    pub bindings: Vec<BehaviorBinding>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "templates")]
    pub templates: Option<Vec<BehaviorTemplate>>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BehaviorTemplate {
    pub id: String,
    pub system: String,
    pub prefab: String,
    pub object: String,
    pub state: String,
    pub writable: Vec<String>,
}
fn bindings<'de,D:serde::Deserializer<'de>>(d:D)->Result<Vec<BehaviorBinding>,D::Error>{
    let v=Vec::deserialize(d)?;
    if v.is_empty(){return Err(serde::de::Error::custom("Explicit bindings must be nonempty"));}Ok(v)
}
fn templates<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<Vec<BehaviorTemplate>>,D::Error>{Vec::deserialize(d).map(Some)}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BehaviorBinding {
    pub system: String,
    pub object: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "state_id"
    )]
    pub state: Option<String>,
}
fn state_id<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    String::deserialize(d).map(Some)
}
impl BehaviorSource {
    pub(crate) fn dynamic(&self)->bool { self.version=="native-object-behavior/3" }
    pub(crate) fn systems(&self)->impl Iterator<Item=&str> {
        self.bindings.iter().map(|b|b.system.as_str()).chain(self.templates.iter().flatten().map(|t|t.system.as_str()))
    }
    pub(crate) fn validate(&self) -> Result<(), ExecutionError> {
        if self.dynamic() {
            let bad=||failure("SDK_BEHAVIOR_SOURCE_INVALID","Invalid or duplicate prefab permission template");
            let templates=self.templates.as_ref().ok_or_else(bad)?;
            let id=|s:&str|ai_game_core::semantic_id(s)&&s.len()<=256;
            if !self.bindings.is_empty() || templates.is_empty() || templates.len()>256
                || templates.iter().map(|t|&t.id).collect::<BTreeSet<_>>().len()!=templates.len()
                || templates.iter().map(|t|(&t.prefab,&t.object)).collect::<BTreeSet<_>>().len()!=templates.len()
                || templates.iter().any(|t|[&t.id,&t.system,&t.prefab,&t.object,&t.state].iter().any(|s|!id(s))
                    || t.writable.is_empty() || t.writable.len()>256 || !t.writable.contains(&t.state)
                    || t.writable.iter().any(|s|!id(s)) || t.writable.iter().collect::<BTreeSet<_>>().len()!=t.writable.len()) {return Err(bad());}
            return Ok(());
        }
        if !matches!(
            self.version.as_str(),
            "native-object-behavior/1" | "native-object-behavior/2"
        ) || self.templates.is_some() || self.bindings.is_empty()
            || self.bindings.len() > 256
            || self
                .bindings
                .iter()
                .map(|b| {
                    if self.version == "native-object-behavior/1" {
                        &b.system
                    } else {
                        &b.object
                    }
                })
                .collect::<BTreeSet<_>>()
                .len()
                != self.bindings.len()
            || self.bindings.iter().any(|b| {
                !ai_game_core::semantic_id(&b.object)
                    || b.object.len() > 256
                    || b.system.is_empty()
                    || b.system.len() > 256
                    || if self.version == "native-object-behavior/1" {
                        b.state.is_some()
                    } else {
                        b.state
                            .as_ref()
                            .is_none_or(|s| !ai_game_core::semantic_id(s) || s.len() > 256)
                    }
            })
        {
            return Err(failure(
                "SDK_BEHAVIOR_SOURCE_INVALID",
                "Version or duplicate/invalid binding",
            ));
        }
        Ok(())
    }
    pub(crate) fn admit<V: ComponentValidator>(
        &self,
        systems: &[NativeSystem],
        world: &ResidentComponents<V>,
    ) -> Result<Rc<BTreeMap<String, String>>, ExecutionError> {
        self.validate()?;
        if !world.has_object_graph() {
            return Err(failure(
                "SDK_OBJECT_MODEL_CONFLICT",
                "Object behavior requires hierarchy",
            ));
        }
        if let Some(templates)=&self.templates {
            for t in templates {
                let system=systems.iter().find(|s|s.id==t.system).ok_or_else(||failure("SDK_BEHAVIOR_SOURCE_INVALID","Missing template system"))?;
                if !system.writable.is_empty() || system.object_namespace.is_some() {
                    return Err(failure("SDK_BEHAVIOR_PERMISSION","Template definitions have only derived own-object permissions"));
                }
                let object=world.prefab_definition(&t.prefab).and_then(|p|p.objects.iter().find(|o|o.id==t.object))
                    .ok_or_else(||failure("SDK_BEHAVIOR_SOURCE_INVALID","Unknown prefab member"))?;
                if object.state.is_none() || t.writable.iter().any(|c|!object.components.contains_key(c)) {
                    return Err(failure("SDK_BEHAVIOR_PERMISSION","Template state and writes must belong to the prefab member"));
                }
            }
            return Ok(Rc::default());
        }
        for binding in &self.bindings {
            if !systems.iter().any(|s| s.id == binding.system) {
                return Err(failure(
                    "SDK_BEHAVIOR_SOURCE_INVALID",
                    "Missing schedule entry",
                ));
            }
            // Missing objects suspend callbacks. Bindings never grant write or creation authority.
        }
        if self.version == "native-object-behavior/2" {
            for b in &self.bindings {
                let key = crate::native_components::ComponentKey {
                    object: b.object.clone(),
                    component: b.state.clone().unwrap(),
                };
                if !systems
                    .iter()
                    .find(|s| s.id == b.system)
                    .unwrap()
                    .writable
                    .contains(&key)
                {
                    return Err(failure(
                        "SDK_BEHAVIOR_PERMISSION",
                        "State component must be in source writable declaration",
                    ));
                }
            }
            return Ok(Rc::default());
        }
        Ok(Rc::new(
            self.bindings
                .iter()
                .map(|b| (b.system.clone(), b.object.clone()))
                .collect(),
        ))
    }
}
