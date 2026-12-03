//! Private host wakeups only. No engine, world, SDK or authoritative clock.
use std::io::{self, BufRead, Write};
use std::time::Duration;

const VERSION: &str = "native-host-clock/1";
const MAX_FRAME: usize = 1024;
const MAX_ID: u64 = 9_007_199_254_740_991;

fn request(bytes: &[u8], previous: u64) -> Result<(u64, u64), &'static str> {
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| "INVALID_JSON")?;
    let fields = value.as_object().ok_or("INVALID_REQUEST")?;
    if fields.len() != 3
        || fields.get("version").and_then(serde_json::Value::as_str) != Some(VERSION)
    {
        return Err("INVALID_REQUEST");
    }
    let id = fields
        .get("id")
        .and_then(serde_json::Value::as_u64)
        .ok_or("INVALID_ID")?;
    let wait = fields
        .get("waitMicros")
        .and_then(serde_json::Value::as_u64)
        .ok_or("INVALID_WAIT")?;
    if id <= previous || id > MAX_ID {
        return Err("INVALID_ID");
    }
    if !(1..=100_000).contains(&wait) {
        return Err("INVALID_WAIT");
    }
    Ok((id, wait))
}

fn reply(out: &mut impl Write, value: &serde_json::Value) -> io::Result<()> {
    serde_json::to_writer(&mut *out, value)?;
    out.write_all(b"\n")?;
    out.flush()
}

// Incremental line admission: never read or allocate beyond the frame budget.
fn frame(input: &mut impl BufRead) -> Result<Option<Vec<u8>>, &'static str> {
    let mut bytes = Vec::with_capacity(MAX_FRAME);
    loop {
        let available = input.fill_buf().map_err(|_| "READ_FAILED")?;
        if available.is_empty() {
            return if bytes.is_empty() {
                Ok(None)
            } else {
                Err("PARTIAL_FRAME")
            };
        }
        let ending = available.iter().position(|&b| b == b'\n');
        let count = ending.map_or(available.len(), |i| i + 1);
        if bytes.len() + count > MAX_FRAME {
            return Err("FRAME_LIMIT");
        }
        bytes.extend_from_slice(&available[..count]);
        input.consume(count);
        if ending.is_some() {
            return Ok(Some(bytes));
        }
    }
}

fn serve(input: &mut impl BufRead, out: &mut impl Write) -> io::Result<()> {
    reply(
        out,
        &serde_json::json!({"version": VERSION, "status": "ready"}),
    )?;
    let mut previous = 0;
    loop {
        let admitted = match frame(input) {
            Ok(Some(bytes)) => request(&bytes, previous),
            Ok(None) => return Ok(()),
            Err(code) => Err(code),
        };
        let (id, wait) = match admitted {
            Ok(value) => value,
            Err(code) => {
                reply(
                    out,
                    &serde_json::json!({"version": VERSION, "status": "failed", "code": code}),
                )?;
                return Err(io::Error::new(io::ErrorKind::InvalidData, code));
            }
        };
        previous = id;
        std::thread::sleep(Duration::from_micros(wait));
        reply(
            out,
            &serde_json::json!({"version": VERSION, "status": "fired", "id": id}),
        )?;
    }
}

fn main() -> io::Result<()> {
    if std::env::args_os().len() != 1 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "No command-line arguments accepted",
        ));
    }
    serve(&mut io::stdin().lock(), &mut io::stdout().lock())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn admission_rejects_unknown_fields_and_non_integer_ids_or_waits() {
        for line in [
            r#"{"version":"native-host-clock/1","id":0,"waitMicros":1}"#,
            r#"{"version":"native-host-clock/1","id":9007199254740992,"waitMicros":1}"#,
            r#"{"version":"native-host-clock/1","id":1.5,"waitMicros":1}"#,
            r#"{"version":"native-host-clock/1","id":1,"waitMicros":0}"#,
            r#"{"version":"native-host-clock/1","id":1,"waitMicros":100001}"#,
            r#"{"version":"native-host-clock/1","id":1,"waitMicros":1,"extra":true}"#,
            r#"{"version":"native-host-clock/1","id":1,"wait":1}"#,
        ] {
            assert!(request(line.as_bytes(), 0).is_err(), "{line}");
        }
        assert_eq!(
            request(
                br#"{"version":"native-host-clock/1","id":2,"waitMicros":100000}"#,
                1
            ),
            Ok((2, 100_000))
        );
        assert_eq!(
            request(
                br#"{"version":"native-host-clock/1","id":2,"waitMicros":1}"#,
                2
            ),
            Err("INVALID_ID")
        );
    }

    #[test]
    fn oversized_or_partial_frame_cannot_dispatch_a_suffix() {
        let mut input = Cursor::new(vec![b' '; MAX_FRAME + 1]);
        assert_eq!(frame(&mut input), Err("FRAME_LIMIT"));
        assert_eq!(input.position(), 0);
        assert_eq!(frame(&mut Cursor::new(b"{}")), Err("PARTIAL_FRAME"));
        assert_eq!(frame(&mut Cursor::new(b"")), Ok(None));
    }
}
