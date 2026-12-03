//! Bounded OS-clock adapter for Studio. No world or guest is opened in this mode.
use ai_game_runtime::host_schedule::{Decision, HostSchedule, PERIOD_NS};
use serde::Deserialize;
use serde_json::json;
use std::{
    io::{self, Write},
    sync::mpsc,
    time::{Duration, Instant},
};

#[path = "host_schedule_port/wait.rs"]
pub(super) mod wait;

const VERSION: &str = "engine-host-schedule/1";
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: String,
    id: u64,
    action: Action,
}
#[derive(Deserialize)]
#[serde(tag = "op", deny_unknown_fields)]
enum Action {
    #[serde(rename = "resume")]
    Resume {},
    #[serde(rename = "pause")]
    Pause {},
    #[serde(rename = "reset")]
    Reset {},
    #[serde(rename = "complete")]
    Complete {
        epoch: u64,
        permit: u64,
        executed: bool,
    },
    #[serde(rename = "manual")]
    Manual { ticks: u32 },
    #[serde(rename = "fail")]
    Fail {},
}
fn write(out: &mut impl Write, value: serde_json::Value) -> io::Result<()> {
    serde_json::to_writer(&mut *out, &value)?;
    out.write_all(b"\n")?;
    out.flush()
}
pub(super) fn serve() -> io::Result<()> {
    let (send, receive) = mpsc::sync_channel(8);
    std::thread::spawn(move || {
        let mut input = io::stdin().lock();
        loop {
            let result = super::read_frame(&mut input, 512).and_then(|bytes| {
                if bytes.is_empty() {
                    return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "CLOSED"));
                }
                serde_json::from_slice::<Request>(&bytes).map_err(io::Error::other)
            });
            let done = result.is_err();
            if send.send(result).is_err() || done {
                break;
            }
        }
    });
    let origin = Instant::now();
    let now = || origin.elapsed().as_nanos() as i128;
    let mut core = HostSchedule::new(0, PERIOD_NS).unwrap();
    core.pause(0);
    let mut out = io::stdout().lock();
    let mut last_id = 0;
    let mut epoch = 1u64;
    let mut permit = 0u64;
    let mut notified_overload = false;
    write(&mut out, json!({"version":VERSION,"status":"ready"}))?;
    loop {
        let time = now();
        let timeout = match core.decision(time) {
            Decision::Tick => {
                core.admit(time).map_err(io::Error::other)?;
                permit = permit
                    .checked_add(1)
                    .ok_or_else(|| io::Error::other("PERMIT_EXHAUSTED"))?;
                write(
                    &mut out,
                    json!({"version":VERSION,"status":"tick","epoch":epoch,"permit":permit}),
                )?;
                None
            }
            Decision::WaitUntil(deadline) => {
                Some(Duration::from_nanos((deadline - time).max(1) as u64))
            }
            Decision::Overloaded => {
                if !notified_overload {
                    write(
                        &mut out,
                        json!({"version":VERSION,"status":"overloaded","debtNs":core.debt(time)}),
                    )?;
                    notified_overload = true;
                }
                None
            }
            _ => None,
        };
        let request = match wait::receive(&receive, timeout) {
            Ok(Ok(r)) => r,
            Ok(Err(e)) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            Ok(Err(e)) => {
                write(
                    &mut out,
                    json!({"version":VERSION,"status":"failed","code":"HOST_SCHEDULE_REQUEST_INVALID"}),
                )?;
                return Err(e);
            }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => return Ok(()),
        };
        if request.version != VERSION || request.id <= last_id || request.id > 9_007_199_254_740_991
        {
            write(
                &mut out,
                json!({"version":VERSION,"status":"failed","code":"HOST_SCHEDULE_REQUEST_IDENTITY"}),
            )?;
            return Err(io::Error::other("HOST_SCHEDULE_REQUEST_IDENTITY"));
        }
        last_id = request.id;
        let time = now();
        let result = match request.action {
            Action::Resume {} => {
                let result = core.resume(time);
                if result.is_ok() {
                    notified_overload = false;
                }
                result
            }
            Action::Pause {} => {
                core.pause(time);
                Ok(())
            }
            Action::Reset {} => {
                core.restored(time);
                core.pause(time);
                epoch += 1;
                notified_overload = false;
                Ok(())
            }
            Action::Complete {
                epoch: e,
                permit: p,
                executed,
            } => {
                if e != epoch || p != permit {
                    Err("HOST_SCHEDULE_PERMIT_STALE")
                } else {
                    core.complete(time, executed)
                }
            }
            Action::Manual { ticks } => {
                if ticks == 0 || ticks > 8 {
                    Err("HOST_SCHEDULE_MANUAL_LIMIT")
                } else if core.decision(time) == Decision::Failed {
                    Err("HOST_SCHEDULE_FAILED")
                } else if !core.paused() || core.in_flight() {
                    Err("HOST_SCHEDULE_BUSY")
                } else {
                    for _ in 0..ticks {
                        core.request_step().map_err(io::Error::other)?;
                        core.admit(time).map_err(io::Error::other)?;
                        core.complete(time, true).map_err(io::Error::other)?;
                    }
                    Ok(())
                }
            }
            Action::Fail {} => {
                core.fail();
                Ok(())
            }
        };
        write(
            &mut out,
            json!({"version":VERSION,"status":"ack","id":last_id,"error":result.err(),"paused":core.paused(),"overloaded":core.overloaded()}),
        )?;
    }
}
