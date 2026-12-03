//! Precommit semantic admission only. No PCM, mixer, device or DSP history.
use super::*;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Bus {
    schema_version: String,
    bus_id: String,
    volume: f64,
    muted: bool,
    solo: bool,
    bypass: bool,
    send: String,
    send_gain: f64,
    filter_enabled: bool,
    cutoff_hz: f64,
}
fn invalid() -> ExecutionError {
    failure(
        "SDK_AUDIO_STATE_INVALID",
        "Invalid selected audio routing/spatial contract",
    )
}
pub(super) fn bus(value: &Value, id: &str) -> Result<Bus, ExecutionError> {
    let b: Bus = serde_json::from_value(value.clone()).map_err(|_| invalid())?;
    let _ = (b.muted, b.solo, b.bypass, b.filter_enabled);
    if b.schema_version != "native-audio-bus/2"
        || b.bus_id != id
        || !b.volume.is_finite()
        || !(0.0..=1.0).contains(&b.volume)
        || !b.cutoff_hz.is_finite()
        || !(20.0..=20000.0).contains(&b.cutoff_hz)
        || (id == "bus:master") != b.send.is_empty()
        || (b.send.is_empty() && b.send_gain != 1.)
        || (!b.send.is_empty() && (!semantic_id(&b.send) || b.send == id))
        || !b.send_gain.is_finite()
        || !(0.0..=1.0).contains(&b.send_gain)
    {
        return Err(invalid());
    }
    Ok(b)
}
pub(super) fn routes<'a>(
    rows: impl Iterator<Item = (&'a str, Option<&'a Value>)>,
) -> Result<(), ExecutionError> {
    let rows: BTreeMap<_, _> = rows
        .map(|(id, value)| Ok((id, value.map(|v| bus(v, id)).transpose()?)))
        .collect::<Result<_, ExecutionError>>()?;
    if rows.is_empty() || rows.len() > 32 || !rows.contains_key("bus:master") {
        return Err(invalid());
    }
    for id in rows.keys() {
        let mut current = *id;
        let mut seen = BTreeSet::new();
        loop {
            if !seen.insert(current) {
                return Err(invalid());
            }
            let b = rows.get(current).ok_or_else(invalid)?;
            // A deleted/inactive target remains a declared silent node.
            let Some(b) = b else { break };
            if b.send.is_empty() {
                break;
            }
            current = &b.send;
        }
    }
    Ok(())
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Listener {
    schema_version: String,
    position: Position,
    right: Position,
    spatial_model: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Position {
    x: f64,
    y: f64,
    z: f64,
}
pub(super) fn listener(value: &Value) -> Result<(), ExecutionError> {
    let l: Listener = serde_json::from_value(value.clone()).map_err(|_| invalid())?;
    let right = [l.right.x, l.right.y, l.right.z];
    if l.schema_version != "native-audio-listener/2"
        || l.spatial_model != "equal-power-stereo"
        || ![l.position.x, l.position.y, l.position.z]
            .iter()
            .all(|v| v.is_finite() && v.abs() <= 1e9)
        || !right.iter().all(|v| v.is_finite())
        || (right.iter().map(|v| v * v).sum::<f64>() - 1.).abs() > 1e-6
    {
        return Err(invalid());
    }
    Ok(())
}
