//! Optional synchronous decoder observation. No GPU/world state or implicit thread propagation.
use serde::{Deserialize, Serialize};
use std::{
    cell::{Cell, RefCell},
    ffi::OsString,
    rc::Rc,
    sync::{Arc, Mutex},
    time::Instant,
};

const MAX_RECORDS: usize = 256;
pub const MAX_BYTES: usize = 524_288;
const SCOPE_BYTES: usize = 8192;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Resource {
    pub id: String,
    pub path: String,
    pub sha256: String,
}
impl Resource {
    fn charge(&self) -> usize {
        512usize.saturating_add(
            self.id
                .len()
                .saturating_add(self.path.len())
                .saturating_add(self.sha256.len())
                .saturating_mul(6),
        )
    }
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub resource: Resource,
    pub phase: &'static str,
    pub input_bytes: usize,
    pub input_relation: &'static str,
    pub nesting_depth: u32,
    pub elapsed_ms: f64,
    pub succeeded: bool,
    pub panicked: bool,
    pub error_code: Option<String>,
    pub output_payload_bytes: Option<u64>,
    pub element_count: Option<u64>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub format: &'static str,
    pub complete: bool,
    pub dropped_records: u64,
    pub in_flight_records: usize,
    pub max_records: usize,
    pub max_returned_bytes: usize,
    pub records: Vec<Record>,
}
struct State {
    records: Vec<Record>,
    charged: usize,
    admitted: usize,
    in_flight: usize,
    dropped: u64,
    stopped: bool,
}
impl Default for State {
    fn default() -> Self {
        Self {
            records: Vec::new(),
            charged: 1024,
            admitted: 0,
            in_flight: 0,
            dropped: 0,
            stopped: false,
        }
    }
}
#[derive(Clone, Default)]
pub struct Observer {
    state: Arc<Mutex<State>>,
}
#[derive(Clone)]
struct Scope {
    state: Arc<Mutex<State>>,
    resource: Option<Rc<Resource>>,
    depth: Rc<Cell<u32>>,
}
thread_local! { static ACTIVE: RefCell<Option<Scope>> = const { RefCell::new(None) }; }
struct ScopeGuard(Option<Scope>);
impl Drop for ScopeGuard {
    fn drop(&mut self) {
        ACTIVE.with(|active| *active.borrow_mut() = self.0.take());
    }
}
impl Observer {
    pub fn accepts_address(&self, id_bytes: usize, path_bytes: usize, hash_bytes: usize) -> bool {
        let state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let charge = 512usize.saturating_add(
            id_bytes
                .saturating_add(path_bytes)
                .saturating_add(hash_bytes)
                .saturating_mul(6),
        );
        !state.stopped
            && state.admitted < MAX_RECORDS
            && charge <= SCOPE_BYTES
            && state.charged.saturating_add(charge + 1024) <= MAX_BYTES
    }
    pub fn with_resource<T>(&self, resource: &Resource, action: impl FnOnce() -> T) -> T {
        let state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let charge = resource.charge();
        let source = if !state.stopped
            && state.admitted < MAX_RECORDS
            && charge <= SCOPE_BYTES
            && state.charged.saturating_add(charge + 1024) <= MAX_BYTES
        {
            Some(Rc::new(resource.clone()))
        } else {
            None
        };
        drop(state);
        let scope = Scope {
            state: self.state.clone(),
            resource: source,
            depth: Rc::new(Cell::new(0)),
        };
        let _restore = ScopeGuard(ACTIVE.with(|active| active.borrow_mut().replace(scope)));
        action()
    }
    pub fn with_unaddressed<T>(&self, action: impl FnOnce() -> T) -> T {
        let scope = Scope {
            state: self.state.clone(),
            resource: None,
            depth: Rc::new(Cell::new(0)),
        };
        let _restore = ScopeGuard(ACTIVE.with(|active| active.borrow_mut().replace(scope)));
        action()
    }
    pub fn snapshot(&self) -> Report {
        let state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        Report {
            format: "native-player-resource-decode-cost/1",
            complete: state.dropped == 0 && state.in_flight == 0,
            dropped_records: state.dropped,
            max_records: MAX_RECORDS,
            max_returned_bytes: MAX_BYTES,
            in_flight_records: state.in_flight,
            records: state.records.clone(),
        }
    }
}
struct Frame {
    scope: Scope,
    record: Option<Record>,
    started: Instant,
}
impl Drop for Frame {
    fn drop(&mut self) {
        self.scope.depth.set(self.scope.depth.get() - 1);
        if let Some(mut record) = self.record.take() {
            if record.panicked {
                record.elapsed_ms = self.started.elapsed().as_secs_f64() * 1000.0;
            }
            let mut state = self.scope.state.lock().unwrap_or_else(|e| e.into_inner());
            state.in_flight -= 1;
            state.records.push(record);
        }
    }
}
/// Entire function wall time; nested records are inclusive and must not be summed.
/// Summarization runs only for admitted observations, after stopping the clock.
pub fn measure<T>(
    phase: &'static str,
    input_bytes: usize,
    action: impl FnOnce() -> Result<T, String>,
    summarize: impl FnOnce(&T) -> (u64, u64),
) -> Result<T, String> {
    let scope = ACTIVE.with(|active| active.borrow().clone());
    let Some(scope) = scope else {
        return action();
    };
    let mut state = scope.state.lock().unwrap_or_else(|e| e.into_inner());
    let charge = scope
        .resource
        .as_ref()
        .map(|r| r.charge().saturating_add(1024));
    if state.stopped
        || state.admitted >= MAX_RECORDS
        || charge.is_none_or(|n| state.charged.saturating_add(n) > MAX_BYTES)
    {
        state.stopped = true;
        state.dropped = state.dropped.saturating_add(1);
        drop(state);
        return action();
    }
    state.charged += charge.unwrap();
    state.admitted += 1;
    state.in_flight += 1;
    drop(state);
    let depth = scope.depth.get();
    let record = Record {
        resource: scope.resource.as_ref().unwrap().as_ref().clone(),
        phase,
        input_bytes,
        input_relation: if depth == 0 {
            "resource"
        } else {
            "embedded-in-resource"
        },
        nesting_depth: depth,
        elapsed_ms: 0.0,
        succeeded: false,
        panicked: true,
        error_code: None,
        output_payload_bytes: None,
        element_count: None,
    };
    scope.depth.set(depth + 1);
    let mut frame = Frame {
        scope,
        record: Some(record),
        started: Instant::now(),
    };
    let result = action();
    let elapsed = frame.started.elapsed().as_secs_f64() * 1000.0;
    let row = frame.record.as_mut().unwrap();
    row.elapsed_ms = elapsed;
    match &result {
        Ok(value) => {
            let (bytes, count) = summarize(value);
            row.output_payload_bytes = Some(bytes);
            row.element_count = Some(count);
            row.succeeded = true;
        }
        Err(error) => {
            let prefix = error.split(':').next().unwrap_or("");
            if !prefix.is_empty()
                && prefix.len() <= 128
                && prefix
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
            {
                row.error_code = Some(prefix.to_owned());
            }
        }
    }
    row.panicked = false;
    result
}

