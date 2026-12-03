//! Standard device events. No UI tree, action map, game session or native type.
use crate::window::Size;
pub mod devices;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ElementState {
    Pressed,
    Released,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MouseButton {
    Left,
    Right,
    Middle,
    Back,
    Forward,
    Other(u16),
}
#[derive(Clone, PartialEq, Eq)]
pub enum KeyCode {
    ArrowUp,
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    KeyW,
    KeyA,
    KeyS,
    KeyD,
    KeyB,
    KeyC,
    KeyE,
    KeyF,
    KeyG,
    KeyH,
    KeyI,
    KeyJ,
    KeyK,
    KeyL,
    KeyM,
    KeyN,
    KeyO,
    KeyP,
    KeyQ,
    KeyR,
    KeyT,
    KeyU,
    KeyV,
    KeyX,
    KeyY,
    KeyZ,
    Digit0,
    Digit1,
    Digit2,
    Digit3,
    Digit4,
    Digit5,
    Digit6,
    Digit7,
    Digit8,
    Digit9,
    BracketLeft,
    BracketRight,
    Tab,
    Backspace,
    ShiftLeft,
    ShiftRight,
    ControlLeft,
    ControlRight,
    AltLeft,
    AltRight,
    Minus,
    Equal,
    Enter,
    Space,
    Escape,
    F1,
    F2,
    F3,
    F4,
    F5,
    F6,
    F7,
    F8,
    F9,
    F10,
    F11,
    F12,
    Unmapped(String),
}
impl KeyCode {
    pub fn binding(&self) -> Option<&'static str> {
        Some(match self {
            Self::ArrowUp => "ArrowUp",
            Self::ArrowDown => "ArrowDown",
            Self::ArrowLeft => "ArrowLeft",
            Self::ArrowRight => "ArrowRight",
            Self::KeyW => "KeyW",
            Self::KeyA => "KeyA",
            Self::KeyS => "KeyS",
            Self::KeyD => "KeyD",
            Self::KeyB => "KeyB",
            Self::KeyC => "KeyC",
            Self::KeyE => "KeyE",
            Self::KeyF => "KeyF",
            Self::KeyG => "KeyG",
            Self::KeyH => "KeyH",
            Self::KeyI => "KeyI",
            Self::KeyJ => "KeyJ",
            Self::KeyK => "KeyK",
            Self::KeyL => "KeyL",
            Self::KeyM => "KeyM",
            Self::KeyN => "KeyN",
            Self::KeyO => "KeyO",
            Self::KeyP => "KeyP",
            Self::KeyQ => "KeyQ",
            Self::KeyR => "KeyR",
            Self::KeyT => "KeyT",
            Self::KeyU => "KeyU",
            Self::KeyV => "KeyV",
            Self::KeyX => "KeyX",
            Self::KeyY => "KeyY",
            Self::KeyZ => "KeyZ",
            Self::Digit0 => "Digit0",
            Self::Digit1 => "Digit1",
            Self::Digit2 => "Digit2",
            Self::Digit3 => "Digit3",
            Self::Digit4 => "Digit4",
            Self::Digit5 => "Digit5",
            Self::Digit6 => "Digit6",
            Self::Digit7 => "Digit7",
            Self::Digit8 => "Digit8",
            Self::Digit9 => "Digit9",
            Self::BracketLeft => "BracketLeft",
            Self::BracketRight => "BracketRight",
            Self::Tab => "Tab",
            Self::Backspace => "Backspace",
            Self::ShiftLeft => "ShiftLeft",
            Self::ShiftRight => "ShiftRight",
            Self::ControlLeft => "ControlLeft",
            Self::ControlRight => "ControlRight",
            Self::AltLeft => "AltLeft",
            Self::AltRight => "AltRight",
            Self::Minus => "Minus",
            Self::Equal => "Equal",
            Self::Enter => "Enter",
            Self::Space => "Space",
            Self::Escape => "Escape",
            Self::F1 => "F1",
            Self::F2 => "F2",
            Self::F3 => "F3",
            Self::F4 => "F4",
            Self::F5 => "F5",
            Self::F6 => "F6",
            Self::F7 => "F7",
            Self::F8 => "F8",
            Self::F9 => "F9",
            Self::F10 => "F10",
            Self::F11 => "F11",
            Self::F12 => "F12",
            Self::Unmapped(_) => return None,
        })
    }
}
impl std::fmt::Display for KeyCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Unmapped(name) => name,
            _ => self.binding().expect("mapped key"),
        })
    }
}
impl std::fmt::Debug for KeyCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        std::fmt::Display::fmt(self, f)
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PhysicalKey {
    Code(KeyCode),
    Unidentified,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeyboardInput {
    pub physical_key: PhysicalKey,
    pub state: ElementState,
    pub repeat: bool,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EventClass {
    Redraw,
    Resize,
    Input,
    Focus,
    Close,
    Other,
}
#[derive(Clone, Debug, PartialEq)]
pub enum WindowEvent {
    Touch(devices::Touch),
    CloseRequested,
    Focused(bool),
    ModifiersChanged { shift:bool, control:bool, alt:bool, super_key:bool },
    Ime(Ime),
    ScaleChanged(f64),
    Moved([i32;2]),
    Occluded(bool),
    Resized(Size),
    // Positive delta is logical downward motion; unit 0=pixels, 1=lines.
    MouseWheel {
        delta: f64,
        unit: u8,
        scale: f64,
    },
    KeyboardInput {
        event: KeyboardInput,
        text: Option<String>,
    },
    CursorMoved {
        position: [f64; 2],
    },
    CursorLeft,
    CursorEntered,
    MouseInput {
        state: ElementState,
        button: MouseButton,
    },
    RedrawRequested,
    Other,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeviceEvent {
    Removed,
    Other,
}

/// window-input/2: text originates in the OS, independently of physical bindings.
#[derive(Clone,Debug,PartialEq,Eq)]
pub enum Ime { Enabled, Disabled, Preedit(String,Option<(usize,usize)>), Commit(String) }

/// Unicode/IME extends the physical-key contract without inferring text from bindings.
pub const INPUT_CONTRACT:u32=2;
