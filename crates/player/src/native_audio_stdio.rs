//! Opt-in process control, independent of the window/input thread. The OS pipe
//! applies backpressure; one parsed request is retained while its reply is pending.
use crate::{ai_game_audio::device::decode_request, audio::port::DeviceControl};
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, Read, Write},
    thread::{self, JoinHandle},
};
const MAX_LINE: u64 = 4096;

fn write_reply(writer: &mut impl Write, reply: &Value) -> Result<(), String> {
    let mut bytes = serde_json::to_vec(reply).map_err(|_| "NATIVE_AUDIO_CONTROL_SERIALIZE")?;
    bytes.push(b'\n');
    writer
        .write_all(&bytes)
        .and_then(|_| writer.flush())
        .map_err(|_| "NATIVE_AUDIO_CONTROL_WRITE".into())
}
fn rejected(control: &DeviceControl, code: &str) -> Value {
    let mut reply = control.snapshot();
    reply["requestId"] = json!("invalid");
    reply["error"] = json!({"code":code,"device":null,"generation":reply["generation"]});
    reply
}
pub fn serve(
    control: &DeviceControl,
    mut reader: impl BufRead,
    mut writer: impl Write,
) -> Result<(), String> {
    let mut attached = control.snapshot();
    attached["requestId"] = json!("device:attached");
    write_reply(&mut writer, &attached)?;
    loop {
        let mut line = Vec::with_capacity(MAX_LINE as usize + 2);
        let count = reader
            .by_ref()
            .take(MAX_LINE + 2)
            .read_until(b'\n', &mut line)
            .map_err(|_| "NATIVE_AUDIO_CONTROL_READ")?;
        if count == 0 {
            return Ok(());
        }
        let framed = line.last() == Some(&b'\n');
        if !framed || line.len() > MAX_LINE as usize + 1 {
            let code = if line.len() > MAX_LINE as usize {
                "NATIVE_AUDIO_CONTROL_FRAME_LIMIT"
            } else {
                "NATIVE_AUDIO_CONTROL_FRAME_INCOMPLETE"
            };
            write_reply(&mut writer, &rejected(control, code))?;
            return Err(code.into());
        }
        line.pop();
        let reply = match decode_request(&line) {
            Ok(raw) => control
                .request(raw)
                .recv()
                .unwrap_or_else(|_| rejected(control, "NATIVE_AUDIO_OWNER_STOPPED")),
            Err(code) => rejected(control, code),
        };
        write_reply(&mut writer, &reply)?;
    }
}

pub fn start(control: DeviceControl) -> Result<JoinHandle<()>, String> {
    thread::Builder::new()
        .name("native-audio-control-stdio".into())
        .spawn(move || {
            // Do not hold stdout's lock while waiting for input or a device response.
            if let Err(code) = serve(&control, io::stdin().lock(), io::stdout()) {
                eprintln!(
                    "{}",
                    json!({"kind":"native-audio-control-stream/1","status":"failed","code":code})
                );
            }
        })
        .map_err(|_| "NATIVE_AUDIO_CONTROL_THREAD".into())
}

#[cfg(test)]
#[path = "native_audio_stdio_tests.rs"]
mod tests;
