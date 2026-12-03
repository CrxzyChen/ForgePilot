use super::*;
#[path="routing_output_tests.rs"]
mod routing;
use crate::device_port::Device;
use crate::residency::PcmSource;
type Output<D> = crate::AudioServer<D, crate::context::TestContext>;
use base64::Engine;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

struct Files {
    root: PathBuf,
    reference: Value,
}
impl Files {
    fn new() -> Self {
        let reference: Value = serde_json::from_str(include_str!(
            "../../../../fixtures/engine/runtime/audio2-player-reference.json"
        ))
        .unwrap();
        let root = std::env::temp_dir().join(format!(
            "audio-cursor-trace-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("assets")).unwrap();
        for (path, bytes) in reference["waves"].as_object().unwrap() {
            assert!(path.starts_with("assets/") && !path.contains("..") && !path.contains('\\'));
            std::fs::write(
                root.join(path),
                base64::engine::general_purpose::STANDARD
                    .decode(bytes.as_str().unwrap())
                    .unwrap(),
            )
            .unwrap();
        }
        Self {
            root: root.canonicalize().unwrap(),
            reference,
        }
    }
    fn packet(&self) -> Value {
        let mut p = self.reference["steps"][0]["expected"].clone();
        p.as_object_mut().unwrap().remove("resources");
        for (key, value) in [
            ("version", json!("native-audio-presentation/2")),
            ("session", json!("session:cursor")),
            ("execution", json!("cursor-fixture")),
            ("tick", json!(1)),
            ("revision", json!(0)),
            ("reset", json!(true)),
        ] {
            p[key] = value;
        }
        p
    }
    fn state(&self) -> Arc<State> {
        let state = Arc::new(
            State::admit(
                None,
                self.packet(),
                Some(serde_json::from_value(self.reference["resources"].clone()).unwrap()),
            )
            .unwrap(),
        );
        state.clock.paused.store(false, Ordering::Release);
        state
    }
    fn next(&self, state: &State, tick: u64, position: u64, playing: bool) -> Arc<State> {
        let mut voices = self.packet()["voices"].clone();
        for row in voices.as_array_mut().unwrap() {
            row["state"]["anchorTick"] = json!(tick - 1);
            row["state"]["positionUnits"] = json!(position);
            row["state"]["playing"] = json!(playing);
        }
        Arc::new(State::admit(Some(state), json!({"version":"native-audio-presentation/2","session":state.session,"execution":state.execution,
            "revision":state.revision+1,"baseRevision":state.revision,"tick":tick,"reset":false,"voices":voices,"buses":[],"listener":null,"emitters":[]}), None).unwrap())
    }
}
impl Drop for Files {
    fn drop(&mut self) {
        let temp = std::env::temp_dir().canonicalize().unwrap();
        assert!(self.root.starts_with(&temp) && self.root != temp);
        std::fs::remove_dir_all(&self.root).unwrap();
    }
}
#[derive(Default)]
struct Endpoint {
    starts: Vec<(String, f32)>,
    stops: Vec<String>,
    live: BTreeMap<String, PcmSource>,
    fail_start: bool,
    fail_commit: bool,
}
impl Device for Endpoint {
    fn start(&mut self, id: &str, mut source: PcmSource, _gain: f32) -> Result<(), String> {
        if self.fail_start {
            return Err("INJECTED_START_FAILURE".into());
        }
        let first = source.next().unwrap();
        assert!(self.live.insert(id.into(), source).is_none());
        self.starts.push((id.into(), first));
        Ok(())
    }
    fn stop(&mut self, id: &str) {
        if self.live.remove(id).is_some() {
            self.stops.push(id.into());
        }
    }
    fn gain(&mut self, _: &str, _: f32) {}
    fn commit(&mut self) -> Result<(), String> {
        if self.fail_commit && !self.live.is_empty() {
            Err("INJECTED_COMMIT_FAILURE".into())
        } else {
            Ok(())
        }
    }
}
fn wait(mut condition: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !condition() {
        assert!(Instant::now() < deadline, "cursor fixture decode timeout");
        std::thread::sleep(Duration::from_millis(1));
    }
}

#[test]
fn audio_cursor_trace_off_on_equivalence_and_exact_owner_seek_frame() {
    let files = Files::new();
    let run = |enabled: bool| {
        let trace = enabled.then(Recorder::new);
        let mut output = Output::new(&files.root, Endpoint::default(), BTreeMap::new()).unwrap();
        output.observation = trace.clone();
        let mut state = files.state();
        output.replace(state.clone()).unwrap();
        wait(|| {
            output.poll().unwrap();
            output.active_count() == 32
        });
        // Unchanged owner polls must not manufacture trace records or restarts.
        let warm = trace
            .as_ref()
            .map(|t| t.report(false, None)["records"].as_array().unwrap().len());
        for _ in 0..128 {
            output.poll().unwrap();
        }
        assert_eq!(
            warm,
            trace
                .as_ref()
                .map(|t| t.report(false, None)["records"].as_array().unwrap().len())
        );
        for (tick, position, playing) in [
            (481, 0, false),
            (511, 0, true),
            (541, 720000, true),
            (661, 0, false),
        ] {
            state = files.next(&state, tick, position, playing);
            output.replace(state.clone()).unwrap();
            output.poll().unwrap();
        }
        assert_eq!(output.device.starts.len(), 96);
        assert_eq!(output.device.stops.len(), 96);
        assert_eq!(output.cache.work.loads, 4);
        assert!(output.device.live.is_empty());
        if let Some(trace) = &trace {
            let report = trace.report(true, None);
            assert_eq!(report["status"], "complete");
            let records = report["records"].as_array().unwrap();
            let seeks: Vec<_> = records
                .iter()
                .filter(|r| r["stage"] == "device-start-accepted" && r["tick"] == 541)
                .collect();
            assert_eq!(seeks.len(), 32);
            for row in seeks {
                assert_eq!(row["sourceFrame"], 12800);
            }
            assert_eq!(
                records
                    .iter()
                    .filter(|r| r["stage"] == "device-stop-issued")
                    .count(),
                96
            );
        }
        (output.device.starts.clone(), output.device.stops.clone())
    };
    assert_eq!(run(false), run(true));
}

#[test]
fn audio_cursor_trace_overflow_is_bounded_and_does_not_build_dropped_records() {
    let files = Files::new();
    let state = files.state();
    let trace = Recorder::new();
    let row = state.voices.values().next().unwrap();
    for _ in 0..MAX_RECORDS {
        trace.admitted(&state, 1, row);
    }
    trace.append(&state, 1, "never-built", || {
        panic!("overflow must not sample payload")
    });
    let report = trace.report(true, None);
    assert_eq!(report["records"].as_array().unwrap().len(), MAX_RECORDS);
    assert_eq!(report["truncated"], true);
    assert_eq!(report["status"], "incomplete");
}

#[test]
fn r16_audio_cursor_trace_capacity_preserves_thirty_mixed_lifetimes() {
    let files = Files::new();
    let state = files.state();
    let trace = Recorder::new();
    assert_eq!(state.voices.len(), 32);
    for cycle in 0..30 {
        for row in state.voices.values() {
            trace.admitted(&state, cycle, row);
            trace.admitted(&state, cycle, row);
            let voice = row.state.as_ref().unwrap();
            trace.started(&state, cycle, &row.id, voice, 0);
            trace.stopped(&state, cycle, &row.id, voice, "capacity-fixture");
        }
        trace.committed(&state, cycle, 32);
        trace.committed(&state, cycle, 0);
    }
    let report = trace.report(true, None);
    assert_eq!(report["records"].as_array().unwrap().len(), 3900);
    assert_eq!(report["status"], "complete");
    assert_eq!(report["truncated"], false);
    for (sequence, record) in report["records"].as_array().unwrap().iter().enumerate() {
        assert_eq!(record["sequence"], sequence);
    }
}

#[test]
fn audio_cursor_trace_failed_device_start_or_commit_is_not_success() {
    let files = Files::new();
    for fail_start in [true, false] {
        let trace = Recorder::new();
        let device = Endpoint {
            fail_start,
            fail_commit: !fail_start,
            ..Endpoint::default()
        };
        let mut output = Output::new(&files.root, device, BTreeMap::new()).unwrap();
        output.observation = Some(trace.clone());
        output.replace(files.state()).unwrap();
        let mut failure = None;
        wait(|| {
            if let Err(error) = output.poll() {
                failure = Some(error);
                true
            } else {
                false
            }
        });
        let report = trace.report(false, failure.as_deref());
        assert_eq!(report["status"], "incomplete");
        let records = report["records"].as_array().unwrap();
        assert!(
            !records
                .iter()
                .any(|r| r["stage"] == "device-batch-committed")
        );
        if fail_start {
            assert!(
                !records
                    .iter()
                    .any(|r| r["stage"] == "device-start-accepted")
            );
        } else {
            assert!(!output.device.starts.is_empty());
            assert_eq!(
                records
                    .iter()
                    .filter(|r| r["stage"] == "device-start-accepted")
                    .count(),
                output.device.starts.len()
            );
        }
    }
}
