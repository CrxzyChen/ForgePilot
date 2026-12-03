//! Bounded native device sampling and output lifetime. No action/deadzone/UI policy.
use ai_game_platform_api::input::devices::*;
use std::time::{Duration, Instant};
pub mod touch;
#[cfg(windows)]
mod xinput;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Sample {
    buttons: u16,
    axes: [f64; 6],
}
#[derive(Debug, Default)]
struct Slot {
    generation: u64,
    sample: Option<Sample>,
    rumble_until: Option<Instant>,
}
#[derive(Debug)]
pub struct Gamepads {
    slots: [Slot; 4],
    next: Instant,
    polls: u64,
    stop_errors: u64,
    output: fn(usize, [f64; 2]) -> Result<(), Error>,
}
impl Default for Gamepads {
    fn default() -> Self {
        Self {
            slots: std::array::from_fn(|_| Slot::default()),
            next: Instant::now(),
            polls: 0,
            stop_errors: 0,
            output,
        }
    }
}
pub fn supported() -> bool {
    cfg!(windows)
}
pub fn virtual_keyboard(visible: bool) -> Result<(), Error> {
    if !crate::mobile::supported() { return Err(Error::Unsupported); }
    crate::mobile::ime(visible).map_err(|_| Error::Unavailable)
}
impl Gamepads {
    pub fn polls(&self) -> u64 {
        self.polls
    }
    pub fn stop_errors(&self) -> u64 {
        self.stop_errors
    }
    pub fn devices(&self) -> Vec<Device> {
        self.slots
            .iter()
            .enumerate()
            .filter_map(|(i, s)| {
                s.sample.map(|_| Device {
                    id: i as u64 + 1,
                    generation: s.generation,
                })
            })
            .collect()
    }
    pub fn active_rumbles(&self) -> usize {
        self.slots
            .iter()
            .filter(|s| s.rumble_until.is_some())
            .count()
    }
    pub fn deadline(&self) -> Option<Instant> {
        supported().then(|| {
            self.slots
                .iter()
                .filter_map(|s| s.rumble_until)
                .fold(self.next, Instant::min)
        })
    }
    pub fn poll(&mut self, now: Instant) -> Vec<PadEvent> {
        for i in 0..4 {
            if self.slots[i].rumble_until.is_some_and(|t| now >= t) {
                self.stop(i);
            }
        }
        if !supported() || now < self.next {
            return vec![];
        }
        self.polls += 1;
        let mut events = Vec::with_capacity(84);
        for i in 0..4 {
            #[cfg(windows)]
            let sample = xinput::sample(i as u32);
            #[cfg(not(windows))]
            let sample = None;
            self.observe(i, sample, &mut events);
        }
        self.next = now
            + Duration::from_millis(if self.slots.iter().any(|s| s.sample.is_some()) {
                8
            } else {
                500
            });
        events
    }
    fn observe(&mut self, i: usize, sample: Option<Sample>, events: &mut Vec<PadEvent>) {
        let s = &mut self.slots[i];
        if s.sample.is_none() && sample.is_some() {
            s.generation += 1;
            events.push(PadEvent::Connected {
                device: Device {
                    id: i as u64 + 1,
                    generation: s.generation,
                },
            });
        }
        let device = Device {
            id: i as u64 + 1,
            generation: s.generation,
        };
        if s.sample.is_some() && sample.is_none() {
            events.push(PadEvent::Removed { device });
            self.stop(i);
            self.slots[i].sample = None;
            return;
        }
        let old = s.sample.replace(sample.unwrap_or_default());
        if let Some(value) = sample {
            for (b, button) in Button::ALL.iter().enumerate() {
                let pressed = value.buttons & (1 << b) != 0;
                if old.is_none_or(|v| (v.buttons & (1 << b) != 0) != pressed) {
                    events.push(PadEvent::Button {
                        device,
                        button: *button,
                        pressed,
                    });
                }
            }
            for (a, axis) in Axis::ALL.iter().enumerate() {
                if old.is_none_or(|v| v.axes[a] != value.axes[a]) {
                    events.push(PadEvent::Axis {
                        device,
                        axis: *axis,
                        value: value.axes[a],
                    });
                }
            }
        } else {
            s.sample = None;
        }
    }
    pub fn rumble(&mut self, r: Rumble, now: Instant) -> Result<(), Error> {
        r.validate()?;
        if !supported() {
            return Err(Error::Unsupported);
        }
        let i = r
            .device
            .id
            .checked_sub(1)
            .filter(|i| *i < 4)
            .ok_or(Error::Unavailable)? as usize;
        let s = &mut self.slots[i];
        if s.sample.is_none() {
            return Err(Error::Unavailable);
        }
        if s.generation != r.device.generation {
            return Err(Error::StaleDevice);
        }
        let stop = r.milliseconds == 0 || (r.low == 0. && r.high == 0.);
        (self.output)(i, if stop { [0., 0.] } else { [r.low, r.high] })?;
        s.rumble_until = (!stop).then(|| now + Duration::from_millis(u64::from(r.milliseconds)));
        Ok(())
    }
    fn stop(&mut self, i: usize) {
        if self.slots[i].rumble_until.is_some() {
            match (self.output)(i, [0., 0.]) {
                Ok(()) | Err(Error::Unavailable) => self.slots[i].rumble_until = None,
                Err(_) => {
                    self.stop_errors += 1;
                    // A failed stop remains active, with a bounded retry; a past
                    // deadline must not turn the window loop into a busy poll.
                    self.slots[i].rumble_until = Some(Instant::now() + Duration::from_millis(100));
                }
            }
        }
    }
    pub fn stop_all(&mut self) {
        for i in 0..4 {
            self.stop(i);
        }
    }
}
impl Drop for Gamepads {
    fn drop(&mut self) {
        self.stop_all();
    }
}
fn output(i: usize, value: [f64; 2]) -> Result<(), Error> {
    #[cfg(windows)]
    {
        xinput::output(i as u32, value)
    }
    #[cfg(not(windows))]
    {
        let _ = (i, value);
        Err(Error::Unsupported)
    }
}

#[cfg(test)]
mod tests;
