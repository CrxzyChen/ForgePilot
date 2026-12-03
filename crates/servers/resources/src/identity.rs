//! Shared immutable content identity and legacy model key grammar.
use serde_json::Value;
pub fn validate_hash(hash: &str) -> Result<(), String> {
    if hash.len() != 64
        || !hash
            .bytes()
            .all(|v| v.is_ascii_digit() || (b'a'..=b'f').contains(&v))
    {
        return Err("RESOURCE_HASH_INVALID".into());
    }
    Ok(())
}
pub fn artifact_hash(asset: Option<&Value>) -> Result<Option<String>, String> {
    let Some(value) = asset.and_then(|a| a.get("derivedHash").or_else(|| a.get("sourceHash")))
    else {
        return Ok(None);
    };
    let hash = value.as_str().ok_or("RESOURCE_HASH_INVALID")?;
    validate_hash(hash)?;
    Ok(Some(hash.to_owned()))
}
pub fn versioned_key(path: &str, hash: &str) -> Result<String, String> {
    validate_hash(hash)?;
    let format = path
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !matches!(format.as_str(), "obj" | "glb") {
        return Err("MODEL_RESOURCE_FORMAT_UNSUPPORTED".into());
    }
    Ok(format!("static-mesh/1:{format}:{hash}"))
}
