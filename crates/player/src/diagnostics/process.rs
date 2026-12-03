//! Cold, explicitly selected own-process measurements. Never used by gameplay.
use super::{Value, json};

pub(super) fn supported() -> Result<(), String> {
    if cfg!(windows) {
        Ok(())
    } else {
        Err("NATIVE_PLAYER_PROCESS_WORK_UNSUPPORTED".into())
    }
}

pub(crate) fn snapshot(completed_steps: u64) -> Result<Value, String> {
    supported()?;
    #[cfg(windows)]
    {
        let value = windows::sample()?;
        let cpu = value
            .get("cpu_ms")
            .and_then(Value::as_f64)
            .filter(|v| v.is_finite() && *v >= 0.)
            .ok_or("NATIVE_PLAYER_PROCESS_WORK_INVALID")?;
        let bytes = |key| {
            value
                .get(key)
                .and_then(Value::as_u64)
                .filter(|v| *v > 0 && *v <= 9_007_199_254_740_991)
                .ok_or("NATIVE_PLAYER_PROCESS_WORK_INVALID")
        };
        let rss = bytes("rss_bytes")?;
        let peak = bytes("peak_rss_bytes")?;
        if value.as_object().map_or(0, |v| v.len()) != 3 || peak < rss {
            return Err("NATIVE_PLAYER_PROCESS_WORK_INVALID".into());
        }
        return Ok(
            json!({"completed_steps":completed_steps,"cpu_ms":cpu,"rss_bytes":rss,"peak_rss_bytes":peak}),
        );
    }
    #[cfg(not(windows))]
    {
        let _ = completed_steps;
        unreachable!()
    }
}

#[cfg(windows)]
mod windows {
    use super::Value;
    use std::{
        io::Read,
        os::windows::process::CommandExt,
        path::PathBuf,
        process::{Command, Stdio},
        thread,
        time::{Duration, Instant},
    };
    const OUTPUT_LIMIT: u64 = 8192;

    fn executable() -> Result<PathBuf, String> {
        let root =
            std::env::var_os("SystemRoot").ok_or("NATIVE_PLAYER_PROCESS_WORK_SYSTEM_PATH")?;
        let path = PathBuf::from(root).join("System32/WindowsPowerShell/v1.0/powershell.exe");
        if !path.is_absolute() || !path.is_file() {
            return Err("NATIVE_PLAYER_PROCESS_WORK_SYSTEM_PATH".into());
        }
        Ok(path)
    }

    // Private fixed-script runner; no request field or authored string reaches it.
    fn run(script: &str, timeout: Duration) -> Result<Vec<u8>, String> {
        let mut child = Command::new(executable()?)
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(0x08000000)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("NATIVE_PLAYER_PROCESS_WORK_SPAWN:{e}"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or("NATIVE_PLAYER_PROCESS_WORK_PIPE")?;
        let stderr = child
            .stderr
            .take()
            .ok_or("NATIVE_PLAYER_PROCESS_WORK_PIPE")?;
        let read = |stream: Box<dyn Read + Send>| {
            thread::spawn(move || {
                let mut bytes = Vec::new();
                stream
                    .take(OUTPUT_LIMIT + 1)
                    .read_to_end(&mut bytes)
                    .map(|_| bytes)
            })
        };
        let out = read(Box::new(stdout));
        let err = read(Box::new(stderr));
        let start = Instant::now();
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break Ok(status),
                Ok(None) if start.elapsed() < timeout => thread::sleep(Duration::from_millis(5)),
                Ok(None) => break Err("NATIVE_PLAYER_PROCESS_WORK_TIMEOUT".to_owned()),
                Err(e) => break Err(format!("NATIVE_PLAYER_PROCESS_WORK_WAIT:{e}")),
            }
        };
        if status.is_err() {
            let _ = child.kill();
            let _ = child.wait();
        }
        // The fixed script starts no descendants; child exit closes both pipes.
        let output = out.join();
        let errors = err.join();
        let output = output
            .map_err(|_| "NATIVE_PLAYER_PROCESS_WORK_READER")?
            .map_err(|e| format!("NATIVE_PLAYER_PROCESS_WORK_READ:{e}"))?;
        let errors = errors
            .map_err(|_| "NATIVE_PLAYER_PROCESS_WORK_READER")?
            .map_err(|e| format!("NATIVE_PLAYER_PROCESS_WORK_READ:{e}"))?;
        let status = status?;
        if output.len() > OUTPUT_LIMIT as usize || errors.len() > OUTPUT_LIMIT as usize {
            return Err("NATIVE_PLAYER_PROCESS_WORK_OUTPUT_LIMIT".into());
        }
        if !status.success() || !errors.is_empty() {
            return Err("NATIVE_PLAYER_PROCESS_WORK_READ_FAILED".into());
        }
        Ok(output)
    }

    pub(super) fn sample() -> Result<Value, String> {
        let script = format!(
            "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$p=Get-Process -Id {};@{{cpu_ms=$p.TotalProcessorTime.TotalMilliseconds;rss_bytes=$p.WorkingSet64;peak_rss_bytes=$p.PeakWorkingSet64}}|ConvertTo-Json -Compress",
            std::process::id()
        );
        serde_json::from_slice(&run(&script, Duration::from_secs(5))?)
            .map_err(|_| "NATIVE_PLAYER_PROCESS_WORK_INVALID".into())
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn player_process_sampler_timeout_kills_waits_and_joins_readers() {
            let started = Instant::now();
            assert_eq!(
                run("Start-Sleep -Seconds 30", Duration::from_millis(30)).unwrap_err(),
                "NATIVE_PLAYER_PROCESS_WORK_TIMEOUT"
            );
            assert!(started.elapsed() < Duration::from_secs(5));
            // A failed diagnostic must not poison subsequent actual own-process reads.
            assert!(sample().unwrap()["rss_bytes"].as_u64().unwrap() > 0);
        }
        #[test]
        fn player_process_sampler_bounds_output_and_rejects_failed_read() {
            assert_eq!(
                run("[Console]::Write('x'*9000)", Duration::from_secs(5)).unwrap_err(),
                "NATIVE_PLAYER_PROCESS_WORK_OUTPUT_LIMIT"
            );
            assert_eq!(
                run("exit 7", Duration::from_secs(5)).unwrap_err(),
                "NATIVE_PLAYER_PROCESS_WORK_READ_FAILED"
            );
        }
    }
}
