//! All handles are unnamed, non-inheritable and owned. The receiver exclusively
//! owns the timer; shared event ownership outlives every wait and notification.
use std::{io, os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    ptr, sync::{Arc, atomic::{AtomicI32, Ordering}}, time::Instant};
use windows_sys::Win32::{Foundation::{HANDLE, WAIT_FAILED, WAIT_OBJECT_0, WAIT_TIMEOUT},
    System::Threading::{CreateEventW, CreateWaitableTimerExW, SetEvent, SetWaitableTimerEx,
        WaitForMultipleObjects, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS}};

pub(super) fn current_thread_cycles() -> Option<u64> {
    use windows_sys::Win32::System::{Threading::GetCurrentThread, WindowsProgramming::QueryThreadCycleTime};
    let mut cycles = 0;
    // SAFETY: the current-thread pseudo handle is always valid and borrowed;
    // the synchronous call writes one u64 and retains no pointer or handle.
    let ok = unsafe { QueryThreadCycleTime(GetCurrentThread(), &mut cycles) };
    (ok != 0).then_some(cycles)
}

pub(super) fn current_thread_cpu_time_ns() -> Option<u64> {
    use windows_sys::Win32::{Foundation::FILETIME,System::Threading::{GetCurrentThread,GetThreadTimes}};
    let zero=||FILETIME{dwLowDateTime:0,dwHighDateTime:0};
    let (mut created,mut exited,mut kernel,mut user)=(zero(),zero(),zero(),zero());
    // SAFETY: borrowed current-thread pseudo handle and four distinct correctly
    // sized writable locals. GetThreadTimes retains neither pointers nor handle.
    if unsafe{GetThreadTimes(GetCurrentThread(),&mut created,&mut exited,&mut kernel,&mut user)}==0{return None}
    let ticks=|v:FILETIME|((v.dwHighDateTime as u64)<<32)|v.dwLowDateTime as u64;
    ticks(kernel).checked_add(ticks(user))?.checked_mul(100)
}

pub(super) fn current_processor() -> (u16, u8) {
    use windows_sys::Win32::System::{Kernel::PROCESSOR_NUMBER, Threading::GetCurrentProcessorNumberEx};
    let mut processor = PROCESSOR_NUMBER { Group: 0, Number: 0, Reserved: 0 };
    // SAFETY: writes one correctly sized local structure; retains no pointer.
    unsafe { GetCurrentProcessorNumberEx(&mut processor) };
    (processor.Group, processor.Number)
}

pub(super) fn scheduling_clock() -> Option<super::SchedulingClock> {
    use windows_sys::Win32::System::{Performance::{QueryPerformanceCounter, QueryPerformanceFrequency}, Threading::GetCurrentThreadId};
    let (mut counter, mut frequency) = (0, 0);
    // SAFETY: both calls write one correctly sized local i64 synchronously;
    // the thread ID is a value, not a handle. No pointer or resource is retained.
    let valid = unsafe { QueryPerformanceFrequency(&mut frequency) != 0
        && QueryPerformanceCounter(&mut counter) != 0 };
    (valid && frequency > 0).then(|| super::SchedulingClock {
        counter, frequency, thread_id: unsafe { GetCurrentThreadId() },
    })
}

#[derive(Clone, Debug)]
pub(super) struct Signal { event: Arc<OwnedHandle>, failure: Arc<AtomicI32> }
impl Signal {
    pub(super) fn notify(&self) {
        // SAFETY: Arc retains a valid event handle throughout SetEvent.
        if unsafe { SetEvent(self.event.as_raw_handle()) } == 0 {
            let code = io::Error::last_os_error().raw_os_error().unwrap_or(1).max(1);
            let _ = self.failure.compare_exchange(0, code, Ordering::AcqRel, Ordering::Acquire);
        }
    }
}
#[derive(Debug)]
pub(super) struct Wait { timer: OwnedHandle, signal: Signal }

fn own(handle: HANDLE) -> io::Result<OwnedHandle> {
    if handle.is_null() { return Err(io::Error::last_os_error()); }
    // SAFETY: only fresh CreateEvent/CreateWaitableTimer results enter here;
    // ownership transfers exactly once. Both APIs use null for failure.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}
impl Wait {
    pub(super) fn new() -> io::Result<(Self, Signal)> {
        // SAFETY: null attributes/name select unnamed non-inheritable handles;
        // auto-reset event initially nonsignalled, no borrowed data retained.
        let event = own(unsafe { CreateEventW(ptr::null(), 0, 0, ptr::null()) })?;
        // SAFETY: same lifetime rules, exclusive one-shot timer ownership.
        let timer = own(unsafe { CreateWaitableTimerExW(ptr::null(), ptr::null(),
            CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS) })?;
        let signal = Signal { event: Arc::new(event), failure: Arc::new(AtomicI32::new(0)) };
        Ok((Self { timer, signal: signal.clone() }, signal))
    }
    pub(super) fn check(&self) -> io::Result<()> {
        let code = self.signal.failure.load(Ordering::Acquire);
        if code == 0 { Ok(()) } else { Err(io::Error::from_raw_os_error(code)) }
    }
    pub(super) fn until(&mut self, deadline: Instant) -> io::Result<()> {
        self.check()?;
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() { return Ok(()); }
        // Negative relative 100 ns units, rounded up; never arm an absolute
        // wall-clock deadline or return early through integer truncation.
        let due = -(remaining.as_nanos().div_ceil(100).min(i64::MAX as u128) as i64);
        // SAFETY: live owned timer, due pointer valid for synchronous call,
        // no APC/callback or retained caller pointers, zero period/tolerance.
        if unsafe { SetWaitableTimerEx(self.timer.as_raw_handle(), &due, 0, None,
            ptr::null(), ptr::null(), 0) } == 0 { return Err(io::Error::last_os_error()); }
        let handles = [self.signal.event.as_raw_handle(), self.timer.as_raw_handle()];
        loop {
            // SAFETY: distinct event/timer handles remain owned for the full
            // wait. Notification first wins simultaneous signals. 1 s watchdog
            // makes a latched notification failure observable even when idle.
            let result = unsafe { WaitForMultipleObjects(2, handles.as_ptr(), 0, 1000) };
            self.check()?;
            match result {
                WAIT_OBJECT_0 => return Ok(()),
                n if n == WAIT_OBJECT_0 + 1 => return Ok(()),
                WAIT_TIMEOUT if Instant::now() < deadline => continue,
                WAIT_TIMEOUT => return Ok(()),
                WAIT_FAILED => return Err(io::Error::last_os_error()),
                n => return Err(io::Error::other(format!("unexpected deadline wait result: {n}"))),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn current_thread_cycle_observation_is_monotonic_without_owned_handles() {
        let before = current_thread_cycles().expect("current thread observation");
        let mut value = 1u64;
        for i in 0..4096 { value = std::hint::black_box(value.wrapping_mul(3).wrapping_add(i)); }
        std::hint::black_box(value);
        assert!(current_thread_cycles().unwrap() >= before);
    }
    #[test]
    fn notification_failure_is_retained_and_returned() {
        let (mut wait, signal) = Wait::new().unwrap();
        signal.failure.store(6, Ordering::Release);
        assert_eq!(wait.until(Instant::now()).unwrap_err().raw_os_error(), Some(6));
        assert_eq!(wait.check().unwrap_err().raw_os_error(), Some(6));
    }
}
