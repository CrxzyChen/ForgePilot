use super::*;
use crate::{
    resource_decode_cost::measure,
    resource_decode_live::{Owner, enter, with_verified},
};
use std::{
    io::Cursor,
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc,
    },
    time::Duration,
};
fn request_for(reader: &Reader) -> Vec<u8> {
    serde_json::to_vec(&json!({"protocol":PROTOCOL,"requestId":"read:one","owner":reader.0.owner,"operation":{"op":"read-resource-decode"}})).unwrap()
}
fn values(bytes: &[u8]) -> Vec<Value> {
    bytes
        .split(|b| *b == b'\n')
        .filter(|b| !b.is_empty())
        .map(|b| serde_json::from_slice(b).unwrap())
        .collect()
}
fn record(owner: &Arc<Owner>) {
    let _scope = enter(Some(owner.clone()));
    with_verified("a.obj", &"0".repeat(64), || {
        measure("obj-decode", 1, || Ok::<_, String>(()), |_| (4, 1))
    })
    .unwrap();
}

#[test]
fn reader_detaches_samples_without_retaining_decode_owner_or_claiming_completion() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let reader = Reader::new(&owner);
    record(&owner);
    let request = request_for(&reader);
    let first = reader.read(&request);
    assert_eq!(first["status"], "OBSERVED");
    assert!(first.get("succeeded").is_none());
    assert!(first.get("complete").is_none());
    assert_eq!(first["data"]["records"].as_array().unwrap().len(), 1);
    let mut changed = first.clone();
    changed["data"]["records"][0]["resource"]["path"] = json!("mutated");
    assert_eq!(reader.read(&request), first);
    let terminal = Owner::report(&owner, &Ok(()));
    assert_eq!(terminal["outstandingContexts"], 0);
    assert_eq!(terminal["complete"], true);
    reader.close();
    reader.close();
    let closed = reader.read(&request);
    assert_eq!(closed["status"], "CLOSED");
    assert_eq!(closed["data"], Value::Null);
    assert_eq!(closed["error"]["code"], "PLAYER_DIAGNOSTIC_CLOSED");
    record(&owner);
    assert_eq!(
        Owner::report(&owner, &Ok(()))["data"]["records"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[test]
fn strict_schema_rejects_unknown_duplicate_types_and_stale_owners() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let reader = Reader::new(&owner);
    let original: Value = serde_json::from_slice(&request_for(&reader)).unwrap();
    let mut variants = vec![Value::Null, json!([]), json!(false)];
    for field in ["protocol", "requestId", "owner", "operation"] {
        let mut v = original.clone();
        v.as_object_mut().unwrap().remove(field);
        variants.push(v);
        let mut v = original.clone();
        v[field] = json!(1);
        variants.push(v);
    }
    for (field, value) in [
        ("protocol", json!("unknown/1")),
        ("requestId", json!("")),
        ("requestId", json!("x".repeat(129))),
        ("requestId", json!("a\n")),
        ("requestId", json!("中文")),
        ("owner", json!("x".repeat(257))),
        ("owner", json!("")),
        ("operation", json!({"op":"close"})),
        (
            "operation",
            json!({"op":"read-resource-decode","pointer":1}),
        ),
    ] {
        let mut v = original.clone();
        v[field] = value;
        variants.push(v);
    }
    let mut unknown = original.clone();
    unknown["pointer"] = json!(1);
    variants.push(unknown);
    for value in variants {
        let reply = reader.read(&serde_json::to_vec(&value).unwrap());
        assert_eq!(reply["status"], "REJECTED");
        assert_eq!(reply["error"]["code"], "PLAYER_DIAGNOSTIC_REQUEST_INVALID");
        assert_eq!(reply["data"], Value::Null);
    }
    let valid = String::from_utf8(request_for(&reader)).unwrap();
    let duplicate = valid.replacen('{', "{\"requestId\":\"duplicate\",", 1);
    assert_eq!(reader.read(duplicate.as_bytes())["status"], "REJECTED");
    for bytes in [b"{".as_slice(), b"\xff".as_slice()] {
        assert_eq!(
            reader.read(bytes)["error"]["code"],
            "PLAYER_DIAGNOSTIC_REQUEST_INVALID"
        );
    }
    let mut stale = original.clone();
    stale["owner"] = json!("session:obsolete");
    let reply = reader.read(&serde_json::to_vec(&stale).unwrap());
    assert_eq!(reply["requestId"], "read:one");
    assert_eq!(reply["error"]["code"], "PLAYER_DIAGNOSTIC_OWNER_STALE");
    assert_eq!(reply["data"], Value::Null);
    assert_eq!(reader.read(&request_for(&reader))["status"], "OBSERVED");
}

#[test]
fn framing_limits_and_malformed_recovery_keep_one_request_boundary() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let reader = Reader::new(&owner);
    let raw = request_for(&reader);
    let mut exact = raw.clone();
    exact.resize(MAX_INPUT, b' ');
    exact.push(b'\n');
    let mut output = vec![];
    serve(&reader, Cursor::new(exact), &mut output).unwrap();
    assert_eq!(values(&output)[1]["status"], "OBSERVED");
    for (wire, code) in [
        (vec![b'x'; MAX_INPUT + 2], "PLAYER_DIAGNOSTIC_FRAME_LIMIT"),
        (raw.clone(), "PLAYER_DIAGNOSTIC_FRAME_INCOMPLETE"),
    ] {
        let mut output = vec![];
        assert_eq!(
            serve(&reader, Cursor::new(wire), &mut output).unwrap_err(),
            code
        );
        let rows = values(&output);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1]["error"]["code"], code);
        assert_eq!(rows[1]["data"], Value::Null);
    }
    let mut recover = b"{\n".to_vec();
    recover.extend(&raw);
    recover.push(b'\n');
    let mut output = vec![];
    serve(&reader, Cursor::new(recover), &mut output).unwrap();
    let rows = values(&output);
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[1]["status"], "REJECTED");
    assert_eq!(rows[2]["status"], "OBSERVED");
    let mut output = vec![];
    serve(&reader, Cursor::new(vec![]), &mut output).unwrap();
    assert_eq!(values(&output).len(), 1);
    assert_eq!(reader.read(&raw)["status"], "OBSERVED");
}

