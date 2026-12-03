//! Explicit process adapter. Only bounded bytes cross the two I/O threads;
//! the resident VM, world and shared scheduler stay on this owner thread.
use super::*;
use ai_game_core::execution::AnimationPoseSelection;
use ai_game_runtime::{
    host_schedule::{Decision, HostSchedule, PERIOD_NS},
    native_execution::{InputAction, InputPhase},
    native_session::AdvanceControllerRequest,
};
use std::{
    collections::VecDeque,
    sync::{Arc, atomic::{AtomicBool, AtomicUsize, Ordering}, mpsc},
    time::Instant,
};

const VERSION: &str = "native-run-loop/1";
const COMMAND_BYTES: usize = 256 * 1024 * 1024;
const FRAME_BYTES: usize = 4 * 1024 * 1024;
const OUTPUT_BYTES: usize = 64 * 1024 * 1024;
const CREDIT_COUNT: usize = 64;
const CREDIT_TIMEOUT: Duration = Duration::from_secs(5);
const SAFE_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Packet {
    version: String,
    id: u64,
    command: Operation,
}
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Operation {
    Execute { request: Request },
    Configure { advance: AdvanceRequest, actors: Option<Vec<AnimationPoseSelection>> },
    Resume { session: String, revision: String },
    Pause { session: String, revision: String },
    Step { session: String, revision: String },
    Input { session: String, revision: String, token: u64, input: InputAction, target_tick: Option<u64> },
    Release { session: String, revision: String, token: u64, input: InputAction, target_tick: Option<u64> },
    CancelInputs { session: String, revision: String },
    Ack { through: u64 },
    Close { session: String, revision: String },
}

#[derive(Debug, Serialize)]
struct InputReceipt { token: u64, tick: u64 }
struct QueuedInput { receipt: InputReceipt, input: InputAction, release: bool }
#[derive(Default)]
struct Inputs {
    queue: VecDeque<QueuedInput>,
    ordinary: usize,
    releases: usize,
    last_token: u64,
}
impl Inputs {
    fn admit(&mut self, tick: u64, token: u64, input: InputAction, release: bool,
        declarations: &InputDeclarations, target_tick: Option<u64>) -> Result<InputReceipt, ExecutionError> {
        if token <= self.last_token || token > SAFE_INTEGER {
            return Err(error("RUN_INPUT_TOKEN", "input token is stale or out of range"));
        }
        native_input_schema::validate_frames(declarations, &[vec![input.clone()]])?;
        let number_valid = |v: &Value| v.as_f64().is_some_and(|n|
            n.is_finite() && (n.fract() != 0.0 || n.abs() <= SAFE_INTEGER as f64));
        if !(input.value.is_boolean() || number_valid(&input.value)
            || input.value.as_array().is_some_and(|a| (a.len() == 2 || a.len() == 3) && a.iter().all(number_valid))) {
            return Err(error("SDK_INPUT_INVALID", "input numeric value is outside the native domain"));
        }
        if release && !matches!((&input.phase, &input.value),
            (InputPhase::Released, Value::Bool(false)))
            && !(release && input.phase == InputPhase::Value && input.value.as_f64() == Some(0.0)) {
            return Err(error("RUN_RELEASE_VALUE", "release must be false or zero"));
        }
        if release && self.releases == 256 {
            return Err(error("RUN_RELEASE_CAPACITY", "release reserve exhausted; connection must retire"));
        }
        if !release && self.ordinary == 256 {
            return Err(error("RUN_INPUT_CAPACITY", "ordinary input mailbox is full"));
        }
        if tick > SAFE_INTEGER { return Err(error("RUN_TICK_LIMIT", "Tick exhausted")); }
        let count = |target| self.queue.iter().filter(|i| i.receipt.tick == target).count();
        let target = if let Some(target) = target_tick {
            if target > SAFE_INTEGER || !target.checked_sub(tick).is_some_and(|offset| offset < 64) {
                return Err(error("RUN_INPUT_TARGET", "target Tick must be within the next 64 native Ticks"));
            }
            if count(target) >= 256 { return Err(error("RUN_INPUT_TICK_CAPACITY", "target Tick input frame is full")); }
            target
        } else {
            (0..64).filter_map(|offset| tick.checked_add(offset).filter(|n| *n <= SAFE_INTEGER))
                .find(|target| count(*target) < 256)
                .ok_or_else(|| error("RUN_TICK_LIMIT", "no input Tick available"))?
        };
        // Explicit future targets cannot block earlier inputs at the head of
        // the mailbox. Insert after equal targets to retain admission order.
        let at = self.queue.iter().position(|i| i.receipt.tick > target).unwrap_or(self.queue.len());
        self.queue.insert(at, QueuedInput {
            receipt: InputReceipt {token, tick: target}, input, release,
        });
        if release { self.releases += 1; } else { self.ordinary += 1; }
        self.last_token = token;
        Ok(InputReceipt { token, tick: target })
    }
    fn frame(&self, tick: u64) -> Vec<InputAction> {
        self.queue.iter().take_while(|i| i.receipt.tick == tick)
            .map(|i| i.input.clone()).collect()
    }
    fn commit(&mut self, tick: u64) -> Vec<InputReceipt> {
        let mut applied = Vec::new();
        while self.queue.front().is_some_and(|i| i.receipt.tick == tick) {
            let i = self.queue.pop_front().expect("front checked");
            if i.release { self.releases -= 1; } else { self.ordinary -= 1; }
            applied.push(i.receipt);
        }
        applied
    }
    fn cancel(&mut self) -> Vec<InputReceipt> {
        self.ordinary = 0; self.releases = 0;
        self.queue.drain(..).map(|i| i.receipt).collect()
    }
}

