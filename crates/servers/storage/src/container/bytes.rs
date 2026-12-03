//! Same bounded envelope codec for async providers. Encoding is not a committed
//! save: the Application may acknowledge only the provider's transaction commit.
use serde_json::Value;
pub fn encode(game: &str, version: u64, data: &Value) -> Result<Vec<u8>, String> {
    if !super::valid_id(game, 200, ":_./-", false) || version == 0 || version > 9_007_199_254_740_991 {
        return Err("SAVE_REQUEST_INVALID".into());
    }
    if super::partitions::is_partitioned(version, data).map_err(|e| e.0)? {
        return Err("SAVE_FORMAT_UNSUPPORTED".into());
    }
    let payload = serde_json::to_string(data).map_err(|_| "SAVE_DATA_INVALID")?;
    let digest = super::hash(game, version, &payload);
    let bytes = super::encode_envelope(game, version, &payload, &digest).map_err(|e| e.0)?;
    if bytes.len() as u64 > super::LIMIT { return Err("SAVE_SIZE_LIMIT".into()); }
    Ok(bytes)
}
pub fn decode(game: &str, bytes: &[u8]) -> Result<(u64, Value), String> {
    if bytes.len() as u64 > super::LIMIT { return Err("SAVE_SIZE_LIMIT".into()); }
    let (format, version, data, _, _) = super::decode_envelope(bytes, game, |_| {}).map_err(|e| e.0)?;
    if format != 1 { return Err("SAVE_FORMAT_UNSUPPORTED".into()); }
    Ok((version, data))
}
