//! Admission on the existing device owner; no window/pose completion dependency.
use super::*;
use crate::audio::direct::Channel;
use ai_game_runtime::commit::CommitIdentity;

pub(super) fn apply(
    shared: &Shared,
    packet: Value,
    resources: Option<Vec<Value>>,
    observation: &crate::native_audio_cursor_trace::Observation,
) -> Result<Arc<State>, String> {
    let previous = {
        let d = shared.data.lock().unwrap();
        if d.closing || d.shutdown || d.finished {
            return Err("NATIVE_AUDIO_DEVICE_CLOSED".into());
        }
        d.current.clone()
    };
    if packet["version"] != "native-audio-presentation/2" {
        return Err("NATIVE_AUDIO2_RESET_REQUIRED".into());
    }
    // Parsing, state conversion and validation do not hold the window-facing lock.
    let (state, tick) = ai_game_audio::state_v2::stage(previous.as_deref(), packet, resources)?;
    let mut d = shared.data.lock().unwrap();
    if d.closing || d.shutdown || d.finished {
        return Err("NATIVE_AUDIO_DEVICE_CLOSED".into());
    }
    shared.delivery.admit(&state, tick, false)?;
    state
        .clock
        .revision
        .store(state.revision, Ordering::Release);
    state.clock.tick.store(tick, Ordering::Release);
    let state = Arc::new(state);
    if let Some(trace) = observation {
        for (id, row) in &state.voices {
            if previous.as_ref().and_then(|old| old.voices.get(id)) != Some(row) {
                trace.admitted(&state, tick, row);
            }
        }
    }
    if previous
        .as_ref()
        .is_none_or(|old| !Arc::ptr_eq(&old.clock, &state.clock))
    {
        if let Some(old) = previous {
            old.clock.paused.store(true, Ordering::Release);
        }
        silence(&d);
    }
    d.current = Some(state.clone());
    d.latest = Some(state.clone());
    d.epoch = d.epoch.wrapping_add(1);
    shared.notify();
    Ok(state)
}
pub(super) fn clock(shared: &Shared, tick: u64, paused: bool) -> Result<(), String> {
    let mut d = shared.data.lock().unwrap();
    if d.closing || d.shutdown || d.finished {
        return Err("NATIVE_AUDIO_DEVICE_CLOSED".into());
    }
    if let Some(state) = &d.current {
        if tick > 9_007_199_254_740_991 || tick < state.clock.tick.load(Ordering::Acquire) {
            return Err("NATIVE_AUDIO_CLOCK_STALE".into());
        }
        if !paused && state.clock.paused.load(Ordering::Acquire) {
            shared.delivery.admit(state, tick, true)?;
        }
        shared.delivery.reject_expired_voices(state, tick);
        let before = state.clock.tick.swap(tick, Ordering::AcqRel);
        let old = state.clock.paused.swap(paused, Ordering::AcqRel);
        if paused {
            silence(&d);
        }
        if before != tick || old != paused {
            d.epoch = d.epoch.wrapping_add(1);
            shared.notify();
        }
    }
    Ok(())
}
pub(super) fn pump(
    shared: &Shared,
    observation: &crate::native_audio_cursor_trace::Observation,
) -> Result<(), String> {
    let (channel, closing) = {
        let d = shared.data.lock().unwrap();
        (d.direct.clone(), d.closing || d.shutdown)
    };
    let Some(channel) = channel else {
        return Ok(());
    };
    if closing {
        channel.policy(true, true);
        return Ok(());
    }
    let result = (|| {
        if let Some(mut event) = channel.take()? {
            let result = (|| {
                if let Some(packet) = event.packet.take() {
                    let resources = event
                        .resources
                        .take()
                        .map(ai_game_presentation::audio::projection::image_envelope_audio_resources)
                        .transpose()?;
                    apply(shared, packet, resources, observation)?;
                }
                let (_, paused, closed) = channel.policy_state();
                clock(shared, event.identity.tick, paused || closed)
            })();
            if let Err(error) = &result {
                if error == "NATIVE_AUDIO_DEVICE_CLOSED" {
                    channel.policy(true, true);
                } else {
                    channel.fail(error.clone());
                }
            }
            channel.complete(event)?;
            result?;
        }
        let (tick, paused, closed) = channel.policy_state();
        clock(shared, tick, paused || closed)
    })();
    if let Err(error) = result {
        if error == "NATIVE_AUDIO_DEVICE_CLOSED" {
            channel.policy(true, true);
            return Ok(());
        }
        channel.fail(error.clone());
        let mut d = shared.data.lock().unwrap();
        silence(&d);
        d.direct_failure = Some(error.clone());
        shared.delivery.cancel_all("NATIVE_AUDIO_DIRECT_FAILED");
        shared.notify();
        drop(d);
        channel.notify_progress();
        return Err(error);
    }
    Ok(())
}
impl AudioPort {
    pub(crate) fn attach_direct(&mut self, initial: CommitIdentity) -> Result<Channel, String> {
        let mut d = self.shared.data.lock().unwrap();
        if d.direct.is_some() || d.closing || d.shutdown || d.finished {
            return Err("NATIVE_AUDIO_DIRECT_ATTACH_STATE".into());
        }
        if let Some(state) = &d.current {
            if state.session != initial.session
                || state.execution != initial.execution_revision
                || state.clock.tick.load(Ordering::Acquire) != initial.tick
            {
                return Err("NATIVE_AUDIO_DIRECT_INITIAL_IDENTITY".into());
            }
        }
        let weak = Arc::downgrade(&self.shared);
        let channel = Channel::new(
            initial,
            Arc::new(move || {
                if let Some(shared) = weak.upgrade() {
                    shared.poke();
                    shared.changed.notify_all();
                }
            }),
        )?;
        d.direct = Some(channel.clone());
        drop(d);
        self.shared.notify();
        Ok(channel)
    }
    pub(crate) fn direct(&self) -> bool {
        self.shared.data.lock().unwrap().direct.is_some()
    }
}
