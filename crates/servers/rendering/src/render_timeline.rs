//! Bounded opt-in wall timeline, never a scheduling or validation input.
use std::{
    cell::RefCell,
    sync::{
        Arc, OnceLock,
        atomic::{AtomicU64, Ordering},
    },
    time::Instant,
};
const LIMIT: usize = 131_072;
static ENABLED: OnceLock<bool> = OnceLock::new();
static EPOCH: OnceLock<Instant> = OnceLock::new();
fn enabled() -> bool {
    *ENABLED.get_or_init(|| {
        matches!(
            std::env::var("AI_GAME_PLAYER_RENDER_TIMELINE")
                .ok()
                .as_deref(),
            Some("1" | "tails" | "simulation" | "scheduling" | "waits" | "restore")
        )
    })
}
fn restore() -> bool {
    static SELECTED: OnceLock<bool> = OnceLock::new();
    *SELECTED.get_or_init(|| {
        std::env::var("AI_GAME_PLAYER_RENDER_TIMELINE")
            .ok()
            .as_deref()
            == Some("restore")
    })
}
// Low-frequency restore boundaries survive long routes under the existing cap.
// Resource polling and aggregate costs must not crowd out the actual handoff.
fn restore_boundary(stage: &str) -> bool {
    matches!(
        stage,
        "simulation.restore-delivery-ready"
            | "window.restore-barrier-queued"
            | "render.restore-barrier-start"
            | "render.restore-barrier-ready"
            | "window.restore-install-start"
            | "window.restore-identity-ready"
            | "window.ui-paint-start"
            | "window.ui-paint-ready"
            | "window.render-admit"
            | "render.context-queued"
            | "render.context-taken"
            | "render.context-ready"
            | "render.visual-ready"
            | "render.visual-admit"
            | "render.display-due"
            | "render.display-decision"
            | "render.presented"
            | "render.frame"
            | "render.apply-context"
            | "render.device-poll"
            | "render.demand"
            | "demand.items"
            | "render.configure-scene"
            | "render.resources-upload"
            | "render.prepare-command"
            | "render.acquire"
            | "render.encode"
            | "render.encoder-finish"
            | "render.submit"
            | "render.present"
            | "render.after-submit"
            | "resources.retain"
            | "resources.protect"
            | "resources.loads"
            | "resources.dynamic-animation"
            | "resources.instances"
            | "resources.sprites"
            | "resources.materials"
            | "resources.meshes"
    ) || (RESTORE_SPRITE_DETAIL.with(std::cell::Cell::get)
        && matches!(
            stage,
            "sprites.validate"
                | "sprites.retire"
                | "sprites.buffer-create"
                | "sprites.changed-instance"
                | "sprites.changed-affine"
                | "instances.staging-create"
                | "instances.copy-encode"
                | "instances.encoder-finish"
                | "instances.queue-submit"
        ))
}
fn waits() -> bool {
    static SELECTED: OnceLock<bool> = OnceLock::new();
    *SELECTED.get_or_init(|| {
        std::env::var("AI_GAME_PLAYER_RENDER_TIMELINE")
            .ok()
            .as_deref()
            == Some("waits")
    })
}
// Actual low-frequency boundaries only. No per-object sums, extra GPU query,
// completion callback, poll or wake is introduced by this diagnostic mode.
fn wait_boundary(stage: &str) -> bool {
    stage.starts_with("render.")
        || stage.starts_with("simulation.")
        || stage.starts_with("window.")
        || stage.starts_with("pose.")
        || matches!(
            stage,
            "resources.dynamic-animation"
                | "resources.instances"
                | "animation.encoder-finish"
                | "animation.queue-submit"
                | "animation.readback-wait"
                | "animation.readback-poll"
                | "animation.readback-callback"
                | "instances.encoder-finish"
                | "instances.queue-submit"
                | "controller.queue-submit"
        )
}
fn stage_selected(stage: &str) -> bool {
    if restore() {
        restore_boundary(stage)
    } else {
        !waits() || wait_boundary(stage)
    }
}
fn scheduling() -> bool {
    static SELECTED: OnceLock<bool> = OnceLock::new();
    *SELECTED.get_or_init(|| {
        std::env::var("AI_GAME_PLAYER_RENDER_TIMELINE")
            .ok()
            .as_deref()
            == Some("scheduling")
    })
}
fn row_limit(long: bool) -> usize {
    if long { 524_288 } else { LIMIT }
}
fn simulation_only() -> bool {
    static SELECTED: OnceLock<bool> = OnceLock::new();
    *SELECTED.get_or_init(|| {
        matches!(
            std::env::var("AI_GAME_PLAYER_RENDER_TIMELINE")
                .ok()
                .as_deref(),
            Some("simulation" | "scheduling")
        )
    })
}
fn owner_selected(simulation: bool, owner: &str) -> bool {
    !simulation || owner == "simulation"
}
fn selected() -> bool {
    enabled() && (!simulation_only() || TRACE.with(|c| owner_selected(true, c.borrow().owner)))
}
fn tails() -> bool {
    static SELECTED: OnceLock<bool> = OnceLock::new();
    *SELECTED.get_or_init(|| {
        std::env::var("AI_GAME_PLAYER_RENDER_TIMELINE")
            .ok()
            .as_deref()
            == Some("tails")
    })
}
const TAIL_FRAMES: usize = 64;
const FRAME_ROWS: usize = 512;
pub fn clock() -> Option<u64> {
    selected().then(|| {
        EPOCH
            .get_or_init(Instant::now)
            .elapsed()
            .as_nanos()
            .min(u64::MAX as u128) as u64
    })
}
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Event {
    stage: &'static str,
    tick: u64,
    start_ns: u64,
    end_ns: u64,
    related_tick: Option<u64>,
    thread_cycles: Option<u64>,
    cpu_time_ns: Option<u64>,
    samples: Option<u64>,
}
#[derive(Default)]
struct Trace {
    tick: u64,
    rows: Vec<Event>,
    omitted: u64,
    sums: std::collections::BTreeMap<&'static str, Event>,
    owner: &'static str,
    frame: Vec<Event>,
    previous: Option<Arc<Frame>>,
    slow: Vec<Tail>,
    last_present: Option<u64>,
    present_interval: u64,
    frames: u64,
    resource_reads: Vec<ResourceRead>,
    resource_reads_omitted: u64,
    dependency_waits: std::collections::BTreeMap<(String, String), DependencyWait>,
    dependency_waits_omitted: u64,
    restore_sprites: Vec<serde_json::Value>,
    restore_sprites_omitted: u64,
}
// Fixed-shape counts only; no object arrays or output payloads. At most 32
// restore boundaries survive until owner retirement, under a separate bound.
thread_local! {static RESTORE_SPRITE_DETAIL:std::cell::Cell<bool>=const{std::cell::Cell::new(false)};}
// Only bounded restore attempts select fine spans; the whole 80s route retains
// its existing macro spans and row cap.
pub fn restore_sprite_detail(active: bool) {
    RESTORE_SPRITE_DETAIL.with(|v| v.set(active));
}
pub fn restore_sprite_enabled() -> bool {
    restore() && selected()
}
pub fn restore_sprite_event(event: serde_json::Value) {
    if !restore_sprite_enabled() {
        return;
    }
    TRACE.with(|cell| {
        let mut t = cell.borrow_mut();
        if t.restore_sprites.len() < 32 {
            t.restore_sprites.push(event);
        } else {
            t.restore_sprites_omitted = t.restore_sprites_omitted.saturating_add(1);
        }
    });
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DependencyWait {
    key: String,
    blocked_by: String,
    first_tick: u64,
    last_tick: u64,
    first_ns: u64,
    last_ns: u64,
    attempts: u64,
}
pub fn dependency_wait(key: &str, blocked_by: &str) {
    if waits() || restore() {
        return;
    }
    if let Some(now) = clock() {
        TRACE.with(|c| {
            let mut t = c.borrow_mut();
            t.dependency_wait(key, blocked_by, now);
        });
    }
}
/// Opt-in cold-job evidence carried by its existing result, not a new wake or
/// scheduling input. Wall execution includes I/O/preemption; cycles are separate.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceRead {
    key: String,
    tick: u64,
    queued_ns: u64,
    started_ns: u64,
    finished_ns: u64,
    consumed_ns: u64,
    thread_cycles: Option<u64>,
    cpu_time_ns: Option<u64>,
    failed: bool,
    start_clock: Option<serde_json::Value>,
    end_clock: Option<serde_json::Value>,
    stages: Vec<Event>,
    stages_omitted: u64,
    steps: u64,
    execution_ns: u64,
    #[serde(skip)]
    step_start: u64,
    #[serde(skip)]
    step_cycles: Option<u64>,
    #[serde(skip)]
    step_cpu: Option<u64>,
    #[serde(skip)]
    previous: Option<Box<Trace>>,
}
impl ResourceRead {
    pub fn capture(key: &str) -> Option<Self> {
        if waits() || restore() {
            return None;
        }
        let queued_ns = clock()?;
        Some(Self {
            key: key.into(),
            tick: TRACE.with(|c| c.borrow().tick),
            queued_ns,
            started_ns: 0,
            finished_ns: 0,
            consumed_ns: 0,
            thread_cycles: None,
            cpu_time_ns: None,
            failed: false,
            start_clock: None,
            end_clock: None,
            stages: Vec::new(),
            stages_omitted: 0,
            steps: 0,
            execution_ns: 0,
            step_start: 0,
            step_cycles: None,
            step_cpu: None,
            previous: None,
        })
    }
    pub fn start(&mut self) {
        self.step_start = clock().unwrap();
        self.step_cycles = ai_game_platform_wait::current_thread_cycles();
        self.step_cpu = ai_game_platform_wait::current_thread_cpu_time_ns();
        if self.steps == 0 {
            self.started_ns = self.step_start;
            self.start_clock = scheduling_anchor();
            self.thread_cycles = self.step_cycles.map(|_| 0);
            self.cpu_time_ns = self.step_cpu.map(|_| 0);
        }
        self.previous = Some(Box::new(TRACE.with(|c| {
            std::mem::replace(
                &mut *c.borrow_mut(),
                Trace {
                    owner: "resource",
                    tick: self.tick,
                    ..Trace::default()
                },
            )
        })));
    }
    pub fn finish(&mut self, failed: bool) {
        self.finished_ns = clock().unwrap();
        self.failed = failed;
        self.end_clock = scheduling_anchor();
        self.steps += 1;
        self.execution_ns += self.finished_ns.saturating_sub(self.step_start);
        // A continuation may migrate workers. Subtract only within this step.
        let cycles = self
            .step_cycles
            .zip(ai_game_platform_wait::current_thread_cycles())
            .map(|(a, b)| b.saturating_sub(a));
        let cpu = self
            .step_cpu
            .zip(ai_game_platform_wait::current_thread_cpu_time_ns())
            .and_then(|(a, b)| b.checked_sub(a));
        self.thread_cycles = self.thread_cycles.zip(cycles).map(|(a, b)| a + b);
        self.cpu_time_ns = self.cpu_time_ns.zip(cpu).map(|(a, b)| a + b);
        let mut trace = TRACE.with(|c| {
            let mut t = c.borrow_mut();
            flush(&mut t);
            std::mem::replace(
                &mut *t,
                *self.previous.take().expect("resource trace started"),
            )
        });
        let available = 64usize.saturating_sub(self.stages.len());
        self.stages_omitted += trace.omitted + trace.rows.len().saturating_sub(available) as u64;
        self.stages.extend(trace.rows.drain(..).take(available));
    }
    pub fn consume(mut self) {
        self.consumed_ns = clock().unwrap();
        TRACE.with(|c| {
            let mut t = c.borrow_mut();
            if t.resource_reads.len() < 512 {
                t.resource_reads.push(self);
            } else {
                t.resource_reads_omitted += 1;
            }
        });
    }
}
pub fn mark(stage: &'static str) {
    if selected() {
        point(stage, TRACE.with(|c| c.borrow().tick));
    }
}
struct Frame {
    tick: u64,
    rows: Vec<Event>,
}
struct Tail {
    score: u64,
    frame: Arc<Frame>,
    previous: Option<Arc<Frame>>,
}
impl Trace {
    fn dependency_wait(&mut self, key: &str, blocked_by: &str, now: u64) {
        let pair = (key.to_owned(), blocked_by.to_owned());
        if let Some(row) = self.dependency_waits.get_mut(&pair) {
            row.last_ns = now;
            row.last_tick = self.tick;
            row.attempts += 1;
        } else if self.dependency_waits.len() < 512 {
            self.dependency_waits.insert(
                pair,
                DependencyWait {
                    key: key.into(),
                    blocked_by: blocked_by.into(),
                    first_tick: self.tick,
                    last_tick: self.tick,
                    first_ns: now,
                    last_ns: now,
                    attempts: 1,
                },
            );
        } else {
            self.dependency_waits_omitted += 1;
        }
    }
    fn push(&mut self, row: Event) {
        let limit = if self.owner == "resource" {
            64
        } else {
            row_limit(scheduling())
        };
        if self.rows.len() < limit {
            self.rows.push(row);
        } else {
            self.omitted += 1;
        }
    }
    fn span(&mut self, row: Event) {
        // Cold installs explain dependency gaps even when their eventual frame
        // is not among the longest 64. Keep them under the existing row limit.
        if tails()
            && self.owner == "render"
            && row.stage != "render.wait"
            && (!row.stage.starts_with("static-") || row.stage == "static-upload.advance")
            && !row.stage.starts_with("startup.")
        {
            if self.frame.len() < FRAME_ROWS {
                self.frame.push(row);
            } else {
                self.omitted += 1;
            }
        } else {
            self.push(row);
        }
    }
    fn finish_frame(&mut self, score: u64) {
        self.frames += 1;
        let frame = Arc::new(Frame {
            tick: self.tick,
            rows: std::mem::take(&mut self.frame),
        });
        static WARMUP: OnceLock<u64> = OnceLock::new();
        let warmup = *WARMUP.get_or_init(|| {
            std::env::var("AI_GAME_PLAYER_TAIL_WARMUP")
                .ok()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(0)
        });
        if frame.tick >= warmup {
            let index = self
                .slow
                .iter()
                .enumerate()
                .min_by_key(|(_, t)| t.score)
                .map(|(i, _)| i);
            if self.slow.len() < TAIL_FRAMES {
                self.slow.push(Tail {
                    score,
                    frame: frame.clone(),
                    previous: self.previous.clone(),
                });
            } else if let Some(i) = index
                && score > self.slow[i].score
            {
                self.slow[i] = Tail {
                    score,
                    frame: frame.clone(),
                    previous: self.previous.clone(),
                };
            }
        }
        self.previous = Some(frame);
        self.present_interval = 0;
    }
}
thread_local! { static TRACE: RefCell<Trace> = RefCell::new(Trace::default()); }
fn record(stage: &'static str, tick: u64, start_ns: u64, end_ns: u64, related_tick: Option<u64>) {
    if !stage_selected(stage) {
        return;
    }
    // Actual timestamped wake spans already identify these events in tails mode.
    if tails() && stage == "window.ready-event" {
        return;
    }
    TRACE.with(|cell| {
        let mut t = cell.borrow_mut();
        if stage == "render.presented" {
            t.present_interval = t
                .last_present
                .map_or(0, |previous| end_ns.saturating_sub(previous));
            t.last_present = Some(end_ns);
        }
        t.push(Event {
            stage,
            tick,
            start_ns,
            end_ns,
            related_tick,
            thread_cycles: None,
            cpu_time_ns: None,
            samples: None,
        });
    });
}
pub fn point(stage: &'static str, tick: u64) {
    if !stage_selected(stage) {
        return;
    }
    // The long scheduling capture keeps only presentation timestamps outside
    // simulation. No per-draw clocks, cycle queries or render preparation spans.
    if scheduling() && stage == "render.presented" {
        let at = EPOCH
            .get_or_init(Instant::now)
            .elapsed()
            .as_nanos()
            .min(u64::MAX as u128) as u64;
        record(stage, tick, at, at, None);
        return;
    }
    if let Some(at) = clock() {
        record(stage, tick, at, at, None);
    }
}
/// Record an already observed boundary on the same monotonic clock.
pub fn at(stage: &'static str, tick: u64, instant: Instant) {
    if !stage_selected(stage) {
        return;
    }
    if selected() {
        let epoch = *EPOCH.get_or_init(Instant::now);
        let at = instant
            .saturating_duration_since(epoch)
            .as_nanos()
            .min(u64::MAX as u128) as u64;
        record(stage, tick, at, at, None);
    }
}
fn runtime_interval_selected(stage: &str) -> bool {
    matches!(
        stage,
        "runtimeAnimation"
            | "runtimePhysics"
            | "animationControllers"
            | "animationWritesPrepare"
            | "animationWriteback"
            | "physicsCommandApply"
            | "physicsCharacterMoves"
            | "physicsSolver"
            | "physicsContacts"
            | "physicsWriteback"
    )
}
/// Actual contiguous checkpoint interval. Per-character/query sums deliberately
/// stay in the cost profile: their synthetic total is not an ETW time interval.
pub fn runtime_interval(stage: &'static str, start: Instant, end: Instant) {
    if waits() || restore() || !runtime_interval_selected(stage) || !selected() {
        return;
    }
    let epoch = *EPOCH.get_or_init(Instant::now);
    let ns = |at: Instant| {
        at.saturating_duration_since(epoch)
            .as_nanos()
            .min(u64::MAX as u128) as u64
    };
    TRACE.with(|cell| {
        let mut t = cell.borrow_mut();
        let tick = t.tick;
        t.push(Event {
            stage,
            tick,
            start_ns: ns(start),
            end_ns: ns(end),
            related_tick: None,
            thread_cycles: None,
            cpu_time_ns: None,
            samples: None,
        });
    });
}
fn scheduling_anchor() -> Option<serde_json::Value> {
    let before = clock()?;
    let os = ai_game_platform_wait::scheduling_clock()?;
    let after = clock()?;
    Some(serde_json::json!({"beforeNs":before,"afterNs":after,
        "qpc":os.counter,"frequency":os.frequency,"threadId":os.thread_id}))
}
pub fn related(stage: &'static str, tick: u64, other: Option<u64>) {
    if let Some(at) = clock() {
        record(stage, tick, at, at, other);
    }
}
fn flush(t: &mut Trace) {
    for (_, row) in std::mem::take(&mut t.sums) {
        t.span(row);
    }
}
pub fn tick(tick: u64) {
    if selected() {
        TRACE.with(|c| {
            let mut t = c.borrow_mut();
            flush(&mut t);
            t.tick = tick;
        });
    }
}
/// Aggregated element costs. `samples` marks noncontiguous intervals; timestamps
/// represent first start + total duration and must not be used as a causal span.
/// Zero-duration operation counts; these are not timed or causal intervals.
pub fn count(stage: &'static str) {
    if waits() || restore() || !selected() {
        return;
    }
    TRACE.with(|cell| {
        let mut t = cell.borrow_mut();
        let tick = t.tick;
        let row = t.sums.entry(stage).or_insert_with(|| {
            let at = EPOCH
                .get_or_init(Instant::now)
                .elapsed()
                .as_nanos()
                .min(u64::MAX as u128) as u64;
            Event {
                stage,
                tick,
                start_ns: at,
                end_ns: at,
                related_tick: None,
                thread_cycles: None,
                cpu_time_ns: None,
                samples: Some(0),
            }
        });
        *row.samples.as_mut().unwrap() += 1;
    });
}
pub struct SumSpan(Span);
pub fn sum_scope(stage: &'static str) -> SumSpan {
    // Long capture keeps per-element wall totals, but avoids a kernel cycle
    // query for every object. Parent stage scopes retain cycle observations.
    SumSpan(if waits() {
        Span {
            stage,
            started: None,
            tick: 0,
            cycles: None,
            cpu_time_ns: None,
        }
    } else {
        begin(stage, !tails())
    })
}
/// Explicitly selected diagnostic boundaries. CPU accounting is coarse; sums
/// are noncontiguous and cannot identify individual preemptions or lock waits.
pub fn sum_cpu_scope(stage: &'static str) -> SumSpan {
    SumSpan(resource_scope(stage))
}
impl Drop for SumSpan {
    fn drop(&mut self) {
        // In waits mode leave Span intact: its Drop records the real invocation
        // interval. A sum's first-start + accumulated-duration is not OS-joinable.
        if waits() {
            return;
        }
        if let Some(start) = self.0.started.take() {
            let end = clock().unwrap();
            let cycles = self.0.cycles.and_then(|a| {
                ai_game_platform_wait::current_thread_cycles().map(|b| b.saturating_sub(a))
            });
            let cpu = self.0.cpu_time_ns.and_then(|a| {
                ai_game_platform_wait::current_thread_cpu_time_ns().and_then(|b| b.checked_sub(a))
            });
            TRACE.with(|cell| {
                let mut t = cell.borrow_mut();
                let row = t.sums.entry(self.0.stage).or_insert(Event {
                    stage: self.0.stage,
                    tick: self.0.tick,
                    start_ns: start,
                    end_ns: start,
                    related_tick: None,
                    thread_cycles: cycles.map(|_| 0),
                    cpu_time_ns: cpu.map(|_| 0),
                    samples: Some(0),
                });
                row.end_ns += end.saturating_sub(start);
                *row.samples.as_mut().unwrap() += 1;
                row.thread_cycles = row.thread_cycles.zip(cycles).map(|(a, b)| a + b);
                row.cpu_time_ns = row.cpu_time_ns.zip(cpu).map(|(a, b)| a + b);
            });
        }
    }
}
pub struct Span {
    stage: &'static str,
    started: Option<u64>,
    tick: u64,
    cycles: Option<u64>,
    cpu_time_ns: Option<u64>,
}
pub fn resource_scope(stage: &'static str) -> Span {
    let mut span = begin(stage, true);
    span.cpu_time_ns = span
        .started
        .and_then(|_| ai_game_platform_wait::current_thread_cpu_time_ns());
    span
}
pub fn scope(stage: &'static str) -> Span {
    begin(stage, true)
}
fn begin(stage: &'static str, cycles: bool) -> Span {
    let started = if stage_selected(stage) { clock() } else { None };
    let tick = if started.is_some() {
        TRACE.with(|c| c.borrow().tick)
    } else {
        0
    };
    Span {
        stage,
        started,
        tick,
        cpu_time_ns: None,
        cycles: started
            .filter(|_| cycles)
            .and_then(|_| ai_game_platform_wait::current_thread_cycles()),
    }
}
impl Drop for Span {
    fn drop(&mut self) {
        if let Some(start) = self.started {
            let cycles = self.cycles.and_then(|a| {
                ai_game_platform_wait::current_thread_cycles().map(|b| b.saturating_sub(a))
            });
            let end = clock().unwrap();
            TRACE.with(|cell| {
                let mut t = cell.borrow_mut();
                let row = Event {
                    stage: self.stage,
                    tick: self.tick,
                    start_ns: start,
                    end_ns: end,
                    related_tick: None,
                    thread_cycles: cycles,
                    cpu_time_ns: self.cpu_time_ns.and_then(|a| {
                        ai_game_platform_wait::current_thread_cpu_time_ns()
                            .and_then(|b| b.checked_sub(a))
                    }),
                    samples: None,
                };
                if tails() && t.owner == "render" && self.stage == "render.frame" {
                    flush(&mut t);
                    // Retain the boundary with the selected frame as well as
                    // the global cadence. A late tail must remain joinable even
                    // when the bounded global record reports truncation.
                    t.span(row.clone());
                    t.push(row);
                    let score = (end - start).max(t.present_interval);
                    t.finish_frame(score);
                } else {
                    t.span(row);
                }
            });
        }
    }
}
pub struct Owner(&'static str, Option<serde_json::Value>);
impl Owner {
    pub fn new(name: &'static str) -> Self {
        if enabled() {
            TRACE.with(|c| c.borrow_mut().owner = name);
        }
        Self(name, scheduling_anchor())
    }
}
impl Drop for Owner {
    fn drop(&mut self) {
        if !selected() && !(scheduling() && self.0 == "render") {
            return;
        }
        let end_anchor = scheduling_anchor();
        let mut t = TRACE.with(|c| {
            let mut t = c.borrow_mut();
            flush(&mut t);
            std::mem::take(&mut *t)
        });
        let selected=t.slow.iter().map(|tail|serde_json::json!({"tick":tail.frame.tick,"scoreNs":tail.score,"previousTick":tail.previous.as_ref().map(|p|p.tick)})).collect::<Vec<_>>();
        let mut retained = std::collections::BTreeSet::new();
        for tail in &t.slow {
            for block in std::iter::once(&tail.frame).chain(tail.previous.iter()) {
                // The same previous frame may be shared by several selected tails.
                if retained.insert(Arc::as_ptr(block) as usize) {
                    t.rows.extend(block.rows.iter().cloned());
                }
            }
        }
        let report = serde_json::json!({"kind":"render-publication-timeline/1","owner":self.0,
        "resourceReads":t.resource_reads,"resourceReadsOmitted":t.resource_reads_omitted,
        "restoreSprites":t.restore_sprites,"restoreSpritesOmitted":t.restore_sprites_omitted,
        "dependencyWaits":t.dependency_waits.values().collect::<Vec<_>>(),"dependencyWaitsOmitted":t.dependency_waits_omitted,
        "resourceCpuClock":"OS-accounted kernel+user ns; accounting resolution may quantize short spans. Cycles are separate and must not be converted to elapsed time. Dependency first/last times bound observed attempts, not a continuous blocking span.",
        "osClock":{"kind":"qpc-bracket/1","processId":std::process::id(),"start":self.1,"end":end_anchor},
        "thread":format!("{:?}",std::thread::current().id()),"omitted":t.omitted,"rows":t.rows,
        "mode":if restore(){"restore"}else if waits(){"waits"}else if scheduling(){"scheduling"}else if simulation_only(){"simulation"}else if tails(){"tails"}else{"full"},"rowLimit":row_limit(scheduling()),"framesObserved":t.frames,"selectedFrames":selected,
        "waitScope":if waits(){Some("Contiguous frame/submission/poll and simulation boundaries only; no per-object sums, resource-job detail or added GPU callbacks. API spans include possible locks, driver work, cleanup, callback dispatch and preemption. OS attribution requires complete ETL coverage. CPU accounts remain coarse; GPU color timestamps do not cover all compute.")}else{None},
        "simulationClock":"planned=accumulated fixed deadline; eligible=not-before including catch-up yield; admitted/step-start/step-end/local-return are distinct actual boundaries. Paused manual steps have no periodic deadline. All share one monotonic epoch; wall spans are not CPU time.",
        "scope":"tails omits the duplicate unversioned window.ready-event point and retains other point/frame/wait boundaries and the 64 slowest render frames plus predecessors; other stage owners retain bounded full rows. Ordinary per-element wall sums omit cycle queries in tails; explicitly selected CPU scopes collect cycles and coarse OS CPU time. Not a gameplay input.",
        "status":if t.omitted==0 && t.restore_sprites_omitted==0{"MEASURED"}else{"TRUNCATED"}});
        // Buffer the bounded record before stderr: Value Display otherwise writes
        // each JSON token separately to an unbuffered Windows pipe at retirement.
        eprintln!(
            "{}",
            serde_json::to_string(&report).expect("bounded diagnostic JSON")
        );
    }
}
/// Callback records its actual dispatch timestamp without locking other owners.
pub struct GpuWait {
    start: u64,
    callback: Arc<AtomicU64>,
    tick: u64,
}
impl GpuWait {
    pub fn start(tick: u64) -> Option<Self> {
        if restore() {
            return None;
        }
        clock().map(|start| Self {
            start,
            tick,
            callback: Arc::new(AtomicU64::new(0)),
        })
    }
    pub fn callback(&self) -> Arc<AtomicU64> {
        self.callback.clone()
    }
    pub fn published(&self) {
        let ready = self.callback.load(Ordering::Acquire);
        let end = clock().unwrap();
        if ready > 0 {
            record(
                "pose.submit-to-map-dispatch",
                self.tick,
                self.start,
                ready,
                None,
            );
            record("pose.map-to-publication", self.tick, ready, end, None);
        }
        point("pose.published", self.tick);
    }
}
pub fn mapped(callback: Option<Arc<AtomicU64>>) {
    if let Some(callback) = callback {
        callback.store(clock().unwrap().max(1), Ordering::Release);
    }
}
/// Private diagnostic payload travels in the actual existing Winit wake event.
/// No synthetic probe thread, extra event or scheduling decision is introduced.
pub struct Wake {
    tick: u64,
    sent: u64,
    stage: &'static str,
}
impl Wake {
    pub fn capture() -> Option<Self> {
        if restore() {
            return None;
        }
        let sent = clock()?;
        TRACE.with(|c| {
            let t = c.borrow();
            Some(Self {
                tick: t.tick,
                sent,
                stage: match t.owner {
                    "preparation" => "window.wake-preparation",
                    "simulation" => "window.wake-simulation",
                    "render" => "window.wake-render",
                    _ => "window.wake-control",
                },
            })
        })
    }
    pub fn received(&self) {
        if let Some(end) = clock() {
            record(self.stage, self.tick, self.sent, end, None);
        }
    }
}
#[cfg(test)]
#[path = "render_restore_timeline_tests.rs"]
mod restore_tests;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wait_selection_keeps_dependencies_not_per_object_costs() {
        for stage in [
            "render.frame",
            "render.resources-upload",
            "render.acquire",
            "render.submit",
            "render.device-poll",
            "simulation.planned",
            "simulation.step-start",
            "simulation.local-return",
            "animation.queue-submit",
            "animation.encoder-finish",
            "animation.readback-poll",
            "animation.readback-callback",
            "instances.queue-submit",
            "controller.queue-submit",
            "pose.published",
        ] {
            assert!(wait_boundary(stage), "missing continuous boundary: {stage}");
        }
        for stage in [
            "animation.semantic-binding",
            "animation.palette-stage",
            "particles.decode",
            "command.mesh-encode",
            "instances.lookup-compare",
            "characterGroundQuery",
        ] {
            assert!(
                !wait_boundary(stage),
                "per-object cost entered wait trace: {stage}"
            );
        }
    }
    #[test]
    #[ignore = "isolated diagnostic process with AI_GAME_PLAYER_RENDER_TIMELINE=waits"]
    fn wait_mode_preserves_separate_submit_intervals_and_bounded_rows() {
        assert!(waits());
        TRACE.with(|c| {
            *c.borrow_mut() = Trace {
                owner: "render",
                tick: 19,
                ..Trace::default()
            }
        });
        {
            let _s = sum_cpu_scope("animation.queue-submit");
        }
        {
            let _s = sum_scope("animation.semantic-binding");
        }
        {
            let _s = sum_cpu_scope("animation.queue-submit");
        }
        count("command.bind-write");
        assert!(ResourceRead::capture("ignored").is_none());
        dependency_wait("ignored", "ignored");
        TRACE.with(|c| {
            let mut t = c.borrow_mut();
            assert_eq!(t.rows.len(), 2);
            assert!(t.sums.is_empty());
            assert!(t.dependency_waits.is_empty());
            assert!(t.rows.iter().all(|r| r.stage == "animation.queue-submit"
                && r.samples.is_none()
                && r.tick == 19));
            assert!(
                t.rows[0].start_ns <= t.rows[0].end_ns && t.rows[0].end_ns <= t.rows[1].start_ns
            );
            assert!(t.rows[1].start_ns <= t.rows[1].end_ns);
            let row = t.rows[1].clone();
            for _ in 2..=LIMIT {
                t.push(row.clone());
            }
            assert_eq!(t.rows.len(), LIMIT);
            assert_eq!(t.omitted, 1);
            *t = Trace::default();
        });
    }
    #[test]
    fn resource_dependency_diagnostics_merge_and_cap_without_owning_jobs() {
        let mut trace = Trace::default();
        trace.tick = 7;
        trace.dependency_wait("new", "busy", 10);
        trace.tick = 9;
        trace.dependency_wait("new", "busy", 30);
        let row = trace.dependency_waits.values().next().unwrap();
        assert_eq!(
            (
                row.first_tick,
                row.last_tick,
                row.first_ns,
                row.last_ns,
                row.attempts
            ),
            (7, 9, 10, 30, 2)
        );
        for i in 0..512 {
            trace.dependency_wait(&format!("key:{i}"), "busy", 40);
        }
        assert_eq!(trace.dependency_waits.len(), 512);
        assert_eq!(trace.dependency_waits_omitted, 1);
        assert!(trace.resource_reads.is_empty());
    }
    #[test]
    fn cold_job_substages_have_independent_bounded_storage() {
        let mut trace = Trace {
            owner: "resource",
            ..Trace::default()
        };
        for tick in 0..70 {
            trace.push(Event {
                stage: "cold",
                tick,
                start_ns: tick,
                end_ns: tick + 1,
                related_tick: None,
                thread_cycles: None,
                cpu_time_ns: None,
                samples: None,
            });
        }
        assert_eq!(trace.rows.len(), 64);
        assert_eq!(trace.omitted, 6);
        assert_eq!(trace.rows.last().unwrap().tick, 63);
        assert!(trace.frame.is_empty());
    }
    #[test]
    fn os_join_uses_contiguous_checkpoints_and_excludes_aggregated_queries() {
        for stage in [
            "runtimeAnimation",
            "runtimePhysics",
            "animationWriteback",
            "physicsCharacterMoves",
        ] {
            assert!(runtime_interval_selected(stage));
        }
        for stage in [
            "characterMoveShape",
            "characterGroundQuery",
            "characterMotionCast",
            "runtimeBegin",
        ] {
            assert!(!runtime_interval_selected(stage));
        }
    }
    #[test]
    fn simulation_selection_excludes_other_owners_without_changing_full_capture() {
        for owner in ["", "simulation", "preparation", "interaction", "render"] {
            assert!(owner_selected(false, owner));
            assert_eq!(owner_selected(true, owner), owner == "simulation");
        }
    }
    #[test]
    fn tail_selection_keeps_late_anomalies_and_predecessors_with_fixed_capacity() {
        let mut trace = Trace::default();
        for tick in 1..=1000 {
            trace.tick = tick;
            trace.frame.push(Event {
                stage: "test",
                tick,
                start_ns: tick,
                end_ns: tick + 1,
                related_tick: None,
                thread_cycles: None,
                cpu_time_ns: None,
                samples: None,
            });
            trace.finish_frame(if tick == 999 { 10000 } else { tick });
            assert!(trace.slow.len() <= TAIL_FRAMES);
        }
        assert_eq!(trace.frames, 1000);
        assert_eq!(trace.slow.len(), TAIL_FRAMES);
        let late = trace.slow.iter().find(|t| t.frame.tick == 999).unwrap();
        assert_eq!(late.previous.as_ref().unwrap().tick, 998);
        assert_eq!(late.frame.rows[0].tick, 999);
        assert!(trace.slow.iter().all(|t| t.frame.rows.len() == 1));
    }
    #[test]
    #[ignore = "requires AI_GAME_PLAYER_RENDER_TIMELINE=tails"]
    fn tail_upload_polling_keeps_late_frame_boundaries_without_global_flooding() {
        assert!(tails());
        let mut trace = Trace::default();
        trace.owner = "render";
        for tick in 1..=5000 {
            trace.tick = tick;
            for (stage, samples) in [("static-upload.advance", Some(500)), ("render.frame", None)] {
                trace.span(Event {
                    stage,
                    tick,
                    start_ns: tick * 1000,
                    end_ns: tick * 1000 + 100,
                    related_tick: None,
                    thread_cycles: None,
                    cpu_time_ns: None,
                    samples,
                });
            }
            trace.finish_frame(if tick == 4999 { 10000 } else { 100 });
        }
        assert_eq!(trace.frames, 5000);
        assert_eq!(trace.omitted, 0);
        assert!(trace.rows.is_empty());
        assert_eq!(trace.slow.len(), TAIL_FRAMES);
        let late = trace.slow.iter().find(|t| t.frame.tick == 4999).unwrap();
        for frame in [&late.frame, late.previous.as_ref().unwrap()] {
            assert_eq!(frame.rows.len(), 2);
            assert_eq!(frame.rows[0].samples, Some(500));
            assert_eq!(frame.rows[1].stage, "render.frame");
        }
    }
    #[test]
    fn record_cap_and_pose_identity_preserve_bounded_diagnosis() {
        for i in 0..LIMIT + 1 {
            record("test", i as u64, 10, 20, Some(7));
        }
        let t = TRACE.with(|c| {
            let mut t = c.borrow_mut();
            flush(&mut t);
            std::mem::take(&mut *t)
        });
        assert_eq!(t.rows.len(), LIMIT);
        assert_eq!(t.omitted, 1);
        assert_eq!(t.rows[0].related_tick, Some(7));
        assert_eq!(t.rows[LIMIT - 1].tick, (LIMIT - 1) as u64);
        assert!(t.rows.iter().all(|r| r.start_ns <= r.end_ns));
    }
    #[test]
    fn long_scheduling_capture_has_explicit_finite_limit() {
        assert_eq!(row_limit(false), 131_072);
        assert_eq!(row_limit(true), 524_288);
        assert!(!owner_selected(true, "render"));
        assert!(owner_selected(true, "simulation"));
    }
}

pub(crate) use ai_game_platform_wait::device_section;
