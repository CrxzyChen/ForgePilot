//! Refresh-rate pacing for window work, independent of authoritative Tick time.
//! The swapchain still owns actual presentation; these are not vblank timestamps.
use serde_json::{Value, json};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) enum Pacing {
    #[default]
    Monitor,
    Uncapped,
    Capped(u32),
}
impl Pacing {
    fn parse(value: Option<&std::ffi::OsStr>) -> Result<Self, String> {
        match value.map(std::ffi::OsStr::to_str) {
            None | Some(Some("monitor")) => Ok(Self::Monitor),
            Some(Some("uncapped")) => Ok(Self::Uncapped),
            _ => Err("PRESENTATION_PACING_INVALID: expected monitor or uncapped".into()),
        }
    }
    pub(crate) fn environment() -> Result<Self, String> {
        #[cfg(target_os = "android")]
        if std::env::var_os("AIGAME_PRESENTATION_PACING").is_none()
            && let Some(fps) = crate::entry::mobile::presentation_fps()? {
            return Ok(Self::Capped(fps));
        }
        Self::parse(std::env::var_os("AIGAME_PRESENTATION_PACING").as_deref())
    }
}

#[derive(Debug, PartialEq)]
pub(crate) enum Decision {
    Idle,
    Request,
    WaitUntil(Instant),
}
pub(crate) struct Schedule {
    pacing: Pacing,
    millihertz: u32,
    period: Duration,
    next: Option<Instant>,
    attempted_due: Option<Instant>,
    waiting_for_render: bool,
    waiting_for_resources: bool,
    resource_deferred_redraws: u64,
    busy_deferred_redraws: u64,
    check_monitor: Option<Instant>,
    dirty: bool,
    requested: bool,
    requests: u64,
    redraws: u64,
}
impl Default for Schedule {
    fn default() -> Self {
        Self {
            pacing: Pacing::Monitor,
            millihertz: 60_000,
            period: Duration::from_nanos(1_000_000_000_000 / 60_000),
            next: None,
            attempted_due: None,
            waiting_for_render: false,
            waiting_for_resources: false,
            resource_deferred_redraws: 0,
            busy_deferred_redraws: 0,
            check_monitor: None,
            dirty: false,
            requested: false,
            requests: 0,
            redraws: 0,
        }
    }
}
impl Schedule {
    fn display_period(&self) -> Duration {
        match self.pacing {
            Pacing::Capped(fps) => self.period.max(Duration::from_nanos(1_000_000_000 / u64::from(fps))),
            _ => self.period,
        }
    }
    pub(crate) fn set_pacing(&mut self, pacing: Pacing) {
        self.pacing = pacing;
        self.next = None;
    }
    pub(crate) fn monitor_due(&mut self, now: Instant) -> bool {
        if self.check_monitor.is_some_and(|at| now < at) {
            return false;
        }
        self.check_monitor = Some(now + Duration::from_secs(1));
        true
    }
    pub(crate) fn refresh(&mut self, rate: Option<u32>, now: Instant) {
        let rate = rate
            .filter(|rate| (1_000..=1_000_000).contains(rate))
            .unwrap_or(60_000);
        if rate != self.millihertz {
            self.millihertz = rate;
            self.period = Duration::from_nanos(1_000_000_000_000 / u64::from(rate));
            self.next = Some(now);
            self.dirty = true;
        }
    }
    pub(crate) fn due(&self) -> Option<Instant> {
        self.next
    }
    pub(crate) fn changed(&mut self) {
        self.dirty = true;
        self.waiting_for_resources = false;
    }
    pub(crate) fn request_cancelled(&mut self) {
        self.requested = false;
    }
    pub(crate) fn redraw_started(&mut self, now: Instant) {
        self.requested = false;
        self.dirty = false;
        self.redraws = self.redraws.saturating_add(1);
        let next = self.next.unwrap_or(now);
        self.attempted_due = Some(next);
        if self.pacing == Pacing::Uncapped {
            self.next = Some(now);
            return;
        }
        // Preserve the display phase across late event dispatch; never render
        // several old opportunities to catch up. OS-driven early draws rebase it.
        let period = self.display_period();
        let remaining = if next <= now {
            let phase = now.duration_since(next).as_nanos() % period.as_nanos();
            Duration::from_nanos((period.as_nanos() - phase) as u64)
        } else {
            period
        };
        self.next = Some(now + remaining);
    }
    /// Rejected admission did not consume a display opportunity. Wait for the
    /// existing completion event, then retry this due slot with the latest state.
    pub(crate) fn defer_for_render(&mut self) {
        self.next = self.attempted_due;
        self.requested = false;
        self.dirty = true;
        self.waiting_for_render = true;
        self.busy_deferred_redraws = self.busy_deferred_redraws.saturating_add(1);
    }
    pub(crate) fn render_ready(&mut self) {
        self.waiting_for_render = false;
    }
    /// CPU asset admission produced no frame. Preserve this opportunity, but
    /// sleep until a resource completion or new demand arrives. New demand may
    /// remove the missing resource; it must not be held behind its old read.
    pub(crate) fn defer_for_resources(&mut self) {
        self.next = self.attempted_due;
        self.requested = false;
        self.dirty = true;
        self.waiting_for_resources = true;
        self.resource_deferred_redraws = self.resource_deferred_redraws.saturating_add(1);
    }
    pub(crate) fn decision(&mut self, now: Instant, visible: bool, gpu_pending: bool) -> Decision {
        if !visible {
            self.requested = false;
            self.next = None;
            return Decision::Idle;
        }
        if self.waiting_for_render || self.waiting_for_resources {
            return Decision::Idle;
        }
        if self.requested || (!self.dirty && !gpu_pending) {
            return Decision::Idle;
        }
        let due = self.next.unwrap_or(now);
        if self.pacing != Pacing::Uncapped && now < due {
            return Decision::WaitUntil(due);
        }
        if self.pacing == Pacing::Uncapped {
            // There is no monitor deadline in throughput mode. Admission and
            // resource readiness still gate work; this never creates demand.
            self.next = Some(now);
        }
        self.requested = true;
        self.requests = self.requests.saturating_add(1);
        Decision::Request
    }
    pub(crate) fn report(&self) -> Value {
        json!({"version":"native-display-schedule/1","monitorMillihertz":self.millihertz,
        "pacing":match self.pacing {Pacing::Monitor=>"monitor",Pacing::Uncapped=>"uncapped",Pacing::Capped(_)=>"capped"},
        "periodNs":if self.pacing==Pacing::Uncapped {0}else{self.display_period().as_nanos() as u64},
        "monitorPeriodNs":self.period.as_nanos() as u64,"requests":self.requests,"redraws":self.redraws,
        "busyDeferredRedraws":self.busy_deferred_redraws,"waitingForRender":self.waiting_for_render,
        "resourceDeferredRedraws":self.resource_deferred_redraws,"waitingForResources":self.waiting_for_resources,
        "scope":"Demand pacing independent of simulation; uncapped removes only the render deadline. Swapchain presents. No physical vblank/scanout claim."})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn target_caps_presentation_without_changing_the_tick_or_a_slower_monitor() {
        let mut s = Schedule::default();
        let start = Instant::now();
        s.set_pacing(Pacing::Capped(30));
        s.refresh(Some(120_000), start);
        assert_eq!(s.decision(start, true, true), Decision::Request);
        s.redraw_started(start);
        s.changed();
        assert_eq!(s.decision(start + Duration::from_millis(17), true, true),
            Decision::WaitUntil(start + Duration::from_nanos(33_333_333)));
        s.refresh(Some(24_000), start);
        assert_eq!(s.display_period(), Duration::from_nanos(41_666_666));
        assert_eq!(ai_game_runtime::host_schedule::PERIOD_NS, 16_666_667);
    }
    #[test]
    fn uncapped_preserves_backpressure_idle_visibility_and_resource_wakes() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.set_pacing(Pacing::Uncapped);
        s.refresh(Some(60_000), now);
        assert_eq!(s.decision(now, true, false), Decision::Idle);
        s.changed();
        assert_eq!(s.decision(now, false, true), Decision::Idle);
        assert_eq!(s.decision(now, true, true), Decision::Request);
        assert_eq!(s.decision(now, true, true), Decision::Idle);
        s.redraw_started(now);
        let ready = now + Duration::from_micros(300);
        assert_eq!(s.decision(ready, true, true), Decision::Request);
        assert_eq!(s.due(), Some(ready));
        s.redraw_started(ready);
        s.defer_for_render();
        s.changed();
        assert_eq!(s.decision(ready, true, true), Decision::Idle);
        s.render_ready();
        assert_eq!(s.decision(ready, true, true), Decision::Request);
        s.redraw_started(ready);
        s.defer_for_resources();
        assert_eq!(s.decision(ready, true, true), Decision::Idle);
        s.changed();
        assert_eq!(s.decision(ready, true, false), Decision::Request);
        s.redraw_started(ready);
        assert_eq!(s.decision(ready, true, false), Decision::Idle);
        assert_eq!(s.report()["periodNs"], 0);
        assert_eq!(ai_game_runtime::host_schedule::PERIOD_NS, 16_666_667);
    }
    #[test]
    fn pacing_option_is_explicit_and_rejects_unknown_values() {
        use std::ffi::OsStr;
        assert_eq!(Pacing::parse(None).unwrap(), Pacing::Monitor);
        assert_eq!(
            Pacing::parse(Some(OsStr::new("uncapped"))).unwrap(),
            Pacing::Uncapped
        );
        assert_eq!(
            Pacing::parse(Some(OsStr::new("monitor"))).unwrap(),
            Pacing::Monitor
        );
        assert!(Pacing::parse(Some(OsStr::new("240"))).is_err());
        assert!(Pacing::parse(Some(OsStr::new(""))).is_err());
    }
    #[test]
    fn resource_completion_retries_unconsumed_slot_without_spinning_or_catchup() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.changed();
        assert_eq!(s.decision(now, true, false), Decision::Request);
        s.redraw_started(now);
        let due = now + s.period;
        s.changed();
        assert_eq!(s.decision(due, true, false), Decision::Request);
        s.redraw_started(due);
        s.defer_for_resources();
        for elapsed in [1, 5, 50] {
            assert_eq!(
                s.decision(due + Duration::from_millis(elapsed), true, true),
                Decision::Idle
            );
        }
        // Backend completion before the next vblank is an immediate retry.
        let ready = due + Duration::from_millis(5);
        s.changed();
        assert_eq!(s.decision(ready, true, false), Decision::Request);
        assert_eq!(s.decision(ready, true, false), Decision::Idle);
        s.redraw_started(ready);
        s.changed();
        assert_eq!(
            s.decision(ready, true, false),
            Decision::WaitUntil(due + s.period)
        );
        // Repeated serial reads and late completion retain phase, not a burst.
        s.defer_for_resources();
        s.changed();
        let late = due + Duration::from_millis(51);
        assert_eq!(s.decision(late, true, false), Decision::Request);
        s.redraw_started(late);
        s.changed();
        assert!(
            matches!(s.decision(late,true,false),Decision::WaitUntil(at) if at>late&&at<=late+s.period)
        );
    }
    #[test]
    fn changed_demand_and_hidden_restore_can_retire_an_unready_resource() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.redraw_started(now);
        s.defer_for_resources();
        // Completion coalesced with a newly committed version still unblocks.
        s.changed();
        assert_eq!(s.decision(now, true, false), Decision::Request);
        s.redraw_started(now);
        s.defer_for_resources();
        assert_eq!(s.decision(now, false, false), Decision::Idle);
        s.changed();
        assert_eq!(s.decision(now, false, false), Decision::Idle);
        s.changed();
        assert_eq!(s.decision(now, true, false), Decision::Request);
        assert_eq!(s.resource_deferred_redraws, 2);
    }
    #[test]
    fn unready_version_does_not_consume_the_display_opportunity() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.changed();
        assert_eq!(s.decision(now, true, false), Decision::Request);
        s.request_cancelled();
        assert_eq!(
            s.decision(now + Duration::from_micros(200), true, false),
            Decision::Request
        );
        assert_eq!(s.redraws, 0);
        s.redraw_started(now + Duration::from_micros(200));
        assert_eq!(
            s.decision(now + Duration::from_millis(1), true, false),
            Decision::Idle
        );
    }
    #[test]
    fn monitor_cadence_is_independent_and_coalesces_tick_demand() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.refresh(Some(120_000), now);
        assert_eq!(s.decision(now, true, false), Decision::Request);
        for _ in 0..4 {
            s.changed();
            assert_eq!(s.decision(now, true, false), Decision::Idle);
        }
        s.redraw_started(now);
        s.changed();
        assert_eq!(
            s.decision(now + Duration::from_millis(1), true, false),
            Decision::WaitUntil(now + Duration::from_nanos(8_333_333))
        );
        assert_eq!(ai_game_runtime::host_schedule::PERIOD_NS, 16_666_667);
    }
    #[test]
    fn delayed_display_does_not_burst_or_wait_for_a_tick_to_finish_gpu_work() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.redraw_started(now);
        let late = now + Duration::from_millis(100);
        assert_eq!(s.decision(late, true, true), Decision::Request);
        assert_eq!(s.decision(late, true, true), Decision::Idle);
        s.redraw_started(late);
        assert!(
            matches!(s.decision(late,true,true),Decision::WaitUntil(at) if at>late && at<=late+s.period)
        );
    }
    #[test]
    fn hidden_idle_and_invalid_monitor_states_do_not_spin() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.changed();
        assert_eq!(s.decision(now, false, true), Decision::Idle);
        assert_eq!(s.decision(now, true, false), Decision::Request);
        s.redraw_started(now);
        assert_eq!(
            s.decision(now + Duration::from_secs(1), true, false),
            Decision::Idle
        );
        s.refresh(Some(0), now);
        assert_eq!(s.millihertz, 60_000);
        assert!(s.monitor_due(now));
        assert!(!s.monitor_due(now + Duration::from_millis(999)));
        assert!(s.monitor_due(now + Duration::from_secs(1)));
    }
    #[test]
    fn late_render_credit_preserves_due_slot_without_spinning_or_catchup_burst() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.redraw_started(now);
        s.changed();
        let due = now + s.period;
        assert_eq!(s.decision(due, true, false), Decision::Request);
        s.redraw_started(due);
        s.defer_for_render();
        for delay in [1, 7, 100_000] {
            s.changed();
            assert_eq!(
                s.decision(due + Duration::from_micros(delay), true, true),
                Decision::Idle
            );
        }
        let ready = due + Duration::from_micros(100_001);
        s.render_ready();
        assert_eq!(s.decision(ready, true, false), Decision::Request);
        assert_eq!(s.decision(ready, true, false), Decision::Idle);
        s.redraw_started(ready);
        s.changed();
        assert!(
            matches!(s.decision(ready,true,true),Decision::WaitUntil(at) if at>ready && at<=ready+s.period)
        );
        assert_eq!(s.busy_deferred_redraws, 1);
    }
    #[test]
    fn early_busy_redraw_preserves_phase_and_hidden_completion_does_not_spin() {
        let now = Instant::now();
        let mut s = Schedule::default();
        s.redraw_started(now);
        let due = now + s.period;
        s.redraw_started(now + Duration::from_millis(1));
        s.defer_for_render();
        s.render_ready();
        assert_eq!(
            s.decision(now + Duration::from_millis(2), true, false),
            Decision::WaitUntil(due)
        );
        s.redraw_started(due);
        s.defer_for_render();
        assert_eq!(s.decision(due, false, true), Decision::Idle);
        s.render_ready();
        assert_eq!(s.decision(due, false, true), Decision::Idle);
        assert_eq!(s.decision(due, true, false), Decision::Request);
    }
}
