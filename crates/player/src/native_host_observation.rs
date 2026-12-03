//! Explicit, bounded observation of an otherwise ordinary native host session.
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    ffi::OsString,
    fs::{File, OpenOptions},
    io::Write,
    path::PathBuf,
    time::{Instant, SystemTime, UNIX_EPOCH},
};

const OPTION: &str = "--native-host-observation";
const VERSION: &str = "native-game-host-observation/1";
const REPORT_LIMIT: usize = 128 * 1024 * 1024;
const INPUT_EVENT_LIMIT: usize = 1024;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Configuration {
    version: String,
    pub frames: u32,
    report: PathBuf,
}

pub(crate) fn selected(
    args: &[OsString],
    owner: Option<&str>,
) -> Result<Option<Configuration>, String> {
    let mut positions = args
        .iter()
        .enumerate()
        .filter(|(_, value)| *value == OPTION);
    let Some((index, _)) = positions.next() else {
        return Ok(None);
    };
    if owner.is_none() || positions.next().is_some() {
        return Err("NATIVE_HOST_OBSERVATION_SELECTION".into());
    }
    let text = args
        .get(index + 1)
        .and_then(|value| value.to_str())
        .filter(|value| value.len() <= 4096)
        .ok_or("NATIVE_HOST_OBSERVATION_CONFIGURATION")?;
    let config: Configuration =
        serde_json::from_str(text).map_err(|_| "NATIVE_HOST_OBSERVATION_CONFIGURATION")?;
    if config.version != VERSION
        || !(1..=32768).contains(&config.frames)
        || !config.report.is_absolute()
        || config.report.file_name().is_none()
        || !config.report.parent().is_some_and(|path| path.is_dir())
    {
        return Err("NATIVE_HOST_OBSERVATION_CONFIGURATION".into());
    }
    Ok(Some(config))
}

pub(crate) struct Observation {
    file: File,
    limit: usize,
    started: Instant,
    clock: Value,
    rows: Vec<(u64, u64)>,
    overflow: bool,
    input_events: Vec<Value>,
    omitted_input_events: u64,
}

