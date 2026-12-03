//! device-input/1. Process-local identities, never native handles or World IDs.
use serde::{Deserialize, Serialize};
pub const CONTRACT: u32 = 1;
pub const MAX_CONTACTS: usize = 32;
pub const DIAGNOSTIC_DEVICE_BASE: u64 = 1 << 32;
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Device {
    pub id: u64,
    pub generation: u64,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Button {
    South,
    East,
    West,
    North,
    LeftShoulder,
    RightShoulder,
    LeftStick,
    RightStick,
    Start,
    Select,
    Up,
    Down,
    Left,
    Right,
}
impl Button {
    pub const ALL: [Self; 14] = [
        Self::South,
        Self::East,
        Self::West,
        Self::North,
        Self::LeftShoulder,
        Self::RightShoulder,
        Self::LeftStick,
        Self::RightStick,
        Self::Start,
        Self::Select,
        Self::Up,
        Self::Down,
        Self::Left,
        Self::Right,
    ];
    pub fn binding(self) -> &'static str {
        match self {
            Self::South => "GamepadSouth",
            Self::East => "GamepadEast",
            Self::West => "GamepadWest",
            Self::North => "GamepadNorth",
            Self::LeftShoulder => "GamepadLeftShoulder",
            Self::RightShoulder => "GamepadRightShoulder",
            Self::LeftStick => "GamepadLeftStick",
            Self::RightStick => "GamepadRightStick",
            Self::Start => "GamepadStart",
            Self::Select => "GamepadSelect",
            Self::Up => "GamepadUp",
            Self::Down => "GamepadDown",
            Self::Left => "GamepadLeft",
            Self::Right => "GamepadRight",
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Axis {
    LeftX,
    LeftY,
    RightX,
    RightY,
    LeftTrigger,
    RightTrigger,
}
impl Axis {
    pub const ALL: [Self; 6] = [
        Self::LeftX,
        Self::LeftY,
        Self::RightX,
        Self::RightY,
        Self::LeftTrigger,
        Self::RightTrigger,
    ];
    pub fn binding(self) -> &'static str {
        match self {
            Self::LeftX => "GamepadLeftX",
            Self::LeftY => "GamepadLeftY",
            Self::RightX => "GamepadRightX",
            Self::RightY => "GamepadRightY",
            Self::LeftTrigger => "GamepadLeftTrigger",
            Self::RightTrigger => "GamepadRightTrigger",
        }
    }
    pub fn trigger(self) -> bool {
        matches!(self, Self::LeftTrigger | Self::RightTrigger)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
pub enum PadEvent {
    Connected {
        device: Device,
    },
    Removed {
        device: Device,
    },
    Button {
        device: Device,
        button: Button,
        pressed: bool,
    },
    Axis {
        device: Device,
        axis: Axis,
        value: f64,
    },
}
impl PadEvent {
    pub fn device(self) -> Device {
        match self {
            Self::Connected { device }
            | Self::Removed { device }
            | Self::Button { device, .. }
            | Self::Axis { device, .. } => device,
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Phase {
    Start,
    Move,
    End,
    Cancel,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Touch {
    pub device: Device,
    pub contact: u64,
    pub phase: Phase,
    pub position: [f64; 2],
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    Unsupported,
    Unavailable,
    StaleDevice,
    InvalidRequest,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "PLATFORM_INPUT_{self:?}")
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rumble {
    pub device: Device,
    pub low: f64,
    pub high: f64,
    pub milliseconds: u32,
}
impl Rumble {
    pub fn validate(self) -> Result<(), Error> {
        if self.milliseconds > 5000
            || ![self.low, self.high]
                .iter()
                .all(|v| v.is_finite() && (0. ..=1.).contains(v))
        {
            Err(Error::InvalidRequest)
        } else {
            Ok(())
        }
    }
}
