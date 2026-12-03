//! Audio admission does not await pose preparation or redraw. Device work stays
//! on the existing independent audio owner; lifecycle remains window-controlled.
#[cfg(test)]
use ai_game_presentation::frame::AudioCommit;
#[cfg(test)]
use ai_game_runtime::commit::{CommitIdentity, CommitKind};

impl crate::GameHost {
    pub(crate) fn poll_native_audio_lane(&mut self) -> Result<(), String> {
        let _phase = crate::game_host_profile::scope("audio.admission");
        if self.application.replacement.awaiting_render()
            || self.application.is_closed()
            || self.application.cancel_requested_at().is_some()
            || self.audio.identity.is_none()
        {
            return Ok(());
        }
        let Some(control) = self
            .native_worker
            .as_ref()
            .and_then(|worker| worker.scheduled_control())
        else {
            return Ok(());
        };
        if control.direct_audio() {
            return Ok(());
        }
        for _ in 0..8 {
            let Some(commit) = control.poll_audio()? else {
                break;
            };
            self.audio.committed(commit)?;
        }
        self.sync_native_audio();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn validate(previous: &CommitIdentity, commit: &AudioCommit) -> Result<(), String> {
        let mut owner = crate::audio::Session::default();
        owner.identity = Some(previous.clone());
        owner.committed(AudioCommit {
            identity: commit.identity.clone(),
            packet: commit.packet.clone(),
        })
    }
    use serde_json::json;
    #[test]
    fn detached_audio_requires_contiguous_identity_and_matching_packet() {
        let previous = CommitIdentity::initial("session:audio-lane", "execution", 0);
        let identity = previous
            .next("session:audio-lane", "execution", 1, CommitKind::Tick)
            .unwrap();
        let mut commit = AudioCommit {
            identity,
            packet: Some(json!({"session":"session:audio-lane","execution":"execution","tick":1})),
        };
        validate(&previous, &commit).unwrap();
        commit.packet.as_mut().unwrap()["tick"] = json!(2);
        assert_eq!(
            validate(&previous, &commit).unwrap_err(),
            "NATIVE_COMMIT_AUDIO_IDENTITY"
        );
        commit.packet = None;
        commit.identity.sequence = 2;
        assert_eq!(
            validate(&previous, &commit).unwrap_err(),
            "COMMIT_SEQUENCE_ORDER"
        );
        commit.identity.sequence = 1;
        commit.identity.session = "session:stale".into();
        assert_eq!(
            validate(&previous, &commit).unwrap_err(),
            "COMMIT_WORLD_IDENTITY"
        );
    }
}
