//! Opt-in observed CPU accounting. Idle time is never an input to this ledger.
use serde::Serialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, time::Duration};

pub(crate) fn selected_limit(value: Option<&std::ffi::OsStr>) -> Result<u32, String> {
    value
        .and_then(|v| v.to_str()?.parse::<u32>().ok())
        .filter(|v| (1..=32768).contains(v))
        .ok_or_else(|| "--profile-frames requires 1..32768 presentations".into())
}

// A collection watchdog is separate from the unchanged frame-time budget.
// 600 warmup + 3600 measured frames already need 70 seconds at 60 Hz.
pub(crate) fn window_timeout(profile_selected: bool) -> Duration {
    Duration::from_secs(if profile_selected { 180 } else { 30 })
}

pub(crate) enum Outcome {
    Deferred,
    Presented { sampled: bool, capture: bool },
    Discarded(&'static str),
}

#[derive(Default)]
struct Pending {
    cpu: Duration,
    callbacks: u64,
    deferred: u64,
    first_tick: Option<u64>,
    last_tick: Option<u64>,
}

#[derive(Default)]
struct UnretainedUnsampled {
    cpu: Duration,
    presentations: u64,
    callbacks: u64,
    deferred: u64,
    first_tick: Option<u64>,
    last_tick: Option<u64>,
    first_scope: Option<u64>,
    last_scope: Option<u64>,
}

pub(crate) struct Profile<S> {
    source: Option<S>,
    generation: Option<u64>,
    scope_epoch: u64,
    bound: bool,
    pending: Pending,
    total_cpu: Duration,
    total_callbacks: u64,
    completed_cpu: Duration,
    discarded_cpu: Duration,
    completed: u64,
    discarded: u64,
    rows: Vec<Value>,
    retained_sampled: usize,
    retained_unsampled: usize,
    unretained_unsampled: UnretainedUnsampled,
    discards: Vec<Value>,
    boundaries: BTreeMap<&'static str, u64>,
    row_limit: usize,
    truncated: bool,
    observation_sequence: u64,
    observation: Option<Value>,
}

impl<S: Clone + PartialEq + Serialize> Profile<S> {
    pub(crate) fn new(limit: u32) -> Self {
        Self {
            source: None,
            generation: None,
            scope_epoch: 0,
            bound: false,
            pending: Pending::default(),
            total_cpu: Duration::ZERO,
            total_callbacks: 0,
            completed_cpu: Duration::ZERO,
            discarded_cpu: Duration::ZERO,
            completed: 0,
            discarded: 0,
            rows: Vec::new(),
            retained_sampled: 0,
            retained_unsampled: 0,
            unretained_unsampled: UnretainedUnsampled::default(),
            discards: Vec::new(),
            boundaries: BTreeMap::new(),
            row_limit: limit.min(32768) as usize + 64,
            truncated: false,
            observation_sequence: 0,
            observation: None,
        }
    }

    pub(crate) fn bind(&mut self, source: Option<&S>, generation: Option<u64>) {
        if !self.bound || self.source.as_ref() != source || self.generation != generation {
            if self.bound {
                self.boundary(if self.source.as_ref() != source {
                    "source-replaced"
                } else {
                    "device-generation-changed"
                });
            }
            self.source = source.cloned();
            self.generation = generation;
            self.scope_epoch += 1;
            self.bound = true;
        }
    }

    /// Allocated before rendering, then copied to the GPU submission and the
    /// present event. Failed/deferred attempts never recycle an identity.
    pub(crate) fn begin_observation(&mut self, tick: u64, project_id: &str) -> Value {
        self.begin_observation_at(tick, project_id, None)
    }

    pub(crate) fn begin_observation_at(
        &mut self,
        tick: u64,
        project_id: &str,
        frontier: Option<u64>,
    ) -> Value {
        self.observation_sequence += 1;
        let mut observation = json!({
            "id":format!("player-pass:{}", self.observation_sequence),
            "source":self.source,"projectId":project_id,"scopeEpoch":self.scope_epoch,
            "deviceGeneration":self.generation,"tick":tick
        });
        if let Some(frontier) = frontier {
            observation["committedThrough"] = json!(frontier);
        }
        self.observation = Some(observation.clone());
        observation
    }

