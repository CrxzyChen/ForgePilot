//! Compiled project component descriptors. Instance identity is resolved separately.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
mod prefabs;
mod ui_state;
mod value_constraints;
use crate::scene::{SceneCatalog, SceneDefinition};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RegistryDocument {
    schema_version: String,
    components: Vec<Descriptor>,
    prefabs: Option<SceneCatalog>,
    #[serde(default, deserialize_with = "ui_state::bindings")]
    ui_bindings: Option<Vec<ui_state::UiDocumentBindings>>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Descriptor {
    #[serde(rename = "type")]
    kind: String,
    label: String,
    inspector_editor: Option<String>,
    fields: Vec<Field>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Field {
    name: String,
    #[serde(rename = "type")]
    kind: FieldKind,
    default: Value,
    #[serde(
        default,
        deserialize_with = "value_constraints::present_rules",
        skip_serializing_if = "Option::is_none"
    )]
    constraints: Option<value_constraints::Constraints>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum FieldKind {
    Number,
    String,
    Boolean,
    Vec2,
    Vec3,
    Color,
    Resource,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SchemaError {
    pub code: &'static str,
    pub component_type: Option<String>,
    pub field: Option<String>,
    pub detail: String,
}
fn error(code: &'static str, kind: Option<&str>, field: Option<&str>) -> SchemaError {
    SchemaError {
        code,
        component_type: kind.map(str::to_owned),
        field: field.map(str::to_owned),
        detail: code.into(),
    }
}

#[derive(Debug)]
pub struct ComponentSchemas {
    descriptors: BTreeMap<String, BTreeMap<String, Field>>,
    revision: String,
    prefabs: SceneCatalog,
    ui_limits: Option<BTreeMap<crate::native_components::ComponentKey, usize>>,
}

impl crate::native_components::ComponentValidator for ComponentSchemas {
    fn prefab(&self, id: &str) -> Option<&SceneDefinition> {
        self.prefabs.get(id)
    }
    fn schema_revision(&self) -> &str {
        self.revision()
    }
    fn validate(
        &self,
        _: &crate::native_components::ComponentKey,
        _: &Value,
    ) -> Result<(), String> {
        Err("SDK_COMPONENT_TYPE_REQUIRED".into())
    }
    fn validate_typed(
        &self,
        key: &crate::native_components::ComponentKey,
        kind: Option<&str>,
        value: &Value,
    ) -> Result<(), String> {
        let kind = kind.ok_or_else(|| "SDK_COMPONENT_TYPE_REQUIRED".to_owned())?;
        self.validate_type(kind, value)
            .map_err(|e| format!("{}: {:?}.{:?}", e.code, e.component_type, e.field))?;
        self.validate_ui_key(key, kind, value)
    }
}

fn type_id(value: &str) -> bool {
    let Some((namespace, name)) = value.split_once(':') else {
        return false;
    };
    namespace
        .as_bytes()
        .first()
        .is_some_and(u8::is_ascii_lowercase)
        && namespace
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c))
        && name
            .as_bytes()
            .first()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
}

fn valid(kind: &FieldKind, value: &Value) -> bool {
    let finite = |v: &Value| v.as_f64().is_some_and(f64::is_finite);
    match kind {
        FieldKind::Number => finite(value),
        FieldKind::Boolean => value.is_boolean(),
        FieldKind::String | FieldKind::Color | FieldKind::Resource => value.is_string(),
        FieldKind::Vec2 | FieldKind::Vec3 => {
            let axes: &[&str] = if matches!(kind, FieldKind::Vec2) {
                &["x", "y"]
            } else {
                &["x", "y", "z"]
            };
            value.as_object().is_some_and(|object| {
                axes.iter()
                    .all(|axis| object.get(*axis).is_some_and(finite))
            })
        }
    }
}

