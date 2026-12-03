//! Owns interaction state, without a window, scheduler or live gameplay world.
pub mod text;
pub mod actions;
pub mod devices;
pub mod gestures;
pub mod thumb_controls;
pub mod recording;
pub mod audit;
pub mod ui;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod game_pause_tests;

pub mod legacy_snapshot;