struct TrackedInput {
    input: Cursor<Vec<u8>>,
    consumed: Arc<AtomicUsize>,
}
impl Read for TrackedInput {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.input.read(buf)?;
        self.consumed.fetch_add(n, Ordering::SeqCst);
        Ok(n)
    }
}
impl BufRead for TrackedInput {
    fn fill_buf(&mut self) -> io::Result<&[u8]> {
        self.input.fill_buf()
    }
    fn consume(&mut self, n: usize) {
        self.input.consume(n);
        self.consumed.fetch_add(n, Ordering::SeqCst);
    }
}
struct BlockedWriter {
    calls: usize,
    entered: mpsc::Sender<()>,
    release: mpsc::Receiver<()>,
}
impl Write for BlockedWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.calls += 1;
        if self.calls == 2 {
            self.entered.send(()).unwrap();
            self.release.recv_timeout(Duration::from_secs(10)).unwrap();
        }
        Ok(buf.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
#[test]
fn blocked_pipe_does_not_hold_collector_or_lifecycle_and_does_not_read_ahead() {
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let reader = Reader::new(&owner);
    record(&owner);
    let request = request_for(&reader);
    let mut first = request.clone();
    first.push(b'\n');
    let size = first.len();
    let mut input = first.clone();
    input.extend(first);
    let consumed = Arc::new(AtomicUsize::new(0));
    let count = consumed.clone();
    let control = reader.clone();
    let (entered, ready) = mpsc::channel();
    let (release, wait) = mpsc::channel();
    let worker = thread::spawn(move || {
        serve(
            &control,
            TrackedInput {
                input: Cursor::new(input),
                consumed: count,
            },
            BlockedWriter {
                calls: 0,
                entered,
                release: wait,
            },
        )
    });
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(consumed.load(Ordering::SeqCst), size);
    let close = reader.clone();
    let (finished, complete) = mpsc::channel();
    let closer = thread::spawn(move || {
        close.close();
        finished.send(()).unwrap();
    });
    let closed_without_release = complete.recv_timeout(Duration::from_secs(2)).is_ok();
    record(&owner);
    let report = Owner::report(&owner, &Ok(()));
    let response = reader.read(&request);
    release.send(()).unwrap();
    worker.join().unwrap().unwrap();
    closer.join().unwrap();
    assert!(closed_without_release);
    assert_eq!(response["status"], "CLOSED");
    assert_eq!(report["data"]["records"].as_array().unwrap().len(), 2);
    assert_eq!(report["outstandingContexts"], 0);
}

#[test]
fn broken_output_and_oversized_reply_are_explicit_and_do_not_disable_owner() {
    struct Broken;
    impl Write for Broken {
        fn write(&mut self, _: &[u8]) -> io::Result<usize> {
            Err(io::ErrorKind::BrokenPipe.into())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    let owner = Owner::new(|| {
        ai_game_runtime::admission::session_id().map_err(|_| "PLAYER_DECODE_OWNER_ID".into())
    })
    .unwrap();
    let reader = Reader::new(&owner);
    assert_eq!(
        serve(&reader, Cursor::new(vec![]), Broken).unwrap_err(),
        "PLAYER_DIAGNOSTIC_WRITE"
    );
    assert_eq!(reader.read(&request_for(&reader))["status"], "OBSERVED");
    let mut bytes = vec![];
    assert_eq!(
        write(&mut bytes, &json!({"data":"x".repeat(MAX_REPLY)})).unwrap_err(),
        "PLAYER_DIAGNOSTIC_REPLY_LIMIT"
    );
    assert!(bytes.is_empty());
}

#[test]
fn selected_transport_requires_live_observation_and_rejects_stdin_conflicts() {
    let args = |values: &[&str]| values.iter().map(OsString::from).collect::<Vec<_>>();
    assert!(!selected(&[], false).unwrap());
    assert!(selected(&args(&["--player-diagnostics-stdio", PROTOCOL]), true).unwrap());
    assert!(selected(&args(&["--player-diagnostics-stdio", PROTOCOL]), false).is_err());
    for values in [
        vec!["--player-diagnostics-stdio"],
        vec!["--player-diagnostics-stdio", "unknown/1"],
        vec![
            "--player-diagnostics-stdio",
            PROTOCOL,
            "--player-diagnostics-stdio",
            PROTOCOL,
        ],
        vec![
            "--player-diagnostics-stdio",
            PROTOCOL,
            "--audio-device-stdio",
        ],
    ] {
        assert_eq!(
            selected(&args(&values), true).unwrap_err(),
            "PLAYER_DIAGNOSTIC_SELECTION"
        );
    }
}
