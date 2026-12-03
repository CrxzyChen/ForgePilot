//! Host composition, committed projections and reliable delivery to Audio Server.
pub(crate) mod assembly;
pub(crate) mod input_session;
#[cfg(test)] pub(crate) mod admission_tests;
pub(crate) mod delivery_resources;
pub(crate) mod device_session;
pub(crate) mod direct;
pub(crate) mod port;
use ai_game_presentation::audio::projection;

pub(crate) mod service;

use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use serde_json::Value;

/// Audio delivery state survives device failure until the actual owner retires.
/// The host supplies lifecycle intent, never mutates playback or delivery state.
#[derive(Default)]
pub(crate) struct Session {
    pub(crate) device: Option<service::AudioService>,
    pub(crate) identity: Option<CommitIdentity>,
    pub(crate) failure: Option<String>,
}
impl Session {
    fn fail(&mut self, error: String, tick: u64) {
        eprintln!(
            "{}",
            serde_json::json!({"kind":"native-audio-output/1","status":"failed","tick":tick,"code":error})
        );
        self.failure.get_or_insert(error);
        // Keep ownership even after failure: a close request is not retirement.
        if let Some(device) = &mut self.device {
            device.request_close();
        }
    }
    pub(crate) fn apply(
        &mut self,
        packet: Value,
        resources: Option<Vec<Value>>,
        image_envelope: bool,
        terminal: bool,
        tick: u64,
    ) {
        if terminal || self.failure.is_some() || self.device.as_ref().is_some_and(|d| d.direct()) {
            return;
        }
        let result = (|| {
            let resources = match resources {
                Some(rows)
                    if image_envelope || packet["version"] == "native-audio-presentation/2" =>
                {
                    Some(projection::image_envelope_audio_resources(rows)?)
                }
                other => other,
            };
            self.device
                .as_mut()
                .map_or(Ok(()), |d| d.apply(packet, resources))
        })();
        if let Err(error) = result {
            self.fail(error, tick);
        }
    }
    pub(crate) fn committed(&mut self, commit: ai_game_presentation::frame::AudioCommit) -> Result<(), String> {
        let previous = self
            .identity
            .as_ref()
            .ok_or("NATIVE_AUDIO_CURSOR_MISSING")?;
        crate::commit_identity::validate_header(
            previous,
            &commit.identity,
            commit.identity.tick,
            CommitKind::Tick,
            commit.packet.as_ref(),
        )?;
        if let Some(packet) = commit.packet {
            self.apply(packet, None, false, false, commit.identity.tick);
        }
        self.identity = Some(commit.identity);
        Ok(())
    }
    pub(crate) fn synchronize(&mut self, tick: u64, paused: bool, terminal: bool) {
        if let Some(device) = &mut self.device {
            device.clock(
                self.identity.as_ref().map_or(tick, |v| v.tick),
                paused || terminal || self.failure.is_some(),
            );
            if !terminal && self.failure.is_none() {
                if let Err(error) = device.flush() {
                    self.fail(error, tick);
                }
            }
        }
    }
    pub(crate) fn finish(&mut self) -> Result<(), String> {
        self.device
            .as_mut()
            .map_or(Ok(()), |device| device.finish())?;
        self.device.take();
        Ok(())
    }
}
pub(crate) mod input_check;
