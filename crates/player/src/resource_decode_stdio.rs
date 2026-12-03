//! Read-only own-process diagnostics. Pipe waits never enter window dispatch.
use crate::resource_decode_cost::Observer;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    ffi::OsString,
    io::{self, BufRead, Read, Write},
    sync::{Arc, Mutex},
    thread::{self, JoinHandle},
};
const MAX_INPUT: usize = 4096;
const MAX_REPLY: usize = 540672;
const PROTOCOL: &str = "native-player-diagnostics/1";

struct State {
    owner: String,
    collector: Mutex<Option<Observer>>,
}
#[derive(Clone)]
pub struct Reader(Arc<State>);
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Operation {
    op: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    protocol: String,
    #[serde(rename = "requestId")]
    request_id: String,
    owner: String,
    operation: Operation,
}
fn request(bytes: &[u8]) -> Result<Request, &'static str> {
    let invalid = "PLAYER_DIAGNOSTIC_REQUEST_INVALID";
    if bytes.len() > MAX_INPUT {
        return Err(invalid);
    }
    let request: Request = serde_json::from_slice(bytes).map_err(|_| invalid)?;
    if request.protocol != PROTOCOL
        || request.operation.op != "read-resource-decode"
        || request.request_id.is_empty()
        || request.request_id.len() > 128
        || !request
            .request_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_:./-".contains(&b))
        || request.owner.is_empty()
        || request.owner.len() > 256
    {
        return Err(invalid);
    }
    Ok(request)
}
impl Reader {
    pub(crate) fn owner(&self) -> &str {
        &self.0.owner
    }
    pub fn new(owner: &crate::resource_decode_live::Owner) -> Self {
        let (owner, collector) = owner.read_source();
        Self(Arc::new(State {
            owner,
            collector: Mutex::new(Some(collector)),
        }))
    }
    pub fn close(&self) {
        self.0
            .collector
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
    }
    fn reply(&self, id: &str, status: &str, code: Option<&str>, data: Value) -> Value {
        json!({"protocol":PROTOCOL,"requestId":id,"owner":self.0.owner,"status":status,
            "scope":"player-lifetime-decoder-invocations","qualification":"NOT_EVALUATED",
            "data":data,"error":code.map(|code|json!({"code":code}))})
    }
    fn reject(&self, id: &str, code: &str) -> Value {
        self.reply(id, "REJECTED", Some(code), Value::Null)
    }
    pub fn read(&self, bytes: &[u8]) -> Value {
        let request = match request(bytes) {
            Ok(request) => request,
            Err(code) => return self.reject("invalid", code),
        };
        if request.owner != self.0.owner {
            return self.reject(&request.request_id, "PLAYER_DIAGNOSTIC_OWNER_STALE");
        }
        // Admission is linearized here; a previously admitted read is a snapshot,
        // not a claim the process is still running when its pipe write completes.
        let collector = self
            .0
            .collector
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        match collector {
            Some(collector) => self.reply(
                &request.request_id,
                "OBSERVED",
                None,
                serde_json::to_value(collector.snapshot()).expect("finite bounded decoder data"),
            ),
            None => self.reply(
                &request.request_id,
                "CLOSED",
                Some("PLAYER_DIAGNOSTIC_CLOSED"),
                Value::Null,
            ),
        }
    }
}
fn write(writer: &mut impl Write, value: &Value) -> Result<(), String> {
    let mut bytes = serde_json::to_vec(value).map_err(|_| "PLAYER_DIAGNOSTIC_SERIALIZE")?;
    if bytes.len() > MAX_REPLY {
        return Err("PLAYER_DIAGNOSTIC_REPLY_LIMIT".into());
    }
    bytes.push(b'\n');
    writer
        .write_all(&bytes)
        .and_then(|_| writer.flush())
        .map_err(|_| "PLAYER_DIAGNOSTIC_WRITE".into())
}
pub fn serve(
    control: &Reader,
    mut input: impl BufRead,
    mut output: impl Write,
) -> Result<(), String> {
    write(
        &mut output,
        &control.reply("diagnostics:attached", "ATTACHED", None, Value::Null),
    )?;
    loop {
        let mut bytes = Vec::with_capacity(MAX_INPUT + 2);
        let count = input
            .by_ref()
            .take((MAX_INPUT + 2) as u64)
            .read_until(b'\n', &mut bytes)
            .map_err(|_| "PLAYER_DIAGNOSTIC_READ")?;
        if count == 0 {
            return Ok(());
        }
        if bytes.last() != Some(&b'\n') || bytes.len() > MAX_INPUT + 1 {
            let code = if bytes.len() > MAX_INPUT {
                "PLAYER_DIAGNOSTIC_FRAME_LIMIT"
            } else {
                "PLAYER_DIAGNOSTIC_FRAME_INCOMPLETE"
            };
            write(&mut output, &control.reject("invalid", code))?;
            return Err(code.into());
        }
        bytes.pop();
        write(&mut output, &control.read(&bytes))?;
    }
}
pub fn start(control: Reader) -> Result<JoinHandle<()>, String> {
    thread::Builder::new().name("player-diagnostics-stdio".into()).spawn(move || {
        // stdout is locked only by its write calls, never while waiting on stdin.
        if let Err(code)=serve(&control,io::stdin().lock(),io::stdout()) {
            eprintln!("{}",json!({"kind":"native-player-diagnostic-stream/1","status":"failed","code":code}));
        }
    }).map_err(|_|"PLAYER_DIAGNOSTIC_THREAD".into())
}
pub fn selected(arguments: &[OsString], live_selected: bool) -> Result<bool, String> {
    let positions: Vec<_> = arguments
        .iter()
        .enumerate()
        .filter(|(_, a)| *a == "--player-diagnostics-stdio")
        .map(|(i, _)| i)
        .collect();
    if positions.is_empty() {
        return Ok(false);
    }
    if !live_selected
        || positions.len() != 1
        || arguments.get(positions[0] + 1).and_then(|a| a.to_str()) != Some(PROTOCOL)
        || arguments.iter().any(|a| a == "--audio-device-stdio")
    {
        return Err("PLAYER_DIAGNOSTIC_SELECTION".into());
    }
    Ok(true)
}

#[cfg(test)]
#[path = "resource_decode_stdio_tests.rs"]
mod tests;
