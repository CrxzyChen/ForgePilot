//! Explicit document2 layout process. Font/image resource delivery and ordered
//! publication stamping belong to the composing host, not this geometry port.
#[path = "ui_runtime_v2/protocol.rs"]
mod protocol;
#[path = "ui_runtime_v2/project_fonts.rs"]
mod project_fonts;
#[cfg(test)]
#[path = "ui_runtime_v2/tests.rs"]
mod tests;
#[cfg(test)]
#[path = "ui_runtime_v2/project_tests.rs"]
mod project_tests;

use serde_json::json;
use std::io::{self, BufRead, Read, Write};

const FRAME_LIMIT: usize = 8 * 1024 * 1024;

/// Overflow and output failures terminate the connection: no uncertain command
/// is replayed and no suffix of an oversized input is treated as a new frame.
fn serve(input: &mut impl BufRead, output: &mut impl Write) -> io::Result<()> {
    let mut process = protocol::Process::default();
    loop {
        let mut bytes = Vec::new();
        let count = input
            .take((FRAME_LIMIT + 1) as u64)
            .read_until(b'\n', &mut bytes)?;
        if count == 0 {
            return Ok(());
        }
        if count > FRAME_LIMIT {
            writeln!(
                output,
                "{}",
                json!({"ok":false,"error":"NATIVE_UI_REQUEST_TOO_LARGE"})
            )?;
            return output.flush();
        }
        let result = process.request(&bytes);
        let response = match result {
            Ok(value) => json!({"ok":true,"value":value}),
            Err(error) => json!({"ok":false,"error":error}),
        };
        let mut frame = BoundedFrame(Vec::new());
        if serde_json::to_writer(&mut frame, &response).is_err() || frame.0.len() >= FRAME_LIMIT {
            writeln!(
                output,
                "{}",
                json!({"ok":false,"error":"NATIVE_UI_REPLY_TOO_LARGE"})
            )?;
            return output.flush();
        }
        frame.0.push(b'\n');
        output.write_all(&frame.0)?;
        output.flush()?;
    }
}

struct BoundedFrame(Vec<u8>);
impl Write for BoundedFrame {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > FRAME_LIMIT - self.0.len() {
            return Err(io::Error::other("NATIVE_UI_REPLY_TOO_LARGE"));
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn main() -> io::Result<()> {
    serve(&mut io::stdin().lock(), &mut io::stdout().lock())
}