    pub(crate) fn record(&mut self, cpu: Duration, tick: u64, outcome: Outcome) {
        let observation = self.observation.take();
        self.total_cpu += cpu;
        self.total_callbacks += 1;
        self.pending.cpu += cpu;
        self.pending.callbacks += 1;
        self.pending.first_tick.get_or_insert(tick);
        self.pending.last_tick = Some(tick);
        match outcome {
            Outcome::Deferred => self.pending.deferred += 1,
            Outcome::Presented { sampled, capture } => {
                self.completed += 1;
                self.completed_cpu += self.pending.cpu;
                if (sampled && self.retained_sampled < self.row_limit)
                    || (!sampled && self.retained_unsampled < 64)
                {
                    if sampled {
                        self.retained_sampled += 1;
                    } else {
                        self.retained_unsampled += 1;
                    }
                    self.rows.push(json!({
                        "presentation":self.completed,"tick":tick,"sampled":sampled,"capture":capture,
                        "scopeEpoch":self.scope_epoch,"source":self.source,"deviceGeneration":self.generation,
                        "observation":observation,
                        "firstObservedTick":self.pending.first_tick,"lastObservedTick":self.pending.last_tick,
                        "hostCompletePresentationMs":self.pending.cpu.as_secs_f64()*1000.,
                        "hostCallbacks":self.pending.callbacks,"hostDeferredCallbacks":self.pending.deferred
                    }));
                } else if sampled {
                    self.truncated = true;
                } else {
                    let aggregate = &mut self.unretained_unsampled;
                    aggregate.cpu += self.pending.cpu;
                    aggregate.presentations += 1;
                    aggregate.callbacks += self.pending.callbacks;
                    aggregate.deferred += self.pending.deferred;
                    aggregate
                        .first_tick
                        .get_or_insert(self.pending.first_tick.unwrap());
                    aggregate.last_tick = self.pending.last_tick;
                    aggregate.first_scope.get_or_insert(self.scope_epoch);
                    aggregate.last_scope = Some(self.scope_epoch);
                }
                self.pending = Pending::default();
            }
            Outcome::Discarded(reason) => self.boundary(reason),
        }
    }

    pub(crate) fn boundary(&mut self, reason: &'static str) {
        *self.boundaries.entry(reason).or_default() += 1;
        if self.pending.callbacks == 0 {
            return;
        }
        self.discarded += 1;
        self.discarded_cpu += self.pending.cpu;
        if self.discards.len() < 128 {
            self.discards.push(json!({"reason":reason,"scopeEpoch":self.scope_epoch,
                "source":self.source,"deviceGeneration":self.generation,
                "firstObservedTick":self.pending.first_tick,"lastObservedTick":self.pending.last_tick,
                "observedCpuMs":self.pending.cpu.as_secs_f64()*1000.,
                "observedCallbacks":self.pending.callbacks,"deferredCallbacks":self.pending.deferred}));
        } else {
            self.truncated = true;
        }
        self.pending = Pending::default();
    }