struct Credit { serial: u64, bytes: usize, sent: Instant }
#[derive(Default)]
struct Credits {
    pending: VecDeque<Credit>,
    bytes: usize,
    issued: u64,
    acknowledged: u64,
}
impl Credits {
    fn check(&self, now: Instant) -> io::Result<()> {
        if self.pending.front().is_some_and(|c| now.duration_since(c.sent) >= CREDIT_TIMEOUT) {
            return Err(io::Error::other("RUN_CREDIT_TIMEOUT"));
        }
        Ok(())
    }
    fn admit(&mut self, bytes: usize, now: Instant) -> io::Result<u64> {
        self.check(now)?;
        if self.pending.len() == CREDIT_COUNT || self.bytes + bytes > OUTPUT_BYTES || self.issued == SAFE_INTEGER {
            return Err(io::Error::other("RUN_OUTPUT_CREDIT"));
        }
        self.issued += 1; self.bytes += bytes;
        self.pending.push_back(Credit {serial: self.issued, bytes, sent: now});
        Ok(self.issued)
    }
    fn ack(&mut self, through: u64) -> io::Result<()> {
        if through <= self.acknowledged || through > self.issued {
            return Err(io::Error::other("RUN_CREDIT_ACK"));
        }
        while self.pending.front().is_some_and(|c| c.serial <= through) {
            self.bytes -= self.pending.pop_front().expect("front checked").bytes;
        }
        self.acknowledged = through;
        Ok(())
    }
}

