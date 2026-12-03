use ai_game_presentation::identity::*;
use ai_game_runtime::commit::{CommitIdentity,CommitKind};
use serde_json::Value;
impl crate::GameHost {
    pub(crate) fn validate_native_commit(
        &self,
        identity: &CommitIdentity,
        tick: u64,
        kind: CommitKind,
        snapshot: Option<&Value>,
        base: Option<&CommitIdentity>,
        audio: Option<&Value>,
    ) -> Result<(), String> {
        if self.application.is_closed() {
            return Err("NATIVE_COMMIT_OWNER_CLOSED".into());
        }
        let initial;
        let previous = if let Some(previous) = &self.native_commit_identity {
            previous
        } else {
            initial = snapshot_identity(
                self.view.snapshot
                    .as_ref()
                    .map(ai_game_presentation::snapshot::Snapshot::header)
                    .ok_or("NATIVE_COMMIT_INITIAL_REQUIRED")?,
            )?;
            &initial
        };
        validate_header(previous, identity, tick, kind, audio)?;
        if !matches!(kind, CommitKind::Control) {
            validate_projection(
                identity,
                base,
                snapshot,
                self.view.snapshot
                    .as_ref()
                    .map(ai_game_presentation::snapshot::Snapshot::header),
            )?;
        } else if snapshot.is_some() || base.is_some() || audio.is_some() {
            return Err("NATIVE_COMMIT_CONTROL_OUTPUT".into());
        }
        Ok(())
    }
}
