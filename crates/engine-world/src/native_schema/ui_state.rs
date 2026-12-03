//! Immutable text reservations prevent a legal component write from overflowing a UI document.
use super::{ComponentSchemas, SchemaError, error};
use crate::native_components::{ComponentKey, semantic_id};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

pub(super) fn bindings<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<UiDocumentBindings>>, D::Error> {
    Vec::deserialize(deserializer).map(Some)
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct UiDocumentBindings {
    id: String,
    static_text_bytes: usize,
    bindings: Vec<UiBinding>,
}

#[cfg(test)]
mod tests;

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct UiBinding {
    node: String,
    key: ComponentKey,
    max_text_bytes: usize,
}

fn invalid() -> SchemaError {
    error("SDK_UI_STATE_BINDING_INVALID", Some("ui:state"), None)
}

impl ComponentSchemas {
    pub(super) fn install_ui_bindings(
        &mut self,
        documents: Vec<UiDocumentBindings>,
    ) -> Result<(), SchemaError> {
        if documents.len() > 64 {
            return Err(invalid());
        }
        let mut ids = BTreeSet::new();
        let mut limits = BTreeMap::<ComponentKey, usize>::new();
        for document in &documents {
            if !semantic_id(&document.id)
                || !ids.insert(&document.id)
                || document.bindings.len() > 4096
                || document.static_text_bytes > 65536
            {
                return Err(invalid());
            }
            let mut nodes = BTreeSet::new();
            let mut reserved = document.static_text_bytes;
            for binding in &document.bindings {
                if binding.node.is_empty()
                    || binding.node.len() > 256
                    || binding.node.chars().any(char::is_control)
                    || !nodes.insert(&binding.node)
                    || !semantic_id(&binding.key.object)
                    || !semantic_id(&binding.key.component)
                    || binding.max_text_bytes > 65536
                {
                    return Err(invalid());
                }
                reserved += binding.max_text_bytes;
                if reserved > 65536 {
                    return Err(invalid());
                }
                limits
                    .entry(binding.key.clone())
                    .and_modify(|limit| *limit = (*limit).min(binding.max_text_bytes))
                    .or_insert(binding.max_text_bytes);
            }
        }
        if !limits.is_empty() && !self.descriptors.contains_key("ui:state") {
            return Err(invalid());
        }
        if let Some(fields) = self.descriptors.get("ui:state") {
            let expected = serde_json::json!({
                "schemaVersion":{"name":"schemaVersion","type":"string","default":"native-ui-state/1"},
                "text":{"name":"text","type":"string","default":""},
                "visible":{"name":"visible","type":"boolean","default":true},
                "enabled":{"name":"enabled","type":"boolean","default":true}
            });
            if serde_json::to_value(fields).map_err(|_| invalid())? != expected {
                return Err(invalid());
            }
        }
        let bytes = serde_json::to_vec(&("native-ui-state-bindings-v1", &self.revision, documents))
            .map_err(|_| invalid())?;
        self.revision = format!("{:x}", Sha256::digest(bytes));
        self.ui_limits = Some(limits);
        Ok(())
    }

    pub(super) fn validate_ui_type(&self, kind: &str, value: &Value) -> Result<(), SchemaError> {
        if self.ui_limits.is_some()
            && kind == "ui:state"
            && (value.get("schemaVersion").and_then(Value::as_str) != Some("native-ui-state/1")
                || value
                    .get("text")
                    .and_then(Value::as_str)
                    .is_none_or(|text| text.len() > 65536))
        {
            return Err(error("SDK_UI_STATE_INVALID", Some(kind), None));
        }
        Ok(())
    }

    pub(super) fn validate_ui_key(
        &self,
        key: &ComponentKey,
        kind: &str,
        value: &Value,
    ) -> Result<(), String> {
        let Some(limits) = &self.ui_limits else {
            return Ok(());
        };
        match (limits.get(key), kind == "ui:state") {
            (Some(limit), true)
                if value
                    .get("text")
                    .and_then(Value::as_str)
                    .is_some_and(|text| text.len() <= *limit) =>
            {
                Ok(())
            }
            (None, false) => Ok(()),
            _ => Err("SDK_UI_STATE_BINDING_INVALID".into()),
        }
    }
}
