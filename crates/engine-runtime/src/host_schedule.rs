//! Pure host scheduling. Time is injected; this module never reads a clock or world.
//! The fixed-step timeline is independent of presentation and audio sampling.

pub use ai_game_core::TICK_PERIOD_NS as PERIOD_NS;
pub const MAX_DEBT_NS: i128 = 100_000_000;
pub const YIELD_NS: i128 = 1_000_000;
pub const MAX_CATCH_UP: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClockPacing {
    Strict,
    LocalFixedStep,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decision {
    WaitUntil(i128),
    Tick,
    Paused,
    InFlight,
    Overloaded,
    Failed,
}

#[derive(Debug, Clone)]
pub struct HostSchedule {
    pacing: ClockPacing,
    frontier: i128,
    period: i128,
    paused_at: Option<i128>,
    step_requested: bool,
    in_flight: bool,
    failed: bool,
    overloaded: bool,
    catch_up: u32,
    yield_until: i128,
    yield_after_completion: bool,
    admitted_frontier: i128,
}

impl HostSchedule {
    pub fn new(now: i128, period: i128) -> Result<Self, &'static str> {
        Self::with_pacing(now, period, ClockPacing::Strict)
    }
    pub fn with_pacing(now: i128, period: i128, pacing: ClockPacing) -> Result<Self, &'static str> {
        if period <= 0 || period > MAX_DEBT_NS {
            return Err("HOST_SCHEDULE_PERIOD_INVALID");
        }
        Ok(Self {
            pacing,
            frontier: now,
            period,
            paused_at: None,
            step_requested: false,
            in_flight: false,
            failed: false,
            overloaded: false,
            catch_up: 0,
            yield_until: now,
            yield_after_completion: false,
            admitted_frontier: now,
        })
    }
    pub fn frontier(&self) -> i128 {
        self.frontier
    }
    /// Observation only: accumulated periodic deadline and effective not-before
    /// boundary (which may include the existing catch-up yield). Manual paused
    /// steps have no periodic deadline. This does not admit or advance a Tick.
    pub fn next_start_deadlines(&self) -> Option<(i128, i128)> {
        (!self.paused()).then(|| {
            let planned = self.frontier + self.period;
            (planned, planned.max(self.yield_until))
        })
    }
    pub fn paused(&self) -> bool {
        self.paused_at.is_some()
    }
    pub fn overloaded(&self) -> bool {
        self.overloaded
    }
    pub fn in_flight(&self) -> bool {
        self.in_flight
    }
    pub fn pause(&mut self, now: i128) {
        self.paused_at.get_or_insert(now);
    }
    pub fn debt(&self, now: i128) -> i128 {
        (self.paused_at.unwrap_or(now) - self.frontier).max(0)
    }
    pub fn resume(&mut self, now: i128) -> Result<(), &'static str> {
        if self.failed {
            return Err("HOST_SCHEDULE_FAILED");
        }
        if self.step_requested {
            return Err("HOST_SCHEDULE_BUSY");
        }
        if self.excess_debt(now) {
            return Err("HOST_SCHEDULE_OVERLOAD_DEBT");
        }
        if let Some(paused) = self.paused_at.take() {
            if now < paused {
                self.paused_at = Some(paused);
                return Err("HOST_SCHEDULE_TIME_INVALID");
            }
            self.frontier += now - paused;
        }
        self.overloaded = false;
        self.catch_up = 0;
        self.yield_until = now;
        Ok(())
    }
    pub fn request_step(&mut self) -> Result<(), &'static str> {
        if self.failed {
            return Err("HOST_SCHEDULE_FAILED");
        }
        if !self.paused() {
            return Err("HOST_SCHEDULE_NOT_PAUSED");
        }
        if self.in_flight || self.step_requested {
            return Err("HOST_SCHEDULE_BUSY");
        }
        self.step_requested = true;
        Ok(())
    }
    pub fn decision(&mut self, now: i128) -> Decision {
        if self.failed {
            return Decision::Failed;
        }
        if self.in_flight {
            return Decision::InFlight;
        }
        if self.paused() {
            return if self.step_requested {
                Decision::Tick
            } else if self.overloaded {
                Decision::Overloaded
            } else {
                Decision::Paused
            };
        }
        if self.excess_debt(now) {
            self.overloaded = true;
            self.pause(now);
            return Decision::Overloaded;
        }
        let due = (self.frontier + self.period).max(self.yield_until);
        if now >= due {
            Decision::Tick
        } else {
            Decision::WaitUntil(due)
        }
    }
    fn excess_debt(&mut self, now: i128) -> bool {
        if self.debt(now) <= MAX_DEBT_NS {
            return false;
        }
        if self.pacing == ClockPacing::Strict {
            return true;
        }
        // For an explicitly local clock the next game Tick is still due once.
        // Discard only elapsed wall time beyond it. No World or input is advanced.
        let effective = self.paused_at.unwrap_or(now);
        if now >= effective {
            self.frontier = effective - self.period;
            self.catch_up = 0;
        }
        false
    }
    pub fn admit(&mut self, now: i128) -> Result<(), &'static str> {
        if self.decision(now) != Decision::Tick {
            return Err("HOST_SCHEDULE_NOT_DUE");
        }
        self.admitted_frontier = self.frontier;
        let effective = self.paused_at.unwrap_or(now);
        let debt = effective - self.frontier;
        // A paused step with no debt advances simulation, not wall-clock time.
        if debt >= self.period {
            self.frontier += self.period;
        }
        self.step_requested = false;
        self.in_flight = true;
        if !self.paused() && debt >= self.period * 2 {
            self.catch_up += 1;
        } else {
            self.catch_up = 0;
        }
        if self.catch_up >= MAX_CATCH_UP {
            self.yield_after_completion = true;
            self.catch_up = 0;
        }
        Ok(())
    }
    pub fn complete(&mut self, now: i128, executed: bool) -> Result<(), &'static str> {
        if !self.in_flight {
            return Err("HOST_SCHEDULE_NO_TICK");
        }
        self.in_flight = false;
        if !executed {
            self.frontier = self.admitted_frontier;
            self.catch_up = 0;
        }
        if self.yield_after_completion {
            self.yield_until = now + YIELD_NS;
        }
        self.yield_after_completion = false;
        Ok(())
    }
    pub fn fail(&mut self) {
        self.failed = true;
        self.step_requested = false;
    }
    /// Explicit world replacement, never an implicit overload recovery.
    pub fn restored(&mut self, now: i128) {
        self.frontier = now;
        if self.paused() {
            self.paused_at = Some(now);
        }
        self.step_requested = false;
        self.in_flight = false;
        self.failed = false;
        self.overloaded = false;
        self.catch_up = 0;
        self.yield_until = now;
        self.yield_after_completion = false;
        self.admitted_frontier = now;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_fixed_step_preserves_slow_ticks_pause_failure_and_rollback() {
        let mut schedule = HostSchedule::with_pacing(0, PERIOD_NS, ClockPacing::LocalFixedStep).unwrap();
        let now = 600_000_000;
        assert_eq!(schedule.decision(now), Decision::Tick);
        schedule.admit(now).unwrap();
        assert_eq!(schedule.decision(now), Decision::InFlight);
        schedule.complete(now, false).unwrap();
        assert_eq!(schedule.decision(now), Decision::Tick);
        schedule.admit(now).unwrap();
        schedule.complete(now, true).unwrap();
        assert_eq!(schedule.decision(now), Decision::WaitUntil(now + PERIOD_NS));
        for elapsed in [150_000_000, 500_000_000, 1_100_000_000] {
            let time = now + elapsed;
            assert_eq!(schedule.decision(time), Decision::Tick);
            schedule.admit(time).unwrap();
            schedule.complete(time, true).unwrap();
            assert_eq!(schedule.decision(time), Decision::WaitUntil(time + PERIOD_NS));
            assert!(!schedule.overloaded());
        }
        let paused = now + 2_000_000_000;
        schedule.pause(paused);
        let frontier = schedule.frontier();
        assert_eq!(schedule.decision(paused + MAX_DEBT_NS), Decision::Paused);
        assert_eq!(schedule.resume(paused - 1), Err("HOST_SCHEDULE_TIME_INVALID"));
        assert_eq!(schedule.frontier(), frontier);
        schedule.resume(paused + MAX_DEBT_NS).unwrap();
        assert_eq!(schedule.decision(paused + MAX_DEBT_NS), Decision::Tick);
        schedule.fail();
        assert_eq!(schedule.decision(paused + 3 * MAX_DEBT_NS), Decision::Failed);
        assert_eq!(schedule.resume(paused + 3 * MAX_DEBT_NS), Err("HOST_SCHEDULE_FAILED"));
    }
    #[test]
    fn observed_start_deadlines_distinguish_fixed_phase_yield_pause_and_rollback() {
        let mut s = schedule();
        assert_eq!(s.next_start_deadlines(), Some((PERIOD_NS, PERIOD_NS)));
        for _ in 0..2 {
            s.admit(100_000_000).unwrap();
            s.complete(100_000_000, true).unwrap();
        }
        assert_eq!(s.next_start_deadlines(), Some((3 * PERIOD_NS, 101_000_000)));
        s.pause(100_000_000);
        s.request_step().unwrap();
        assert_eq!(s.next_start_deadlines(), None);
        let frontier = s.frontier();
        s.admit(100_000_000).unwrap();
        s.complete(100_000_000, false).unwrap();
        assert_eq!(s.frontier(), frontier);
        s.restored(200_000_000);
        s.resume(200_000_000).unwrap();
        assert_eq!(
            s.next_start_deadlines(),
            Some((200_000_000 + PERIOD_NS, 200_000_000 + PERIOD_NS))
        );
    }
    fn schedule() -> HostSchedule {
        HostSchedule::new(0, PERIOD_NS).unwrap()
    }
    #[test]
    fn early_wake_and_single_flight_preserve_accumulated_deadline() {
        let mut s = schedule();
        assert_eq!(s.decision(PERIOD_NS - 1), Decision::WaitUntil(PERIOD_NS));
        s.admit(40_000_000).unwrap();
        assert_eq!(s.frontier(), PERIOD_NS);
        assert_eq!(s.decision(41_000_000), Decision::InFlight);
        assert!(s.admit(41_000_000).is_err());
        s.complete(41_000_000, true).unwrap();
        assert_eq!(s.decision(41_000_000), Decision::Tick);
        s.admit(41_000_000).unwrap();
        s.complete(41_000_000, true).unwrap();
        assert_eq!(s.decision(41_000_000), Decision::WaitUntil(PERIOD_NS * 3));
        assert!(s.complete(41_000_000, true).is_err());
    }
    #[test]
    fn catch_up_yields_and_overload_preserves_debt() {
        let mut s = schedule();
        for _ in 0..2 {
            s.admit(100_000_000).unwrap();
            s.complete(100_000_000, true).unwrap();
        }
        assert_eq!(s.decision(100_000_000), Decision::WaitUntil(101_000_000));
        assert_eq!(s.decision(500_000_000), Decision::Overloaded);
        let debt = s.debt(500_000_000);
        assert!(debt > MAX_DEBT_NS);
        assert!(s.resume(600_000_000).is_err());
        assert_eq!(s.debt(900_000_000), debt);
        while s.debt(900_000_000) > MAX_DEBT_NS {
            s.request_step().unwrap();
            s.admit(900_000_000).unwrap();
            s.complete(900_000_000, true).unwrap();
        }
        s.resume(900_000_000).unwrap();
        assert_eq!(s.decision(900_000_000), Decision::Tick);
    }
    #[test]
    fn pause_step_restore_and_failure_have_explicit_boundaries() {
        let mut s = schedule();
        s.pause(40_000_000);
        assert_eq!(s.decision(500_000_000), Decision::Paused);
        s.request_step().unwrap();
        assert!(s.request_step().is_err());
        assert!(s.resume(500_000_000).is_err());
        s.admit(500_000_000).unwrap();
        assert!(s.request_step().is_err());
        s.complete(500_000_000, true).unwrap();
        s.resume(600_000_000).unwrap();
        assert_eq!(s.debt(600_000_000), 40_000_000 - PERIOD_NS);
        s.fail();
        assert_eq!(s.decision(700_000_000), Decision::Failed);
        assert!(s.request_step().is_err());
        assert!(s.resume(700_000_000).is_err());
        s.restored(800_000_000);
        assert_eq!(
            s.decision(800_000_000),
            Decision::WaitUntil(800_000_000 + PERIOD_NS)
        );
    }
}
