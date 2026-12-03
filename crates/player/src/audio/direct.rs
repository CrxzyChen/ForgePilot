//! Ordered audio ownership independent of window receipts and visual preparation.
//! The bounded channel contains detached values, never VM/world/device handles.
use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const SLOTS: usize = 8;
const MESSAGE: usize = crate::delivery_budget::OUTPUT_BYTES;
const BYTES: usize = crate::delivery_budget::QUEUE_BYTES;
const TIMEOUT: Duration = Duration::from_secs(5);

pub(crate) struct Delivery {
    pub(crate) identity: CommitIdentity,
    pub(crate) kind: CommitKind,
    pub(crate) packet: Option<Value>,
    pub(crate) resources: Option<Vec<Value>>,
    bytes: usize,
    queued: Instant,
}
struct Data {
    queue: VecDeque<Delivery>,
    published: CommitIdentity,
    consumed: CommitIdentity,
    released: Option<CommitIdentity>,
    active: Option<(usize, Instant)>,
    bytes: usize,
    paused: bool,
    closed: bool,
    failure: Option<String>,
    sent: u64,
    received: u64,
    cancelled: u64,
    max_wait: Duration,
}
struct Shared {
    data: Mutex<Data>,
    wake: Arc<dyn Fn() + Send + Sync>,
    progress: Mutex<Option<Box<dyn Fn() + Send>>>,
}
#[derive(Clone)]
pub(crate) struct Channel(Arc<Shared>);
impl Channel {
    pub(crate) fn new(
        initial: CommitIdentity,
        wake: Arc<dyn Fn() + Send + Sync>,
    ) -> Result<Self, String> {
        initial.validate().map_err(str::to_owned)?;
        Ok(Self(Arc::new(Shared {
            data: Mutex::new(Data {
                queue: VecDeque::new(),
                published: initial.clone(),
                consumed: initial,
                released: None,
                active: None,
                bytes: 0,
                paused: true,
                closed: false,
                failure: None,
                sent: 0,
                received: 0,
                cancelled: 0,
                max_wait: Duration::ZERO,
            }),
            wake,
            progress: Mutex::new(None),
        })))
    }
    pub(crate) fn on_progress(&self, wake: Box<dyn Fn() + Send>) {
        *self.0.progress.lock().unwrap() = Some(wake);
    }
    pub(crate) fn deadline(&self) -> Option<Instant> {
        let d = self.0.data.lock().unwrap();
        if d.closed {
            return None;
        }
        d.active
            .map(|v| v.1)
            .into_iter()
            .chain(d.queue.front().map(|v| v.queued))
            .min()
            .map(|at| at + TIMEOUT)
    }
    pub(crate) fn expire(&self, now: Instant) -> bool {
        if self.deadline().is_some_and(|at| now >= at) {
            self.fail("NATIVE_AUDIO_DIRECT_TIMEOUT".into());
            true
        } else {
            false
        }
    }
    pub(crate) fn can_reserve(&self) -> bool {
        self.can_reserve_count(1)
    }
    pub(crate) fn can_reserve_count(&self, count: usize) -> bool {
        let d = self.0.data.lock().unwrap();
        d.failure.is_none()
            && (d.closed
                || (count <= SLOTS
                    && d.queue.len() + usize::from(d.active.is_some()) + count <= SLOTS
                    && d.bytes + count * MESSAGE <= BYTES))
    }
    pub(crate) fn publish(
        &self,
        identity: CommitIdentity,
        kind: CommitKind,
        packet: Option<Value>,
        resources: Option<Vec<Value>>,
    ) -> Result<(), String> {
        let mut bytes = 512 + identity.session.capacity() + identity.execution_revision.capacity();
        if let Some(packet) = &packet {
            bytes += crate::delivery_budget::value_bytes(packet, MESSAGE)?;
        }
        if let Some(resources) = &resources {
            bytes += resources.capacity() * std::mem::size_of::<Value>();
            for resource in resources {
                bytes += crate::delivery_budget::value_bytes(resource, MESSAGE)?;
            }
        }
        if bytes > MESSAGE {
            return Err("NATIVE_AUDIO_DIRECT_MESSAGE_BYTES".into());
        }
        let mut d = self.0.data.lock().unwrap();
        if let Some(error) = &d.failure {
            return Err(error.clone());
        }
        identity
            .validate_after(&d.published, kind)
            .map_err(str::to_owned)?;
        // Explicit device close is output-only. Keep a counted terminal disposition
        // without retaining packets or allowing any subsequent output resurrection.
        if d.closed {
            d.published = identity;
            d.sent += 1;
            d.cancelled += 1;
            return Ok(());
        }
        if d.queue.len() + usize::from(d.active.is_some()) >= SLOTS || d.bytes + bytes > BYTES {
            return Err("NATIVE_AUDIO_DIRECT_CAPACITY".into());
        }
        d.published = identity.clone();
        d.bytes += bytes;
        d.sent += 1;
        d.queue.push_back(Delivery {
            identity,
            kind,
            packet,
            resources,
            bytes,
            queued: Instant::now(),
        });
        drop(d);
        (self.0.wake)();
        Ok(())
    }
    pub(crate) fn release(&self, identity: &CommitIdentity) -> Result<(), String> {
        let mut d = self.0.data.lock().unwrap();
        if d.closed {
            return d.failure.clone().map_or(Ok(()), Err);
        }
        if &d.published != identity {
            return Err("NATIVE_AUDIO_DIRECT_RELEASE_IDENTITY".into());
        }
        d.released = Some(identity.clone());
        drop(d);
        (self.0.wake)();
        Ok(())
    }
    pub(crate) fn release_frontier(&self) -> Result<(), String> {
        let identity = self.0.data.lock().unwrap().published.clone();
        self.release(&identity)
    }
    pub(crate) fn policy(&self, paused: bool, closed: bool) {
        let mut d = self.0.data.lock().unwrap();
        let changed = d.paused != paused || (closed && !d.closed);
        if closed && !d.closed {
            d.closed = true;
            d.cancelled += d.queue.len() as u64;
            d.queue.clear();
            d.bytes = d.active.map_or(0, |a| a.0);
        }
        d.paused = paused || d.closed;
        drop(d);
        if changed {
            (self.0.wake)();
        }
    }
    pub(crate) fn policy_state(&self) -> (u64, bool, bool) {
        let d = self.0.data.lock().unwrap();
        (d.consumed.tick, Self::playback_paused(&d), d.closed)
    }
    fn playback_paused(d: &Data) -> bool {
        // Lifecycle release allows the reset to be consumed. It cannot resume
        // earlier queued Ticks from the retired world's playback clock.
        d.paused || d.published.generation != d.consumed.generation
    }
    pub(crate) fn failure(&self) -> Option<String> {
        self.0.data.lock().unwrap().failure.clone()
    }
    pub(crate) fn fail(&self, error: String) {
        let mut d = self.0.data.lock().unwrap();
        if d.failure.is_none() {
            d.failure = Some(error);
        }
        drop(d);
        self.policy(true, true);
    }
    fn ready(d: &Data) -> bool {
        !d.closed
            && d.active.is_none()
            && d.queue.front().is_some_and(|v| {
                !matches!(v.kind, CommitKind::Replacement)
                    || d.released.as_ref() == Some(&v.identity)
            })
    }
    pub(crate) fn has_work(&self) -> bool {
        Self::ready(&self.0.data.lock().unwrap())
    }
    pub(crate) fn take(&self) -> Result<Option<Delivery>, String> {
        let mut d = self.0.data.lock().unwrap();
        if !Self::ready(&d) {
            return Ok(None);
        }
        let head = d.queue.front().unwrap();
        if head.queued.elapsed() > TIMEOUT {
            return Err("NATIVE_AUDIO_DIRECT_TIMEOUT".into());
        }
        crate::commit_identity::validate_header(
            &d.consumed,
            &head.identity,
            head.identity.tick,
            head.kind,
            head.packet.as_ref(),
        )?;
        let event = d.queue.pop_front().unwrap();
        d.active = Some((event.bytes, event.queued));
        Ok(Some(event))
    }
    pub(crate) fn complete(&self, event: Delivery) -> Result<(), String> {
        let mut d = self.0.data.lock().unwrap();
        let (bytes, queued) = d.active.take().ok_or("NATIVE_AUDIO_DIRECT_COMPLETION")?;
        if bytes != event.bytes {
            return Err("NATIVE_AUDIO_DIRECT_COMPLETION".into());
        }
        d.bytes -= bytes;
        d.max_wait = d.max_wait.max(queued.elapsed());
        if d.closed {
            d.cancelled += 1;
        } else {
            d.consumed = event.identity;
            d.received += 1;
        }
        drop(d);
        self.notify_progress();
        Ok(())
    }
    // Consumer only: never call while holding the simulation or device mutex.
    pub(crate) fn notify_progress(&self) {
        if let Some(wake) = &*self.0.progress.lock().unwrap() {
            wake();
        }
    }
    pub(crate) fn report(&self) -> Value {
        let d = self.0.data.lock().unwrap();
        json!({"version":"native-direct-audio/1","owner":"native-audio-owner-v2","published":d.sent,
            "consumed":d.received,"cancelled":d.cancelled,"pending":d.queue.len(),"inFlight":d.active.is_some(),"retainedBytes":d.bytes,
            "capacityBytes":BYTES,"slotCapacity":SLOTS,"tick":d.consumed.tick,"paused":Self::playback_paused(&d),"closed":d.closed,"failure":d.failure,
            "replacementPending":!d.closed && d.published.generation!=d.consumed.generation,
            "maxQueueAndAdmissionMs":d.max_wait.as_secs_f64()*1000.})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn channel() -> (Channel, CommitIdentity) {
        let i = CommitIdentity::initial("session:audio-direct", "rev", 0);
        (Channel::new(i.clone(), Arc::new(|| {})).unwrap(), i)
    }
    #[test]
    fn direct_audio_sequence_packet_identity_and_control_boundaries() {
        let (c, i) = channel();
        let next = i.next(&i.session, "rev", 1, CommitKind::Tick).unwrap();
        let mut wrong = next.clone();
        wrong.sequence += 1;
        assert_eq!(
            c.publish(wrong, CommitKind::Tick, None, None).unwrap_err(),
            "COMMIT_SEQUENCE_ORDER"
        );
        c.publish(
            next.clone(),
            CommitKind::Tick,
            Some(json!({"session":"session:foreign","execution":"rev","tick":1})),
            None,
        )
        .unwrap();
        assert_eq!(c.take().err().unwrap(), "NATIVE_COMMIT_AUDIO_IDENTITY");
        assert_eq!(c.report()["consumed"], 0);
        assert_eq!(c.report()["pending"], 1);
        c.fail("NATIVE_COMMIT_AUDIO_IDENTITY".into());
        assert!(!c.can_reserve());
        assert_eq!(c.report()["cancelled"], 1);
        assert_eq!(c.report()["retainedBytes"], 0);
    }
    #[test]
    fn direct_audio_replacement_requires_exact_release_and_never_resurrects() {
        let (c, i) = channel();
        let saved = i.next(&i.session, "rev", 0, CommitKind::Control).unwrap();
        c.publish(saved.clone(), CommitKind::Control, None, None)
            .unwrap();
        c.complete(c.take().unwrap().unwrap()).unwrap();
        let replaced = saved
            .next("session:new", "new", 0, CommitKind::Replacement)
            .unwrap();
        c.publish(replaced.clone(), CommitKind::Replacement, None, None)
            .unwrap();
        assert!(!c.has_work());
        assert!(c.take().unwrap().is_none());
        assert!(c.release(&saved).is_err());
        c.release(&replaced).unwrap();
        c.complete(c.take().unwrap().unwrap()).unwrap();
        assert_eq!(c.report()["consumed"], 2);
        c.policy(true, true);
        let tick = replaced
            .next("session:new", "new", 1, CommitKind::Tick)
            .unwrap();
        c.publish(tick, CommitKind::Tick, None, None).unwrap();
        c.policy(false, false);
        assert_eq!(c.report()["closed"], true);
        assert_eq!(c.report()["paused"], true);
        assert_eq!(c.report()["cancelled"], 1);
        assert_eq!(c.report()["pending"], 0);
    }
    #[test]
    fn direct_audio_capacity_charges_active_packet_and_terminal_discards() {
        let (c, mut i) = channel();
        for index in 0..SLOTS {
            i = i
                .next(&i.session, "rev", i.tick + 1, CommitKind::Tick)
                .unwrap();
            c.publish(i.clone(), CommitKind::Tick, None, None).unwrap();
            if index == SLOTS - 2 {
                assert!(c.can_reserve());
                assert!(
                    !c.can_reserve_count(2),
                    "Pending save completion and next Tick both need reserved output"
                );
            }
        }
        assert!(!c.can_reserve());
        let event = c.take().unwrap().unwrap();
        assert!(!c.can_reserve());
        let extra = i
            .next(&i.session, "rev", i.tick + 1, CommitKind::Tick)
            .unwrap();
        assert_eq!(
            c.publish(extra, CommitKind::Tick, None, None).unwrap_err(),
            "NATIVE_AUDIO_DIRECT_CAPACITY"
        );
        c.policy(true, true);
        assert_eq!(c.report()["cancelled"], 7);
        assert!(c.report()["retainedBytes"].as_u64().unwrap() > 0);
        c.complete(event).unwrap();
        assert_eq!(c.report()["cancelled"], 8);
        assert_eq!(c.report()["retainedBytes"], 0);
    }
    #[test]
    fn direct_audio_age_and_message_budget_fail_explicitly() {
        let (c, i) = channel();
        let next = i.next(&i.session, "rev", 1, CommitKind::Tick).unwrap();
        assert!(
            c.publish(
                next.clone(),
                CommitKind::Tick,
                Some(Value::String("x".repeat(MESSAGE))),
                None
            )
            .is_err()
        );
        assert_eq!(c.report()["published"], 0);
        c.publish(next, CommitKind::Tick, None, None).unwrap();
        assert!(c.expire(Instant::now() + TIMEOUT));
        assert_eq!(c.report()["failure"], "NATIVE_AUDIO_DIRECT_TIMEOUT");
        assert_eq!(c.report()["retainedBytes"], 0);
    }
}