/// Existing device-free inspection entry; optional metadata never chooses a path to read.
pub fn inspect<T: Serialize>(
    arguments: &[OsString],
    bytes: Vec<u8>,
    action: impl FnOnce(Vec<u8>) -> Result<T, String>,
) -> Result<(), String> {
    let positions: Vec<_> = arguments
        .iter()
        .enumerate()
        .filter(|(_, a)| *a == "--observe-resource-decode-v1")
        .map(|(i, _)| i)
        .collect();
    if positions.is_empty() {
        let result = action(bytes)?;
        println!(
            "{}",
            serde_json::to_string(&result).map_err(|e| e.to_string())?
        );
        return Ok(());
    }
    if positions.len() != 1 {
        return Err("RESOURCE_DECODE_COST_SELECTION".into());
    }
    let source = arguments
        .get(positions[0] + 1)
        .and_then(|s| s.to_str())
        .filter(|s| s.len() <= SCOPE_BYTES)
        .ok_or("RESOURCE_DECODE_COST_SELECTION")?;
    let resource: Resource =
        serde_json::from_str(source).map_err(|_| "RESOURCE_DECODE_COST_SELECTION")?;
    let valid_id = resource.id.len() <= 256
        && resource.id.split_once(':').is_some_and(|(ns, id)| {
            !ns.is_empty()
                && ns.bytes().next().is_some_and(|b| b.is_ascii_lowercase())
                && ns
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
                && id
                    .bytes()
                    .next()
                    .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
                && id
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        });
    if !valid_id
        || resource.path.is_empty()
        || resource.path.len() > 1024
        || resource.path.contains(['\\', ':'])
        || resource.path.chars().any(char::is_control)
        || resource
            .path
            .split('/')
            .any(|p| p.is_empty() || p == "." || p == "..")
        || resource.sha256.len() != 64
        || !resource
            .sha256
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err("RESOURCE_DECODE_COST_SELECTION".into());
    }
    use sha2::{Digest, Sha256};
    if format!("{:x}", Sha256::digest(&bytes)) != resource.sha256 {
        return Err("RESOURCE_DECODE_COST_HASH_MISMATCH".into());
    }
    let observer = Observer::default();
    let result = observer.with_resource(&resource, || action(bytes));
    let response = serde_json::json!({"version":"native-resource-decode-inspection/1", "qualification":"NOT_EVALUATED",
        "succeeded":result.is_ok(), "inspection":result.as_ref().ok(), "error":result.as_ref().err(), "cost":observer.snapshot()});
    println!(
        "{}",
        serde_json::to_string(&response).map_err(|e| e.to_string())?
    );
    result.map(|_| ())
}
