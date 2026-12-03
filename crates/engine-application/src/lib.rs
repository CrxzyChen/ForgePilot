//! Shared application composition. Runtime owns execution; Servers own services;
//! Hosts inject capabilities and own OS event/worker/device adaptation.
#[cfg(not(target_os = "wasi"))]
pub mod execution;
pub mod execution_error;
#[cfg(not(target_os = "wasi"))]
pub mod source;
#[cfg(not(target_os = "wasi"))]
pub mod output;
#[cfg(not(target_os = "wasi"))]
pub mod persistence;
#[cfg(not(target_os = "wasi"))]
pub mod operations;
#[cfg(not(target_os = "wasi"))]
pub mod replacement;
#[cfg(not(target_os = "wasi"))]
pub mod observation;
#[cfg(not(target_os = "wasi"))]
pub mod capabilities;

pub mod schedule;
#[cfg(not(target_os = "wasi"))]
pub mod session;
pub mod lifecycle;
#[cfg(not(target_os = "wasi"))]
pub mod network;

#[cfg(feature = "browser")]
pub mod browser;
