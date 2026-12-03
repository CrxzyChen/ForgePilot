//! Static host assembly; no concrete driver or timing state in Storage.
use ai_game_platform_api::files::{Address, Files};
use std::{borrow::Borrow, fmt::Debug, ops::Deref};
#[derive(Clone, Copy, Debug)]
pub enum Stage {
    Validation,
    Capture,
    CheckpointEncoding,
    PathValidation,
    EnvelopeEncoding,
    Open,
    Write,
    Sync,
    Rename,
    Receipt,
}

pub trait Context {
    type Root: Address<Owned = Self::OwnedRoot> + ?Sized;
    type OwnedRoot: Clone
        + Debug
        + Send
        + Sync
        + Borrow<Self::Root>
        + Deref<Target = Self::Root>
        + 'static;
    type Files: Files<Path = Self::Root, PathBuf = Self::OwnedRoot>;
    fn save_mark(_stage: Stage) {}
    fn restore_mark(_stage: &'static str) {}
    fn restore_accumulate(_stage: &'static str) {}
}