impl Observation {
    pub(crate) fn open(config: Configuration) -> Result<Self, String> {
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&config.report)
            .map_err(|error| format!("NATIVE_HOST_OBSERVATION_OPEN: {error}"))?;
        let utc = || {
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
                .to_string()
        };
        let before = utc();
        let started = Instant::now();
        let after = utc();
        Ok(Self {
            file,
            limit: config.frames as usize,
            started,
            clock: json!({"version":"host-utc-bracket/1","unixBeforeNs":before,"unixAfterNs":after}),
            rows: Vec::with_capacity(config.frames as usize),
            overflow: false,
            input_events: Vec::new(),
            omitted_input_events: 0,
        })
    }
    pub(crate) fn presented(&mut self, tick: u64) {
        self.presented_at(tick, Instant::now());
    }
    pub(crate) fn presented_at(&mut self, tick: u64, at: Instant) {
        if self.rows.len() < self.limit {
            self.rows.push((
                tick,
                at.saturating_duration_since(self.started).as_micros() as u64,
            ));
        } else {
            self.overflow = true;
        }
    }
    pub(crate) fn input_event(&mut self, tick: u64, stage: &str, details: Value) {
        if self.input_events.len() < INPUT_EVENT_LIMIT {
            self.input_events.push(
                json!({"tick":tick,"atMicros":self.started.elapsed().as_micros() as u64,
                "stage":stage,"details":details}),
            );
        } else {
            self.omitted_input_events = self.omitted_input_events.saturating_add(1);
        }
    }
    pub(crate) fn report(&self) -> Value {
        json!({"version":VERSION,"limit":self.limit,"clock":self.clock,
            "presentationClock":"Monotonic microseconds since bracketed origin, recorded after successful surface present; not scanout or visibility.",
            "presentationRows":self.rows,"overflow":self.overflow,
            "inputEvents":self.input_events,"inputEventLimit":INPUT_EVENT_LIMIT,"omittedInputEvents":self.omitted_input_events})
    }
    pub(crate) fn finish(mut self, report: &Value) -> Result<(), String> {
        let bytes = serde_json::to_vec(report).map_err(|_| "NATIVE_HOST_OBSERVATION_ENCODING")?;
        if bytes.len() > REPORT_LIMIT {
            return Err("NATIVE_HOST_OBSERVATION_REPORT_LIMIT".into());
        }
        self.file
            .write_all(&bytes)
            .and_then(|_| self.file.flush())
            .map_err(|error| format!("NATIVE_HOST_OBSERVATION_WRITE: {error}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn args(value: Value) -> Vec<OsString> {
        vec![OPTION.into(), value.to_string().into()]
    }
    fn config(path: &std::path::Path) -> Value {
        json!({"version":VERSION,"frames":4200,"report":path})
    }
    #[test]
    fn defaults_off_and_requires_ordinary_owner() {
        assert!(selected(&[], None).unwrap().is_none());
        assert!(
            selected(
                &args(config(&std::env::temp_dir().join("observation.json"))),
                None
            )
            .is_err()
        );
    }
    #[test]
    fn input_observation_retains_identity_and_reports_capacity_without_affecting_frames() {
        let path = std::env::temp_dir().join(format!(
            "native-input-observation-{}-{}.json",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut observation = Observation::open(
            selected(&args(config(&path)), Some("preview:test"))
                .unwrap()
                .unwrap(),
        )
        .unwrap();
        observation.presented(7);
        for index in 0..INPUT_EVENT_LIMIT + 2 {
            observation.input_event(
                8,
                "input-decision",
                json!({"action":"input:test","sequence":index,"accepted":true}),
            );
        }
        let report = observation.report();
        assert_eq!(
            report["inputEvents"].as_array().unwrap().len(),
            INPUT_EVENT_LIMIT
        );
        assert_eq!(report["omittedInputEvents"], 2);
        assert_eq!(report["inputEvents"][0]["tick"], 8);
        assert_eq!(report["inputEvents"][0]["details"]["action"], "input:test");
        assert_eq!(
            report["inputEvents"][INPUT_EVENT_LIMIT - 1]["details"]["sequence"],
            INPUT_EVENT_LIMIT - 1
        );
        assert_eq!(report["presentationRows"].as_array().unwrap().len(), 1);
        assert_eq!(report["overflow"], false);
        let rows = report["inputEvents"].as_array().unwrap();
        assert!(
            rows.windows(2)
                .all(|w| w[0]["atMicros"].as_u64() <= w[1]["atMicros"].as_u64())
        );
        observation.finish(&report).unwrap();
        assert_eq!(
            serde_json::from_slice::<Value>(&std::fs::read(&path).unwrap()).unwrap(),
            report
        );
        std::fs::remove_file(path).unwrap();
    }
    #[test]
    fn expanded_capacity_remains_bounded_and_overflow_is_explicit() {
        let path = std::env::temp_dir().join(format!(
            "native-input-observation-expanded-{}-{}.json",
            std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        for frames in [4200, 4201, 32768] {
            let mut value = config(&path);
            value["frames"] = json!(frames);
            assert_eq!(selected(&args(value), Some("preview:test")).unwrap().unwrap().frames, frames);
        }
        let mut value = config(&path);
        value["frames"] = json!(32768);
        let mut observation = Observation::open(selected(&args(value), Some("preview:test")).unwrap().unwrap()).unwrap();
        for tick in 0..32768 {
            observation.presented(tick);
        }
        let full = observation.report();
        assert_eq!(full["limit"], 32768);
        assert_eq!(full["presentationRows"].as_array().unwrap().len(), 32768);
        assert_eq!(full["presentationRows"][32767][0], 32767);
        assert_eq!(full["overflow"], false);
        observation.presented(32768);
        let overflow = observation.report();
        assert_eq!(overflow["presentationRows"].as_array().unwrap().len(), 32768);
        assert_eq!(overflow["overflow"], true);
        assert_eq!(REPORT_LIMIT, 128 * 1024 * 1024);
        observation.finish(&overflow).unwrap();
        std::fs::remove_file(path).unwrap();
    }
    #[test]
    fn rejects_unknown_fields_versions_counts_paths_duplicates_and_missing_values() {
        let path = std::env::temp_dir().join("observation.json");
        assert_eq!(
            selected(&args(config(&path)), Some("preview:test"))
                .unwrap()
                .unwrap()
                .frames,
            4200
        );
        for (key, value) in [
            ("version", json!("unknown")),
            ("frames", json!(0)),
            ("frames", json!(32769)),
            ("frames", json!(-1)),
            ("frames", json!(1.5)),
            ("extra", json!(true)),
            ("report", json!("relative.json")),
        ] {
            let mut c = config(&path);
            c[key] = value;
            assert!(selected(&args(c), Some("preview:test")).is_err());
        }
        let mut duplicate = args(config(&path));
        duplicate.extend(args(config(&path)));
        assert!(selected(&duplicate, Some("preview:test")).is_err());
        assert!(selected(&[OPTION.into()], Some("preview:test")).is_err());
        assert!(
            selected(
                &[OPTION.into(), "x".repeat(4097).into()],
                Some("preview:test")
            )
            .is_err()
        );
    }
    #[test]
    fn exclusive_report_and_bounded_actual_presentation_rows() {
        let path = std::env::temp_dir().join(format!(
            "native-host-observation-{}-{}.json",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut c = config(&path);
        c["frames"] = json!(2);
        let mut observation = Observation::open(
            selected(&args(c.clone()), Some("preview:test"))
                .unwrap()
                .unwrap(),
        )
        .unwrap();
        assert!(
            Observation::open(selected(&args(c), Some("preview:test")).unwrap().unwrap()).is_err()
        );
        observation.presented(7);
        observation.presented(8);
        observation.presented(9);
        let report = observation.report();
        assert_eq!(report["presentationRows"].as_array().unwrap().len(), 2);
        assert_eq!(report["presentationRows"][0][0], 7);
        assert_eq!(report["overflow"], true);
        observation.finish(&report).unwrap();
        assert_eq!(
            serde_json::from_slice::<Value>(&std::fs::read(&path).unwrap()).unwrap(),
            report
        );
        std::fs::remove_file(path).unwrap();
    }
}
