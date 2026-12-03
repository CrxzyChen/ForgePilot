//! Storage-owned versioned save containers. No filesystem capability is exposed to scripts.
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
pub mod bytes;

#[path = "container/partitions.rs"]
mod partitions;
use crate::{Context, OwnedRoot, Root, context::Stage};
use ai_game_platform_api::files::Address;
const LIMIT: u64 = 4 * 1024 * 1024;
use super::file_port::{self as storage, SaveResult, error};
#[cfg(test)]
use std::{
    fs,
    path::{Path, PathBuf},
};
fn valid_id(id: &str, max: usize, extra: &str, lowercase: bool) -> bool {
    !id.is_empty()
        && id.len() <= max
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id.bytes().all(|b| {
            (b.is_ascii_alphanumeric() && (!lowercase || !b.is_ascii_uppercase()))
                || extra.as_bytes().contains(&b)
        })
}
fn hash(game: &str, version: u64, payload: &str) -> String {
    hash_format(1, game, version, payload)
}
fn hash_format(format: u32, game: &str, version: u64, payload: &str) -> String {
    format!(
        "{:x}",
        Sha256::digest(
            serde_json::to_vec(&(format, game, version, payload))
                .expect("serializable save identity")
        )
    )
}
// Alphabetical field order matches the existing serde_json::Value envelope.
// Borrow the payload instead of copying its entire string into a transient tree.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveEnvelope<'a> {
    data_version: u64,
    format_version: u32,
    game_id: &'a str,
    payload: &'a str,
    sha256: &'a str,
}
fn encode_envelope(game: &str, version: u64, payload: &str, digest: &str) -> SaveResult<Vec<u8>> {
    encode_format(1, game, version, payload, digest)
}
fn encode_format(
    format: u32,
    game: &str,
    version: u64,
    payload: &str,
    digest: &str,
) -> SaveResult<Vec<u8>> {
    serde_json::to_vec(&SaveEnvelope {
        data_version: version,
        format_version: format,
        game_id: game,
        payload,
        sha256: digest,
    })
    .map_err(|e| error("SAVE_DATA_INVALID", e))
}
pub fn valid_request_identity(id: &str, slot: &str) -> bool {
    valid_id(id, 128, ":_/-", false) && valid_id(slot, 64, "_-", true)
}
pub fn default_root<C: Context>(game: &str) -> Option<OwnedRoot<C>> {
    let base = storage::data_home::<C>()?;
    Some(
        base.join("AI Game Player")
            .join("saves")
            .join(format!("{:x}", Sha256::digest(game.as_bytes()))),
    )
}
fn slot_path<C: Context>(root: &Root<C>, slot: &str) -> SaveResult<OwnedRoot<C>> {
    if !valid_id(slot, 64, "_-", true) {
        return Err(error("SAVE_SLOT_INVALID", "Invalid save slot ID"));
    }
    let path = root.join(format!("{slot}.json"));
    storage::validate_destination::<C>(root, &path)?;
    Ok(path)
}
fn write<C: Context>(
    root: &Root<C>,
    game: &str,
    slot: &str,
    version: u64,
    data: &Value,
) -> SaveResult<Value> {
    C::save_mark(Stage::PathValidation);
    let path = slot_path::<C>(root, slot)?;
    if version == 0 || version > 9_007_199_254_740_991 {
        return Err(error("SAVE_VERSION_INVALID", "Invalid save data version"));
    }
    C::save_mark(Stage::EnvelopeEncoding);
    let payload = serde_json::to_string(data).map_err(|e| error("SAVE_DATA_INVALID", e))?;
    let digest = hash(game, version, &payload);
    let bytes = encode_envelope(game, version, &payload, &digest)?;
    if bytes.len() as u64 > LIMIT {
        return Err(error("SAVE_SIZE_LIMIT", "Save exceeds 4 MiB"));
    }
    let partitioned = partitions::is_partitioned(version, data)?;
    let (bytes, digest, manifest) = if partitioned {
        // Clean only unreachable blobs under the slot lease. A corrupt current
        // root is not permission to guess which dependencies are disposable.
        let previous = read_envelope::<C>(&path, game)?;
        let previous = previous
            .as_ref()
            .filter(|(format, _, _, _, _)| *format == 3)
            .map(|(_, _, data, _, bytes)| (data, *bytes));
        partitions::reclaim::<C>(root, slot, previous.map(|(data, _)| data))?;
        let manifest = partitions::externalize::<C>(root, slot, data, previous, |manifest| {
            let payload =
                serde_json::to_string(manifest).map_err(|e| error("SAVE_DATA_INVALID", e))?;
            Ok(encode_format(3, game, version, &payload, &"0".repeat(64))?.len())
        })?;
        let payload =
            serde_json::to_string(&manifest).map_err(|e| error("SAVE_DATA_INVALID", e))?;
        let digest = hash_format(3, game, version, &payload);
        let bytes = encode_format(3, game, version, &payload, &digest)?;
        let dependencies = partitions::live_bytes(&manifest)? as u64;
        if bytes.len() as u64 + dependencies > LIMIT {
            return Err(error(
                "SAVE_SIZE_LIMIT",
                "Aggregate partition save exceeds 4 MiB",
            ));
        }
        (bytes, digest, Some(manifest))
    } else {
        (bytes, digest, None)
    };
    #[cfg(any(test, feature = "inspection"))]
    if partitioned {
        crate::inspection::check("partition-root").map_err(|e| error("SAVE_WRITE_FAILED", e))?;
    }
    storage::replace::<C>(root, &path, &format!(".{slot}-"), &bytes, || {
        slot_path::<C>(root, slot).map(|_| ())
    })?;
    let mut receipt = json!({"status":"saved","sha256":digest});
    if partitioned {
        match partitions::reclaim::<C>(root, slot, manifest.as_ref()) {
            Ok(count) => receipt["reclaimedPacks"] = json!(count),
            // Root publication succeeded. Do not falsely report it rolled back.
            Err((code, message)) => {
                receipt["reclamation"] = json!({"status":"deferred","code":code,"message":message})
            }
        }
    }
    Ok(receipt)
}

