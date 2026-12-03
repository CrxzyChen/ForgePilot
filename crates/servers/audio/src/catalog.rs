use serde_json::Value;
use std::collections::BTreeMap;
pub(crate) fn catalog_versioned(
    entries: &[Value],
    audio: bool,
) -> Result<BTreeMap<String, Value>, String> {
    ai_game_resources::catalog::validate(entries, |entry, path, hash| {
        match entry.get("kind").and_then(Value::as_str) {
            Some("mesh") => {
                ai_game_resources::identity::versioned_key(path, hash)?;
            }
            Some("audio") if audio && path.to_ascii_lowercase().ends_with(".wav") => {}
            _ => return Err("NATIVE_RESOURCE_ENTRY: kind or format".into()),
        }
        Ok(())
    })
}
