//! Immutable region ranges in bounded packs. Runtime owns semantic admission.
use super::*;
use std::collections::BTreeMap;
const MAGIC: &[u8; 8] = b"AIGPART1";
const MAX_PACKS: usize = 8;
fn provider_directory<C: Context>(root: &Root<C>, slot: &str) -> OwnedRoot<C> {
    root.join(format!(".{slot}.parts"))
}
fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn hash_id(v: &str) -> bool {
    v.len() == 64
        && v.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Reference {
    id: String,
    sha256: String,
    bytes: usize,
    pack: String,
    offset: usize,
    pack_bytes: usize,
}
// The wrapper remains in the root file, including all visual-history bytes.
// Only its one explicitly versioned Runtime payload enters the existing pack
// algorithm. History semantics belong to candidate admission, not file I/O.
fn runtime_save(data: &Value) -> SaveResult<&Value> {
    let data = if data["version"] == "native-player-save/7" {
        let wrapper = data.as_object().filter(|v| v.len() == 4 && v.contains_key("compatibility"))
            .ok_or_else(|| error("SAVE_CORRUPT", "Invalid compatibility wrapper"))?;
        let version = wrapper.get("runtimeVersion").and_then(Value::as_u64)
            .filter(|v| (1..=6).contains(v))
            .ok_or_else(|| error("SAVE_FORMAT_UNSUPPORTED", "Unsupported wrapped save"))?;
        if data["runtimeSave"]["version"] != format!("native-player-save/{version}") {
            return Err(error("SAVE_FORMAT_UNSUPPORTED", "Compatibility wrapper version differs"));
        }
        &data["runtimeSave"]
    } else { data };
    if data["version"] != "native-player-save/6" {
        return Ok(data);
    }
    let wrapper = data
        .as_object()
        .filter(|v| {
            v.len() == 3 && v.contains_key("runtimeSave") && v.contains_key("visualEffects")
        })
        .ok_or_else(|| error("SAVE_CORRUPT", "Invalid save wrapper"))?;
    let runtime = &wrapper["runtimeSave"];
    if !matches!(
        runtime["version"].as_str(),
        Some(
            "native-player-save/1"
                | "native-player-save/2"
                | "native-player-save/3"
                | "native-player-save/4"
                | "native-player-save/5"
        )
    ) {
        return Err(error(
            "SAVE_FORMAT_UNSUPPORTED",
            "Unsupported wrapped Runtime save",
        ));
    }
    Ok(runtime)
}
pub(super) fn is_partitioned(version: u64, data: &Value) -> SaveResult<bool> {
    if version != 6 && version != 7 {
        return Ok(version == 5 && data["version"] == "native-player-save/5");
    }
    if data["version"] != format!("native-player-save/{version}") {
        return Err(error(
            "SAVE_FORMAT_UNSUPPORTED",
            "Save wrapper version differs",
        ));
    }
    Ok(runtime_save(data)?["version"] == "native-player-save/5")
}
fn install_regions(data: &mut Value, parts: Value) -> SaveResult<()> {
    runtime_save(data)?;
    let data = if data["version"] == "native-player-save/7" { &mut data["runtimeSave"] } else { data };
    if data["version"] == "native-player-save/6" {
        data["runtimeSave"]["physicsCheckpoint"]["regions"] = parts;
    } else {
        data["physicsCheckpoint"]["regions"] = parts;
    }
    Ok(())
}
fn regions(data: &Value) -> SaveResult<&Vec<Value>> {
    let data = runtime_save(data)?;
    let parts = data["physicsCheckpoint"]["regions"]
        .as_array()
        .filter(|v| !v.is_empty() && v.len() <= 256)
        .ok_or_else(|| error("SAVE_CORRUPT", "Missing partition manifest"))?;
    if data["version"] != "native-player-save/5"
        || data["physicsCheckpoint"]["version"] != "native-physics-transfer/2"
    {
        return Err(error("SAVE_FORMAT_UNSUPPORTED", "Partition format differs"));
    }
    let mut ids = BTreeSet::new();
    if parts.iter().any(|p| {
        p["id"]
            .as_str()
            .is_none_or(|id| !valid_id(id, 256, ":_./-", false) || !ids.insert(id))
    }) {
        return Err(error("SAVE_CORRUPT", "Duplicate or invalid partition IDs"));
    }
    Ok(parts)
}
fn references(data: &Value) -> SaveResult<(Vec<Reference>, BTreeMap<String, usize>)> {
    let mut refs = Vec::new();
    let mut packs = BTreeMap::new();
    for p in regions(data)? {
        let r: Reference =
            serde_json::from_value(p.clone()).map_err(|e| error("SAVE_CORRUPT", e))?;
        if !hash_id(&r.sha256)
            || !hash_id(&r.pack)
            || r.bytes == 0
            || r.pack_bytes > LIMIT as usize
            || r.offset < MAGIC.len()
            || r.offset
                .checked_add(r.bytes)
                .is_none_or(|end| end > r.pack_bytes)
        {
            return Err(error("SAVE_CORRUPT", "Invalid partition range"));
        }
        if packs
            .insert(r.pack.clone(), r.pack_bytes)
            .is_some_and(|n| n != r.pack_bytes)
        {
            return Err(error("SAVE_CORRUPT", "Conflicting pack sizes"));
        }
        refs.push(r);
    }
    if packs.len() > MAX_PACKS {
        return Err(error("SAVE_SIZE_LIMIT", "Too many dependency packs"));
    }
    Ok((refs, packs))
}
pub(super) fn live_bytes(data: &Value) -> SaveResult<usize> {
    Ok(references(data)?.1.values().sum())
}
fn load<C: Context>(
    root: &Root<C>,
    slot: &str,
    data: &Value,
    root_bytes: usize,
) -> SaveResult<(Vec<Reference>, BTreeMap<String, Vec<u8>>)> {
    let (refs, index) = references(data)?;
    if index
        .values()
        .sum::<usize>()
        .checked_add(root_bytes)
        .is_none_or(|n| n > LIMIT as usize)
    {
        return Err(error(
            "SAVE_SIZE_LIMIT",
            "Complete root and live packs exceed 4 MiB",
        ));
    }
    C::restore_mark("save-read-partition-manifest");
    let folder = provider_directory::<C>(root, slot);
    let mut packs = BTreeMap::new();
    for (hash, size) in index {
        let path = folder.join(format!("{hash}.pack"));
        storage::validate_destination::<C>(&folder, &path)?;
        C::restore_accumulate("save-read-pack-path");
        let bytes = storage::read::<C>(&path, size as u64)?
            .ok_or_else(|| error("SAVE_DEPENDENCY_MISSING", "Partition pack missing"))?;
        C::restore_accumulate("save-read-pack-file");
        if bytes.len() != size || !bytes.starts_with(MAGIC) || digest(&bytes) != hash {
            return Err(error("SAVE_CORRUPT", "Pack integrity differs"));
        }
        packs.insert(hash, bytes);
        C::restore_accumulate("save-read-pack-integrity");
    }
    for r in &refs {
        if digest(&packs[&r.pack][r.offset..r.offset + r.bytes]) != r.sha256 {
            return Err(error("SAVE_CORRUPT", "Partition range integrity differs"));
        }
    }
    C::restore_mark("save-read-partition-ranges");
    Ok((refs, packs))
}
fn manifest(data: &Value, refs: &[Reference]) -> SaveResult<Value> {
    let mut result = data.clone();
    install_regions(
        &mut result,
        serde_json::to_value(refs).map_err(|e| error("SAVE_DATA_INVALID", e))?,
    )?;
    Ok(result)
}
pub(super) fn externalize<C: Context>(
    root: &Root<C>,
    slot: &str,
    data: &Value,
    previous: Option<(&Value, usize)>,
    root_cost: impl Fn(&Value) -> SaveResult<usize>,
) -> SaveResult<Value> {
    let old = match previous {
        Some((data, size)) => load::<C>(root, slot, data, size)?.0,
        None => Vec::new(),
    };
    let old: BTreeMap<_, _> = old.into_iter().map(|r| (r.id.clone(), r)).collect();
    let mut incoming = Vec::new();
    for part in regions(data)? {
        let encoded = part["base64"]
            .as_str()
            .ok_or_else(|| error("SAVE_CORRUPT", "Missing partition data"))?;
        if part.as_object().is_none_or(|p| p.len() != 2) || encoded.is_empty() {
            return Err(error("SAVE_CORRUPT", "Invalid partition data"));
        }
        incoming.push((
            part["id"].as_str().unwrap(),
            encoded,
            digest(encoded.as_bytes()),
        ));
    }
    let build = |compact: bool| -> SaveResult<(Value, Option<(String, Vec<u8>)>)> {
        let mut bytes = MAGIC.to_vec();
        let mut refs = Vec::new();
        let mut added = Vec::new();
        for (id, encoded, hash) in &incoming {
            if !compact {
                if let Some(r) = old
                    .get(*id)
                    .filter(|r| r.sha256 == *hash && r.bytes == encoded.len())
                {
                    refs.push(r.clone());
                    continue;
                }
            }
            let offset = bytes.len();
            bytes.extend_from_slice(encoded.as_bytes());
            refs.push(Reference {
                id: (*id).into(),
                sha256: hash.clone(),
                bytes: encoded.len(),
                pack: String::new(),
                offset,
                pack_bytes: 0,
            });
            added.push(refs.len() - 1);
        }
        let added = if added.is_empty() {
            None
        } else {
            let hash = digest(&bytes);
            for i in added {
                refs[i].pack = hash.clone();
                refs[i].pack_bytes = bytes.len();
            }
            Some((hash, bytes))
        };
        Ok((manifest(data, &refs)?, added))
    };
    let (mut result, mut added) = build(false)?;
    let fits = |m: &Value| -> SaveResult<bool> {
        let Ok((_, packs)) = references(m) else {
            return Ok(false);
        };
        Ok(root_cost(m)?
            .checked_add(packs.values().sum::<usize>())
            .is_some_and(|n| n <= LIMIT as usize))
    };
    if !fits(&result)? {
        (result, added) = build(true)?;
    }
    if !fits(&result)? {
        return Err(error(
            "SAVE_SIZE_LIMIT",
            "Complete root and live packs exceed 4 MiB",
        ));
    }
    if let Some((hash, bytes)) = added {
        let folder = provider_directory::<C>(root, slot);
        let path = folder.join(format!("{hash}.pack"));
        storage::validate_destination::<C>(&folder, &path)?;
        match storage::read::<C>(&path, LIMIT)? {
            Some(existing) if existing != bytes => {
                return Err(error("SAVE_CORRUPT", "Immutable pack differs"));
            }
            Some(_) => {}
            None => storage::replace::<C>(&folder, &path, ".pack-", &bytes, || {
                storage::validate_destination::<C>(&folder, &path)
            })?,
        }
    }
    Ok(result)
}
pub(super) fn hydrate<C: Context>(
    root: &Root<C>,
    slot: &str,
    mut data: Value,
    root_bytes: usize,
) -> SaveResult<Value> {
    let (refs, packs) = load::<C>(root, slot, &data, root_bytes)?;
    let mut parts = Vec::new();
    for r in refs {
        let encoded = std::str::from_utf8(&packs[&r.pack][r.offset..r.offset + r.bytes])
            .map_err(|e| error("SAVE_CORRUPT", e))?;
        parts.push(json!({"id":r.id,"base64":encoded}));
    }
    C::restore_mark("save-read-hydrate-rows");
    install_regions(&mut data, Value::Array(parts))?;
    C::restore_mark("save-read-hydrate-install");
    Ok(data)
}
pub(super) fn reclaim<C: Context>(
    root: &Root<C>,
    slot: &str,
    manifest: Option<&Value>,
) -> SaveResult<usize> {
    let keep = manifest
        .map(|m| references(m).map(|(_, p)| p.into_keys().collect::<BTreeSet<_>>()))
        .transpose()?
        .unwrap_or_default();
    let folder = provider_directory::<C>(root, slot);
    let mut removed = 0;
    for path in storage::files::<C>(&folder)? {
        let Some(hash) = path
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.strip_suffix(".pack"))
        else {
            continue;
        };
        if hash_id(hash) && !keep.contains(hash) {
            storage::remove::<C>(&folder, &path)?;
            removed += 1;
        }
    }
    Ok(removed)
}
#[cfg(test)]
#[path = "partitions/tests.rs"]
mod tests;
#[cfg(test)]
#[path = "partitions/transport_tests.rs"]
mod transport_tests;
#[cfg(test)]
#[path = "partitions/wrapped_tests.rs"]
mod wrapped_tests;
#[cfg(test)]
#[path = "partitions/evolution_tests.rs"]
mod evolution_tests;

#[cfg(test)]
fn directory(root: &std::path::Path, slot: &str) -> std::path::PathBuf {
    provider_directory::<crate::test_context::TestContext>(root, slot)
}
