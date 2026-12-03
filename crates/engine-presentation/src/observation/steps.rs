use serde_json::{Value,json};
use std::time::{Duration,Instant};
#[derive(Clone, Copy)]
pub enum StepPhase {
    Input,
    Runtime,
    Delta,
    Conversion,
    Presentation,
    PoseRequests,
    PoseSampling,
    PoseAdmission,
    PoseCapture,
    DisplayCapture,
}
const PHASE_NAMES: [&str; 10] = [
    "inputAdmission",
    "runtimeExecution",
    "projectionDelta",
    "displayConversion",
    "cameraLodUiAudio",
    "poseRequests",
    "poseSampling",
    "poseAdmission",
    "poseCapture",
    "displayCapture",
];
/// Sequential checkpoints. A disabled timer never reads the wall clock.
#[derive(Default)]
pub struct StepTimings {
    #[cfg(not(feature = "inspection"))]
    last: Option<Instant>,
    #[cfg(feature = "inspection")]
    pub last: Option<Instant>,
    #[cfg(not(feature = "inspection"))]
    durations: [Duration; 10],
    #[cfg(feature = "inspection")]
    pub durations: [Duration; 10],
    #[cfg(not(feature = "inspection"))]
    units: [usize; 10],
    #[cfg(feature = "inspection")]
    pub units: [usize; 10],
    #[cfg(not(feature = "inspection"))]
    detail_last: Option<Instant>,
    #[cfg(feature = "inspection")]
    pub detail_last: Option<Instant>,
    runtime_last: Option<(Instant, Option<u64>)>,
    detail_cycles: Option<u64>,
    #[cfg(not(feature = "inspection"))]
    nested: Vec<(&'static str, Instant, Option<u64>)>,
    #[cfg(feature = "inspection")]
    pub nested: Vec<(&'static str, Instant, Option<u64>)>,
    cycles: std::collections::BTreeMap<&'static str, u64>,
    #[cfg(not(feature = "inspection"))]
    details: std::collections::BTreeMap<&'static str, (Duration, usize)>,
    #[cfg(feature = "inspection")]
    pub details: std::collections::BTreeMap<&'static str, (Duration, usize)>,
}
impl StepTimings {
    pub fn enabled(&self) -> bool {
        self.last.is_some()
    }
    pub fn observed(enabled: bool) -> Self {
        Self {
            last: enabled.then(Instant::now),
            ..Self::default()
        }
    }
    pub fn details(&self) -> Value {
        self.detail_report()
    }
    pub fn detail_begin(&mut self) {
        self.detail_last = self.last.map(|_| Instant::now());
        self.detail_cycles = self
            .last
            .and_then(|_| crate::observation::cycles());
    }
    pub fn runtime_checkpoint(&mut self, name: &'static str) {
        if !self.enabled() {
            return;
        }
        let now = Instant::now();
        let cycles = crate::observation::cycles();
        if let Some(stage) = name.strip_prefix('+') {
            self.nested.push((stage, now, cycles));
            return;
        }
        if let Some(stage) = name.strip_prefix('-') {
            if let Some((before, last, previous)) = self.nested.pop() {
                debug_assert_eq!(before, stage);
                let e = self.details.entry(stage).or_default();
                e.0 += now.duration_since(last);
                e.1 += 1;
                if let (Some(a), Some(b)) = (previous, cycles) {
                    *self.cycles.entry(stage).or_default() += b.saturating_sub(a);
                }
            }
            return;
        }
        if name == "runtimeBegin" {
            self.runtime_last = Some((now, cycles));
        } else if name.starts_with("runtime") {
            if let Some((last, previous)) = self.runtime_last.replace((now, cycles)) {
                ai_game_rendering::render_timeline::runtime_interval(name, last, now);
                let e = self.details.entry(name).or_default();
                e.0 += now.duration_since(last);
                e.1 += 1;
                if let (Some(a), Some(b)) = (previous, cycles) {
                    *self.cycles.entry(name).or_default() += b.saturating_sub(a);
                }
            }
        } else {
            self.detail_checkpoint(name, 1);
            return;
        }
        self.detail_last = Some(now);
        self.detail_cycles = cycles;
    }
    pub fn detail_checkpoint(&mut self, name: &'static str, units: usize) {
        if let Some(last) = self.detail_last {
            let now = Instant::now();
            let entry = self.details.entry(name).or_default();
            entry.0 += now.duration_since(last);
            entry.1 += units;
            self.detail_last = Some(now);
            ai_game_rendering::render_timeline::runtime_interval(name, last, now);
            let cycles = crate::observation::cycles();
            if let (Some(a), Some(b)) = (self.detail_cycles, cycles) {
                *self.cycles.entry(name).or_default() += b.saturating_sub(a);
            }
            self.detail_cycles = cycles;
        }
    }
    pub fn detail_report(&self) -> Value {
        Value::Object(self.details.iter().map(|(k,(d,n))|((*k).into(),json!({"ms":d.as_secs_f64()*1000.,"units":n,"threadCycles":self.cycles.get(k)}))).collect())
    }

    pub fn mark(&mut self, phase: StepPhase, units: usize) {
        if let Some(last) = self.last {
            let now = Instant::now();
            let index = phase as usize;
            self.durations[index] += now.duration_since(last);
            self.units[index] += units;
            self.last = Some(now);
        }
    }
    pub fn total(&self) -> Duration {
        self.durations.iter().sum()
    }
    pub fn report(&self) -> Value {
        Value::Object(PHASE_NAMES.iter().enumerate().map(|(i, name)|
            ((*name).into(), json!({"ms": self.durations[i].as_secs_f64()*1000., "units": self.units[i]}))).collect())
    }
}
