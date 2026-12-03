//! Validate detached output before any window-side presentation mutation.
use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use serde_json::Value;

#[cfg(test)]
#[test]
fn player_commit_outputs_are_detached_send_sync_values() {
    fn detached<T: Send + Sync + 'static>() {}
    detached::<CommitIdentity>();
    detached::<crate::frame::CommittedFrame>();
    detached::<crate::frame::PersistenceReceipt>();
    detached::<crate::frame::ProjectionRefresh>();
    detached::<crate::frame::ControllerFrame>();
}

pub fn snapshot_identity(snapshot: &Value) -> Result<CommitIdentity, String> {
    let identity: CommitIdentity = serde_json::from_value(snapshot["commitIdentity"].clone())
        .map_err(|_| "NATIVE_COMMIT_PROJECTION_IDENTITY")?;
    identity.validate().map_err(str::to_owned)?;
    if snapshot["sessionId"].as_str() != Some(&identity.session)
        || snapshot["generation"].as_u64() != Some(identity.generation)
        || snapshot["sequence"].as_u64() != Some(identity.sequence)
        || snapshot["tick"].as_u64() != Some(identity.tick)
    {
        return Err("NATIVE_COMMIT_PROJECTION_HEADER".into());
    }
    Ok(identity)
}

pub fn validate_projection(
    identity: &CommitIdentity,
    base: Option<&CommitIdentity>,
    snapshot: Option<&Value>,
    previous_snapshot: Option<&Value>,
) -> Result<(), String> {
    match (snapshot, base) {
        (Some(snapshot), None) if snapshot_identity(snapshot)? == *identity => Ok(()),
        (None, Some(base)) => {
            let previous = previous_snapshot.ok_or("NATIVE_COMMIT_REFRESH_REQUIRED")?;
            if snapshot_identity(previous)? != *base {
                return Err("NATIVE_COMMIT_REFRESH_REQUIRED".into());
            }
            if base.session != identity.session
                || base.execution_revision != identity.execution_revision
                || base.generation != identity.generation
                || base.sequence >= identity.sequence
                || base.tick > identity.tick
            {
                return Err("NATIVE_COMMIT_PROJECTION_BASE".into());
            }
            Ok(())
        }
        _ => Err("NATIVE_COMMIT_PROJECTION_IDENTITY".into()),
    }
}

pub fn validate_header(
    previous: &CommitIdentity,
    identity: &CommitIdentity,
    tick: u64,
    kind: CommitKind,
    audio: Option<&Value>,
) -> Result<(), String> {
    identity
        .validate_after(previous, kind)
        .map_err(str::to_owned)?;
    if identity.tick != tick {
        return Err("NATIVE_COMMIT_TICK_HEADER".into());
    }
    if let Some(audio) = audio {
        if audio["session"].as_str() != Some(identity.session.as_str())
            || audio["execution"].as_str() != Some(identity.execution_revision.as_str())
            || audio["tick"].as_u64() != Some(tick)
        {
            return Err("NATIVE_COMMIT_AUDIO_IDENTITY".into());
        }
    }
    Ok(())
}
pub fn validate_repair_projection(
    identity: &CommitIdentity,
    base: Option<&CommitIdentity>,
    snapshot: Option<&Value>,
) -> Result<(), String> {
    if snapshot.is_some() {
        return validate_projection(identity, base, snapshot, None);
    }
    let base = base.ok_or("NATIVE_COMMIT_PROJECTION_BASE")?;
    base.validate().map_err(str::to_owned)?;
    if base.session != identity.session
        || base.execution_revision != identity.execution_revision
        || base.generation != identity.generation
        || base.sequence >= identity.sequence
        || base.tick > identity.tick
    {
        return Err("NATIVE_COMMIT_PROJECTION_BASE".into());
    }
    Ok(())
}

