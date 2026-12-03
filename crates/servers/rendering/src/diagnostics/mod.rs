#[path = "../gpu_wgpu/diagnostics/controller_lifecycle.rs"]
pub mod controller_lifecycle;
#[path = "../gpu_wgpu/diagnostics/environment.rs"]
pub mod environment;
#[path = "../gpu_wgpu/diagnostics/reflection_prefilter.rs"]
pub mod reflection_prefilter;
#[path = "../gpu_wgpu/diagnostics/reflection_probes.rs"]
pub mod reflection_probes;
pub mod snapshot;

/// Explicit readback command. Only owned bytes/reports cross this port.
pub mod controller_gpu { pub use crate::native_controller_gpu::probe; }
#[path = "../gpu_wgpu/diagnostics/controller_delivery.rs"]
pub mod controller_delivery;
#[path = "../gpu_wgpu/diagnostics/controller_residency.rs"]
pub mod controller_residency;

#[path = "../gpu_wgpu/diagnostics/window_capacity.rs"]
pub mod window_capacity;