#[cfg(test)]
#[path = "container/tests.rs"]
pub(crate) mod tests;
fn read_envelope<C: Context>(
    path: &Root<C>,
    game: &str,
) -> SaveResult<Option<(u32, u64, Value, String, usize)>> {
    let Some(bytes) = storage::read::<C>(path, LIMIT)? else {
        return Ok(None);
    };
    C::restore_mark("save-read-root-file");
    decode_envelope(&bytes, game, C::restore_mark).map(Some)
}
fn decode_envelope(bytes: &[u8], game: &str, mark: impl Fn(&'static str)) -> SaveResult<(u32, u64, Value, String, usize)> {
    let envelope: Value = serde_json::from_slice(&bytes).map_err(|e| error("SAVE_CORRUPT", e))?;
    mark("save-read-envelope-json");
    let format = match envelope["formatVersion"].as_u64() {
        Some(1) => 1,
        Some(3) => 3,
        _ => return Err(error("SAVE_FORMAT_UNSUPPORTED", "Unsupported save format")),
    };
    if envelope["gameId"] != game {
        return Err(error("SAVE_GAME_MISMATCH", "Save belongs to another game"));
    }
    let version = envelope["dataVersion"]
        .as_u64()
        .filter(|v| *v > 0 && *v <= 9_007_199_254_740_991)
        .ok_or_else(|| error("SAVE_CORRUPT", "Invalid data version"))?;
    if format == 3 && !matches!(version, 5 | 6 | 7) {
        return Err(error(
            "SAVE_FORMAT_UNSUPPORTED",
            "Partition envelope version differs",
        ));
    }
    let payload = envelope["payload"]
        .as_str()
        .ok_or_else(|| error("SAVE_CORRUPT", "Missing payload"))?;
    let digest = hash_format(format, game, version, payload);
    if envelope["sha256"] != digest {
        return Err(error("SAVE_CORRUPT", "Save integrity check failed"));
    }
    mark("save-read-envelope-identity-and-hash");
    let data: Value = serde_json::from_str(payload).map_err(|e| error("SAVE_CORRUPT", e))?;
    if version == 6 || version == 7 {
        let partitioned = partitions::is_partitioned(version, &data)?;
        if format == 3 && !partitioned {
            return Err(error(
                "SAVE_FORMAT_UNSUPPORTED",
                "Partition envelope version differs",
            ));
        }
    } else if format == 3 && matches!(data["version"].as_str(),Some("native-player-save/6" | "native-player-save/7")) {
        return Err(error(
            "SAVE_FORMAT_UNSUPPORTED",
            "Partition envelope version differs",
        ));
    }
    mark("save-read-payload-json");
    Ok((format, version, data, digest, bytes.len()))
}
fn read<C: Context>(root: &Root<C>, game: &str, slot: &str) -> SaveResult<Value> {
    let path = slot_path::<C>(root, slot)?;
    C::restore_mark("save-read-request-path-and-lease");
    let Some((format, version, data, digest, root_bytes)) = read_envelope::<C>(&path, game)? else {
        return Ok(json!({"status":"missing"}));
    };
    let data = if format == 3 {
        partitions::hydrate::<C>(root, slot, data, root_bytes)?
    } else {
        data
    };
    // Rehydrated legacy-equivalent payload remains under the same host budget.
    let payload = serde_json::to_string(&data).map_err(|e| error("SAVE_CORRUPT", e))?;
    C::restore_mark("save-read-complete-payload-encode");
    if encode_envelope(game, version, &payload, &digest)?.len() as u64 > LIMIT {
        return Err(error("SAVE_SIZE_LIMIT", "Complete save exceeds 4 MiB"));
    }
    C::restore_mark("save-read-complete-envelope-budget");
    // Keep the original field order while moving the already checked tree.
    let mut receipt = json!({"status":"loaded","dataVersion":version,"data":null,"sha256":digest});
    receipt["data"] = data;
    C::restore_mark("save-read-loaded-receipt-assembly");
    Ok(receipt)
}

pub fn execute<C: Context>(
    root: Option<&Root<C>>,
    game: &str,
    requests: &[Value],
) -> Result<Vec<Value>, String> {
    if !valid_id(game, 200, ":_./-", false) || requests.len() > 16 {
        return Err("SAVE_REQUEST_INVALID".into());
    }
    let mut ids = BTreeSet::new();
    for request in requests {
        let id = request["requestId"].as_str().unwrap_or("");
        if !valid_request_identity(id, request["slot"].as_str().unwrap_or(""))
            || !ids.insert(id)
            || !matches!(request["operation"].as_str(), Some("read" | "write"))
            || request["tick"]
                .as_u64()
                .is_none_or(|v| v > 9_007_199_254_740_991)
        {
            return Err("SAVE_REQUEST_INVALID".into());
        }
    }
    Ok(requests
        .iter()
        .map(|request| {
            let result = root
                .ok_or_else(|| {
                    error(
                        "SAVE_DIRECTORY_UNAVAILABLE",
                        "No user data directory available",
                    )
                })
                .and_then(|root| {
                    let slot = request["slot"].as_str().unwrap();
                    if request["operation"] == "write" {
                        storage::admit_write::<C>(root)?;
                    }
                    let _lease = storage::lease::<C>(root, &root.join(format!(".{slot}.lock")))?;
                    if request["operation"] == "read" {
                        read::<C>(root, game, slot)
                    } else if request.get("data").is_none() {
                        Err(error("SAVE_DATA_INVALID", "Missing data"))
                    } else {
                        write::<C>(
                            root,
                            game,
                            slot,
                            request["dataVersion"].as_u64().unwrap_or(0),
                            &request["data"],
                        )
                    }
                });
            C::save_mark(Stage::Receipt);
            let mut receipt = result.unwrap_or_else(
                |(code, message)| json!({"status":"failed","code":code,"message":message}),
            );
            receipt["requestId"] = request["requestId"].clone();
            receipt["slot"] = request["slot"].clone();
            receipt
        })
        .collect())
}