/// Reservation includes buffers held by the writer/reader, not just the channel.
fn reserve(total: &AtomicUsize, bytes: usize, limit: usize) -> bool {
    total.fetch_update(Ordering::AcqRel, Ordering::Acquire,
        |n| n.checked_add(bytes).filter(|sum| *sum <= limit)).is_ok()
}
fn read_command(input: &mut impl BufRead, queued: &AtomicUsize) -> io::Result<Vec<u8>> {
    // Only this reader reserves input bytes; the owner can only release them.
    // Reserve the entire available staging allowance before growing a buffer.
    let available = COMMAND_BYTES - queued.load(Ordering::Acquire);
    if !reserve(queued, available, COMMAND_BYTES) {
        return Err(io::Error::other("RUN_INPUT_BYTES"));
    }
    match read_frame(input, available as u64) {
        Ok(frame) if frame.last() == Some(&b'\n') && frame.len() <= available => {
            queued.fetch_sub(available - frame.len(), Ordering::AcqRel);
            Ok(frame)
        }
        _ => {
            queued.fetch_sub(available, Ordering::AcqRel);
            Err(io::Error::other("RUN_INPUT_FRAME_OR_EOF"))
        }
    }
}
struct Output {
    sender: mpsc::SyncSender<Vec<u8>>,
    bytes: Arc<AtomicUsize>,
    failed: Arc<AtomicBool>,
    done: mpsc::Receiver<io::Result<()>>,
}
impl Output {
    fn new() -> Self {
        let (sender, receiver) = mpsc::sync_channel::<Vec<u8>>(16);
        let (complete, done) = mpsc::sync_channel(1);
        let bytes = Arc::new(AtomicUsize::new(0));
        let failed = Arc::new(AtomicBool::new(false));
        let used = bytes.clone(); let broken = failed.clone();
        std::thread::spawn(move || {
            let result = (|| {
                let mut output = io::stdout().lock();
                for frame in receiver {
                    output.write_all(&frame)?; output.flush()?;
                    used.fetch_sub(frame.len(), Ordering::AcqRel);
                }
                Ok(())
            })();
            if result.is_err() { broken.store(true, Ordering::Release); }
            let _ = complete.send(result);
        });
        Self {sender, bytes, failed, done}
    }
    fn send(&self, bytes: Vec<u8>) -> io::Result<()> {
        if self.failed.load(Ordering::Acquire) { return Err(io::Error::other("RUN_OUTPUT_CLOSED")); }
        if !reserve(&self.bytes, bytes.len(), OUTPUT_BYTES) {
            return Err(io::Error::other("RUN_OUTPUT_BYTES"));
        }
        let len = bytes.len();
        if self.sender.try_send(bytes).is_err() {
            self.bytes.fetch_sub(len, Ordering::AcqRel);
            return Err(io::Error::other("RUN_OUTPUT_QUEUE"));
        }
        Ok(())
    }
    fn finish(self) -> io::Result<()> {
        drop(self.sender);
        // A blocked OS stdout write cannot be joined indefinitely. Returning
        // exits this dedicated process; the host retains unconfirmed receipts.
        self.done.recv_timeout(Duration::from_secs(1))
            .map_err(|_| io::Error::other("RUN_OUTPUT_DRAIN_TIMEOUT"))?
    }
}

