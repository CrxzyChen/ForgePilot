//! Bounded FIFO storage with an interruptible monotonic deadline. No threads,
//! scheduling policy, game state, or raw platform handles cross this boundary.
use std::{io, sync::mpsc, time::Instant};
#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "android")]
use android as storage;
#[cfg(not(target_os = "android"))]
use std::sync::mpsc as storage;

/// Optional same-thread work observation, never a deadline or gameplay clock.
/// Cycle units depend on the CPU; do not convert them to elapsed time.
pub fn current_thread_cycles() -> Option<u64> {
    #[cfg(windows)] { windows::current_thread_cycles() }
    #[cfg(not(windows))] { None }
}

/// OS-accounted kernel + user execution, not wall time. The 100ns storage unit
/// is not a promise of accounting resolution; short deltas may be quantized.
pub fn current_thread_cpu_time_ns() -> Option<u64> {
    #[cfg(windows)] { windows::current_thread_cpu_time_ns() }
    #[cfg(not(windows))] { None }
}

#[cfg(all(test, windows))]
#[test]
fn thread_cpu_accounting_is_monotonic_across_work_and_wait() {
    let start=current_thread_cpu_time_ns().expect("thread CPU accounting");
    let until=Instant::now()+std::time::Duration::from_millis(80);
    let mut n=1u64;
    while Instant::now()<until {n=std::hint::black_box(n.wrapping_mul(6364136223846793005).wrapping_add(1));}
    let worked=current_thread_cpu_time_ns().unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    let waited=current_thread_cpu_time_ns().unwrap();
    assert!(worked>start);assert!(waited>=worked);
    assert_eq!(waited%100,0);
}

/// Optional current processor (group, group-relative index), observed at one
/// instant. It neither pins the thread nor establishes continuous residency.
pub fn current_processor() -> Option<(u16, u8)> {
    #[cfg(windows)] { Some(windows::current_processor()) }
    #[cfg(not(windows))] { None }
}

/// Private host diagnostic coordinates for joining an ETW raw-QPC trace.
/// The caller brackets this observation with its own monotonic clock. Values
/// are never deadlines, public game handles, or proof of continuous residency.
#[derive(Clone, Copy, Debug)]
pub struct SchedulingClock {
    pub counter: i64,
    pub frequency: i64,
    pub thread_id: u32,
}
pub fn scheduling_clock() -> Option<SchedulingClock> {
    #[cfg(windows)] { windows::scheduling_clock() }
    #[cfg(not(windows))] { None }
}

#[cfg(all(test, windows))]
#[test]
fn scheduling_clock_identifies_same_thread_and_monotonic_counter() {
    let first = scheduling_clock().expect("Windows QPC");
    let second = scheduling_clock().expect("Windows QPC");
    assert!(first.thread_id > 0);
    assert!(first.frequency > 0);
    assert_eq!(first.thread_id, second.thread_id);
    assert_eq!(first.frequency, second.frequency);
    assert!(second.counter >= first.counter);
}


#[cfg(windows)]
#[allow(unsafe_code)] // The only FFI boundary; ownership proofs are in this module.
mod windows;

#[derive(Debug)]
pub enum ReceiveError {
    Timeout,
    Disconnected,
    Platform(io::Error),
}

#[derive(Debug)]
pub struct Sender<T> {
    inner: Option<storage::SyncSender<T>>,
    #[cfg(windows)]
    signal: windows::Signal,
}
#[derive(Debug)]
pub struct Receiver<T> {
    inner: storage::Receiver<T>,
    #[cfg(windows)]
    wait: windows::Wait,
}

