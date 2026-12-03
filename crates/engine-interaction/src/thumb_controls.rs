//! Opt-in virtual stick, drag-to-look and UI captures. A contact keeps its
//! start role until release. Native contact identities never enter the game.
use ai_game_platform_api::input::devices::{Device, Phase};
use ai_game_ui::{Rect, interaction::Input};

pub const ZONE: &str = "TouchStickZone";
pub const STICK: [&str; 2] = ["TouchStickX", "TouchStickY"];
pub const LOOK: [&str; 2] = ["TouchLookX", "TouchLookY"];

pub fn is_binding(key: &str) -> bool {
    key == ZONE || STICK.contains(&key) || LOOK.contains(&key)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Finger {
    Touch(Device, u64),
    Mouse,
}

pub enum Hit<'a> {
    Stick(&'a str, Rect),
    Button,
    Background,
}

struct Stick {
    finger: Finger,
    node: String,
    bounds: Rect,
    axes: [f64; 2],
}

#[derive(Default)]
pub struct Controls {
    stick: Option<Stick>,
    look: Option<(Finger, [f64; 2])>,
    button: Option<Finger>,
}

#[derive(Default)]
pub struct Update {
    pub stick: Option<[f64; 2]>,
    pub look: Option<[f64; 2]>,
    pub ui: Option<Input>,
}

impl Controls {
    pub fn visual(&self) -> Option<(&str, [f64; 2])> {
        self.stick.as_ref().map(|stick| (stick.node.as_str(), stick.axes))
    }

    pub fn pointer(&mut self, finger: Finger, phase: Phase, point: [f64; 2], height: f64, hit: Hit<'_>) -> Update {
        let mut update = Update::default();
        if phase == Phase::Start {
            match hit {
                Hit::Stick(node, bounds) if self.stick.is_none() => {
                    self.stick = Some(Stick { finger, node: node.into(), bounds, axes: [0.; 2] });
                }
                Hit::Button if self.button.is_none() => {
                    self.button = Some(finger);
                    update.ui = Some(Input::PointerDown(point));
                }
                Hit::Background if self.look.is_none() => self.look = Some((finger, point)),
                _ => {}
            }
        }
        let end = matches!(phase, Phase::End | Phase::Cancel);
        if let Some(stick) = self.stick.as_mut().filter(|s| s.finger == finger) {
            if end {
                self.stick = None;
                update.stick = Some([0.; 2]);
            } else {
                let b = stick.bounds;
                let radius = b.width.min(b.height) * 0.5;
                let x = (point[0] - b.x - b.width * 0.5) / radius;
                let y = (b.y + b.height * 0.5 - point[1]) / radius;
                let divisor = x.hypot(y).max(1.);
                stick.axes = [x / divisor, y / divisor];
                update.stick = Some(stick.axes);
            }
        } else if let Some((_, previous)) = self.look.as_mut().filter(|(id, _)| *id == finger) {
            if phase != Phase::Cancel && height > 0. {
                let delta = [(point[0] - previous[0]) / height, (point[1] - previous[1]) / height];
                if delta != [0.; 2] { update.look = Some(delta); }
                *previous = point;
            }
            if end { self.look = None; }
        } else if self.button == Some(finger) && end {
            self.button = None;
            update.ui = Some(if phase == Phase::Cancel { Input::PointerCancel } else { Input::PointerUp(point) });
        }
        update
    }
}
