//! Bounded playback-attempt ownership. Device acceptance is not physical playback.
use crate::state::{State, Voice};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, VecDeque},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

pub const CAPACITY: usize = 256;
const MAX_AGE: Duration = Duration::from_secs(5);
const FULL: &str = "NATIVE_AUDIO_DELIVERY_QUEUE_FULL";

enum Phase {
    Pending,
    Starting {
        cancelled: Option<&'static str>,
    },
    Finished {
        started: bool,
        code: Option<&'static str>,
    },
}
struct Ticket {
    sequence: u64,
    session: String,
    execution: String,
    revision: u64,
    tick: u64,
    voice: Voice,
    clip_hash: String,
    deadline: Instant,
    phase: Mutex<Phase>,
    permit: Arc<AtomicBool>,
}
impl Ticket {
    fn matches(&self, state: &State, voice: &Voice) -> bool {
        self.session == state.session
            && self.execution == state.execution
            && state.audio2.as_ref().is_some_and(|audio| {
                audio
                    .clips
                    .get(&voice.clip_id)
                    .is_some_and(|clip| clip.sha256 == self.clip_hash)
            })
            && state
                .clips
                .get(&voice.clip_id)
                .is_some_and(|clip| self.voice.same_timeline(voice, clip))
    }
    fn cancel(&self, code: &'static str) {
        let mut phase = self.phase.lock().unwrap();
        self.permit.store(false, Ordering::Release);
        match &mut *phase {
            Phase::Pending => {
                *phase = Phase::Finished {
                    started: false,
                    code: Some(code),
                }
            }
            Phase::Starting { cancelled } => {
                cancelled.get_or_insert(code);
            }
            Phase::Finished { .. } => {}
        }
    }
    fn rejected(&self) -> bool {
        matches!(
            *self.phase.lock().unwrap(),
            Phase::Finished { started: false, .. }
        )
    }
    fn deadline(&self) -> Option<Instant> {
        match *self.phase.lock().unwrap() {
            Phase::Pending | Phase::Starting { cancelled: None } => Some(self.deadline),
            _ => None,
        }
    }
    fn receipt(&self) -> Option<Value> {
        let phase = self.phase.lock().unwrap();
        let Phase::Finished { started, code } = &*phase else {
            return None;
        };
        Some(
            json!({"version":"native-audio-delivery/1","sequence":self.sequence,
            "session":self.session,"execution":self.execution,"revision":self.revision,"tick":self.tick,
            "voice":self.voice.voice_id,"clip":self.voice.clip_id,"playSequence":self.voice.play_sequence,
            "status":if *started {"device-started"} else {"rejected"},"code":code}),
        )
    }
}
#[derive(Default)]
struct Book {
    accepted: u64,
    drained_started: u64,
    drained_rejected: u64,
    capacity_rejections: u64,
    queue: VecDeque<Arc<Ticket>>,
    current: BTreeMap<String, Arc<Ticket>>,
}
#[derive(Default)]
pub struct Ledger(Mutex<Book>);