#[derive(Serialize)]
struct Envelope<'a> {
    version: &'static str,
    event: &'static str,
    id: u64,
    serial: u64,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<&'a ProcessReply>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'a ExecutionError>,
    inputs: &'a [InputReceipt],
}
fn encode(event: &'static str, id: u64, serial: u64, result: &mut Result<ProcessReply, ExecutionError>,
    inputs: &[InputReceipt], scratch: &mut ReplyFrame) -> io::Result<Vec<u8>> {
    let body = match result {
        Ok(ProcessReply::AdvanceController(AdvanceControllerReply {pose:Some(EncodedPose::Binary(pose)), ..})) => pose.take_values(),
        _ => Vec::new(),
    };
    scratch.encode(&Envelope {version: VERSION, event, id, serial, ok: result.is_ok(),
        result: result.as_ref().ok(), error: result.as_ref().err(), inputs})
        .map_err(|e| io::Error::other(e.detail))?;
    if body.len() > 963072 || scratch.bytes.len() + body.len() + 12 > FRAME_BYTES {
        return Err(io::Error::other("RUN_FRAME_LIMIT"));
    }
    let mut out = Vec::with_capacity(12 + scratch.bytes.len() + body.len());
    out.extend_from_slice(b"NBF1");
    out.extend_from_slice(&(scratch.bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(&scratch.bytes); out.extend_from_slice(&body);
    scratch.release();
    Ok(out)
}

struct Configuration { advance: AdvanceRequest, actors: Option<Vec<AnimationPoseSelection>> }
struct Owner {
    connection: Connection,
    config: Option<Configuration>,
    clock: HostSchedule,
    origin: Instant,
    inputs: Inputs,
    credits: Credits,
    scratch: ReplyFrame,
    failed: bool,
    overload_reported: bool,
}
impl Owner {
    fn new() -> Self {
        let mut clock = HostSchedule::new(0, PERIOD_NS).expect("constant period");
        clock.pause(0);
        Self {
            connection: Connection {schedule: Default::default(), input_actions: InputDeclarations::new(),
                session: None, identity: None, pose_trace_remaining: 0, compound_trace_remaining: 0,
                compound_trace_after_tick: 0},
            config: None, clock, origin: Instant::now(), inputs: Inputs::default(),
            credits: Credits::default(), scratch: ReplyFrame {bytes: Vec::new()},
            failed: false, overload_reported: false,
        }
    }
    fn now(&self) -> i128 { self.origin.elapsed().as_nanos() as i128 }
    fn check(&self, session: &str, revision: &str) -> Result<(), ExecutionError> {
        self.connection.check(session, revision)
    }
    fn paused(&self) -> Result<(), ExecutionError> {
        if !self.clock.paused() { return Err(error("RUN_NOT_PAUSED", "pause at native commit boundary first")); }
        Ok(())
    }
    fn ready(&self) -> Result<(), ExecutionError> {
        if self.failed { return Err(error("RUN_FAILED", "explicit world replacement required")); }
        if self.config.is_none() { return Err(error("RUN_NOT_CONFIGURED", "configure the current frontier first")); }
        Ok(())
    }
    fn state(&self, status: &str) -> ProcessReply {
        ProcessReply::Value(json!({"status": status,
            "session": self.connection.identity.as_ref().map(|i| &i.0),
            "revision": self.connection.identity.as_ref().map(|i| &i.1),
            "tick": self.config.as_ref().map(|c| c.advance.expected_tick),
            "sequence": self.config.as_ref().map(|c| c.advance.sequence),
            "queued_inputs": self.inputs.queue.len(), "debt_ns": self.clock.debt(self.now()),
            "commit_serial": self.credits.issued}))
    }
    fn operation(&mut self, op: Operation, output: &Output) -> Result<ProcessReply, ExecutionError> {
        match op {
            Operation::Execute {request} => {
                self.paused()?;
                if !self.inputs.queue.is_empty() {
                    return Err(error("RUN_INPUTS_PENDING", "cancel queued inputs before external session operations"));
                }
                // The selected adapter owns its clock. A second schedule cannot
                // issue permits to this world, even while paused.
                if matches!(&request.command, Command::HostSchedule {..}
                    | Command::Advance {schedule: Some(_), ..}
                    | Command::AdvanceController {schedule: Some(_), ..}) {
                    return Err(error("RUN_SCHEDULE_OWNERSHIP", "run loop owns native scheduling"));
                }
                let replacement = matches!(&request.command, Command::Open {..}
                    | Command::Restore {..} | Command::RestorePhysics {..}
                    | Command::ReplaceScene {..} | Command::Close {..});
                let advance = matches!(&request.command, Command::Advance {..} | Command::AdvanceController {..});
                if advance && self.config.is_some() {
                    return Err(error("RUN_SCHEDULE_OWNERSHIP", "configured manual execution must use Step"));
                }
                let result = self.connection.execute_typed(request)?;
                if replacement {
                    self.config = None; self.failed = false;
                    self.inputs = Inputs::default();
                    self.clock.restored(self.now()); self.clock.pause(self.now());
                } else if advance {
                    // Explicit legacy/manual requests are legal only before
                    // configuration, otherwise debt must be repaid by Step.
                    self.config = None;
                }
                Ok(result)
            }
            Operation::Configure {advance, actors} => {
                self.paused()?;
                if self.failed { return Err(error("RUN_FAILED", "restore failed world before configuring")); }
                if advance.inputs != vec![Vec::<InputAction>::new()] || advance.sequence >= SAFE_INTEGER
                    || advance.expected_tick >= SAFE_INTEGER || !advance.persistence_inputs.is_empty() && advance.persistence_boundary.as_deref() != Some("yield/1") {
                    return Err(error("RUN_CONFIGURATION", "one empty input frame and safe frontier required"));
                }
                self.connection.session.as_ref().ok_or_else(|| error("SDK_SESSION_CLOSED", "no session"))?
                    .validate_scheduled_advance(&advance)?;
                if let Some(ref selected) = actors {
                    // Existing resource/selection preflight still runs on every
                    // actual advance_controller. Bound configuration storage now.
                    if selected.len() > 256 { return Err(error("RUN_ACTOR_LIMIT", "too many actor selections")); }
                }
                self.config = Some(Configuration {advance, actors});
                Ok(self.state("configured"))
            }
            Operation::Resume {session, revision} => {
                self.check(&session, &revision)?; self.ready()?;
                self.clock.resume(self.now()).map_err(|code| error(code, self.clock.debt(self.now())))?;
                self.overload_reported = false;
                Ok(self.state("running"))
            }
            Operation::Pause {session, revision} => {
                self.check(&session, &revision)?; self.clock.pause(self.now());
                Ok(self.state("paused"))
            }
            Operation::Step {session, revision} => {
                self.check(&session, &revision)?; self.ready()?;
                self.clock.request_step().map_err(|code| error(code, code))?;
                self.tick(output).map_err(|e| error("RUN_OUTPUT_FAILED", e))?;
                Ok(self.state("stepped"))
            }
            Operation::Input {session, revision, token, input, target_tick} => {
                self.accept_input(&session, &revision, token, input, false, target_tick)
            }
            Operation::Release {session, revision, token, input, target_tick} => {
                self.accept_input(&session, &revision, token, input, true, target_tick)
            }
            Operation::CancelInputs {session, revision} => {
                self.check(&session, &revision)?; self.paused()?;
                Ok(ProcessReply::Value(json!({"status":"cancelled", "inputs":self.inputs.cancel()})))
            }
            Operation::Ack {..} | Operation::Close {..} => unreachable!("handled by transport owner"),
        }
    }
    fn accept_input(&mut self, session: &str, revision: &str, token: u64, input: InputAction, release: bool, target_tick: Option<u64>) -> Result<ProcessReply, ExecutionError> {
        self.check(session, revision)?; self.ready()?;
        let tick = self.config.as_ref().expect("ready").advance.expected_tick;
        let receipt = self.inputs.admit(tick, token, input, release, &self.connection.input_actions, target_tick)?;
        Ok(ProcessReply::Value(json!({"status":"accepted", "input":receipt})))
    }
    fn tick(&mut self, output: &Output) -> io::Result<()> {
        // Reserve admission before mutating authority, never execute an extra
        // Tick after output credit has already been exhausted.
        self.credits.check(Instant::now())?;
        if self.credits.pending.len() == CREDIT_COUNT || self.credits.bytes > OUTPUT_BYTES - FRAME_BYTES {
            return Err(io::Error::other("RUN_OUTPUT_CREDIT"));
        }
        let config = self.config.as_mut().ok_or_else(|| io::Error::other("RUN_NOT_CONFIGURED"))?;
        let pending = self.connection.session.as_ref().expect("configured").pending_persistence_requests()
            .map_err(|e| io::Error::other(e.detail))?;
        if pending.iter().any(|p| !config.advance.persistence_inputs.iter().any(|i| i.id == p.id)) {
            self.clock.pause(self.now());
            // Step was requested before discovering persistence. Do not leave a
            // pending manual permit that could make resume fail indefinitely.
            if self.clock.decision(self.now()) == Decision::Tick {
                self.clock.admit(self.now()).map_err(io::Error::other)?;
                self.clock.complete(self.now(), false).map_err(io::Error::other)?;
            }
            let mut result = Ok(ProcessReply::Value(json!({"status":"persistence", "pending":pending})));
            let bytes = encode("paused", 0, 0, &mut result, &[], &mut self.scratch)?;
            output.send(bytes)?;
            return Ok(());
        }
        let tick = config.advance.expected_tick;
        let mut advance = config.advance.clone();
        advance.inputs = vec![self.inputs.frame(tick)];
        let actors = config.actors.clone();
        self.clock.admit(self.now()).map_err(io::Error::other)?;
        let mut result = match actors {
            Some(actors) => self.connection.advance_controller_result(AdvanceControllerRequest {
                version: "native-advance-controller/1".into(), advance, actors,
            }, Some(PoseDelivery::LayoutBinaryF64)).map(ProcessReply::AdvanceController),
            None => self.connection.advance_result(advance).map(ProcessReply::Advance),
        };
        let (committed, failure, next_tick) = match &result {
            Ok(ProcessReply::Advance(r)) => (!r.ticks.is_empty(), r.failure.is_some(), r.next_tick),
            Ok(ProcessReply::AdvanceController(r)) => (!r.advance.ticks.is_empty(),
                r.advance.failure.is_some() || r.presentation_failure.is_some(), r.advance.next_tick),
            _ => (false, true, tick),
        };
        self.clock.complete(self.now(), committed).map_err(io::Error::other)?;
        if failure { self.failed = true; self.clock.fail(); self.clock.pause(self.now()); }
        let applied = if committed { self.inputs.commit(tick) } else { Vec::new() };
        let config = self.config.as_mut().expect("configured");
        if result.is_ok() { config.advance.sequence += 1; }
        config.advance.expected_tick = next_tick;
        if committed { config.advance.persistence_inputs.clear(); }
        if next_tick >= SAFE_INTEGER || config.advance.sequence >= SAFE_INTEGER {
            self.failed = true; self.clock.fail(); self.clock.pause(self.now());
        }
        let serial = self.credits.issued + 1;
        let bytes = encode("commit", 0, serial, &mut result, &applied, &mut self.scratch)?;
        self.credits.admit(bytes.len(), Instant::now())?;
        output.send(bytes)
    }
}

pub(super) fn serve() -> io::Result<()> {
    let (sender, receiver) = mpsc::sync_channel::<Vec<u8>>(16);
    let queued = Arc::new(AtomicUsize::new(0));
    let broken = Arc::new(AtomicBool::new(false));
    let reader_bytes = queued.clone(); let reader_broken = broken.clone();
    std::thread::spawn(move || {
        let mut input = io::stdin().lock();
        loop {
            let frame = match read_command(&mut input, &reader_bytes) {
                Ok(frame) => frame,
                _ => { reader_broken.store(true, Ordering::Release); break; }
            };
            let len = frame.len();
            if sender.try_send(frame).is_err() {
                reader_bytes.fetch_sub(len, Ordering::AcqRel);
                reader_broken.store(true, Ordering::Release); break;
            }
        }
    });
    let output = Output::new();
    let result = serve_owner(receiver, queued, broken, &output);
    let drain = output.finish();
    let outcome = result.and(drain);
    if let Err(reason) = &outcome {
        eprintln!("{}", json!({"version":VERSION,"event":"failed","code":reason.to_string(),
            "delivery":"unconfirmed","retry":false}));
    }
    outcome
}
fn serve_owner(receiver: mpsc::Receiver<Vec<u8>>, queued: Arc<AtomicUsize>,
    broken: Arc<AtomicBool>, output: &Output) -> io::Result<()> {
    let mut owner = Owner::new();
    let mut command_id = 0;
    loop {
        if broken.load(Ordering::Acquire) { return Err(io::Error::other("RUN_INPUT_CLOSED_OR_OVERFLOW")); }
        if output.failed.load(Ordering::Acquire) { return Err(io::Error::other("RUN_OUTPUT_CLOSED")); }
        owner.credits.check(Instant::now())?;
        let decision = owner.clock.decision(owner.now());
        let wait = match decision {
            Decision::WaitUntil(deadline) => Duration::from_nanos((deadline-owner.now()).clamp(0, PERIOD_NS) as u64),
            Decision::Tick => Duration::ZERO,
            _ => Duration::from_millis(20),
        };
        // Drain one command at a time, then reconsider authority. Continuous
        // command traffic cannot starve a due Tick.
        match host_schedule_port::wait::receive(&receiver, Some(wait)) {
            Ok(frame) => {
                queued.fetch_sub(frame.len(), Ordering::AcqRel);
                let packet: Packet = serde_json::from_slice(&frame).map_err(|_| io::Error::other("RUN_REQUEST_INVALID"))?;
                if packet.version != VERSION || packet.id <= command_id || packet.id > SAFE_INTEGER {
                    return Err(io::Error::other("RUN_REQUEST_IDENTITY"));
                }
                command_id = packet.id;
                let mut close = false;
                let mut result = match packet.command {
                    Operation::Ack {through} => {
                        owner.credits.ack(through)?;
                        // Credits are one-way; they must not starve due work.
                        if owner.clock.decision(owner.now()) == Decision::Tick { owner.tick(output)?; }
                        continue;
                    }
                    Operation::Close {session, revision} => owner.check(&session, &revision).map(|()| {
                        owner.clock.pause(owner.now()); close = true;
                        ProcessReply::Value(json!({"status":"closed", "session":session,
                            "tick":owner.config.as_ref().map(|c|c.advance.expected_tick),
                            "commit_serial":owner.credits.issued, "cancelled":owner.inputs.cancel()}))
                    }),
                    op => owner.operation(op, output),
                };
                let fatal = result.as_ref().err().is_some_and(|e|
                    e.code == "RUN_RELEASE_CAPACITY" || e.code == "RUN_OUTPUT_FAILED");
                let bytes = encode("reply", packet.id, 0, &mut result, &[], &mut owner.scratch)?;
                output.send(bytes)?;
                if fatal { return Err(io::Error::other("RUN_TERMINAL_COMMAND_FAILURE")); }
                if close { return Ok(()); }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return Err(io::Error::other("RUN_INPUT_CLOSED")),
        }
        match owner.clock.decision(owner.now()) {
            Decision::Tick => owner.tick(output)?,
            Decision::Overloaded if !owner.overload_reported => {
                owner.overload_reported = true;
                let mut result = Ok(owner.state("overloaded"));
                output.send(encode("paused", 0, 0, &mut result, &[], &mut owner.scratch)?)?;
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mailbox_order_release_reserve_and_target_ticks_are_explicit() {
        let declarations = serde_json::from_value(json!({"fixture:axis":"number"})).unwrap();
        let input = |n| InputAction {action:"fixture:axis".into(), phase:InputPhase::Value, value:json!(n)};
        let mut inputs = Inputs::default();
        for token in 1..=256 {
            assert_eq!(inputs.admit(10,token,input(1),false,&declarations,None).unwrap().tick,10);
        }
        assert_eq!(inputs.admit(10,257,input(1),false,&declarations,None).unwrap_err().code,"RUN_INPUT_CAPACITY");
        assert_eq!(inputs.admit(10,257,input(1),true,&declarations,None).unwrap_err().code,"RUN_RELEASE_VALUE");
        for token in 257..=512 {
            assert_eq!(inputs.admit(10,token,input(0),true,&declarations,None).unwrap().tick,11);
        }
        assert_eq!(inputs.admit(10,513,input(0),true,&declarations,None).unwrap_err().code,"RUN_RELEASE_CAPACITY");
        assert_eq!(inputs.frame(10).len(),256);
        assert_eq!(inputs.commit(10).iter().map(|i|i.token).collect::<Vec<_>>(),(1..=256).collect::<Vec<_>>());
        // A later ordinary input follows the already queued releases.
        assert_eq!(inputs.admit(11,513,input(2),false,&declarations,None).unwrap().tick,12);
        assert_eq!(inputs.commit(11).len(),256);
        assert_eq!(inputs.cancel().iter().map(|i|i.token).collect::<Vec<_>>(),vec![513]);
        assert_eq!(inputs.admit(12,513,input(2),false,&declarations,None).unwrap_err().code,"RUN_INPUT_TOKEN");
    }
    #[test]
    fn future_input_targets_are_bounded_stable_and_do_not_block_current_tick() {
        let declarations = serde_json::from_value(json!({"fixture:axis":"number"})).unwrap();
        let input = |n| InputAction {action:"fixture:axis".into(), phase:InputPhase::Value, value:json!(n)};
        let mut inputs = Inputs::default();
        assert_eq!(inputs.admit(10,1,input(1),false,&declarations,Some(73)).unwrap().tick,73);
        for target in [9,74,SAFE_INTEGER+1] {
            assert_eq!(inputs.admit(10,2,input(2),false,&declarations,Some(target)).unwrap_err().code,"RUN_INPUT_TARGET");
        }
        assert_eq!(inputs.admit(10,2,input(2),false,&declarations,None).unwrap().tick,10);
        assert_eq!(inputs.admit(10,3,input(3),false,&declarations,Some(10)).unwrap().tick,10);
        assert_eq!(inputs.frame(10).iter().map(|i|i.value.clone()).collect::<Vec<_>>(),vec![json!(2),json!(3)]);
        assert_eq!(inputs.commit(10).iter().map(|i|i.token).collect::<Vec<_>>(),vec![2,3]);
        assert!(inputs.frame(11).is_empty());
        assert_eq!(inputs.commit(73).iter().map(|i|i.token).collect::<Vec<_>>(),vec![1]);
        assert_eq!(inputs.ordinary,0);
    }
    #[test]
    fn future_tick_capacity_and_safe_integer_boundary_are_enforced() {
        let declarations = serde_json::from_value(json!({"fixture:axis":"number"})).unwrap();
        let input = || InputAction {action:"fixture:axis".into(), phase:InputPhase::Value, value:json!(0)};
        let mut inputs = Inputs::default();
        for token in 1..=256 {inputs.admit(10,token,input(),false,&declarations,Some(20)).unwrap();}
        assert_eq!(inputs.admit(10,257,input(),true,&declarations,Some(20)).unwrap_err().code,"RUN_INPUT_TICK_CAPACITY");
        assert_eq!(inputs.admit(10,257,input(),true,&declarations,None).unwrap().tick,10);
        assert_eq!(inputs.commit(10).len(),1);
        assert_eq!(inputs.commit(20).len(),256);
        assert_eq!(inputs.admit(SAFE_INTEGER,258,input(),false,&declarations,None).unwrap().tick,SAFE_INTEGER);
        assert_eq!(inputs.admit(SAFE_INTEGER,259,input(),false,&declarations,Some(SAFE_INTEGER+1)).unwrap_err().code,"RUN_INPUT_TARGET");
        assert_eq!(inputs.admit(SAFE_INTEGER+1,259,input(),false,&declarations,None).unwrap_err().code,"RUN_TICK_LIMIT");
    }
    #[test]
    fn output_credit_is_bounded_cumulative_and_deadline_checked() {
        let mut credits = Credits::default(); let now = Instant::now();
        for n in 1..=64 { assert_eq!(credits.admit(100,now).unwrap(),n); }
        assert!(credits.admit(100,now).is_err());
        assert!(credits.ack(65).is_err());
        credits.ack(32).unwrap();
        assert_eq!(credits.pending.len(),32); assert_eq!(credits.bytes,3200);
        assert!(credits.ack(32).is_err());
        credits.admit(200,now).unwrap();
        assert!(credits.check(now+CREDIT_TIMEOUT).is_err());
        credits.ack(65).unwrap(); assert_eq!(credits.bytes,0);
        credits.check(now+CREDIT_TIMEOUT).unwrap();
    }
    #[test]
    fn bounded_byte_reservation_does_not_wrap_or_overbook() {
        let used = AtomicUsize::new(0);
        assert!(reserve(&used,10,20)); assert!(reserve(&used,10,20));
        assert!(!reserve(&used,1,20)); assert!(!reserve(&used,usize::MAX,20));
        assert_eq!(used.load(Ordering::Acquire),20);
    }
    #[test]
    fn reader_staging_is_reserved_and_eof_or_overflow_releases_only_its_budget() {
        let used = AtomicUsize::new(COMMAND_BYTES - 8);
        let mut input = io::Cursor::new(b"1234567\n");
        assert_eq!(read_command(&mut input, &used).unwrap(), b"1234567\n");
        assert_eq!(used.load(Ordering::Acquire), COMMAND_BYTES);
        used.fetch_sub(8, Ordering::AcqRel);
        assert!(read_command(&mut input, &used).is_err());
        assert_eq!(used.load(Ordering::Acquire), COMMAND_BYTES - 8);
        assert!(read_command(&mut io::Cursor::new(b"123456789\n"), &used).is_err());
        assert_eq!(used.load(Ordering::Acquire), COMMAND_BYTES - 8);
        assert!(read_command(&mut io::Cursor::new(b"partial"), &used).is_err());
        assert_eq!(used.load(Ordering::Acquire), COMMAND_BYTES - 8);
    }
    #[test]
    fn run_frame_limit_is_checked_before_any_frame_is_enqueued() {
        let mut scratch = ReplyFrame {bytes: Vec::new()};
        let mut too_large = Ok(ProcessReply::Value(Value::String("x".repeat(FRAME_BYTES))));
        assert!(encode("reply",1,0,&mut too_large,&[],&mut scratch).is_err());
    }
}