pub fn bounded<T>(capacity: usize) -> io::Result<(Sender<T>, Receiver<T>)> {
    if capacity == 0 {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "deadline channel requires storage"));
    }
    let (sender, receiver) = storage::sync_channel(capacity);
    #[cfg(windows)]
    let (wait, signal) = windows::Wait::new()?;
    Ok((Sender { inner: Some(sender), #[cfg(windows)] signal },
        Receiver { inner: receiver, #[cfg(windows)] wait }))
}
impl<T> Clone for Sender<T> {
    fn clone(&self) -> Self {
        Self { inner: self.inner.clone(), #[cfg(windows)] signal: self.signal.clone() }
    }
}
impl<T> Sender<T> {
    pub fn try_send(&self, value: T) -> Result<(), mpsc::TrySendError<T>> {
        let result = self.inner.as_ref().expect("live sender").try_send(value);
        // Publish storage before signalling. Full also signals the existing work.
        // A failed OS notification is latched for the receiver, never forgotten.
        #[cfg(windows)]
        self.signal.notify();
        result
    }
}
impl<T> Drop for Sender<T> {
    fn drop(&mut self) {
        drop(self.inner.take());
        #[cfg(windows)]
        self.signal.notify();
    }
}
impl<T> Receiver<T> {
    pub fn try_recv(&self) -> Result<T, mpsc::TryRecvError> { self.inner.try_recv() }

    pub fn backend(&self) -> &'static str {
        if cfg!(windows) {
            "windows-high-resolution-event-timer"
        } else if cfg!(target_os = "android") {
            "android-monotonic-condition-variable"
        } else {
            "std-monotonic-channel"
        }
    }

    pub fn recv_deadline(&mut self, deadline: Instant) -> Result<T, ReceiveError> {
        #[cfg(windows)]
        loop {
            self.wait.check().map_err(ReceiveError::Platform)?;
            match self.inner.try_recv() {
                Ok(value) => return Ok(value),
                Err(mpsc::TryRecvError::Disconnected) => return Err(ReceiveError::Disconnected),
                Err(mpsc::TryRecvError::Empty) => {}
            }
            if Instant::now() >= deadline { return Err(ReceiveError::Timeout); }
            // Auto-reset event retains notifications arriving between try_recv
            // and wait. Recheck the FIFO after either event or timer, including
            // a simultaneous message/expiry; never infer message count from wakes.
            self.wait.until(deadline).map_err(ReceiveError::Platform)?;
        }
        #[cfg(target_os = "android")]
        return self.inner.recv_deadline(deadline);
        #[cfg(not(any(windows, target_os = "android")))]
        self.inner.recv_timeout(deadline.saturating_duration_since(Instant::now())).map_err(|e| match e {
            mpsc::RecvTimeoutError::Timeout => ReceiveError::Timeout,
            mpsc::RecvTimeoutError::Disconnected => ReceiveError::Disconnected,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{thread, time::Duration};
    fn deadline() -> Instant { Instant::now() + Duration::from_secs(2) }

    #[test]
    fn fifo_capacity_and_queued_messages_win_over_expired_deadline() {
        let (tx, mut rx) = bounded(2).unwrap();
        tx.try_send(1).unwrap(); tx.try_send(2).unwrap();
        assert!(matches!(tx.try_send(3), Err(mpsc::TrySendError::Full(3))));
        assert_eq!(rx.recv_deadline(Instant::now()).unwrap(), 1);
        assert_eq!(rx.recv_deadline(Instant::now()).unwrap(), 2);
        assert!(matches!(rx.recv_deadline(Instant::now()), Err(ReceiveError::Timeout)));
    }
    #[test]
    fn producer_wakes_wait_and_last_sender_drop_disconnects() {
        let (tx, mut rx) = bounded(2).unwrap(); let clone = tx.clone();
        let owner = thread::spawn(move || {
            assert_eq!(rx.recv_deadline(deadline()).unwrap(), 7);
            assert!(matches!(rx.recv_deadline(deadline()), Err(ReceiveError::Disconnected)));
        });
        thread::sleep(Duration::from_millis(10));
        clone.try_send(7).unwrap(); drop(clone); drop(tx); owner.join().unwrap();
    }
    #[test]
    fn timer_rearms_after_notifications_without_early_timeout() {
        let (tx, mut rx) = bounded(1).unwrap();
        for n in 0..16 {
            tx.try_send(n).unwrap(); assert_eq!(rx.recv_deadline(deadline()).unwrap(), n);
            let due = Instant::now() + Duration::from_micros(1500);
            assert!(matches!(rx.recv_deadline(due), Err(ReceiveError::Timeout)));
            assert!(Instant::now() >= due);
        }
    }
    #[test]
    fn burst_and_check_to_wait_races_preserve_every_accepted_message() {
        let (tx, mut rx) = bounded(16).unwrap();
        let owner = thread::spawn(move || {
            for expected in 0..512 { assert_eq!(rx.recv_deadline(deadline()).unwrap(), expected); }
        });
        for n in 0..512 {
            loop { match tx.try_send(n) {
                Ok(()) => break,
                Err(mpsc::TrySendError::Full(_)) => thread::yield_now(),
                Err(e) => panic!("{e}"),
            }}
        }
        owner.join().unwrap();
    }
    #[test]
    fn receiver_retirement_rejects_sender_and_zero_capacity_is_rejected() {
        assert!(bounded::<u8>(0).is_err());
        let (tx, rx) = bounded(1).unwrap(); drop(rx);
        assert!(matches!(tx.try_send(1), Err(mpsc::TrySendError::Disconnected(1))));
    }

    #[test]
    fn render_sized_commands_round_trip_across_each_fifo_slot() {
        let (tx, mut rx) = bounded::<[u64; 84]>(16).unwrap();
        let receive = thread::spawn(move || {
            for sequence in 0..512 {
                let command = rx.recv_deadline(deadline()).unwrap();
                for (word, value) in command.into_iter().enumerate() {
                    assert_eq!(value, sequence * 84 + word as u64);
                }
            }
            assert!(matches!(rx.recv_deadline(deadline()), Err(ReceiveError::Disconnected)));
        });
        for sequence in 0..512 {
            let mut command = std::array::from_fn(|word| sequence * 84 + word as u64);
            loop {
                match tx.try_send(command) {
                    Ok(()) => break,
                    Err(mpsc::TrySendError::Full(value)) => {
                        command = value;
                        thread::yield_now();
                    }
                    Err(mpsc::TrySendError::Disconnected(_)) => panic!("receiver retired early"),
                }
            }
        }
        drop(tx);
        receive.join().unwrap();
    }

    #[test]
    fn retiring_receiver_drops_commands_that_own_a_sender() {
        let (tx, rx) = bounded::<Box<dyn FnOnce() + Send>>(1).unwrap();
        let owned = tx.clone();
        assert!(tx.try_send(Box::new(move || drop(owned))).is_ok());
        drop(rx);
        assert!(matches!(tx.try_send(Box::new(|| {})), Err(mpsc::TrySendError::Disconnected(_))));
    }
}

/// Same-thread diagnostic scope for an active system trace.
#[must_use]
#[derive(Debug)]
pub struct DeviceSection {
    #[cfg(target_os = "android")]
    _section: Option<ndk::trace::Section>,
}

pub fn device_trace_active() -> bool {
    #[cfg(target_os="android")]
    { ndk::trace::is_trace_enabled() }
    #[cfg(not(target_os="android"))]
    { false }
}

pub fn device_section(_label: &'static std::ffi::CStr) -> DeviceSection {
    #[cfg(target_os = "android")]
    {
        let section = if device_trace_active() {
            _label.to_str().ok().and_then(|s| ndk::trace::Section::new(s).ok())
        } else { None };
        DeviceSection { _section: section }
    }
    #[cfg(not(target_os = "android"))]
    DeviceSection {}
}
