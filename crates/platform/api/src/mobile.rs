//! Internal mobile-host/1 facts. No Activity, UIKit, World or lifecycle policy.
use crate::input::Ime;

pub const CONTRACT: u32 = 1;
pub const EVENT_CAPACITY: usize = 64;
pub const EVENTS_PER_POLL: usize = 32;
pub const TEXT_BYTES: usize = 4096;

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Foreground,
    Background,
    AudioInterrupted(bool),
    /// Envelope of speech played by the host, quantized to 0..=255. Silence is zero.
    SpeechOutputLevel(u8),
    /// A playback-time envelope and its articulation sampled at the same position.
    SpeechOutput { level: u8, viseme: SpeechViseme },
    Text { generation: u64, value: Ime },
    Backspace { generation: u64 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpeechViseme { Silent, LipsTogether, Relaxed, Spread, Rounded, Open }

impl SpeechViseme {
    pub fn from_code(code: u8) -> Option<Self> {
        match code {
            0 => Some(Self::Silent), 1 => Some(Self::LipsTogether), 2 => Some(Self::Relaxed),
            3 => Some(Self::Spread), 4 => Some(Self::Rounded), 5 => Some(Self::Open), _ => None,
        }
    }
    pub fn normalized(self) -> f64 {
        match self {
            Self::Silent => 0., Self::LipsTogether => 0.125, Self::Relaxed => 0.25,
            Self::Spread => 0.5, Self::Rounded => 0.75, Self::Open => 1.,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Permission {
    PrivateContent,
    PrivateStorage,
    AudioOutput,
    Microphone,
    Camera,
    Location,
    SharedStorage,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    Available,
    DeniedByContract,
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    Unsupported,
    Uninitialized,
    AlreadyInitialized,
    EventCapacity,
    InvalidText,
    InvalidPath,
    InvalidPackage,
    PackageCapacity,
    PermissionDenied,
    Closed,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "MOBILE_{self:?}")
    }
}

/// A generation belongs to one focused native text session, never a World handle.
pub fn validate_text(event: &Ime) -> Result<(), Error> {
    match event {
        Ime::Commit(text) | Ime::Preedit(text, _) if text.len() > TEXT_BYTES => {
            Err(Error::InvalidText)
        }
        Ime::Preedit(text, Some((start, end)))
            if start > end || !text.is_char_boundary(*start) || !text.is_char_boundary(*end) =>
        {
            Err(Error::InvalidText)
        }
        _ => Ok(()),
    }
}
