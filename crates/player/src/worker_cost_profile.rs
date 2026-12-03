//! Private, default-off observation. No measured clock enters execution state.
use serde_json::{Value, json};
use std::time::{Duration, Instant};

pub(crate) enum Stage {
    Step,
    Snapshot,
    Controller,
    OutputAdmission,
}
use ai_game_presentation::observation::steps::{StepPhase,StepTimings};
#[derive(Default)]
struct Costs {
    step: Duration,
    snapshot: Duration,
    controller: Duration,
    calls: [u64; 3],
    output_admission: Duration,
    started: Option<Instant>,
    phases: StepTimings,
    processor_start: Option<(u16, u8)>,
    processor_end: Option<(u16, u8)>,
}
pub(crate) struct Trace {
    limit: usize,
    rows: Vec<Value>,
    omitted: u64,
    current: Option<(String, String, u64, Costs)>,
}
pub(crate) struct Optional(Option<Trace>);
impl Optional {
    pub(crate) fn enabled(&self) -> bool {
        self.0.is_some()
    }
    pub(crate) fn from_environment() -> Result<Self, String> {
        Self::selected(
            std::env::var("AI_GAME_PLAYER_WORKER_PROFILE")
                .ok()
                .as_deref(),
        )
    }
    fn selected(value: Option<&str>) -> Result<Self, String> {
        crate::presentation_observation::install();
        Ok(Self(match value {
            None => None,
            Some(value) => {
                let (value, maximum) = value
                    .strip_prefix("long:")
                    .map_or((value, 3600), |v| (v, 12_000));
                let limit = value
                    .parse::<usize>()
                    .ok()
                    .filter(|n| (1..=maximum).contains(n))
                    .ok_or("NATIVE_WORKER_PROFILE_SELECTION_INVALID")?;
                Some(Trace {
                    limit,
                    rows: Vec::new(),
                    omitted: 0,
                    current: None,
                })
            }
        }))
    }
    pub(crate) fn begin(&mut self, session: &str, revision: &str, tick: u64) {
        if let Some(trace) = &mut self.0 {
            trace.current = Some((
                session.into(),
                revision.into(),
                tick,
                Costs {
                    started: Some(Instant::now()),
                    ..Costs::default()
                },
            ));
        }
    }
    pub(crate) fn measure<T>(&mut self, stage: Stage, run: impl FnOnce() -> T) -> T {
        let Some(trace) = &mut self.0 else {
            return run();
        };
        let started = Instant::now();
        let result = run();
        let cost = started.elapsed();
        if let Some((_, _, _, c)) = &mut trace.current {
            let (duration, index) = match stage {
                Stage::Step => (&mut c.step, Some(0)),
                Stage::Snapshot => (&mut c.snapshot, Some(1)),
                Stage::Controller => (&mut c.controller, Some(2)),
                Stage::OutputAdmission => (&mut c.output_admission, None),
            };
            *duration += cost;
            if let Some(index) = index {
                c.calls[index] += 1;
            }
        }
        result
    }
    pub(crate) fn measure_step<T>(&mut self, run: impl FnOnce(&mut StepTimings) -> T) -> T {
        let enabled = self.0.is_some();
        let mut phases = StepTimings::default();
        let processor_start = enabled
            .then(ai_game_platform_wait::current_processor)
            .flatten();
        let result = self.measure(Stage::Step, || {
            if enabled {
                phases = StepTimings::observed(true);
            }
            run(&mut phases)
        });
        let processor_end = enabled
            .then(ai_game_platform_wait::current_processor)
            .flatten();
        if let Some(trace) = &mut self.0 {
            if let Some((_, _, _, costs)) = &mut trace.current {
                costs.phases = phases;
                costs.processor_start = processor_start;
                costs.processor_end = processor_end;
            }
        }
        result
    }
    pub(crate) fn finish(&mut self, session: &str, revision: &str, tick: u64, success: bool) {
        if let Some(trace) = &mut self.0 {
            if let Some((before_session, before_revision, before_tick, c)) = trace.current.take() {
                let total = c.started.map_or(Duration::ZERO, |v| v.elapsed());
                if trace.rows.len() < trace.limit {
                    trace.rows.push(json!({"beforeSession":before_session,"beforeRevision":before_revision,"beforeTick":before_tick,
                "session":session,"revision":revision,"tick":tick,"status":if success{"completed"}else{"failed"},
                "stepMs":c.step.as_secs_f64()*1000.,"snapshotMs":c.snapshot.as_secs_f64()*1000.,"controllerMs":c.controller.as_secs_f64()*1000.,"calls":c.calls,
                "processorStart":c.processor_start,"processorEnd":c.processor_end,
                "stepPhases":c.phases.report(),"preparationDetails":c.phases.detail_report(),"stepResidualMs":c.step.saturating_sub(c.phases.total()).as_secs_f64()*1000.,
                "outputAdmissionMs":c.output_admission.as_secs_f64()*1000.,"workerTotalMs":total.as_secs_f64()*1000.,
                "workerResidualMs":total.saturating_sub(c.step+c.snapshot+c.controller+c.output_admission).as_secs_f64()*1000.}));
                } else {
                    trace.omitted += 1;
                }
            }
        }
    }
    fn report(&self) -> Option<Value> {
        self.0.as_ref().map(|trace|json!({"version":"native-worker-cost-profile/1","status":if trace.omitted==0&&trace.current.is_none(){"MEASURED"}else{"TRUNCATED"},
        "rows":trace.rows,"omittedTicks":trace.omitted,"pending":trace.current.is_some(),"scope":"Actual worker wall spans and optional same-thread cycles; cycle counts are not elapsed time. Processor endpoints are [group,index] observations, not affinity or proof of uninterrupted residency. Excludes channel waits, main/render CPU and OS process CPU. Default-off observation; not authority or performance acceptance."}))
    }
}
impl Drop for Optional {
    fn drop(&mut self) {
        if let Some(report) = self.report() {
            // Buffer the bounded trace before writing to the Windows pipe.
            // Formatting Value directly issues a write for every JSON token and
            // can hold retirement behind diagnostic output on a slower core.
            eprintln!(
                "{}",
                serde_json::to_string(&report).expect("bounded worker profile JSON")
            );
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn explicit_long_capture_preserves_default_limit_and_remains_bounded() {
        assert!(super::Optional::selected(Some("3601")).is_err());
        assert!(super::Optional::selected(Some("long:12000")).is_ok());
        for value in ["long:0", "long:12001", "long:-1", "long:unknown"] {
            assert!(super::Optional::selected(Some(value)).is_err());
        }
    }
    use super::*;
    #[test]
    fn processor_observation_is_optional_and_does_not_change_step_outcome() {
        let mut trace = Optional::selected(Some("1")).unwrap();
        trace.begin("s", "r", 0);
        let result: Result<(), &str> = trace.measure_step(|_| Err("original"));
        assert_eq!(result, Err("original"));
        trace.finish("s", "r", 0, false);
        let row = &trace.report().unwrap()["rows"][0];
        for key in ["processorStart", "processorEnd"] {
            if cfg!(windows) {
                assert_eq!(row[key].as_array().unwrap().len(), 2);
            } else {
                assert!(row[key].is_null());
            }
        }
        assert_eq!(row["status"], "failed");
    }
    #[test]
    fn nested_character_observation_keeps_parent_and_disabled_boundaries() {
        let mut off = StepTimings::default();
        off.runtime_checkpoint("+characterMoveShape");
        assert!(off.nested.is_empty());
        let mut t = StepTimings::observed(true);
        t.runtime_checkpoint("runtimeBegin");
        let parent = t.detail_last;
        for _ in 0..2 {
            t.runtime_checkpoint("+characterMoveShape");
            t.runtime_checkpoint("+characterGroundQuery");
            t.runtime_checkpoint("-characterGroundQuery");
            t.runtime_checkpoint("-characterMoveShape");
        }
        assert_eq!(t.detail_last, parent);
        t.runtime_checkpoint("physicsCharacterMoves");
        assert!(t.nested.is_empty());
        assert_eq!(t.details["characterGroundQuery"].1, 2);
        assert!(t.details["physicsCharacterMoves"].0 >= t.details["characterMoveShape"].0);
        assert!(t.details["characterMoveShape"].0 >= t.details["characterGroundQuery"].0);
    }
    #[test]
    fn sequential_phases_preserve_failure_and_do_not_hide_residual_time() {
        let mut off = Optional::selected(None).unwrap();
        let value = off.measure_step(|phases| {
            phases.mark(StepPhase::Input, 2);
            assert!(phases.last.is_none());
            assert_eq!(phases.units, [0; 10]);
            13
        });
        assert_eq!(value, 13);
        let mut trace = Optional::selected(Some("2")).unwrap();
        trace.begin("session:a", "rev", 0);
        let result: Result<(), &str> = trace.measure_step(|phases| {
            phases.mark(StepPhase::Input, 2);
            phases.mark(StepPhase::Runtime, 1);
            Err("original failure")
        });
        assert_eq!(result, Err("original failure"));
        trace.measure(Stage::OutputAdmission, || ());
        trace.finish("session:a", "rev", 0, false);
        let report = trace.report().unwrap();
        let row = &report["rows"][0];
        assert_eq!(row["status"], "failed");
        assert_eq!(row["stepPhases"]["inputAdmission"]["units"], 2);
        assert_eq!(row["stepPhases"]["poseSampling"]["units"], 0);
        let sum: f64 = row["stepPhases"]
            .as_object()
            .unwrap()
            .values()
            .map(|p| p["ms"].as_f64().unwrap())
            .sum();
        assert!(
            (sum + row["stepResidualMs"].as_f64().unwrap() - row["stepMs"].as_f64().unwrap()).abs()
                < 1e-6
        );
        let measured: f64 = [
            "stepMs",
            "snapshotMs",
            "controllerMs",
            "outputAdmissionMs",
            "workerResidualMs",
        ]
        .iter()
        .map(|k| row[*k].as_f64().unwrap())
        .sum();
        assert!((measured - row["workerTotalMs"].as_f64().unwrap()).abs() < 1e-6);
    }
    #[test]
    fn off_selection_result_errors_and_capacity_are_explicit() {
        let mut off = Optional::selected(None).unwrap();
        off.begin("session:a", "rev", 0);
        assert_eq!(off.measure(Stage::Step, || 17), 17);
        off.finish("session:a", "rev", 1, true);
        assert!(off.report().is_none());
        for value in ["0", "3601", "-1", "unknown"] {
            assert!(Optional::selected(Some(value)).is_err());
        }
        let mut trace = Optional::selected(Some("1")).unwrap();
        trace.begin("session:a", "old", 0);
        let result: Result<(), &str> = trace.measure(Stage::Step, || Err("failure"));
        assert_eq!(result, Err("failure"));
        trace.measure(Stage::Snapshot, || ());
        trace.measure(Stage::Controller, || ());
        trace.finish("session:b", "new", 1, false);
        let report = trace.report().unwrap();
        assert_eq!(report["status"], "MEASURED");
        assert_eq!(report["rows"][0]["calls"], json!([1, 1, 1]));
        assert_eq!(report["rows"][0]["status"], "failed");
        assert_eq!(report["rows"][0]["beforeSession"], "session:a");
        assert_eq!(report["rows"][0]["session"], "session:b");
        for key in ["stepMs", "snapshotMs", "controllerMs"] {
            assert!(report["rows"][0][key].as_f64().unwrap() >= 0.);
        }
        trace.begin("session:b", "new", 1);
        trace.finish("session:b", "new", 2, true);
        let report = trace.report().unwrap();
        assert_eq!(report["status"], "TRUNCATED");
        assert_eq!(report["omittedTicks"], 1);
        assert_eq!(report["rows"].as_array().unwrap().len(), 1);
    }
}

/// Join explicit runtime and visual counters only for the existing observation DTO.
/// No projection state or world is duplicated by this diagnostic adapter.
pub(crate) fn presentation_work(
    session: &ai_game_runtime::execution::WorldRuntime,
    visual: &crate::projection::Projection,
) -> serde_json::Value {
    let (converted, packets) = visual.work();
    serde_json::json!({"moduleCompilations":session.work().module_compilations,"systemCalls":session.work().system_calls,"activityFixedSkips":session.work().activity_fixed_skips,"physics":session.backend_work().physics,"navigationResidency":session.backend_work().navigation_residency,"convertedObjects":converted,"posePacketMaterializations":packets})
}
