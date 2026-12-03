//! Opt-in bounded wall spans on the actual interaction owner. No gameplay clock.
use serde::Serialize;
use serde_json::json;
use std::{
    cell::RefCell,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    thread::JoinHandle,
    time::{Duration, Instant},
};
use winit::event_loop::EventLoopProxy;
use ai_game_platform_api::input::EventClass;

const SPANS: usize = 262_144;
const DISPATCHES: usize = 32_768;
thread_local! { static TRACE: RefCell<Option<Trace>> = const { RefCell::new(None) }; }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    id: u64,
    parent: Option<u64>,
    stage: &'static str,
    tick: u64,
    start_us: u64,
    wall_us: u64,
    exclusive_us: u64,
}
struct Active {
    id: u64,
    tick: u64,
    child: Duration,
}
struct Trace {
    epoch: Instant,
    next: u64,
    stack: Vec<Active>,
    rows: Vec<Row>,
    dispatch: Vec<Dispatch>,
    omitted: u64,
    imbalance: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Dispatch {
    sequence: u64,
    sent_us: u64,
    received_us: u64,
    timer_late_us: u64,
}
fn us(value: Duration) -> u64 {
    value.as_micros().min(u64::MAX as u128) as u64
}
pub(crate) struct Span(Option<(u64, Instant)>, Option<crate::render_timeline::Span>);
pub(crate) fn scope(stage: &'static str) -> Span {
    begin(stage, None)
}
pub(crate) fn callback(stage: &'static str, tick: u64) -> Span {
    let mut span = begin(stage, Some(tick));
    span.1 = Some(crate::render_timeline::scope(stage));
    span
}
fn begin(stage: &'static str, tick: Option<u64>) -> Span {
    let started = TRACE.with(|cell| {
        let mut guard = cell.borrow_mut();
        let t = guard.as_mut()?;
        t.next += 1;
        let id = t.next;
        let tick = tick.or_else(|| t.stack.last().map(|p| p.tick)).unwrap_or(0);
        let parent = t.stack.last().map(|p| p.id);
        let now = Instant::now();
        t.stack.push(Active {
            id,
            tick,
            child: Duration::ZERO,
        });
        if t.rows.len() < SPANS {
            t.rows.push(Row {
                id,
                parent,
                stage,
                tick,
                start_us: us(now.duration_since(t.epoch)),
                wall_us: 0,
                exclusive_us: 0,
            });
        } else {
            t.omitted += 1;
        }
        Some((id, now))
    });
    Span(started, None)
}
impl Drop for Span {
    fn drop(&mut self) {
        let Some((id, start)) = self.0 else {
            return;
        };
        let wall = start.elapsed();
        TRACE.with(|cell| {
            let mut guard = cell.borrow_mut();
            let Some(t) = guard.as_mut() else {
                return;
            };
            let Some(active) = t.stack.pop() else {
                t.imbalance = true;
                return;
            };
            if active.id != id {
                t.imbalance = true;
            }
            if let Some(parent) = t.stack.last_mut() {
                parent.child += wall;
            }
            if let Some(row) = t.rows.get_mut(id as usize - 1) {
                row.wall_us = us(wall);
                row.exclusive_us = us(wall.saturating_sub(active.child));
            }
        });
    }
}
pub(crate) fn window_stage(event: EventClass) -> &'static str {
    match event {
        EventClass::Redraw => "callback.redraw",
        EventClass::Resize => "callback.resize",
        EventClass::Input => "callback.input",
        EventClass::Focus => "callback.focus",
        EventClass::Close => "callback.close",
        EventClass::Other => "callback.window-other",
    }
}
pub(crate) struct Probe {
    pub sequence: u64,
    pub sent: Instant,
    pub timer_late: Duration,
    pending: Arc<AtomicBool>,
}
pub(crate) fn receive(probe: Probe) {
    let received = Instant::now();
    TRACE.with(|cell| {
        if let Some(t) = cell.borrow_mut().as_mut() {
            if t.dispatch.len() < DISPATCHES {
                t.dispatch.push(Dispatch {
                    sequence: probe.sequence,
                    sent_us: us(probe.sent.duration_since(t.epoch)),
                    received_us: us(received.duration_since(t.epoch)),
                    timer_late_us: us(probe.timer_late),
                });
            } else {
                t.omitted += 1;
            }
        }
    });
    probe.pending.store(false, Ordering::Release);
}
#[derive(Default)]
pub(crate) struct Profile {
    enabled: bool,
    stop: Option<mpsc::Sender<()>>,
    thread: Option<JoinHandle<()>>,
    pending: Arc<AtomicBool>,
    sent: Arc<AtomicU64>,
    skipped: Arc<AtomicU64>,
}
impl Profile {
    pub(crate) fn selected() -> Result<Self, String> {
        crate::presentation_observation::install();
        let enabled = match std::env::var("AI_GAME_PLAYER_EVENT_LOOP_PROFILE")
            .ok()
            .as_deref()
        {
            None | Some("0") => false,
            Some("1") => true,
            _ => return Err("GAME_HOST_PROFILE_SELECTION".into()),
        };
        if enabled {
            TRACE.with(|cell| {
                *cell.borrow_mut() = Some(Trace {
                    epoch: Instant::now(),
                    next: 0,
                    stack: vec![],
                    rows: Vec::with_capacity(SPANS),
                    dispatch: Vec::with_capacity(DISPATCHES),
                    omitted: 0,
                    imbalance: false,
                })
            });
        }
        let mut result = Self::default();
        result.enabled = enabled;
        Ok(result)
    }
    pub(crate) fn start_probe(
        &mut self,
        proxy: EventLoopProxy<crate::scheduling_probe::ProbeEvent>,
    ) -> Result<(), String> {
        if !self.enabled {
            return Ok(());
        }
        let (stop, rx) = mpsc::channel();
        let pending = self.pending.clone();
        let sent = self.sent.clone();
        let skipped = self.skipped.clone();
        let thread = std::thread::Builder::new()
            .name("interaction-latency-probe".into())
            .spawn(move || {
                let period = Duration::from_millis(7);
                loop {
                    let due = Instant::now() + period;
                    match rx.recv_timeout(period) {
                        Ok(()) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
                        Err(mpsc::RecvTimeoutError::Timeout) => {}
                    }
                    if pending.swap(true, Ordering::AcqRel) {
                        skipped.fetch_add(1, Ordering::Relaxed);
                        continue;
                    }
                    let now = Instant::now();
                    let sequence = sent.fetch_add(1, Ordering::Relaxed) + 1;
                    let probe = Probe {
                        sequence,
                        sent: now,
                        timer_late: now.saturating_duration_since(due),
                        pending: pending.clone(),
                    };
                    if proxy
                        .send_event(crate::scheduling_probe::ProbeEvent::InteractionLatency(
                            probe,
                        ))
                        .is_err()
                    {
                        pending.store(false, Ordering::Release);
                        break;
                    }
                }
            })
            .map_err(|e| format!("GAME_HOST_PROFILE_THREAD: {e}"))?;
        self.stop = Some(stop);
        self.thread = Some(thread);
        Ok(())
    }
    fn stop(&mut self) -> bool {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        self.thread.take().is_none_or(|task| task.join().is_ok())
    }
    pub(crate) fn finish(&mut self, tick: u64) -> Result<Option<Report>, String> {
        if !self.enabled {
            return Ok(None);
        }
        let joined = self.stop();
        let trace = TRACE
            .with(|cell| cell.borrow_mut().take())
            .ok_or("GAME_HOST_PROFILE_MISSING")?;
        Ok(Some(Report {
            trace,
            joined,
            tick,
            sent: self.sent.load(Ordering::Relaxed),
            pending: self.pending.load(Ordering::Relaxed),
            skipped: self.skipped.load(Ordering::Relaxed),
        }))
    }
}
/// Own the bounded diagnostic data until device readback and retirement finish.
/// Capturing a report performs no serialization or pipe I/O on that deadline.
pub(crate) struct Report {
    trace: Trace,
    joined: bool,
    tick: u64,
    sent: u64,
    pending: bool,
    skipped: u64,
}
impl Report {
    pub(crate) fn error(&self) -> Option<&'static str> {
        (!(self.joined
            && self.trace.omitted == 0
            && !self.trace.imbalance
            && self.trace.stack.is_empty()))
        .then_some("GAME_HOST_PROFILE_INCOMPLETE")
    }
}
impl Drop for Report {
    fn drop(&mut self) {
        let trace = &self.trace;
        let report = json!({"kind":"game-host-event-loop/1","status":if self.error().is_none(){"MEASURED"}else{"INVALID"},"finalTick":self.tick,"thread":format!("{:?}",std::thread::current().id()),
            "rows":trace.rows,"dispatch":trace.dispatch,"sent":self.sent,"pendingAtExit":self.pending,"skippedWhilePending":self.skipped,
            "omitted":trace.omitted,"stackImbalance":trace.imbalance,"activeSpans":trace.stack.len(),"probeJoined":self.joined,
            "scope":"Opt-in callback wall spans and bounded synthetic send-to-handler latency, not CPU cycles, OS keyboard or photon latency. Startup/resume separate; post-loop cleanup excluded."});
        // Buffer the bounded record before stderr: Value Display otherwise writes
        // each JSON token separately to an unbuffered Windows pipe at retirement.
        eprintln!(
            "{}",
            serde_json::to_string(&report).expect("bounded diagnostic JSON")
        );
    }
}
impl Drop for Profile {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn captured_report_preserves_failure_without_early_output_or_active_probe() {
        TRACE.with(|c| {
            *c.borrow_mut() = Some(Trace {
                epoch: Instant::now(),
                next: 0,
                stack: vec![],
                rows: vec![],
                dispatch: vec![],
                omitted: 1,
                imbalance: false,
            })
        });
        let mut profile = Profile::default();
        profile.enabled = true;
        let report = profile.finish(42).unwrap().unwrap();
        assert_eq!(report.error(), Some("GAME_HOST_PROFILE_INCOMPLETE"));
        assert_eq!(report.tick, 42);
        assert_eq!(report.trace.omitted, 1);
        assert!(profile.thread.is_none());
        assert!(TRACE.with(|c| c.borrow().is_none()));
    }
    #[test]
    fn nested_early_return_spans_account_parent_and_exclusive_time() {
        TRACE.with(|c| {
            *c.borrow_mut() = Some(Trace {
                epoch: Instant::now(),
                next: 0,
                stack: vec![],
                rows: vec![],
                dispatch: vec![],
                omitted: 0,
                imbalance: false,
            })
        });
        fn fail() -> Result<(), ()> {
            let _outer = callback("callback.test", 17);
            let _child = scope("validation");
            Err(())
        }
        assert!(fail().is_err());
        let t = TRACE.with(|c| c.borrow_mut().take().unwrap());
        assert!(!t.imbalance && t.stack.is_empty());
        assert_eq!(t.rows.len(), 2);
        assert_eq!(t.rows[1].parent, Some(t.rows[0].id));
        assert_eq!(t.rows[1].tick, 17);
        assert!(t.rows[0].wall_us >= t.rows[1].wall_us);
        assert!(t.rows[0].exclusive_us <= t.rows[0].wall_us);
        assert!(scope("disabled").0.is_none());
    }
}

// Transfer only the existing observation token. No allocation and no Host owner.
pub(crate) fn presentation_begin(stage: &'static str) -> Option<(u64, Instant)> {
    let mut span = scope(stage);
    span.0.take()
}
pub(crate) fn presentation_end(token: Option<(u64, Instant)>) { drop(Span(token, None)); }