impl ComponentSchemas {
    /// Bind the trusted project loader's source snapshot to this registry.
    /// # Errors
    /// Rejects malformed SHA256 project identities.
    pub fn for_project(mut self, revision: &str) -> Result<Self, SchemaError> {
        if revision.len() != 64
            || !revision
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(error("SDK_PROJECT_REVISION_INVALID", None, None));
        }
        let content = serde_json::to_vec(&("native-project-registry-v1", &self.revision, revision))
            .map_err(|_| error("SDK_REGISTRY_INVALID", None, None))?;
        self.revision = format!("{:x}", Sha256::digest(content));
        Ok(self)
    }
    /// Compile the maintained registry format once at session loading.
    /// # Errors
    /// Rejects unsupported/malformed descriptors, duplicates, invalid defaults and limits.
    pub fn from_json(bytes: &[u8]) -> Result<Self, SchemaError> {
        if bytes.len() > 8 * 1024 * 1024 {
            return Err(error("SDK_REGISTRY_LIMIT", None, None));
        }
        let document: RegistryDocument =
            serde_json::from_slice(bytes).map_err(|e| SchemaError {
                detail: e.to_string(),
                ..error("SDK_REGISTRY_INVALID", None, None)
            })?;
        if !matches!(
            (document.schema_version.as_str(), document.prefabs.is_some()),
            ("2.0.0-alpha.1", false)
                | (
                    "native-registry/1"
                        | "native-registry/2"
                        | "native-registry/3"
                        | "native-registry/4",
                    true
                )
        ) {
            return Err(error("SDK_REGISTRY_VERSION", None, None));
        }
        if document.schema_version == "native-registry/3" && document.ui_bindings.is_none()
            || document.ui_bindings.is_some()
                && !matches!(
                    document.schema_version.as_str(),
                    "native-registry/3" | "native-registry/4"
                )
        {
            return Err(error("SDK_REGISTRY_VERSION", None, None));
        }
        if document.components.len() > 4096 {
            return Err(error("SDK_REGISTRY_LIMIT", None, None));
        }
        let mut descriptors = BTreeMap::new();
        let mut canonical = BTreeMap::new();
        for descriptor in document.components {
            let kind = &descriptor.kind;
            if !type_id(kind)
                || kind.len() > 256
                || descriptor.label.is_empty()
                || descriptor
                    .inspector_editor
                    .as_ref()
                    .is_some_and(|id| !type_id(id))
            {
                return Err(error("SDK_REGISTRY_INVALID", Some(kind), None));
            }
            if descriptors.contains_key(kind) {
                return Err(error("SDK_REGISTRY_DUPLICATE", Some(kind), None));
            }
            if descriptor.fields.len() > 256 {
                return Err(error("SDK_REGISTRY_LIMIT", Some(kind), None));
            }
            let mut fields = BTreeMap::new();
            for field in descriptor.fields {
                if let Some(rules) = &field.constraints {
                    if document.schema_version != "native-registry/4"
                        || !rules.declaration_valid(&field.kind)
                    {
                        return Err(error(
                            "SDK_REGISTRY_CONSTRAINT_INVALID",
                            Some(kind),
                            Some(&field.name),
                        ));
                    }
                    if !rules.value_valid(&field.kind, &field.default) {
                        return Err(error(
                            "SDK_REGISTRY_DEFAULT_INVALID",
                            Some(kind),
                            Some(&field.name),
                        ));
                    }
                }
                if field.name.is_empty()
                    || field.name.len() > 256
                    || !valid(&field.kind, &field.default)
                {
                    return Err(error(
                        "SDK_REGISTRY_DEFAULT_INVALID",
                        Some(kind),
                        Some(&field.name),
                    ));
                }
                crate::native_components::value_charge(&field.default)
                    .map_err(|_| error("SDK_REGISTRY_LIMIT", Some(kind), Some(&field.name)))?;
                if fields.contains_key(&field.name) {
                    return Err(error(
                        "SDK_REGISTRY_DUPLICATE",
                        Some(kind),
                        Some(&field.name),
                    ));
                }
                fields.insert(field.name.clone(), field);
            }
            canonical.insert(
                kind.clone(),
                serde_json::to_value((&descriptor.label, &descriptor.inspector_editor, &fields))
                    .map_err(|_| error("SDK_REGISTRY_INVALID", Some(kind), None))?,
            );
            descriptors.insert(descriptor.kind, fields);
        }
        let bytes = serde_json::to_vec(&("component-registry-native-v1", canonical))
            .map_err(|_| error("SDK_REGISTRY_INVALID", None, None))?;
        let mut registry = Self {
            descriptors,
            revision: format!("{:x}", Sha256::digest(bytes)),
            prefabs: BTreeMap::new(),
            ui_limits: None,
        };
        if let Some(bindings) = document.ui_bindings {
            registry.install_ui_bindings(bindings)?;
        }
        if let Some(prefabs) = document.prefabs {
            registry.install_prefabs(prefabs, document.schema_version != "native-registry/1")?;
        }
        Ok(registry)
    }

    #[must_use]
    pub fn revision(&self) -> &str {
        &self.revision
    }

    /// Validate complete component data by declared type; no defaults are silently inserted.
    /// # Errors
    /// Reports unknown type, unknown/missing field or incompatible data.
    pub fn validate_type(&self, kind: &str, value: &Value) -> Result<(), SchemaError> {
        self.validate_ui_type(kind, value)?;
        let fields = self
            .descriptors
            .get(kind)
            .ok_or_else(|| error("SDK_COMPONENT_TYPE_UNKNOWN", Some(kind), None))?;
        let object = value
            .as_object()
            .ok_or_else(|| error("SDK_COMPONENT_DATA_INVALID", Some(kind), None))?;
        for (name, value) in object {
            let field = fields
                .get(name)
                .ok_or_else(|| error("SDK_COMPONENT_FIELD_UNKNOWN", Some(kind), Some(name)))?;
            if !valid(&field.kind, value) {
                return Err(error("SDK_COMPONENT_FIELD_INVALID", Some(kind), Some(name)));
            }
            if field
                .constraints
                .as_ref()
                .is_some_and(|rules| !rules.value_valid(&field.kind, value))
            {
                return Err(error(
                    "SDK_COMPONENT_VALUE_CONSTRAINT",
                    Some(kind),
                    Some(name),
                ));
            }
        }
        for name in fields.keys() {
            if !object.contains_key(name) {
                return Err(error(
                    "SDK_COMPONENT_FIELD_REQUIRED",
                    Some(kind),
                    Some(name),
                ));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
