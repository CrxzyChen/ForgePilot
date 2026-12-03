//! winit touch identity adaptation. Per-window bounded devices; no UI policy.
use ai_game_platform_api::input::devices::*;
use std::{
    collections::HashMap,
    sync::atomic::{AtomicU64, Ordering},
};
static NEXT: AtomicU64 = AtomicU64::new(1024);
#[derive(Debug, Default)]
pub struct Devices {
    ids: HashMap<winit::event::DeviceId, Device>,
}
impl Devices {
    pub fn event(&mut self, t: winit::event::Touch) -> Result<Touch, Error> {
        if !t.location.x.is_finite() || !t.location.y.is_finite() {
            return Err(Error::InvalidRequest);
        }
        if !self.ids.contains_key(&t.device_id) && self.ids.len() >= 16 {
            return Err(Error::Unavailable);
        }
        let device = if let Some(device) = self.ids.get(&t.device_id) {
            *device
        } else {
            let id = NEXT.fetch_add(1, Ordering::Relaxed);
            if id >= DIAGNOSTIC_DEVICE_BASE {
                return Err(Error::Unavailable);
            }
            let device = Device { id, generation: 1 };
            self.ids.insert(t.device_id, device);
            device
        };
        let phase = match t.phase {
            winit::event::TouchPhase::Started => Phase::Start,
            winit::event::TouchPhase::Moved => Phase::Move,
            winit::event::TouchPhase::Ended => Phase::End,
            winit::event::TouchPhase::Cancelled => Phase::Cancel,
        };
        Ok(Touch {
            device,
            contact: t.id,
            phase,
            position: [t.location.x, t.location.y],
        })
    }
    pub fn removed(&mut self, id: winit::event::DeviceId) {
        self.ids.remove(&id);
    }
}
