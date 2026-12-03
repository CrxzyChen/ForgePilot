//! Immutable presentation catalog; authoritative simulation receives no asset bytes.
use serde_json::Value;
use std::collections::BTreeMap;

pub fn catalog_versioned(
    entries: &[Value],
    audio: bool,
) -> Result<BTreeMap<String, Value>, String> {
    catalog_admitted(entries, audio, false)
}

/// Images require the explicit /9 entry or /10 scene envelope. Older catalog
/// consumers keep their original admission boundary.
pub fn catalog_admitted(
    entries: &[Value],
    audio: bool,
    images: bool,
) -> Result<BTreeMap<String, Value>, String> {
    catalog_selected(entries, audio, images, false, false)
}

/// Capability selection belongs to source admission. Downstream typed consumers
/// may accept a supported catalog while retaining only their own resource kinds.
pub fn catalog_selected(
    entries: &[Value],
    audio: bool,
    images: bool,
    light_probes: bool,
    reflection_probes: bool,
) -> Result<BTreeMap<String, Value>, String> {
    ai_game_resources::catalog::validate(entries, |entry, path, hash| {
        match entry.get("kind").and_then(Value::as_str) {
            Some("mesh") => {
                crate::static_mesh_gpu::versioned_key(path, &hash)?;
            }
            Some("audio") if audio && path.to_ascii_lowercase().ends_with(".wav") => {}
            Some("image") if images && image_path(path) => {}
            Some("light-probes") if light_probes => {
                crate::native_light_probes::validate_reference(entry)?;
            }
            Some("reflection-probes") if reflection_probes => {
                crate::native_reflection_probes::validate_reference(entry)?;
            }
            _ => return Err("NATIVE_RESOURCE_ENTRY: kind or format".into()),
        }
        Ok(())
    })
}

fn image_path(path: &str) -> bool {
    std::path::Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| matches!(s.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg"))
}
