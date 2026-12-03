//! Detached committed-state presentation. No live World, VM, window or device ownership.
pub mod read_model;
#[cfg(not(target_os = "wasi"))]
pub mod ui;
pub mod audio;

#[cfg(not(target_os = "wasi"))]
pub mod projection;
#[cfg(not(target_os = "wasi"))]
pub mod frame;
#[cfg(not(target_os = "wasi"))]
pub mod snapshot;
#[cfg(not(target_os = "wasi"))]
pub mod identity;
#[cfg(not(target_os = "wasi"))]
pub mod budget;
#[cfg(not(target_os = "wasi"))]
pub mod delivery;
#[cfg(not(target_os = "wasi"))]
pub mod observation;



#[cfg(not(target_os = "wasi"))]
pub mod views;

#[cfg(feature = "browser")]
pub mod browser;
