//! Bounded catalog identity/path/hash validation; consumers decide supported kinds.
use serde_json::Value;
use std::collections::BTreeMap;
pub fn validate(
    entries: &[Value],
    mut validate_kind: impl FnMut(&Value, &str, &str) -> Result<(), String>,
) -> Result<BTreeMap<String, Value>, String> {
    if entries.len() > 1024 {
        return Err("NATIVE_RESOURCE_CATALOG: entry limit".into());
    }
    let mut result = BTreeMap::new();
    for entry in entries {
        let object = entry.as_object().ok_or("NATIVE_RESOURCE_ENTRY")?;
        if object.keys().any(|k| {
            !["id", "kind", "projectPath", "sourceHash", "derivedHash"].contains(&k.as_str())
        }) {
            return Err("NATIVE_RESOURCE_ENTRY: unknown field".into());
        }
        let id = entry
            .get("id")
            .and_then(Value::as_str)
            .ok_or("NATIVE_RESOURCE_ENTRY: id")?;
        let Some((namespace, local)) = id.split_once(':') else {
            return Err("NATIVE_RESOURCE_ENTRY: id".into());
        };
        if id.len() > 256
            || namespace.is_empty()
            || local.is_empty()
            || !namespace.as_bytes()[0].is_ascii_lowercase()
            || !namespace
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
            || !local.as_bytes()[0].is_ascii_alphanumeric()
            || !local
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        {
            return Err("NATIVE_RESOURCE_ENTRY: identity or kind".into());
        }
        let path = entry
            .get("projectPath")
            .and_then(Value::as_str)
            .ok_or("NATIVE_RESOURCE_PATH")?;
        if path.len() > 1024
            || path
                .chars()
                .any(|c| c.is_control() || c == '\\' || c == ':')
            || path.split('/').any(|p| matches!(p, "" | "." | ".."))
        {
            return Err("NATIVE_RESOURCE_PATH".into());
        }
        let source = entry
            .get("sourceHash")
            .and_then(Value::as_str)
            .ok_or("RESOURCE_HASH_INVALID")?;
        crate::identity::validate_hash(source)?;
        let hash = crate::identity::artifact_hash(Some(entry))?.ok_or("RESOURCE_HASH_INVALID")?;
        validate_kind(entry, path, &hash)?;
        if result.insert(id.to_owned(), entry.clone()).is_some() {
            return Err("NATIVE_RESOURCE_ENTRY: duplicate id".into());
        }
    }
    Ok(result)
}
