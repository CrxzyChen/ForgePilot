//! Device context and deadzone policy; no native device I/O or World storage.
use ai_game_platform_api::input::devices::*;
use ai_game_ui::interaction::Input;
use std::collections::{BTreeMap, BTreeSet};
#[derive(Debug)]
pub struct Signal {
    pub source: String,
    pub physical: &'static str,
    pub value: f64,
    pub ui: Option<Input>,
}
pub const SPEECH_OUTPUT_LEVEL: &str = "SpeechOutputLevel";
pub const SPEECH_OUTPUT_VISEME: &str = "SpeechOutputViseme";
pub fn is_device_binding(binding: &str) -> bool {
    binding.starts_with("Gamepad") || matches!(binding, SPEECH_OUTPUT_LEVEL | SPEECH_OUTPUT_VISEME)
}
#[derive(Debug, Default)]
pub struct Devices {
    pads: BTreeMap<u64, Device>,
    values: BTreeMap<(Device, &'static str), f64>,
    contacts: BTreeSet<(Device, u64)>,
    primary: Option<(Device, u64)>,
}
pub fn deadzone(value: f64, trigger: bool, zone: f64) -> Result<f64, &'static str> {
    if !value.is_finite()
        || !zone.is_finite()
        || !(0. ..1.).contains(&zone)
        || !(if trigger { 0. } else { -1. }..=1.).contains(&value)
    {
        return Err("INPUT_AXIS_RANGE");
    }
    Ok(if value.abs() <= zone {
        0.
    } else {
        value.signum() * (value.abs() - zone) / (1. - zone)
    })
}
impl Devices {
    pub fn contact_count(&self) -> usize {
        self.contacts.len()
    }
    pub fn primary_contact(&self, touch: Touch) -> bool {
        self.primary == Some((touch.device, touch.contact))
    }
    pub fn connected(&self) -> Vec<Device> {
        self.pads.values().copied().collect()
    }
    pub fn cancel(&mut self) {
        self.values.clear();
        self.contacts.clear();
        self.primary = None;
    }
    pub fn pad(&mut self, event: PadEvent) -> Result<Vec<Signal>, &'static str> {
        let device = event.device();
        if device.id == 0 || device.generation == 0 {
            return Err("INPUT_DEVICE_ID");
        }
        if let PadEvent::Connected { .. } = event {
            if self.pads.get(&device.id) == Some(&device) {
                return Ok(vec![]);
            }
            if self
                .pads
                .get(&device.id)
                .is_some_and(|d| d.generation >= device.generation)
            {
                return Err("INPUT_DEVICE_STALE");
            }
            if self.pads.len() >= 16 && !self.pads.contains_key(&device.id) {
                return Err("INPUT_DEVICE_LIMIT");
            }
            let releases = self.remove(device.id);
            self.pads.insert(device.id, device);
            return Ok(releases);
        }
        if self.pads.get(&device.id) != Some(&device) {
            return Err("INPUT_DEVICE_STALE");
        }
        let (physical, value, ui) = match event {
            PadEvent::Removed { .. } => {
                return Ok(self.remove(device.id));
            }
            PadEvent::Button {
                button, pressed, ..
            } => (
                button.binding(),
                if pressed { 1. } else { 0. },
                if pressed {
                    match button {
                        Button::Up | Button::Left => Some(Input::Navigate { previous: true }),
                        Button::Down | Button::Right => Some(Input::Navigate { previous: false }),
                        Button::South => Some(Input::Confirm),
                        _ => None,
                    }
                } else {
                    None
                },
            ),
            PadEvent::Axis { axis, value, .. } => {
                (axis.binding(), deadzone(value, axis.trigger(), 0.15)?, None)
            }
            _ => unreachable!(),
        };
        if self.values.get(&(device, physical)).copied().unwrap_or(0.) == value {
            return Ok(vec![]);
        }
        if value == 0. {
            self.values.remove(&(device, physical));
        } else {
            self.values.insert((device, physical), value);
        }
        Ok(vec![Signal {
            source: source(device, physical),
            physical,
            value,
            ui,
        }])
    }
    fn remove(&mut self, id: u64) -> Vec<Signal> {
        self.pads.remove(&id);
        let mut released = vec![];
        self.values.retain(|(d, p), _| {
            if d.id == id {
                released.push(Signal {
                    source: source(*d, p),
                    physical: p,
                    value: 0.,
                    ui: None,
                });
                false
            } else {
                true
            }
        });
        released
    }
    pub fn touch(&mut self, t: Touch, scale: f64) -> Result<Option<Signal>, &'static str> {
        if t.device.id == 0
            || t.device.generation == 0
            || !scale.is_finite()
            || scale <= 0.
            || !t.position.iter().all(|v| v.is_finite() && v.abs() <= 1e9)
        {
            return Err("INPUT_TOUCH_RANGE");
        }
        let id = (t.device, t.contact);
        let point = [t.position[0] / scale, t.position[1] / scale];
        let ui = match t.phase {
            Phase::Start => {
                if self.contacts.contains(&id) {
                    return Ok(None);
                }
                if self.contacts.len() >= MAX_CONTACTS {
                    return Err("INPUT_CONTACT_LIMIT");
                }
                self.contacts.insert(id);
                if self.contacts.len() == 1 {
                    self.primary = Some(id);
                    Some(Input::PointerDown(point))
                } else {
                    None
                }
            }
            Phase::Move => {
                if !self.contacts.contains(&id) {
                    return Err("INPUT_TOUCH_STALE");
                }
                return Ok(None);
            }
            Phase::End | Phase::Cancel => {
                if !self.contacts.remove(&id) {
                    return Err("INPUT_TOUCH_STALE");
                }
                if self.primary == Some(id) {
                    self.primary = None;
                    Some(if t.phase == Phase::Cancel {
                        Input::PointerCancel
                    } else {
                        Input::PointerUp(point)
                    })
                } else {
                    None
                }
            }
        };
        Ok(Some(Signal {
            source: format!(
                "touch:{}:{}:{}",
                t.device.id, t.device.generation, t.contact
            ),
            physical: "TouchContact",
            value: if t.phase == Phase::Start { 1. } else { 0. },
            ui,
        }))
    }
}
fn source(d: Device, p: &str) -> String {
    format!("pad:{}:{}:{p}", d.id, d.generation)
}
pub fn valid_binding(s: &str, kind: Option<&str>) -> bool {
    Button::ALL.iter().any(|b| b.binding() == s)
        || (kind == Some("number") && (matches!(s, SPEECH_OUTPUT_LEVEL | SPEECH_OUTPUT_VISEME) || Axis::ALL.iter().any(|a| a.binding() == s)))
}

#[cfg(test)]
mod tests;
