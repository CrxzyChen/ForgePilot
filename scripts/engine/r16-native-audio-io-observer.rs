//! Artifact-only brackets around real audio I/O; no scheduling or mutation.
use serde_json::{Value, json};
use std::sync::{
    Mutex, OnceLock,
    atomic::{AtomicBool, Ordering},
};
use std::time::{SystemTime, UNIX_EPOCH};
static ENABLED: AtomicBool = AtomicBool::new(false);
const MAX_RECORDS: u64 = 128;
const MAX_BYTES: u64 = 65536;
#[derive(Default)]
struct Ledger {
    records: u64,
    bytes: u64,
    overflow: bool,
}
static LEDGER: OnceLock<Mutex<Ledger>> = OnceLock::new();
pub fn initialize(arguments: &[std::ffi::OsString]) {
    ENABLED.store(
        arguments.iter().any(|a| a == "--r16-native-audio-io-trace"),
        Ordering::Relaxed,
    );
}
fn admit(ledger: &mut Ledger, row: &Value) -> Option<String> {
    if ledger.overflow {
        return None;
    }
    let line = serde_json::to_string(row).expect("measurement JSON");
    if ledger.records >= MAX_RECORDS || ledger.bytes + line.len() as u64 + 1 > MAX_BYTES {
        ledger.overflow = true;
        return None;
    }
    ledger.records += 1;
    ledger.bytes += line.len() as u64 + 1;
    Some(line)
}
pub fn observe<T>(
    identity: impl FnOnce() -> Value,
    work: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    if !ENABLED.load(Ordering::Relaxed) {
        return work();
    }
    let identity = identity();
    let before = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("measurement clock")
        .as_nanos();
    let result = work();
    let after = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("measurement clock")
        .as_nanos();
    let mut ledger = LEDGER
        .get_or_init(|| Mutex::new(Ledger::default()))
        .lock()
        .unwrap();
    let row = json!({"kind":"r16-native-audio-io/1", "sequence":ledger.records,
        "identity":identity, "unixBeforeNs":before.to_string(), "unixAfterNs":after.to_string(),
        "ok":result.is_ok(), "error":result.as_ref().err()});
    if let Some(line) = admit(&mut ledger, &row) {
        eprintln!("{line}");
    }
    result
}
pub fn finish(retired: bool) {
    if !ENABLED.load(Ordering::Relaxed) {
        return;
    }
    let ledger = LEDGER
        .get_or_init(|| Mutex::new(Ledger::default()))
        .lock()
        .unwrap();
    println!(
        "{}",
        json!({"kind":"r16-native-audio-io-summary/1", "retired":retired,
        "records":ledger.records, "bytes":ledger.bytes, "recordLimit":MAX_RECORDS,
        "byteLimit":MAX_BYTES, "overflow":ledger.overflow})
    );
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn r16_io_disabled_does_not_read_identity_and_returns_original_value() {
        ENABLED.store(false, Ordering::Relaxed);
        let value = std::sync::Arc::new(17);
        let result = observe(|| panic!("disabled identity"), || Ok(value.clone())).unwrap();
        assert!(std::sync::Arc::ptr_eq(&result, &value));
    }
    #[test]
    fn r16_io_success_and_error_preserve_original_result() {
        ENABLED.store(true, Ordering::Relaxed);
        let value = std::sync::Arc::new(19);
        let result = observe(|| json!({"operation":"test-only"}), || Ok(value.clone())).unwrap();
        assert!(std::sync::Arc::ptr_eq(&result, &value));
        let error = observe::<()>(
            || json!({"operation":"test-only"}),
            || Err("original-error".into()),
        );
        assert_eq!(error.unwrap_err(), "original-error");
        ENABLED.store(false, Ordering::Relaxed);
    }
    #[test]
    fn r16_io_whole_span_limits_fail_explicitly() {
        let mut ledger = Ledger {
            records: MAX_RECORDS,
            ..Ledger::default()
        };
        assert!(admit(&mut ledger, &json!({"span":1})).is_none());
        assert!(ledger.overflow);
        let mut ledger = Ledger {
            bytes: MAX_BYTES,
            ..Ledger::default()
        };
        assert!(admit(&mut ledger, &json!({"span":1})).is_none());
        assert!(ledger.overflow);
        let mut ledger = Ledger::default();
        let row = json!({"span":1, "ok":true});
        let line = admit(&mut ledger, &row).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&line).unwrap(), row);
        assert_eq!(ledger.bytes, line.len() as u64 + 1);
    }
}
