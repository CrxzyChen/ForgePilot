//! Bounded compiler-declared source addresses. No source I/O or upload timing.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{borrow::Cow, io::Write, sync::Arc};

pub const MAX_BYTES: usize = 64 * 1024 * 1024;
pub const INVALID: &str = "NATIVE_SCENE_SOURCE_INVALID";
pub const BUDGET: &str = "NATIVE_SCENE_SOURCE_BUDGET";

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Entry {
    selection: Option<String>,
    scene_id: String,
    path: String,
    source_sha256: String,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Wire {
    format: String,
    entries: Vec<Entry>,
}
pub struct Index {
    #[cfg(not(feature = "inspection"))]
    entries: Vec<Entry>,
    #[cfg(feature = "inspection")]
    pub entries: Vec<Entry>,
    digest: String,
}
struct Budget(usize);
impl Write for Budget {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0 = self
            .0
            .checked_sub(bytes.len())
            .ok_or_else(|| std::io::Error::other(BUDGET))?;
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
#[doc(hidden)]
pub fn native_budget(value: &Value) -> Result<(), String> {
    serde_json::to_writer(&mut Budget(MAX_BYTES), value).map_err(|_| BUDGET.into())
}
fn path_valid(path: &str) -> bool {
    !path.is_empty()
        && !path.contains(['\\', ':'])
        && !path
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..")
        && !path.chars().any(|c| c < '\u{20}' || c == '\u{7f}')
}
fn exact(value: &Value, fields: &[&str]) -> bool {
    value.as_object().is_some_and(|object| {
        object.len() == fields.len() && fields.iter().all(|field| object.contains_key(*field))
    })
}
impl Index {
    pub fn lookup(&self, selection: Option<&str>, scene_id: &str) -> Result<&Entry, String> {
        let at = self
            .entries
            .binary_search_by(|entry| entry.selection.as_deref().cmp(&selection))
            .map_err(|_| "NATIVE_SCENE_SOURCE_UNAVAILABLE")?;
        let entry = &self.entries[at];
        if entry.scene_id != scene_id {
            return Err("NATIVE_SCENE_SOURCE_STALE".into());
        }
        Ok(entry)
    }
}
pub fn admit<'a>(
    value: &'a Value,
    scene: &Value,
) -> Result<(Cow<'a, Value>, Option<Arc<Index>>), String> {
    let catalog = value.get("scene_catalog").and_then(Value::as_object);
    if catalog.is_some_and(|entries| {
        entries
            .values()
            .any(|entry| entry["native"].get("source_index").is_some())
    }) {
        return Err(INVALID.into());
    }
    let Some(source) = value.get("source_index") else {
        return Ok((Cow::Borrowed(value), None));
    };
    native_budget(value)?;
    if !exact(source, &["format", "entries"]) || source["format"] != "native-scene-source-index/1" {
        return Err(INVALID.into());
    }
    let rows = source["entries"].as_array().ok_or(INVALID)?;
    if rows.is_empty() {
        return Err(INVALID.into());
    }
    if rows.len() > 257 {
        return Err(BUDGET.into());
    }
    if rows
        .iter()
        .any(|row| !exact(row, &["selection", "sceneId", "path", "sourceSha256"]))
    {
        return Err(INVALID.into());
    }
    let wire: Wire = serde_json::from_value(source.clone()).map_err(|_| INVALID)?;
    let mut charged = 256usize;
    for entry in &wire.entries {
        if entry
            .selection
            .as_deref()
            .is_some_and(|id| !super::scenes::semantic_id(id))
            || !super::scenes::semantic_id(&entry.scene_id)
            || !path_valid(&entry.path)
            || entry.source_sha256.len() != 64
            || !entry
                .source_sha256
                .bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        {
            return Err(INVALID.into());
        }
        let units = entry
            .selection
            .as_deref()
            .unwrap_or("")
            .encode_utf16()
            .count()
            + entry.scene_id.encode_utf16().count()
            + entry.path.encode_utf16().count()
            + entry.source_sha256.len();
        charged = charged
            .checked_add(128)
            .and_then(|n| units.checked_mul(6).and_then(|size| n.checked_add(size)))
            .ok_or(BUDGET)?;
        if charged > MAX_BYTES {
            return Err(BUDGET.into());
        }
    }
    if wire.entries[0].selection.is_some()
        || wire
            .entries
            .windows(2)
            .any(|p| p[0].selection >= p[1].selection)
    {
        return Err(INVALID.into());
    }
    if wire.entries.len() != 1 + catalog.map_or(0, serde_json::Map::len) {
        return Err(INVALID.into());
    }
    for entry in &wire.entries {
        let source_scene = match &entry.selection {
            None => scene,
            Some(id) => &catalog.and_then(|entries| entries.get(id)).ok_or(INVALID)?["scene"],
        };
        if source_scene["id"].as_str() != Some(entry.scene_id.as_str()) {
            return Err("NATIVE_SCENE_SOURCE_STALE".into());
        }
    }
    let digest = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&wire).map_err(|_| INVALID)?)
    );
    let execution = Value::Object(
        value
            .as_object()
            .ok_or(INVALID)?
            .iter()
            .filter(|(key, _)| key.as_str() != "source_index")
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect(),
    );
    Ok((
        Cow::Owned(execution),
        Some(Arc::new(Index {
            entries: wire.entries,
            digest,
        })),
    ))
}
pub fn bind_revision(base: String, index: Option<&Index>) -> String {
    match index {
        None => base,
        Some(index) => format!(
            "{:x}",
            Sha256::digest(format!(
                "native-player-source-index/1:{base}:{}",
                index.digest
            ))
        ),
    }
}


impl Index {
    pub fn address(
        &self,
        selection: Option<&str>,
        scene_id: &str,
        revision: &str,
        max_charge: usize,
    ) -> Result<Value, String> {
        let entry = self.lookup(selection, scene_id)?;
        let bytes = entry
            .selection
            .as_ref()
            .map_or(0, String::len)
            .saturating_add(entry.scene_id.len())
            .saturating_add(entry.path.len())
            .saturating_add(entry.source_sha256.len())
            .saturating_add(revision.len());
        if 1024usize.saturating_add(bytes.saturating_mul(6)) > max_charge {
            return Err("NATIVE_SCENE_SOURCE_BUDGET".into());
        }
        Ok(
            json!({"format":"native-scene-source-address/1", "selection":entry.selection,
            "sceneId":entry.scene_id, "path":entry.path, "sourceSha256":entry.source_sha256,
            "sourceRevision":revision}),
        )
    }
}