/// No lock is held across decoder or device calls. An unwound/failed attempt
/// still receives a terminal result, while its slot remains owned until then.
pub struct StartPermit {
    ticket: Arc<Ticket>,
    owned: bool,
}
impl StartPermit {
    pub fn cancelled(&self) -> bool {
        !self.ticket.permit.load(Ordering::Acquire)
    }
    pub fn permit(&self) -> Arc<AtomicBool> {
        self.ticket.permit.clone()
    }
    /// A newer state revision may invalidate a batch without replacing this
    /// timeline. Return its uncommitted attempt to the same bounded slot.
    pub fn defer(mut self) {
        if self.owned {
            let mut phase = self.ticket.phase.lock().unwrap();
            if matches!(*phase, Phase::Starting { cancelled: None }) {
                *phase = Phase::Pending;
                self.owned = false;
            }
        }
    }
    pub fn committed(mut self) {
        if self.owned {
            let mut phase = self.ticket.phase.lock().unwrap();
            let code = match &*phase {
                Phase::Starting { cancelled } => *cancelled,
                _ => None,
            };
            *phase = Phase::Finished {
                started: code.is_none(),
                code,
            };
            self.owned = false;
        }
    }
}
impl Drop for StartPermit {
    fn drop(&mut self) {
        if self.owned {
            let mut phase = self.ticket.phase.lock().unwrap();
            let code = match &*phase {
                Phase::Starting { cancelled } => {
                    cancelled.unwrap_or("NATIVE_AUDIO_DELIVERY_OUTPUT_FAILED")
                }
                _ => "NATIVE_AUDIO_DELIVERY_OUTPUT_FAILED",
            };
            *phase = Phase::Finished {
                started: false,
                code: Some(code),
            };
            self.ticket.permit.store(false, Ordering::Release);
        }
    }
}
impl Ledger {
    /// State validation has finished, but its shared clock has not committed.
    pub fn admit(&self, state: &State, tick: u64, retry_rejected: bool) -> Result<(), String> {
        let mut book = self.0.lock().unwrap();
        let desired = state
            .voices
            .values()
            .filter(|row| row.active)
            .filter_map(|row| row.state.as_ref())
            .filter(|voice| voice.playing)
            .collect::<Vec<_>>();
        let reuse = |voice: &Voice, book: &Book| {
            book.current
                .get(&voice.voice_id)
                .filter(|ticket| {
                    ticket.matches(state, voice) && !(retry_rejected && ticket.rejected())
                })
                .cloned()
        };
        let needed = desired
            .iter()
            .filter(|voice| reuse(voice, &book).is_none())
            .count();
        if desired.len() > 128 || book.queue.len() + needed > CAPACITY {
            book.capacity_rejections += 1;
            return Err(FULL.into());
        }
        if book
            .accepted
            .checked_add(needed as u64)
            .is_none_or(|n| n > 9_007_199_254_740_991)
        {
            return Err("NATIVE_AUDIO_DELIVERY_SEQUENCE_EXHAUSTED".into());
        }
        let mut current = BTreeMap::new();
        for voice in desired {
            let ticket = reuse(voice, &book).unwrap_or_else(|| {
                book.accepted += 1;
                let ticket = Arc::new(Ticket {
                    sequence: book.accepted,
                    session: state.session.clone(),
                    execution: state.execution.clone(),
                    revision: state.revision,
                    tick,
                    voice: voice.clone(),
                    clip_hash: state
                        .audio2
                        .as_ref()
                        .and_then(|audio| audio.clips.get(&voice.clip_id))
                        .map(|clip| clip.sha256.clone())
                        .unwrap_or_default(),
                    deadline: Instant::now() + MAX_AGE,
                    phase: Mutex::new(Phase::Pending),
                    permit: Arc::new(AtomicBool::new(true)),
                });
                book.queue.push_back(ticket.clone());
                ticket
            });
            if state
                .clips
                .get(&voice.clip_id)
                .is_none_or(|clip| !voice.position(clip, tick).1)
            {
                ticket.cancel("NATIVE_AUDIO_DELIVERY_EXPIRED");
            }
            current.insert(voice.voice_id.clone(), ticket);
        }
        for (id, ticket) in &book.current {
            if current
                .get(id)
                .is_none_or(|next| !Arc::ptr_eq(next, ticket))
            {
                ticket.cancel(
                    if ticket.session != state.session || ticket.execution != state.execution {
                        "NATIVE_AUDIO_DELIVERY_SESSION_REPLACED"
                    } else {
                        "NATIVE_AUDIO_DELIVERY_SUPERSEDED"
                    },
                );
            }
        }
        book.current = current;
        Ok(())
    }
    pub fn claim(&self, state: &State, voice: &Voice) -> Option<StartPermit> {
        let book = self.0.lock().unwrap();
        let ticket = book
            .current
            .get(&voice.voice_id)
            .filter(|ticket| ticket.matches(state, voice))?;
        let mut phase = ticket.phase.lock().unwrap();
        match *phase {
            Phase::Pending => {
                *phase = Phase::Starting { cancelled: None };
                Some(StartPermit {
                    ticket: ticket.clone(),
                    owned: true,
                })
            }
            Phase::Finished { started: true, .. } if ticket.permit.load(Ordering::Acquire) => {
                Some(StartPermit {
                    ticket: ticket.clone(),
                    owned: false,
                })
            }
            _ => None,
        }
    }
    pub fn cancel_all(&self, code: &'static str) {
        let book = self.0.lock().unwrap();
        for ticket in book.queue.iter().chain(book.current.values()) {
            ticket.cancel(code);
        }
    }
    pub fn reject_expired_voices(&self, state: &State, tick: u64) {
        for ticket in self.0.lock().unwrap().current.values() {
            if ticket.session == state.session
                && ticket.execution == state.execution
                && state
                    .clips
                    .get(&ticket.voice.clip_id)
                    .is_some_and(|clip| !ticket.voice.position(clip, tick).1)
            {
                ticket.cancel("NATIVE_AUDIO_DELIVERY_EXPIRED");
            }
        }
    }
    pub fn deadline(&self) -> Option<Instant> {
        self.0
            .lock()
            .unwrap()
            .queue
            .iter()
            .filter_map(|ticket| ticket.deadline())
            .min()
    }
    pub fn expire(&self, now: Instant) -> bool {
        let book = self.0.lock().unwrap();
        let mut changed = false;
        for ticket in &book.queue {
            if ticket.deadline().is_some_and(|deadline| now >= deadline) {
                ticket.cancel("NATIVE_AUDIO_DELIVERY_TIMEOUT");
                changed = true;
            }
        }
        changed
    }
    pub fn take_receipts(&self) -> Vec<Value> {
        let mut book = self.0.lock().unwrap();
        let mut result = Vec::new();
        while let Some(receipt) = book.queue.front().and_then(|ticket| ticket.receipt()) {
            if receipt["status"] == "device-started" {
                book.drained_started += 1;
            } else {
                book.drained_rejected += 1;
            }
            book.queue.pop_front();
            result.push(receipt);
        }
        result
    }
    pub fn summary(&self) -> Value {
        let book = self.0.lock().unwrap();
        let (mut started, mut rejected, mut pending) =
            (book.drained_started, book.drained_rejected, 0);
        for ticket in &book.queue {
            match *ticket.phase.lock().unwrap() {
                Phase::Finished { started: true, .. } => started += 1,
                Phase::Finished { started: false, .. } => rejected += 1,
                _ => pending += 1,
            }
        }
        json!({"version":"native-audio-delivery-owner/1","capacity":CAPACITY,"retained":book.queue.len(),
            "currentVoices":book.current.len(),"accepted":book.accepted,"started":started,"rejected":rejected,
            "pending":pending,"acknowledged":book.drained_started+book.drained_rejected,
            "capacityRejections":book.capacity_rejections})
    }
}
