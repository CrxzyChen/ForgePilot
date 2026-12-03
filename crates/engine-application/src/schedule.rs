//! Player clock adapter. All scheduling decisions belong to the shared runtime.
use ai_game_runtime::host_schedule::{Decision, HostSchedule};
use std::time::{Duration, Instant};

pub struct Schedule<C: Control> {
    control: Option<C>,
    core: Option<HostSchedule>,
    origin: Option<Instant>,
    paused_at: Option<Instant>,
    step_requested: bool,
    ready_at: Option<i128>,
}
impl<C: Control> Schedule<C> {
    /// Lifecycle control survives retirement of the execution owner; diagnostics
    /// must not try to reacquire it from an already removed worker.
    pub fn control(&self) -> Option<C> {
        self.control.clone()
    }
    pub fn bind(&mut self, control: C) {
        self.control = Some(control);
        self.core = None;
        self.origin = None;
        self.ready_at = None;
    }
    fn timestamp(&self, now: Instant) -> i128 {
        let origin = self.origin.expect("schedule initialized");
        if now >= origin {
            now.duration_since(origin).as_nanos() as i128
        } else {
            -(origin.duration_since(now).as_nanos() as i128)
        }
    }
    fn initialize(&mut self, frontier: Instant, interval: Duration) {
        if self.core.is_some() {
            return;
        }
        self.origin = Some(frontier);
        let mut core =
            HostSchedule::new(0, interval.as_nanos() as i128).expect("validated fixed rate");
        if let Some(paused) = self.paused_at {
            core.pause(self.timestamp(paused));
        }
        if self.step_requested {
            core.request_step().expect("pending paused step");
        }
        self.core = Some(core);
    }
    pub fn restored(&mut self, now: Instant, frontier: &mut Instant) {
        if self.control.is_some() {
            return;
        }
        let paused = self.paused();
        self.core = None;
        self.origin = None;
        self.ready_at = None;
        self.paused_at = paused.then_some(now);
        self.step_requested = false;
        *frontier = now;
    }
    pub fn paused(&self) -> bool {
        if let Some(c) = &self.control {
            return c.paused();
        }
        self.core
            .as_ref()
            .map_or(self.paused_at.is_some(), HostSchedule::paused)
    }
    pub fn overloaded(&self) -> bool {
        if let Some(c) = &self.control {
            return c.overloaded();
        }
        self.core.as_ref().is_some_and(HostSchedule::overloaded)
    }
    pub fn pause(&mut self, now: Instant) {
        if let Some(c) = &self.control {
            c.pause();
            return;
        }
        if self.core.is_some() {
            let time = self.timestamp(now);
            self.core.as_mut().unwrap().pause(time);
        } else {
            self.paused_at.get_or_insert(now);
        }
    }
    pub fn resume(&mut self, now: Instant, frontier: &mut Instant) -> Result<(), &'static str> {
        if let Some(c) = &self.control {
            return c.resume().map_err(Self::error);
        }
        if let Some(core) = &mut self.core {
            let origin = self.origin.unwrap();
            core.resume(now.duration_since(origin).as_nanos() as i128)
                .map_err(Self::error)?;
            *frontier = origin + Duration::from_nanos(core.frontier() as u64);
        } else {
            if self.step_requested {
                return Err("NATIVE_CONTROL_BUSY");
            }
            if let Some(paused) = self.paused_at.take() {
                *frontier += now.duration_since(paused);
            }
        }
        Ok(())
    }
    fn error(code: &'static str) -> &'static str {
        match code {
            "HOST_SCHEDULE_BUSY" => "NATIVE_CONTROL_BUSY",
            "HOST_SCHEDULE_NOT_PAUSED" => "NATIVE_CONTROL_NOT_PAUSED",
            _ => code,
        }
    }
    pub fn step(&mut self, in_flight: bool) -> Result<(), &'static str> {
        if let Some(c) = &self.control {
            return c.step().map_err(Self::error);
        }
        if !self.paused() {
            return Err("NATIVE_CONTROL_NOT_PAUSED");
        }
        if in_flight {
            return Err("NATIVE_CONTROL_BUSY");
        }
        if let Some(core) = &mut self.core {
            core.request_step().map_err(Self::error)
        } else if self.step_requested {
            Err("NATIVE_CONTROL_BUSY")
        } else {
            self.step_requested = true;
            Ok(())
        }
    }
    pub fn due(&mut self, now: Instant, frontier: Instant, interval: Duration) -> bool {
        self.initialize(frontier, interval);
        let time = self.timestamp(now);
        let due = self.core.as_mut().unwrap().decision(time) == Decision::Tick;
        self.ready_at = due.then_some(time);
        due
    }
    pub fn submitted(&mut self, _now: Instant, frontier: &mut Instant, _interval: Duration) {
        let core = self.core.as_mut().expect("due checked before submission");
        core.admit(self.ready_at.take().expect("due decision"))
            .expect("single owner admission");
        *frontier = self.origin.unwrap() + Duration::from_nanos(core.frontier() as u64);
        self.step_requested = false;
    }
    pub fn completed(&mut self, now: Instant) {
        if let Some(origin) = self.origin {
            let time = now.duration_since(origin).as_nanos() as i128;
            if let Some(core) = &mut self.core {
                if core.in_flight() {
                    core.complete(time, true).expect("in flight");
                }
            }
        }
    }
    pub fn wake_at(&mut self, now: Instant, fallback: Instant) -> Instant {
        let Some(origin) = self.origin else {
            return fallback;
        };
        match self
            .core
            .as_mut()
            .unwrap()
            .decision(now.duration_since(origin).as_nanos() as i128)
        {
            Decision::WaitUntil(time) => origin + Duration::from_nanos(time as u64),
            _ => fallback,
        }
    }
}


