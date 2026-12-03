//! Bounded delivery for explicit development diagnostics, never game authority.
use super::OutputCosts;
use serde_json::{Value, json};
use std::{
    io::Write,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc::{self, SyncSender},
    },
    thread::JoinHandle,
    time::Instant,
};

const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_QUEUED: usize = 1024;
struct Line {
    text: String,
    stage: String,
    tick: u64,
}
#[derive(Default)]
struct State {
    retained: AtomicUsize,
    dropped: AtomicUsize,
    invalid: AtomicBool,
}
pub(super) struct TraceWriter {
    sender: Option<SyncSender<Line>>,
    state: Arc<State>,
    worker: Option<JoinHandle<Value>>,
    byte_limit: usize,
}
impl TraceWriter {
    pub(super) fn new() -> Self {
        Self::with_sink(std::io::stderr(), MAX_QUEUED, MAX_BYTES)
    }
    fn with_sink(
        mut sink: impl Write + Send + 'static,
        capacity: usize,
        byte_limit: usize,
    ) -> Self {
        let (sender, receiver) = mpsc::sync_channel::<Line>(capacity);
        let state = Arc::new(State::default());
        let output = state.clone();
        let worker = std::thread::Builder::new().name("window-trace-output".into()).spawn(move || {
            let mut costs = OutputCosts::default();
            let mut failure = None;
            while let Ok(line) = receiver.recv() {
                let started = Instant::now();
                if failure.is_none() {
                    if let Err(error) = sink.write_all(line.text.as_bytes()) {
                        failure = Some(error.to_string());
                        output.invalid.store(true, Ordering::Release);
                    }
                    costs.record(&line.stage, line.tick, started.elapsed());
                } else { output.dropped.fetch_add(1, Ordering::Relaxed); }
                output.retained.fetch_sub(line.text.capacity(), Ordering::AcqRel);
            }
            if let Err(error) = sink.flush() {
                output.invalid.store(true, Ordering::Release);
                failure.get_or_insert_with(|| error.to_string());
            }
            let mut report = costs.report();
            report["deliveryStatus"] = json!(if output.invalid.load(Ordering::Acquire) { "INVALID" } else { "COMPLETE" });
            report["writeFailure"] = json!(failure);
            report["droppedRecords"] = json!(output.dropped.load(Ordering::Acquire));
            report["retainedBytesAfterJoin"] = json!(output.retained.load(Ordering::Acquire));
            report["scope"] = json!("Explicit development trace background write wall time; producer formatting/enqueue reported separately. Joined after trace owner retirement. Not authority, CPU time or performance qualification.");
            report
        }).expect("start owned window trace writer");
        Self {
            sender: Some(sender),
            state,
            worker: Some(worker),
            byte_limit,
        }
    }
    pub(super) fn enqueue(&self, stage: &str, tick: u64, mut text: String) {
        text.push('\n');
        let bytes = text.capacity();
        let admitted = !self.state.invalid.load(Ordering::Acquire)
            && self
                .state
                .retained
                .fetch_update(Ordering::AcqRel, Ordering::Acquire, |used| {
                    used.checked_add(bytes)
                        .filter(|next| *next <= self.byte_limit)
                })
                .is_ok();
        if admitted {
            let line = Line {
                text,
                stage: stage.into(),
                tick,
            };
            if self
                .sender
                .as_ref()
                .expect("live trace sender")
                .try_send(line)
                .is_ok()
            {
                return;
            }
            self.state.retained.fetch_sub(bytes, Ordering::AcqRel);
        }
        self.state.invalid.store(true, Ordering::Release);
        self.state.dropped.fetch_add(1, Ordering::Relaxed);
    }
    pub(super) fn finish(&mut self) -> Value {
        self.sender.take();
        self.worker.take().expect("trace writer retired once").join().unwrap_or_else(|_| json!({
            "kind":"native-window-trace-output/1", "deliveryStatus":"INVALID", "writeFailure":"writer panicked"
        }))
    }
}
impl Drop for TraceWriter {
    fn drop(&mut self) {
        if self.worker.is_some() {
            let _ = self.finish();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    struct Sink {
        lines: Arc<Mutex<Vec<u8>>>,
        entered: mpsc::Sender<()>,
        release: mpsc::Receiver<()>,
    }
    impl Write for Sink {
        fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
            if self.lines.lock().unwrap().is_empty() {
                self.entered.send(()).unwrap();
                self.release.recv().unwrap();
            }
            self.lines.lock().unwrap().extend_from_slice(data);
            Ok(data.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    #[test]
    fn blocked_sink_never_blocks_producer_and_overflow_invalidates_capture() {
        let lines = Arc::new(Mutex::new(Vec::new()));
        let (entered, wait) = mpsc::channel();
        let (release, gate) = mpsc::channel();
        let mut writer = TraceWriter::with_sink(
            Sink {
                lines: lines.clone(),
                entered,
                release: gate,
            },
            2,
            64,
        );
        writer.enqueue("first", 1, "first".into());
        wait.recv_timeout(std::time::Duration::from_secs(2))
            .unwrap();
        writer.enqueue("second", 2, "second".into());
        writer.enqueue("third", 3, "third".into());
        writer.enqueue("overflow", 4, "fourth".into());
        writer.enqueue("invalid", 5, "fifth".into());
        assert_eq!(writer.state.dropped.load(Ordering::Acquire), 2);
        assert!(writer.state.retained.load(Ordering::Acquire) <= 64);
        release.send(()).unwrap();
        let result = writer.finish();
        assert_eq!(result["deliveryStatus"], "INVALID");
        assert_eq!(result["retainedBytesAfterJoin"], 0);
        assert_eq!(&*lines.lock().unwrap(), b"first\nsecond\nthird\n");
    }
    #[test]
    fn byte_capacity_and_write_failure_are_explicit_and_joined() {
        let mut writer = TraceWriter::with_sink(std::io::sink(), 2, 4);
        writer.enqueue("oversize", 1, "12345".into());
        let result = writer.finish();
        assert_eq!(result["deliveryStatus"], "INVALID");
        assert_eq!(result["droppedRecords"], 1);
        struct Broken;
        impl Write for Broken {
            fn write(&mut self, _: &[u8]) -> std::io::Result<usize> {
                Err(std::io::ErrorKind::BrokenPipe.into())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let mut writer = TraceWriter::with_sink(Broken, 2, 64);
        writer.enqueue("broken", 1, "line".into());
        let result = writer.finish();
        assert_eq!(result["deliveryStatus"], "INVALID");
        assert!(result["writeFailure"].is_string());
        assert_eq!(result["retainedBytesAfterJoin"], 0);
    }
    #[test]
    fn successful_delivery_is_complete_and_drained() {
        let mut writer = TraceWriter::with_sink(std::io::sink(), 4, 64);
        writer.enqueue("one", 1, "one".into());
        writer.enqueue("two", 2, "two".into());
        let result = writer.finish();
        assert_eq!(result["deliveryStatus"], "COMPLETE");
        assert_eq!(result["droppedRecords"], 0);
        assert_eq!(result["retainedBytesAfterJoin"], 0);
        assert_eq!(result["stages"].as_array().unwrap().len(), 2);
    }
}