    pub(crate) fn report(&self) -> Value {
        json!({"version":"player-complete-frame-profile/1","status":if self.truncated{"TRUNCATED"}else{"MEASURED"},
            "rows":self.rows,"discards":self.discards,"boundaries":self.boundaries,
            "completedPresentations":self.completed,"discardedIntervals":self.discarded,
            "observedCallbacks":self.total_callbacks,"observedCpuMs":self.total_cpu.as_secs_f64()*1000.,
            "completedCpuMs":self.completed_cpu.as_secs_f64()*1000.,"discardedCpuMs":self.discarded_cpu.as_secs_f64()*1000.,
            "pendingCpuMs":self.pending.cpu.as_secs_f64()*1000.,"pendingCallbacks":self.pending.callbacks,
            "unretainedUnsampled":{"presentations":self.unretained_unsampled.presentations,
                "observedCpuMs":self.unretained_unsampled.cpu.as_secs_f64()*1000.,
                "observedCallbacks":self.unretained_unsampled.callbacks,"deferredCallbacks":self.unretained_unsampled.deferred,
                "firstObservedTick":self.unretained_unsampled.first_tick,"lastObservedTick":self.unretained_unsampled.last_tick,
                "firstScopeEpoch":self.unretained_unsampled.first_scope,"lastScopeEpoch":self.unretained_unsampled.last_scope,
                "scope":"Additional unsampled presentations beyond64 details retain all observed CPU/callback costs as a bounded aggregate. These are not successful sampled budget rows or unmeasured zero."},
            "scope":"Opt-in observed host execution includes window frame admission plus render-owner preparation, device Poll, rendering and acquire/present (or the equivalent synchronous path). All observed pending costs join the next successful presentation in the same source/device scope even when committed Tick advances. Idle/queue/await gaps are excluded and render-owner queue maxima are reported separately; startup, capture and discarded costs are explicit. Main GPU, window worker/simulation CPU, input latency, physical pixels and stable FPS are separate."})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn qualification_window_selection_and_watchdog_are_bounded() {
        for n in [1, 120, 3600, 3601, 4200, 4201, 32768] {
            assert_eq!(
                selected_limit(Some(std::ffi::OsStr::new(&n.to_string()))),
                Ok(n)
            );
        }
        for value in ["0", "32769", "-1", "4294967296", "1.0", "invalid", ""] {
            assert!(selected_limit(Some(std::ffi::OsStr::new(value))).is_err());
        }
        assert!(selected_limit(None).is_err());
        assert_eq!(window_timeout(false), Duration::from_secs(30));
        assert_eq!(window_timeout(true), Duration::from_secs(180));
    }
    #[test]
    fn qualification_window_retains_warmup_and_measurement_then_explicit_overflow() {
        let mut p = Profile::new(4200);
        p.bind(Some(&"source:qualification"), Some(1));
        for i in 0..4200 {
            p.begin_observation(i / 2, "fixture");
            p.record(
                us(1),
                i / 2,
                Outcome::Presented {
                    sampled: true,
                    capture: false,
                },
            );
        }
        let r = p.report();
        assert_eq!(r["status"], "MEASURED");
        let rows = r["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 4200);
        for (i, row) in rows.iter().enumerate() {
            assert_eq!(row["presentation"], i + 1);
            assert_eq!(row["tick"], i / 2);
            assert_eq!(row["observation"]["id"], format!("player-pass:{}", i + 1));
        }
        // Preserve the existing bounded 64-row slack, then fail explicitly.
        for i in 4200..4265 {
            p.record(
                us(1),
                i,
                Outcome::Presented {
                    sampled: true,
                    capture: false,
                },
            );
        }
        let r = p.report();
        assert_eq!(r["status"], "TRUNCATED");
        assert_eq!(r["rows"].as_array().unwrap().len(), 4264);
        assert_eq!(r["completedPresentations"], 4265);
    }
    #[test]
    fn expanded_window_keeps_all_presentations_and_explicit_overflow() {
        let mut p = Profile::new(32768);
        p.bind(Some(&"source:expanded-qualification"), Some(1));
        for i in 0..32768 {
            p.begin_observation(i / 4, "fixture");
            p.record(us(1), i / 4, Outcome::Presented { sampled: true, capture: false });
        }
        let r = p.report();
        assert_eq!(r["status"], "MEASURED");
        let rows = r["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 32768);
        for (i, row) in rows.iter().enumerate() {
            assert_eq!(row["presentation"], i + 1);
            assert_eq!(row["tick"], i / 4);
            assert_eq!(row["observation"]["id"], format!("player-pass:{}", i + 1));
        }
        for i in 32768..32833 {
            p.record(us(1), i, Outcome::Presented { sampled: true, capture: false });
        }
        let r = p.report();
        assert_eq!(r["status"], "TRUNCATED");
        assert_eq!(r["rows"].as_array().unwrap().len(), 32832);
        assert_eq!(r["completedPresentations"], 32833);
    }
    #[test]
    fn independent_frontier_stays_with_the_presented_observation() {
        let mut p = Profile::new(3);
        p.bind(Some(&"source:a"), Some(1));
        for (tick, frontier) in [(1, 2), (1, 4), (4, 5)] {
            let observed = p.begin_observation_at(tick, "fixture", Some(frontier));
            p.record(
                us(1),
                tick,
                Outcome::Presented {
                    sampled: true,
                    capture: false,
                },
            );
            assert_eq!(
                p.report()["rows"].as_array().unwrap().last().unwrap()["observation"],
                observed
            );
            assert_eq!(observed["committedThrough"], frontier);
        }
    }
    #[test]
    fn observation_identity_is_shared_and_never_reused_across_deferred_or_new_device() {
        let mut p = Profile::new(2);
        p.bind(Some(&"source:a"), Some(1));
        let deferred = p.begin_observation(1, "fixture");
        p.record(Duration::ZERO, 1, Outcome::Deferred);
        let first = p.begin_observation(2, "fixture");
        p.record(
            Duration::ZERO,
            2,
            Outcome::Presented {
                sampled: true,
                capture: false,
            },
        );
        p.bind(Some(&"source:b"), Some(2));
        let second = p.begin_observation(3, "fixture");
        p.record(
            Duration::ZERO,
            3,
            Outcome::Presented {
                sampled: true,
                capture: false,
            },
        );
        assert_ne!(deferred["id"], first["id"]);
        assert_ne!(first["id"], second["id"]);
        let r = p.report();
        assert_eq!(r["rows"][0]["observation"], first);
        assert_eq!(r["rows"][1]["observation"], second);
        assert_eq!(second["source"], "source:b");
        assert_eq!(second["deviceGeneration"], 2);
        assert_eq!(second["scopeEpoch"], 2);
    }
    #[test]
    fn one_unpresentable_recovery_retains_many_poll_costs_and_splits_new_device_frame() {
        let mut p = Profile::new(12);
        p.bind(Some(&"source:a"), Some(1));
        p.record(
            us(100),
            600,
            Outcome::Presented {
                sampled: true,
                capture: false,
            },
        );
        p.boundary("device-lost");
        for _ in 0..20000 {
            p.record(us(1), 600, Outcome::Deferred);
        }
        p.record(
            us(200),
            600,
            Outcome::Discarded("device-recovery-completed"),
        );
        p.bind(Some(&"source:a"), Some(2));
        p.record(
            us(300),
            600,
            Outcome::Presented {
                sampled: true,
                capture: false,
            },
        );
        p.boundary("close");
        let r = p.report();
        assert_eq!(r["status"], "MEASURED");
        assert_eq!(r["discards"].as_array().unwrap().len(), 1);
        assert_eq!(r["discardedIntervals"], 1);
        assert_eq!(r["discards"][0]["observedCallbacks"], 20001);
        assert_eq!(r["discards"][0]["deferredCallbacks"], 20000);
        assert_eq!(r["discards"][0]["observedCpuMs"], 20.2);
        assert_eq!(r["discards"][0]["reason"], "device-recovery-completed");
        assert_eq!(r["rows"][1]["deviceGeneration"], 2);
        assert_eq!(r["rows"][1]["hostCompletePresentationMs"], 0.3);
        assert_eq!(r["completedCpuMs"], 0.4);
        assert_eq!(r["observedCpuMs"], 20.6);
        assert_eq!(r["observedCallbacks"], 20003);
        assert_eq!(r["pendingCallbacks"], 0);
        p.record(us(400), 600, Outcome::Deferred);
        p.boundary("device-recovery-failed");
        p.record(us(500), 600, Outcome::Deferred);
        p.boundary("close");
        let ended = p.report();
        assert_eq!(ended["discardedIntervals"], 3);
        assert_eq!(ended["pendingCallbacks"], 0);
        assert_eq!(ended["observedCpuMs"], 21.5);
    }
    #[test]
    fn long_unsampled_startup_keeps_all_observed_cost_and_reserves_measured_rows() {
        let mut p = Profile::new(12);
        p.bind(Some(&"source:a"), Some(1));
        for tick in 0..400 {
            if tick == 200 {
                p.bind(Some(&"source:b"), Some(2));
            }
            p.record(us(100), tick, Outcome::Deferred);
            p.record(
                us(200),
                tick,
                Outcome::Presented {
                    sampled: false,
                    capture: false,
                },
            );
        }
        for tick in 400..412 {
            p.record(
                us(400),
                tick,
                Outcome::Presented {
                    sampled: true,
                    capture: false,
                },
            );
        }
        p.boundary("close");
        let r = p.report();
        assert_eq!(r["status"], "MEASURED");
        assert_eq!(r["rows"].as_array().unwrap().len(), 76);
        assert_eq!(
            r["rows"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|row| row["sampled"] == true)
                .count(),
            12
        );
        assert_eq!(r["completedPresentations"], 412);
        assert_eq!(r["observedCallbacks"], 812);
        let a = &r["unretainedUnsampled"];
        assert_eq!(a["presentations"], 336);
        assert_eq!(a["observedCallbacks"], 672);
        assert_eq!(a["deferredCallbacks"], 336);
        assert_eq!(a["observedCpuMs"], 100.8);
        assert_eq!(a["firstObservedTick"], 64);
        assert_eq!(a["lastObservedTick"], 399);
        assert_eq!(a["firstScopeEpoch"], 1);
        assert_eq!(a["lastScopeEpoch"], 2);
        let retained_cpu = r["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["hostCompletePresentationMs"].as_f64().unwrap())
            .sum::<f64>();
        assert!(
            (retained_cpu + a["observedCpuMs"].as_f64().unwrap()
                - r["completedCpuMs"].as_f64().unwrap())
            .abs()
                < 1e-9
        );
        let retained_callbacks = r["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["hostCallbacks"].as_u64().unwrap())
            .sum::<u64>();
        assert_eq!(
            retained_callbacks + a["observedCallbacks"].as_u64().unwrap(),
            812
        );
        assert_eq!(r["discardedIntervals"], 0);
        assert_eq!(r["pendingCallbacks"], 0);
    }
    #[test]
    fn player_default_has_no_ledger_and_observer_teardown_keeps_application_state() {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let package = serde_json::from_value(json!({
            "schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
            "project":{"id":"fixture:profile","name":"Profile","version":"1"},"scene":scene,
            "inputActions":[{"id":"input:move","keys":["KeyW"]}],
            "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":program}
        })).unwrap();
        let mut app = crate::GameHost::new(package, std::path::PathBuf::new());
        assert!(
            app.render_output
                .as_mut()
                .unwrap()
                .complete_frame_profile
                .is_none()
        );
        app.finish_frame_profile(None, Outcome::Deferred);
        assert!(
            app.render_output
                .as_mut()
                .unwrap()
                .complete_frame_profile
                .is_none()
        );
        let original_scene = app.package.scene.clone();
        app.render_output.as_mut().unwrap().complete_frame_profile = Some(Profile::new(1));
        app.render_output
            .as_mut()
            .unwrap()
            .complete_frame_profile
            .as_mut()
            .unwrap()
            .record(us(100), 0, Outcome::Deferred);
        app.update_presentation_visibility(false);
        let profile = app
            .render_output
            .as_mut()
            .unwrap()
            .complete_frame_profile
            .as_mut()
            .unwrap();
        assert_eq!(profile.report()["discards"][0]["reason"], "not-visible");
        profile.record(us(200), 0, Outcome::Deferred);
        assert!(app.suspend_native_failure(r#"{"code":"SDK_SESSION_FAILED"}"#));
        assert_eq!(
            app.render_output
                .as_mut()
                .unwrap()
                .complete_frame_profile
                .as_ref()
                .unwrap()
                .report()["discards"][1]["reason"],
            "session-failed"
        );
        app.render_output
            .as_mut()
            .unwrap()
            .complete_frame_profile
            .as_mut()
            .unwrap()
            .record(us(300), 0, Outcome::Deferred);
        app.close_native_window().unwrap();
        let r = app
            .render_output
            .as_mut()
            .unwrap()
            .complete_frame_profile
            .as_ref()
            .unwrap()
            .report();
        assert_eq!(r["discards"][2]["reason"], "close");
        assert_eq!(r["observedCpuMs"], 0.6);
        assert_eq!(r["pendingCallbacks"], 0);
        assert_eq!(app.package.scene, original_scene);
        assert_eq!(app.tick, 0);
    }
    fn us(value: u64) -> Duration {
        Duration::from_micros(value)
    }
    #[test]
    fn complete_interval_sums_only_observed_callbacks_across_committed_ticks() {
        let mut p = Profile::new(720);
        p.bind(Some(&"session:a/source:one/scene:main"), Some(1));
        p.record(us(125), 120, Outcome::Deferred);
        p.record(us(250), 121, Outcome::Deferred);
        // Arbitrarily long idle gaps have no ledger operation and contribute nothing.
        p.record(
            us(500),
            122,
            Outcome::Presented {
                sampled: true,
                capture: false,
            },
        );
        p.record(
            us(100),
            123,
            Outcome::Presented {
                sampled: true,
                capture: true,
            },
        );
        p.boundary("close");
        let r = p.report();
        assert_eq!(r["rows"][0]["hostCompletePresentationMs"], 0.875);
        assert_eq!(r["rows"][0]["hostCallbacks"], 3);
        assert_eq!(r["rows"][0]["hostDeferredCallbacks"], 2);
        assert_eq!(r["rows"][0]["firstObservedTick"], 120);
        assert_eq!(r["rows"][0]["lastObservedTick"], 122);
        assert_eq!(r["rows"][1]["hostCompletePresentationMs"], 0.1);
        assert_eq!(r["observedCpuMs"], 0.975);
        assert_eq!(r["pendingCallbacks"], 0);
        assert_eq!(r["discardedIntervals"], 0);
    }
    #[test]
    fn source_device_failure_cancel_visibility_and_close_preserve_discarded_work() {
        let mut p = Profile::new(1);
        p.bind(Some(&"source:a"), Some(1));
        p.record(us(100), 1, Outcome::Deferred);
        p.bind(Some(&"source:b"), Some(1));
        p.record(us(100), 2, Outcome::Deferred);
        p.bind(Some(&"source:b"), Some(2));
        for reason in ["failed", "cancelled", "not-visible", "close"] {
            p.record(us(100), 3, Outcome::Deferred);
            p.record(us(100), 4, Outcome::Discarded(reason));
        }
        p.record(
            us(100),
            5,
            Outcome::Presented {
                sampled: false,
                capture: false,
            },
        );
        p.boundary("close");
        let r = p.report();
        assert_eq!(r["discardedIntervals"], 6);
        assert_eq!(r["discards"].as_array().unwrap().len(), 6);
        assert_eq!(r["observedCallbacks"], 11);
        assert_eq!(r["discardedCpuMs"], 1.0);
        assert_eq!(r["completedCpuMs"], 0.1);
        assert_eq!(r["observedCpuMs"], 1.1);
        assert_eq!(r["rows"][0]["sampled"], false);
        assert_eq!(r["rows"][0]["scopeEpoch"], 3);
        assert_eq!(r["boundaries"]["close"], 2);
        assert_eq!(r["pendingCallbacks"], 0);
    }
    #[test]
    fn detached_reports_do_not_mutate_counters_and_storage_overrun_never_reports_success() {
        let mut p: Profile<&str> = Profile::new(1);
        p.bind(None, None);
        for i in 0..140 {
            p.record(us(1), i, Outcome::Discarded("failed"));
        }
        for i in 0..80 {
            p.record(
                us(1),
                i,
                Outcome::Presented {
                    sampled: true,
                    capture: false,
                },
            );
        }
        let mut detached = p.report();
        detached["rows"][0]["tick"] = json!(999);
        let r = p.report();
        assert_eq!(r["status"], "TRUNCATED");
        assert_eq!(r["rows"].as_array().unwrap().len(), 65);
        assert_eq!(r["discards"].as_array().unwrap().len(), 128);
        assert_eq!(r["rows"][0]["tick"], 0);
        assert_eq!(r["observedCallbacks"], 220);
        assert_eq!(r["completedPresentations"], 80);
        assert_eq!(r["discardedIntervals"], 140);
    }
}