/// Lifecycle-only control capability. Implemented by the Host execution adapter.
/// Direct input and commit paths do not pass through this port.
pub trait Control: Clone {
    fn paused(&self) -> bool;
    fn overloaded(&self) -> bool;
    fn pause(&self);
    fn resume(&self) -> Result<(), &'static str>;
    fn step(&self) -> Result<(), &'static str>;
}
impl<C: Control> Default for Schedule<C> {
    fn default() -> Self {
        Self { control: None, core: None, origin: None, paused_at: None,
            step_requested: false, ready_at: None }
    }
}
#[cfg(test)]
impl Control for std::convert::Infallible {
    fn paused(&self) -> bool { match *self {} }
    fn overloaded(&self) -> bool { match *self {} }
    fn pause(&self) { match *self {} }
    fn resume(&self) -> Result<(), &'static str> { match *self {} }
    fn step(&self) -> Result<(), &'static str> { match *self {} }
}
#[cfg(test)]
mod tests {
    use super::*;
    type NativeSchedule = Schedule<std::convert::Infallible>;
    #[test]
    fn player_clock_adapter_matches_shared_core_under_late_wakes() {
        let start = Instant::now();
        let interval = Duration::from_nanos(ai_game_runtime::host_schedule::PERIOD_NS as u64);
        let mut frontier = start;
        let mut player = NativeSchedule::default();
        let mut reference = HostSchedule::new(0, interval.as_nanos() as i128).unwrap();
        for nanos in [
            0,
            16_000_000,
            16_666_667,
            40_000_000,
            41_000_000,
            60_000_000,
            100_000_000,
            500_000_000,
        ] {
            let now = start + Duration::from_nanos(nanos);
            let expected = reference.decision(nanos as i128);
            assert_eq!(
                player.due(now, frontier, interval),
                expected == Decision::Tick
            );
            if expected == Decision::Tick {
                player.submitted(now, &mut frontier, interval);
                reference.admit(nanos as i128).unwrap();
                assert!(!player.due(now, frontier, interval));
                player.completed(now);
                reference.complete(nanos as i128, true).unwrap();
            }
            assert_eq!(
                frontier.duration_since(start).as_nanos() as i128,
                reference.frontier()
            );
            assert_eq!(player.paused(), reference.paused());
            assert_eq!(player.overloaded(), reference.overloaded());
        }
    }
    #[test]
    fn restore_resets_old_debt_and_step_preserving_pause() {
        let start = Instant::now();
        let interval = Duration::from_millis(10);
        let mut frontier = start;
        let mut schedule = NativeSchedule::default();
        schedule.pause(start + interval * 3);
        schedule.step(false).unwrap();
        let restored = start + interval * 10;
        schedule.restored(restored, &mut frontier);
        assert!(schedule.paused());
        assert_eq!(frontier, restored);
        assert!(!schedule.due(restored + interval * 100, frontier, interval));
        schedule
            .resume(restored + interval * 100, &mut frontier)
            .unwrap();
        assert!(!schedule.due(restored + interval * 100, frontier, interval));
        assert!(schedule.due(restored + interval * 101, frontier, interval));
    }
    #[test]
    fn pause_preserves_debt_excludes_pause_time_and_accepts_one_step() {
        let start = Instant::now();
        let interval = Duration::from_millis(10);
        let mut frontier = start;
        let mut schedule = NativeSchedule::default();
        let paused = start + interval * 3;
        schedule.pause(paused);
        schedule.pause(paused + interval);
        assert!(!schedule.due(paused + interval * 100, frontier, interval));
        assert_eq!(schedule.step(true), Err("NATIVE_CONTROL_BUSY"));
        schedule.step(false).unwrap();
        assert_eq!(schedule.step(false), Err("NATIVE_CONTROL_BUSY"));
        assert_eq!(
            schedule.resume(paused + interval, &mut frontier),
            Err("NATIVE_CONTROL_BUSY")
        );
        assert!(schedule.due(paused + interval * 100, frontier, interval));
        schedule.submitted(paused + interval * 100, &mut frontier, interval);
        assert_eq!(frontier, start + interval);
        assert!(!schedule.due(paused + interval * 100, frontier, interval));
        let resumed = paused + interval * 100;
        schedule.resume(resumed, &mut frontier).unwrap();
        assert_eq!(resumed.duration_since(frontier), interval * 2);
        assert_eq!(schedule.step(false), Err("NATIVE_CONTROL_NOT_PAUSED"));
    }
}
