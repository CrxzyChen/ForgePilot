//! Cold WAV verification for R16. All physical paths are checked, while PCM
//! decoding and aggregate budget accounting are content-addressed.
use ai_game_application::source::audio::{resources, source};
use crate::native_audio_validation::{decode_wave, read_wave};
use serde_json::Value;
use std::{collections::BTreeMap, path::Path};

pub(crate) fn validate(
    value: &Value,
    root: &Path,
    per_clip: u64,
    total: u64,
) -> Result<usize, String> {
    let mut sources = vec![value];
    if let Some(scenes) = value.get("scene_catalog").and_then(Value::as_object) {
        sources.extend(scenes.values().map(|scene| &scene["native"]));
    }
    let mut paths = BTreeMap::new();
    let mut metadata = BTreeMap::new();
    for value in sources {
        if !matches!(
            value["version"].as_str(),
            Some("native-player/15" | "native-player/16")
        ) {
            return Err("NATIVE_SCENE_CATALOG_VERSION".into());
        }
        let selected = source(value)?;
        let catalog = resources(value, selected.as_ref())?;
        if let Some(selected) = selected {
            for clip in selected.clips {
                let path = catalog[&clip.id]["projectPath"]
                    .as_str()
                    .ok_or("NATIVE_RESOURCE_PATH")?
                    .to_owned();
                if paths
                    .insert(path, clip.sha256.clone())
                    .is_some_and(|old| old != clip.sha256)
                {
                    return Err("NATIVE_AUDIO_RESOURCE_CONFLICT".into());
                }
                let expected = (
                    clip.sample_rate,
                    usize::from(clip.channels),
                    clip.frames,
                    clip.decoded_bytes,
                );
                if metadata
                    .insert(clip.sha256, expected)
                    .is_some_and(|old| old != expected)
                {
                    return Err("NATIVE_AUDIO2_RESOURCE_METADATA".into());
                }
            }
        }
    }
    let mut decoded = BTreeMap::new();
    let mut remaining = total;
    for (path, hash) in &paths {
        // Already-decoded aliases still must pass file containment, hash and
        // container validation; they do not consume the PCM budget twice.
        let budget = if decoded.contains_key(hash) {
            per_clip
        } else {
            per_clip.min(remaining)
        };
        let (bytes, decoded_bytes) =
            read_wave::<ai_game_platform_drivers::files::NativeFiles>(root, path, hash, budget)?;
        if !decoded.contains_key(hash) {
            let result = decode_wave(bytes, decoded_bytes, budget, |_, _, _, _| {})
                .map_err(|e| format!("{e}: {path}"))?;
            let actual = (
                result.sample_rate_hz,
                result.channels,
                result.decoded_samples / result.channels as u64,
                result.decoded_samples * 4,
            );
            if metadata[hash] != actual {
                return Err(format!("NATIVE_AUDIO2_RESOURCE_METADATA: {path}"));
            }
            remaining = remaining
                .checked_sub(actual.3)
                .ok_or("AUDIO_DECODED_BUDGET_EXCEEDED")?;
            decoded.insert(hash.clone(), actual);
        }
    }
    Ok(paths.len())
}

#[cfg(test)]
#[path = "../native_audio_delivery_v2_resources_tests.rs"]
mod tests;
