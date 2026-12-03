//! Clock adapter for the existing native connection, never part of world state.
use ai_game_runtime::host_schedule::{Decision, HostSchedule, PERIOD_NS};
use serde::Deserialize;
use std::time::{Duration, Instant};

pub(super) const VERSION: &str = "engine-session-schedule/1";

#[derive(Deserialize)]
#[serde(tag = "op", deny_unknown_fields)]
pub(super) enum Action {
    #[serde(rename = "resume")]
    Resume,
    #[serde(rename = "pause")]
    Pause,
    #[serde(rename = "reset")]
    Reset,
    #[serde(rename = "manual")]
    Manual { ticks: u32 },
    #[serde(rename = "fail")]
    Fail,
}

pub(super) struct SessionSchedule {
    debug_clock: Option<ai_game_runtime::script_debug::ScriptDebugger>,
    origin: Instant,
    core: Option<HostSchedule>,
}
impl Default for SessionSchedule {
    fn default() -> Self {
        Self { origin: Instant::now(), core: None, debug_clock:None }
    }
}
impl SessionSchedule {
    fn now(&self) -> i128 { self.origin.elapsed().saturating_sub(self.debug_clock.as_ref().map_or(Duration::ZERO,|d|d.paused_total())).as_nanos() as i128 }
    pub(super) fn install_debug_clock(&mut self, debug:ai_game_runtime::script_debug::ScriptDebugger){self.debug_clock=Some(debug);}
    pub(super) fn control(&mut self, action: Action) -> Result<(), &'static str> {
        self.control_at(action, self.now())
    }
    fn control_at(&mut self, action: Action, now: i128) -> Result<(), &'static str> {
        if matches!(&action, Action::Manual { ticks } if *ticks == 0 || *ticks > 8) {
            return Err("HOST_SCHEDULE_MANUAL_LIMIT");
        }
        if self.core.is_none() && matches!(action, Action::Resume) {
            let mut core = HostSchedule::new(now, PERIOD_NS)?;
            core.pause(now);
            self.core = Some(core);
        }
        let Some(core) = &mut self.core else { return Ok(()) };
        match action {
            Action::Resume => core.resume(now),
            Action::Pause => { core.pause(now); Ok(()) }
            Action::Reset => { core.restored(now); core.pause(now); Ok(()) }
            Action::Fail => { core.fail(); Ok(()) }
            Action::Manual { ticks } => {
                if core.decision(now) == Decision::Failed { return Err("HOST_SCHEDULE_FAILED"); }
                if !core.paused() || core.in_flight() { return Err("HOST_SCHEDULE_BUSY"); }
                for _ in 0..ticks {
                    core.request_step()?;
                    core.admit(now)?;
                    core.complete(now, true)?;
                }
                Ok(())
            }
        }
    }
    pub(super) fn admit(&mut self) -> Result<(), &'static str> {
        loop {
            let now = self.now();
            let core = self.core.as_mut().ok_or("HOST_SCHEDULE_NOT_STARTED")?;
            match core.decision(now) {
                Decision::Tick => return core.admit(now),
                Decision::WaitUntil(deadline) => {
                    // Same bounded OS wait as the standalone clock adapter.
                    // One already posted request owns at most one Tick; a pause
                    // queued behind it joins that Tick before acknowledging.
                    std::thread::sleep(Duration::from_nanos(
                        (deadline - now).clamp(1, PERIOD_NS) as u64,
                    ));
                }
                Decision::Overloaded => return Err("HOST_SCHEDULE_OVERLOAD_DEBT"),
                Decision::Failed => return Err("HOST_SCHEDULE_FAILED"),
                _ => return Err("HOST_SCHEDULE_NOT_DUE"),
            }
        }
    }
    pub(super) fn complete(&mut self, executed: bool, failed: bool) -> Result<(), &'static str> {
        let now = self.now();
        let core = self.core.as_mut().ok_or("HOST_SCHEDULE_NOT_STARTED")?;
        core.complete(now, executed)?;
        if failed { core.fail(); }
        Ok(())
    }
    pub(super) fn debt(&self) -> i128 {
        self.core.as_ref().map_or(0, |core| core.debt(self.now()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pause_manual_reset_failure_and_unstarted_controls() {
        let mut s = SessionSchedule::default();
        assert_eq!(s.admit(), Err("HOST_SCHEDULE_NOT_STARTED"));
        assert_eq!(s.control_at(Action::Manual { ticks: 0 }, 0), Err("HOST_SCHEDULE_MANUAL_LIMIT"));
        s.control_at(Action::Manual { ticks: 1 }, 0).unwrap();
        assert!(s.core.is_none());
        s.control_at(Action::Resume, 0).unwrap();
        s.core.as_mut().unwrap().admit(PERIOD_NS).unwrap();
        s.control_at(Action::Pause, PERIOD_NS + 1).unwrap();
        assert_eq!(s.control_at(Action::Manual { ticks: 1 }, PERIOD_NS + 2), Err("HOST_SCHEDULE_BUSY"));
        s.core.as_mut().unwrap().complete(PERIOD_NS + 3, true).unwrap();
        s.control_at(Action::Manual { ticks: 1 }, PERIOD_NS + 4).unwrap();
        s.control_at(Action::Resume, PERIOD_NS * 10).unwrap();
        assert_eq!(s.core.as_mut().unwrap().decision(PERIOD_NS * 10), Decision::WaitUntil(PERIOD_NS * 11 - 1));
        s.control_at(Action::Fail, PERIOD_NS * 10).unwrap();
        assert_eq!(s.control_at(Action::Resume, PERIOD_NS * 11), Err("HOST_SCHEDULE_FAILED"));
        s.control_at(Action::Reset, PERIOD_NS * 12).unwrap();
        s.control_at(Action::Resume, PERIOD_NS * 13).unwrap();
        assert_eq!(s.core.as_mut().unwrap().decision(PERIOD_NS * 13), Decision::WaitUntil(PERIOD_NS * 14));
    }
    #[test]
    fn overload_preserves_debt_and_manual_steps_pay_it() {
        let mut s = SessionSchedule::default();
        s.control_at(Action::Resume, 0).unwrap();
        assert_eq!(s.core.as_mut().unwrap().decision(150_000_000), Decision::Overloaded);
        assert_eq!(s.control_at(Action::Resume, 300_000_000), Err("HOST_SCHEDULE_OVERLOAD_DEBT"));
        assert_eq!(s.core.as_ref().unwrap().debt(300_000_000), 150_000_000);
        s.control_at(Action::Manual { ticks: 3 }, 400_000_000).unwrap();
        s.control_at(Action::Resume, 500_000_000).unwrap();
        assert_eq!(s.core.as_ref().unwrap().debt(500_000_000), 150_000_000 - 3 * PERIOD_NS);
    }
    #[test]
    fn zero_commit_returns_the_permit_without_skipping_a_tick() {
        let mut s = SessionSchedule::default();
        s.control_at(Action::Resume, 0).unwrap();
        let core = s.core.as_mut().unwrap();
        core.admit(PERIOD_NS).unwrap();
        core.complete(PERIOD_NS + 1, false).unwrap();
        assert_eq!(core.frontier(), 0);
        assert_eq!(core.decision(PERIOD_NS + 2), Decision::Tick);
    }
}
