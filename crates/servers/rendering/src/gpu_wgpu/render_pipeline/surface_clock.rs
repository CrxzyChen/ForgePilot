use std::time::Instant;

/// A visual oscillator can advance between authored samples. Pause, restore and
/// headless captures retain their authoritative clock and never feed back to World.
#[derive(Debug, Default)]
pub(super) struct SurfaceClock {
    sample: Option<(Instant, bool, u64)>,
    last: Option<(Instant, u64, f32)>,
    phase: f32,
}
impl SurfaceClock {
    pub fn set(&mut self, now: Instant, paused: bool, epoch: u64) {
        if self.sample.is_some_and(|(_, old, _)| old != paused) {
            self.last = None;
        }
        self.sample = Some((now, paused, epoch));
    }
    pub fn active(&self) -> bool {
        self.sample.is_some_and(|(_, paused, _)| !paused)
    }
    pub fn seconds(&mut self, source: f32) -> f32 {
        let Some((now, paused, epoch)) = self.sample else {
            return source;
        };
        match self.last {
            Some((before, previous_epoch, previous_source))
                if !paused
                    && epoch == previous_epoch
                    && source >= previous_source
                    && source - previous_source < 2. =>
            {
                let dt = now
                    .saturating_duration_since(before)
                    .as_secs_f32()
                    .min(0.12);
                // Correct drift gently. A delayed World snapshot must not cause a jump in wave phase.
                self.phase += dt * (1. + (source - self.phase).clamp(-0.12, 0.12));
            }
            _ => self.phase = source,
        }
        self.last = Some((now, epoch, source));
        self.phase
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    #[test]
    fn redraws_interpolate_and_restore_reanchors() {
        let t = Instant::now();
        let mut c = SurfaceClock::default();
        assert_eq!(c.seconds(7.), 7.);
        c.set(t, false, 1);
        assert_eq!(c.seconds(2.), 2.);
        c.set(t + Duration::from_millis(16), false, 1);
        let second = c.seconds(2.);
        assert!(second > 2. && second < 2.02);
        c.set(t + Duration::from_secs(4), false, 1);
        assert!(c.seconds(2.85) - second < 0.14);
        c.set(t, true, 1);
        assert_eq!(c.seconds(3.), 3.);
        assert!(!c.active());
        c.set(t, false, 2);
        assert_eq!(c.seconds(0.5), 0.5);
    }
}
