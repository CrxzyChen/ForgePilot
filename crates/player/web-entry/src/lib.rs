//! Byte transport only. Application owns lifecycle; no direct World/VM access.
#[cfg(target_os = "wasi")]
mod abi;
