use super::Source;
use ai_game_core::ComponentKey;
use ai_game_ui::document::{Document, Kind};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct StateBinding {
    node: String,
    key: ComponentKey,
    max_text_bytes: usize,
}

fn component_id(value: &str) -> bool {
    value.len() <= 256
        && value.split_once(':').is_some_and(|(namespace, name)| {
            !namespace.is_empty()
                && !name.is_empty()
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b":_-./".contains(&byte))
        })
}

pub(super) fn compile(source: &Source) -> Result<Value, String> {
    let document = Document::parse(source.text.as_bytes())
        .map_err(|e| format!("NATIVE_UI_STATE_DOCUMENT: {e:?}"))?;
    let bindings = source
        .state_bindings
        .as_ref()
        .ok_or("NATIVE_UI_STATE_BINDING")?;
    if bindings.len() > 4096 {
        return Err("NATIVE_UI_STATE_LIMIT".into());
    }
    let nodes: BTreeMap<_, _> = document
        .nodes
        .iter()
        .map(|node| (node.id.as_str(), node))
        .collect();
    let mut static_bytes = document
        .nodes
        .iter()
        .map(|node| node.text.len())
        .sum::<usize>();
    let mut reserved = static_bytes;
    let mut seen = BTreeSet::new();
    for binding in bindings {
        let node = nodes
            .get(binding.node.as_str())
            .ok_or("NATIVE_UI_STATE_NODE")?;
        if !seen.insert(&binding.node)
            || binding.max_text_bytes > 65536
            || node.text.len() > binding.max_text_bytes
            || (node.kind == Kind::Panel && binding.max_text_bytes != 0)
            || !component_id(&binding.key.object)
            || !component_id(&binding.key.component)
        {
            return Err("NATIVE_UI_STATE_BINDING".into());
        }
        static_bytes -= node.text.len();
        reserved += binding.max_text_bytes - node.text.len();
        if reserved > 65536 {
            return Err("NATIVE_UI_STATE_LIMIT".into());
        }
    }
    Ok(json!({"id":source.id,"staticTextBytes":static_bytes,"bindings":bindings}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ui::bundle::{validate, validate_source};
    use sha2::{Digest, Sha256};

    fn fixture() -> (Value, Value) {
        let text = include_str!("../../../../../tests/fixtures/r10-ui-source/menu.ui.json");
        let binding = json!({"node":"menu:title","key":{"object":"fixture:actor","component":"instance:ui"},"maxTextBytes":128});
        let value = json!({"version":"native-ui-bundle/2","entry":"ui:main","documents":[{
            "id":"ui:main","text":text,"sha256":format!("{:x}",Sha256::digest(text.as_bytes())),"bindings":[],"stateBindings":[binding]
        }]});
        let source: Source = serde_json::from_value(value["documents"][0].clone()).unwrap();
        let registry =
            json!({"schemaVersion":"native-registry/3","uiBindings":[compile(&source).unwrap()]});
        (value, registry)
    }
    #[test]
    fn state_bundle_binds_actual_source_to_authority_and_preserves_legacy_boundary() {
        let (value, registry) = fixture();
        validate_source(&value, &BTreeMap::new(), Some(&registry)).unwrap();
        assert!(validate(&value, &BTreeMap::new()).is_err());
        let mut wrong = registry.clone();
        wrong["uiBindings"][0]["staticTextBytes"] = json!(0);
        assert!(validate_source(&value, &BTreeMap::new(), Some(&wrong)).is_err());
        let mut wrong = value.clone();
        wrong["version"] = json!("native-ui-bundle/1");
        assert!(validate_source(&wrong, &BTreeMap::new(), Some(&registry)).is_err());
        wrong["documents"][0]["stateBindings"] = Value::Null;
        assert!(validate_source(&wrong, &BTreeMap::new(), Some(&registry)).is_err());
        wrong["documents"][0]
            .as_object_mut()
            .unwrap()
            .remove("stateBindings");
        assert!(validate_source(&wrong, &BTreeMap::new(), Some(&registry)).is_err());
        for (field, change) in [
            ("node", json!("missing")),
            ("node", json!("menu:panel")),
            ("maxTextBytes", json!(65536)),
            ("maxTextBytes", json!(0)),
        ] {
            let mut wrong = value.clone();
            wrong["documents"][0]["stateBindings"][0][field] = change;
            assert!(validate_source(&wrong, &BTreeMap::new(), Some(&registry)).is_err());
        }
        let mut duplicate = value.clone();
        duplicate["documents"][0]["stateBindings"]
            .as_array_mut()
            .unwrap()
            .push(value["documents"][0]["stateBindings"][0].clone());
        assert!(validate_source(&duplicate, &BTreeMap::new(), Some(&registry)).is_err());
    }
}
