//! Cold package admission shared with the retained UI kernel. No filesystem or
//! source-project paths are consulted by the Player.
use ai_game_core::canonical_semantic_id as semantic_id;
use ai_game_runtime::native_input_schema::{InputDeclarations, InputType};
use ai_game_ui::{Rect, document::Kind, session::Session};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Binding {
    node: String,
    action: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    id: String,
    sha256: String,
    text: String,
    bindings: Vec<Binding>,
    #[serde(rename = "stateBindings")]
    state_bindings: Option<Vec<state::StateBinding>>,
}
mod state;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Bundle {
    version: String,
    entry: Option<String>,
    documents: Vec<Source>,
}

#[cfg(any(test, feature = "inspection"))]
pub fn validate(value: &Value, actions: &InputDeclarations) -> Result<(), String> {
    validate_source(value, actions, None)
}

pub fn validate_source(
    value: &Value,
    actions: &InputDeclarations,
    registry: Option<&Value>,
) -> Result<(), String> {
    let entries = value["documents"]
        .as_array()
        .ok_or("NATIVE_UI_BUNDLE_INVALID")?;
    if entries.len() > 64 {
        return Err("NATIVE_UI_BUNDLE_LIMIT".into());
    }
    let mut total = 0_usize;
    for entry in entries {
        let text = entry["text"].as_str().ok_or("NATIVE_UI_BUNDLE_INVALID")?;
        total = total
            .checked_add(text.len())
            .ok_or("NATIVE_UI_BUNDLE_LIMIT")?;
        if text.len() > 4 * 1024 * 1024 || total > 16 * 1024 * 1024 {
            return Err("NATIVE_UI_BUNDLE_LIMIT".into());
        }
    }
    // Null is an explicit no-startup selection; a missing field is malformed.
    if value.get("entry").is_none() {
        return Err("NATIVE_UI_BUNDLE_INVALID".into());
    }
    let bundle: Bundle =
        serde_json::from_value(value.clone()).map_err(|_| "NATIVE_UI_BUNDLE_INVALID")?;
    let dynamic = bundle.version == "native-ui-bundle/2";
    if bundle.version != "native-ui-bundle/1" && (!dynamic || registry.is_none()) {
        return Err("NATIVE_UI_BUNDLE_VERSION".into());
    }
    if !dynamic
        && registry.is_some_and(|r| {
            r["uiBindings"]
                .as_array()
                .is_some_and(|bindings| !bindings.is_empty())
        })
    {
        return Err("NATIVE_UI_STATE_REGISTRY".into());
    }
    let mut ids = BTreeSet::new();
    let mut state_documents = Vec::new();
    for source in bundle.documents {
        if !semantic_id(&source.id) || !ids.insert(source.id.clone()) {
            return Err("NATIVE_UI_BUNDLE_ID".into());
        }
        let raw = entries
            .iter()
            .find(|entry| entry["id"] == source.id)
            .ok_or("NATIVE_UI_BUNDLE_ID")?;
        if dynamic != raw.get("stateBindings").is_some()
            || (dynamic && source.state_bindings.is_none())
        {
            return Err("NATIVE_UI_STATE_BINDING".into());
        }
        if dynamic {
            state_documents.push(state::compile(&source)?);
        }
        if format!("{:x}", Sha256::digest(source.text.as_bytes())) != source.sha256 {
            return Err("NATIVE_UI_BUNDLE_HASH".into());
        }
        let session = Session::new(
            source.text.as_bytes(),
            Rect::new(0., 0., 1280., 720.).expect("constant viewport"),
        )
        .map_err(|e| format!("NATIVE_UI_BUNDLE_DOCUMENT: {e:?}"))?;
        let buttons: BTreeSet<_> = session
            .nodes()
            .iter()
            .filter(|n| n.kind == Kind::Button)
            .map(|n| n.id.as_str())
            .collect();
        if source.bindings.len() > 4096 {
            return Err("NATIVE_UI_BUNDLE_LIMIT".into());
        }
        let mut bound = BTreeSet::new();
        for binding in source.bindings {
            if !buttons.contains(binding.node.as_str())
                || !bound.insert(binding.node)
                || !matches!(actions.get(&binding.action), Some(InputType::Number))
            {
                return Err("NATIVE_UI_BUNDLE_BINDING".into());
            }
        }
    }
    if bundle.entry.is_some_and(|id| !ids.contains(&id)) {
        return Err("NATIVE_UI_BUNDLE_ENTRY".into());
    }
    if dynamic {
        let registry = registry.ok_or("NATIVE_UI_STATE_REGISTRY")?;
        if !matches!(
            registry["schemaVersion"].as_str(),
            Some("native-registry/3" | "native-registry/4")
        ) || registry["uiBindings"] != Value::Array(state_documents)
        {
            return Err("NATIVE_UI_STATE_REGISTRY".into());
        }
    }
    Ok(())
}

