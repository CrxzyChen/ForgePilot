//! Policy over platform facts. Losing keyboard focus is not suspending execution.
use crate::schedule::{Control, Schedule};
use std::time::Instant;
#[cfg(test)]
#[path="lifecycle_mobile_tests.rs"]
mod mobile_tests;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Event {
    Background,
    Foreground,
    Suspend,
    Resume,
    AudioInterrupt,
    AudioResume,
    Close,
}
#[derive(Default)]
pub struct Lifecycle {
    background: bool,
    suspended: bool,
    closing: bool,
    audio_interrupted: bool,
    resume_owned: bool,
    pub pause_in_background: bool,
}
impl Lifecycle {
    pub fn user_pause<C: Control>(&mut self, schedule: &mut Schedule<C>, now: Instant) {
        self.resume_owned = false;
        schedule.pause(now);
    }
    pub fn user_resume<C: Control>(
        &mut self,
        schedule: &mut Schedule<C>,
        now: Instant,
        frontier: &mut Instant,
    ) -> Result<(), &'static str> {
        if self.blocked() {
            return Err("APPLICATION_SUSPENDED");
        }
        schedule.resume(now, frontier)?;
        self.resume_owned = false;
        Ok(())
    }
    pub fn blocked(&self) -> bool {
        self.suspended || self.audio_interrupted || self.closing || (self.background && self.pause_in_background)
    }
    pub fn apply<C: Control>(
        &mut self,
        event: Event,
        schedule: &mut Schedule<C>,
        now: Instant,
        frontier: &mut Instant,
    ) -> Result<bool, &'static str> {
        if self.closing {
            return Ok(false);
        }
        let before = self.blocked();
        let previous = (self.background, self.suspended, self.audio_interrupted);
        match event {
            Event::Background => self.background = true,
            Event::Foreground => self.background = false,
            Event::Suspend => self.suspended = true,
            Event::Resume => self.suspended = false,
            Event::AudioInterrupt => self.audio_interrupted = true,
            Event::AudioResume => self.audio_interrupted = false,
            Event::Close => self.closing = true,
        }
        let after = self.blocked();
        if !before && after {
            self.resume_owned = !schedule.paused();
            schedule.pause(now);
        }
        if before && !after && self.resume_owned {
            if let Err(e) = schedule.resume(now, frontier) {
                self.background = previous.0;
                self.suspended = previous.1;
                self.audio_interrupted = previous.2;
                return Err(e);
            }
            self.resume_owned = false;
        }
        Ok(before != after)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Clone)]
    struct C;
    impl Control for C {
        fn paused(&self) -> bool {
            false
        }
        fn overloaded(&self) -> bool {
            false
        }
        fn pause(&self) {}
        fn resume(&self) -> Result<(), &'static str> {
            Ok(())
        }
        fn step(&self) -> Result<(), &'static str> {
            Ok(())
        }
    }
    #[test]
    fn suspension_is_idempotent_and_preserves_manual_pause() {
        let mut p = Lifecycle::default();
        let mut s = Schedule::<C>::default();
        let now = Instant::now();
        let mut f = now;
        p.apply(Event::Background, &mut s, now, &mut f).unwrap();
        assert!(!s.paused());
        assert!(p.apply(Event::Suspend, &mut s, now, &mut f).unwrap());
        assert!(s.paused());
        assert!(!p.apply(Event::Suspend, &mut s, now, &mut f).unwrap());
        p.apply(Event::Resume, &mut s, now, &mut f).unwrap();
        assert!(!s.paused());
        s.pause(now);
        p.apply(Event::Suspend, &mut s, now, &mut f).unwrap();
        p.apply(Event::Resume, &mut s, now, &mut f).unwrap();
        assert!(s.paused());
        p.apply(Event::Close, &mut s, now, &mut f).unwrap();
        assert!(!p.apply(Event::Resume, &mut s, now, &mut f).unwrap());
        assert!(p.blocked());
    }
}

#[cfg(test)]
mod manual_tests {
    use super::*;
    #[derive(Clone)]
    struct C;
    impl Control for C {
        fn paused(&self) -> bool {
            false
        }
        fn overloaded(&self) -> bool {
            false
        }
        fn pause(&self) {}
        fn resume(&self) -> Result<(), &'static str> {
            Ok(())
        }
        fn step(&self) -> Result<(), &'static str> {
            Ok(())
        }
    }
    #[test]
    fn manual_control_during_suspend_cannot_resume_or_lose_pause_intent() {
        let mut p = Lifecycle::default();
        let mut s = Schedule::<C>::default();
        let now = Instant::now();
        let mut f = now;
        p.apply(Event::Suspend, &mut s, now, &mut f).unwrap();
        assert_eq!(
            p.user_resume(&mut s, now, &mut f),
            Err("APPLICATION_SUSPENDED")
        );
        p.user_pause(&mut s, now);
        p.apply(Event::Resume, &mut s, now, &mut f).unwrap();
        assert!(s.paused());
        p.user_resume(&mut s, now, &mut f).unwrap();
        assert!(!s.paused());
    }
}
