//! Trusted engine guest adapters. No new Game SDK operations; these Rust interfaces never enter the game protocol.
pub mod module_loader;
pub mod vm;
pub mod world_bindings;
pub mod debug_values;
// Adapter context types are borrowed, callback-scoped engine interfaces, not guest-visible handles.
pub use rquickjs;
