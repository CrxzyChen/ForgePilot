//! Window-system graphics device owner. No scene, World or Tick scheduling.
use ai_game_platform_api::graphics::{DeviceStage, SurfaceRequest};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use winit::{dpi::PhysicalSize, event_loop::OwnedDisplayHandle, window::Window};

#[derive(Clone, Debug, Default)]
pub struct Health(Arc<AtomicBool>);
impl Health {
    pub fn attach(device: &wgpu::Device) -> Self {
        let health = Self::default();
        health.watch(device, None);
        health
    }
    pub fn watch(&self, device: &wgpu::Device, wake: Option<ai_game_platform_api::wait::Wake>) {
        let lost = self.0.clone();
        device.set_device_lost_callback(move |_, _| {
            lost.store(true, Ordering::Release);
            if let Some(wake) = &wake {
                wake.signal();
            }
        });
    }
    pub fn lost(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }
    pub fn destroy(&self, device: &wgpu::Device) {
        // wgpu defers the Destroyed callback until submitted GPU work finishes.
        // Our explicit invalidation must stop using the device immediately.
        self.0.store(true, Ordering::Release);
        device.destroy();
    }
}

#[derive(Debug)]
pub struct Graphics {
    pub adapter_info: wgpu::AdapterInfo,
    pub health: Health,
    pub wake: Option<ai_game_platform_api::wait::Wake>,
    pub device_generation: u64,
    pub instance: wgpu::Instance,
    pub window: Option<Arc<Window>>,
    pub surface: Option<wgpu::Surface<'static>>,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub config: wgpu::SurfaceConfiguration,
}
/// Backend format/limit translation only; contains no tier or effect selection.
pub fn facts(adapter: &wgpu::Adapter) -> ai_game_platform_api::graphics::Facts {
    use wgpu::{TextureUsages as U, TextureFormatFeatureFlags as F, DownlevelFlags as D};
    let hdr=adapter.get_texture_format_features(wgpu::TextureFormat::Rgba16Float);
    let depth=adapter.get_texture_format_features(wgpu::TextureFormat::Depth32Float);
    let flags=adapter.get_downlevel_capabilities().flags;
    let limits=adapter.limits();let requested=wgpu::Limits::default();
    ai_game_platform_api::graphics::Facts {
        backend:format!("{:?}",adapter.get_info().backend),cube_arrays:flags.contains(D::CUBE_ARRAY_TEXTURES),compute:flags.contains(D::COMPUTE_SHADERS),
        hdr_render:hdr.allowed_usages.contains(U::RENDER_ATTACHMENT),hdr_sample:hdr.allowed_usages.contains(U::TEXTURE_BINDING),hdr_storage:hdr.allowed_usages.contains(U::STORAGE_BINDING),
        hdr_msaa4:hdr.flags.contains(F::MULTISAMPLE_X4),hdr_resolve:hdr.flags.contains(F::MULTISAMPLE_RESOLVE),hdr_filter:hdr.flags.contains(F::FILTERABLE),hdr_blend:hdr.flags.contains(F::BLENDABLE),
        depth_render:depth.allowed_usages.contains(U::RENDER_ATTACHMENT),depth_sample:depth.allowed_usages.contains(U::TEXTURE_BINDING),depth_msaa4:depth.flags.contains(F::MULTISAMPLE_X4),
        max_texture_dimension_2d:limits.max_texture_dimension_2d.min(requested.max_texture_dimension_2d),
        max_compute_invocations:limits.max_compute_invocations_per_workgroup.min(requested.max_compute_invocations_per_workgroup),
        max_compute_size_x:limits.max_compute_workgroup_size_x.min(requested.max_compute_workgroup_size_x),max_compute_size_y:limits.max_compute_workgroup_size_y.min(requested.max_compute_workgroup_size_y),max_compute_groups:limits.max_compute_workgroups_per_dimension.min(requested.max_compute_workgroups_per_dimension),
    }
}
pub enum Acquired {
    Frame(wgpu::SurfaceTexture),
    Offscreen,
    Skipped,
}

fn configure_backend(
    mut descriptor: wgpu::InstanceDescriptor,
    value: Option<&std::ffi::OsStr>,
    available: wgpu::Backends,
) -> Result<wgpu::InstanceDescriptor, String> {
    let invalid = || "RENDER_BACKEND_INVALID: expected auto, vulkan or dx12".to_owned();
    let value = value
        .map(|value| value.to_str().ok_or_else(invalid))
        .transpose()?;
    let backend = match value {
        None | Some("auto") => return Ok(descriptor),
        Some("vulkan") => wgpu::Backends::VULKAN,
        Some("dx12") => wgpu::Backends::DX12,
        Some(_) => return Err(invalid()),
    };
    if !available.contains(backend) {
        return Err(format!("RENDER_BACKEND_UNAVAILABLE: {}", value.unwrap()));
    }
    descriptor.backends = backend;
    Ok(descriptor)
}

fn configure_backend_validation(
    mut descriptor: wgpu::InstanceDescriptor,
    value: Option<&std::ffi::OsStr>,
) -> Result<wgpu::InstanceDescriptor, String> {
    let invalid = || "RENDER_BACKEND_VALIDATION_INVALID: expected on or off".to_owned();
    let value = value
        .map(|value| value.to_str().ok_or_else(invalid))
        .transpose()?;
    let enabled = match value {
        None | Some("off") => false,
        Some("on") => true,
        Some(_) => return Err(invalid()),
    };
    if !enabled
        && descriptor
            .flags
            .contains(wgpu::InstanceFlags::GPU_BASED_VALIDATION)
    {
        return Err(
            "RENDER_BACKEND_VALIDATION_CONFLICT: GPU_BASED_VALIDATION requires on".to_owned(),
        );
    }
    // Native API diagnostics are an explicit cold-start choice. Core/Naga
    // validation, shader debugging, indirect-call checks and all other bits stay.
    descriptor
        .flags
        .set(wgpu::InstanceFlags::VALIDATION, enabled);
    Ok(descriptor)
}

// SAFETY: only the internally authored triangle shader may use the experimental
// ray-query extension. No user WGSL or unchecked BLAS descriptors cross this port.
#[allow(unsafe_code)]
fn ray_query_token() -> wgpu::ExperimentalFeatures {
    unsafe { wgpu::ExperimentalFeatures::enabled() }
}

impl Graphics {
    fn instance(descriptor: wgpu::InstanceDescriptor) -> Result<wgpu::Instance, String> {
        let selection = std::env::var_os("AIGAME_GRAPHICS_BACKEND");
        let descriptor = configure_backend(
            descriptor,
            selection.as_deref(),
            wgpu::Instance::enabled_backend_features(),
        )?;
        let validation = std::env::var_os("AIGAME_BACKEND_VALIDATION");
        let descriptor = configure_backend_validation(descriptor, validation.as_deref())?;
        // This records the effective descriptor, not whether a driver layer loaded.
        eprintln!(
            "{}",
            serde_json::json!({
                "version": "graphics-instance-policy/1",
                "backendMask": descriptor.backends.bits(),
                "instanceFlags": descriptor.flags.bits(),
                "backendValidation": descriptor.flags.contains(wgpu::InstanceFlags::VALIDATION),
            })
        );
        Ok(wgpu::Instance::new(descriptor))
    }
    pub fn window_instance(display: OwnedDisplayHandle) -> Result<wgpu::Instance, String> {
        let descriptor = || wgpu::InstanceDescriptor::new_with_display_handle(Box::new(display.clone()));
        #[cfg(target_os = "android")]
        {
            let selection = std::env::var_os("AIGAME_GRAPHICS_BACKEND");
            if selection.as_deref().is_none_or(|value| value == "auto") {
                // Android permits one producer per native window. A Vulkan surface
                // can claim it even when the loader has no physical devices. Choose
                // a single backend before Winit hands the window to the render owner.
                let mut preferred = descriptor();
                preferred.backends = wgpu::Backends::VULKAN;
                let instance = Self::instance(preferred)?;
                if !pollster::block_on(instance.enumerate_adapters(wgpu::Backends::VULKAN)).is_empty() {
                    return Ok(instance);
                }
                drop(instance);
                let mut fallback = descriptor();
                fallback.backends = wgpu::Backends::GL;
                return Self::instance(fallback);
            }
        }
        Self::instance(descriptor())
    }
    pub fn offscreen_instance() -> Result<wgpu::Instance, String> {
        Self::instance(wgpu::InstanceDescriptor::new_without_display_handle())
    }
    pub fn surface(
        instance: &wgpu::Instance,
        window: Option<&Arc<Window>>,
    ) -> Result<Option<wgpu::Surface<'static>>, String> {
        window
            .map(|window| {
                instance
                    .create_surface(window.clone())
                    .map_err(|error| format!("surface creation failed: {error}"))
            })
            .transpose()
    }
    pub async fn create_with_surface<T, S>(
        instance: wgpu::Instance,
        window: Option<Arc<Window>>,
        surface: Option<wgpu::Surface<'static>>,
        request: SurfaceRequest,
        preferred_features: wgpu::Features,
        requirements: impl FnOnce(&wgpu::Adapter) -> Result<(wgpu::Features, wgpu::Limits), String>,
        observe: impl Fn(DeviceStage) -> S,
        initialize: impl FnOnce(&wgpu::Device) -> Result<T, String>,
    ) -> Result<(Self, T), String> {
        let [width, height] = request.size;
        let capture_surface = request.capture;
        let phase = observe(DeviceStage::Adapter);
        let preferred = if preferred_features.is_empty() { None } else {
            instance.enumerate_adapters(wgpu::Backends::all()).await.into_iter()
                .filter(|a| a.features().contains(preferred_features)
                    && a.get_info().device_type != wgpu::DeviceType::Cpu
                    && surface.as_ref().is_none_or(|s| a.is_surface_supported(s)))
                .min_by_key(|a| match a.get_info().device_type {
                    wgpu::DeviceType::DiscreteGpu => 0, wgpu::DeviceType::IntegratedGpu => 1, _ => 2,
                })
        };
        let adapter = if let Some(adapter) = preferred { adapter } else { instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                compatible_surface: surface.as_ref(),
                ..Default::default()
            })
            .await
            .map_err(|error| format!("adapter request failed: {error}"))? };
        drop(phase);
        let (required_features, required_limits) = requirements(&adapter)?;

        let phase = observe(DeviceStage::Device);
        let ray_query = preferred_features.contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY)
            && adapter.features().contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY)
            && adapter.get_info().device_type != wgpu::DeviceType::Cpu;
        let accelerated = if ray_query {
            // The renderer issues only validated opaque triangle builds and bounded inline queries.
            let descriptor = wgpu::DeviceDescriptor {
                #[cfg(target_os = "android")]
                memory_hints: wgpu::MemoryHints::MemoryUsage,
                required_features: required_features | wgpu::Features::EXPERIMENTAL_RAY_QUERY,
                required_limits: required_limits.clone().using_acceleration_structure_values(adapter.limits()),
                experimental_features: ray_query_token(),
                ..Default::default()
            };
            match adapter.request_device(&descriptor).await {
                Ok(pair) => Some(pair),
                Err(error) => { eprintln!("optional ray query device unavailable: {error}"); None }
            }
        } else { None };
        let (device, queue) = if let Some(pair) = accelerated { pair } else { adapter
            .request_device(&wgpu::DeviceDescriptor {
                #[cfg(target_os = "android")]
                memory_hints: wgpu::MemoryHints::MemoryUsage,
                required_features,
                required_limits,
                ..Default::default()
            })
            .await
            .map_err(|error| format!("device request failed: {error}"))? };
        if !preferred_features.is_empty() {
            let info = adapter.get_info();
            eprintln!("{}", serde_json::json!({"version":"graphics-ray-query/1","adapter":info.name,
                "backend":format!("{:?}",info.backend),"active":device.features().contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY)}));
        }
        drop(phase);
        let phase = observe(DeviceStage::SurfaceConfiguration);
        let health = Health::attach(&device);
        let initialized = initialize(&device)?;
        let mut config = if let Some(surface) = &surface {
            surface
                .get_default_config(&adapter, width, height)
                .ok_or_else(|| "surface has no supported configuration".to_owned())?
        } else {
            wgpu::SurfaceConfiguration {
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
                // GLES guarantees RGBA readback; BGRA is an optional extension.
                format: if adapter.get_info().backend == wgpu::Backend::Gl {
                    wgpu::TextureFormat::Rgba8UnormSrgb
                } else {
                    wgpu::TextureFormat::Bgra8UnormSrgb
                },
                color_space: wgpu::SurfaceColorSpace::Auto,
                width,
                height,
                present_mode: wgpu::PresentMode::Fifo,
                desired_maximum_frame_latency: 2,
                alpha_mode: wgpu::CompositeAlphaMode::Auto,
                view_formats: vec![],
            }
        };
        if let Some(surface) = &surface {
            // Keep the ordinary window's presentation queue bounded to one
            // frame. Extra queued frames delay already committed input without
            // increasing authoritative simulation throughput.
            config.desired_maximum_frame_latency = 1;
            // Mailbox replaces obsolete presentation frames, never runtime
            // ticks. Use it only when the selected surface explicitly supports
            // it; FIFO remains the supported fallback.
            if surface
                .get_capabilities(&adapter)
                .present_modes
                .contains(&wgpu::PresentMode::Mailbox)
            {
                config.present_mode = wgpu::PresentMode::Mailbox;
            }
            if capture_surface {
                if !surface
                    .get_capabilities(&adapter)
                    .usages
                    .contains(wgpu::TextureUsages::COPY_SRC)
                    || !matches!(
                        config.format,
                        wgpu::TextureFormat::Bgra8Unorm
                            | wgpu::TextureFormat::Bgra8UnormSrgb
                            | wgpu::TextureFormat::Rgba8Unorm
                            | wgpu::TextureFormat::Rgba8UnormSrgb
                    )
                {
                    return Err("surface does not support bounded RGBA/BGRA readback".to_owned());
                }
                config.usage |= wgpu::TextureUsages::COPY_SRC;
            }
            surface.configure(&device, &config);
        }

        drop(phase);
        Ok((
            Self {
                adapter_info: adapter.get_info(),
                health,
                wake: None,
                device_generation: 1,
                instance,
                window,
                surface,
                device,
                queue,
                config,
            },
            initialized,
        ))
    }
    pub fn resize(&mut self, size: PhysicalSize<u32>) -> bool {
        if size.width == 0 || size.height == 0 {
            return false;
        }
        self.config.width = size.width;
        self.config.height = size.height;
        if self.health.lost() {
            return false;
        }
        if let Some(surface) = &self.surface {
            surface.configure(&self.device, &self.config);
        }
        true
    }
    pub fn acquire(&mut self) -> Result<Acquired, String> {
        if let Some(surface) = &self.surface {
            Ok(Acquired::Frame(match surface.get_current_texture() {
                wgpu::CurrentSurfaceTexture::Success(frame) => frame,
                wgpu::CurrentSurfaceTexture::Suboptimal(frame) => {
                    drop(frame);
                    surface.configure(&self.device, &self.config);
                    return Ok(Acquired::Skipped);
                }
                wgpu::CurrentSurfaceTexture::Occluded | wgpu::CurrentSurfaceTexture::Timeout => {
                    return Ok(Acquired::Skipped);
                }
                wgpu::CurrentSurfaceTexture::Outdated => {
                    surface.configure(&self.device, &self.config);
                    return Ok(Acquired::Skipped);
                }
                wgpu::CurrentSurfaceTexture::Lost => {
                    // Window handle acquisition belongs to the platform event owner.
                    // The render service requests it asynchronously and installs the result.
                    return Err("RENDER_SURFACE_RECREATE_REQUIRED".into());
                }
                wgpu::CurrentSurfaceTexture::Validation => {
                    return Err(format!(
                        "RENDER_SURFACE_VALIDATION: generation={} deviceLost={}",
                        self.device_generation,
                        self.health.lost()
                    ));
                }
            }))
        } else {
            Ok(Acquired::Offscreen)
        }
    }
    pub fn present(&self, frame: wgpu::SurfaceTexture) {
        if let Some(window) = &self.window {
            window.pre_present_notify();
        }
        self.queue.present(frame);
    }
}

#[cfg(test)]
mod tests {
    use super::configure_backend;
    use std::ffi::OsStr;

    #[test]
    fn automatic_backend_preserves_complete_instance_descriptor() {
        for selection in [None, Some(OsStr::new("auto"))] {
            let descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
            let before = format!("{descriptor:?}");
            let configured =
                configure_backend(descriptor, selection, wgpu::Backends::all()).unwrap();
            assert_eq!(format!("{configured:?}"), before);
        }
    }

    #[test]
    fn explicit_backend_changes_only_the_single_backend_mask() {
        for (selection, backend) in [
            ("vulkan", wgpu::Backends::VULKAN),
            ("dx12", wgpu::Backends::DX12),
        ] {
            let descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
            let original_backends = descriptor.backends;
            let before = format!("{descriptor:?}");
            let mut configured = configure_backend(
                descriptor,
                Some(OsStr::new(selection)),
                wgpu::Backends::all(),
            )
            .unwrap();
            assert_eq!(configured.backends, backend);
            configured.backends = original_backends;
            assert_eq!(format!("{configured:?}"), before);
        }
    }

    #[test]
    fn invalid_or_unavailable_backend_never_selects_another_backend() {
        for selection in ["", "Vulkan", " dx12", "dx12 ", "vulkan,dx12", "metal"] {
            let error = configure_backend(
                wgpu::InstanceDescriptor::new_without_display_handle(),
                Some(OsStr::new(selection)),
                wgpu::Backends::all(),
            )
            .unwrap_err();
            assert_eq!(
                error,
                "RENDER_BACKEND_INVALID: expected auto, vulkan or dx12"
            );
        }
        for (selection, other) in [
            ("vulkan", wgpu::Backends::DX12),
            ("dx12", wgpu::Backends::VULKAN),
        ] {
            let error = configure_backend(
                wgpu::InstanceDescriptor::new_without_display_handle(),
                Some(OsStr::new(selection)),
                other,
            )
            .unwrap_err();
            assert_eq!(error, format!("RENDER_BACKEND_UNAVAILABLE: {selection}"));
        }
    }

    #[cfg(windows)]
    #[test]
    fn non_utf8_backend_value_is_rejected_before_instance_creation() {
        use std::os::windows::ffi::OsStringExt;
        let value = std::ffi::OsString::from_wide(&[0xd800]);
        let error = configure_backend(
            wgpu::InstanceDescriptor::new_without_display_handle(),
            Some(&value),
            wgpu::Backends::all(),
        )
        .unwrap_err();
        assert_eq!(
            error,
            "RENDER_BACKEND_INVALID: expected auto, vulkan or dx12"
        );
    }

    #[test]
    fn backend_validation_changes_only_its_bit_and_preserves_descriptor() {
        #[derive(Debug)]
        struct DisplayMarker;
        impl winit::raw_window_handle::HasDisplayHandle for DisplayMarker {
            fn display_handle(
                &self,
            ) -> Result<
                winit::raw_window_handle::DisplayHandle<'_>,
                winit::raw_window_handle::HandleError,
            > {
                Err(winit::raw_window_handle::HandleError::Unavailable)
            }
        }
        for selection in [None, Some(OsStr::new("off")), Some(OsStr::new("on"))] {
            for initially_enabled in [false, true] {
                let mut descriptor =
                    wgpu::InstanceDescriptor::new_with_display_handle(Box::new(DisplayMarker));
                descriptor.backends = wgpu::Backends::VULKAN | wgpu::Backends::DX12;
                descriptor.backend_options.dx12.shader_compiler = wgpu::Dx12Compiler::Fxc;
                descriptor.memory_budget_thresholds.for_resource_creation = Some(73);
                descriptor.memory_budget_thresholds.for_device_loss = Some(91);
                descriptor.flags =
                    wgpu::InstanceFlags::all() - wgpu::InstanceFlags::GPU_BASED_VALIDATION;
                descriptor
                    .flags
                    .set(wgpu::InstanceFlags::VALIDATION, initially_enabled);
                let original_flags = descriptor.flags;
                let original_display =
                    descriptor.display.as_deref().unwrap() as *const _ as *const ();
                let before = format!("{descriptor:?}");
                let mut configured =
                    super::configure_backend_validation(descriptor, selection).unwrap();
                let expected = selection == Some(OsStr::new("on"));
                assert_eq!(
                    configured.flags.contains(wgpu::InstanceFlags::VALIDATION),
                    expected
                );
                assert_eq!(
                    configured.flags - wgpu::InstanceFlags::VALIDATION,
                    original_flags - wgpu::InstanceFlags::VALIDATION
                );
                assert_eq!(
                    configured.display.as_deref().unwrap() as *const _ as *const (),
                    original_display
                );
                configured.flags = original_flags;
                assert_eq!(format!("{configured:?}"), before);
            }
        }
    }

    #[test]
    fn backend_validation_rejects_unknown_values_before_instance_creation() {
        for value in ["", "auto", "ON", "0", "1", " on", "off ", "on,off"] {
            let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
            descriptor.flags |= wgpu::InstanceFlags::GPU_BASED_VALIDATION;
            let error = super::configure_backend_validation(descriptor, Some(OsStr::new(value)))
                .unwrap_err();
            assert_eq!(
                error,
                "RENDER_BACKEND_VALIDATION_INVALID: expected on or off"
            );
        }
    }

    #[test]
    fn backend_validation_rejects_conflicting_gpu_validation() {
        for selection in [None, Some(OsStr::new("off"))] {
            let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
            descriptor.flags |= wgpu::InstanceFlags::GPU_BASED_VALIDATION;
            let error = super::configure_backend_validation(descriptor, selection).unwrap_err();
            assert_eq!(
                error,
                "RENDER_BACKEND_VALIDATION_CONFLICT: GPU_BASED_VALIDATION requires on"
            );
        }
        let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
        descriptor.flags = wgpu::InstanceFlags::all() - wgpu::InstanceFlags::VALIDATION;
        let expected = descriptor.flags | wgpu::InstanceFlags::VALIDATION;
        let configured =
            super::configure_backend_validation(descriptor, Some(OsStr::new("on"))).unwrap();
        assert_eq!(configured.flags, expected);
        assert!(
            configured
                .flags
                .contains(wgpu::InstanceFlags::GPU_BASED_VALIDATION)
        );
    }

    #[cfg(windows)]
    #[test]
    fn non_utf8_backend_validation_is_rejected_before_instance_creation() {
        use std::os::windows::ffi::OsStringExt;
        let value = std::ffi::OsString::from_wide(&[0xd800]);
        let error = super::configure_backend_validation(
            wgpu::InstanceDescriptor::new_without_display_handle(),
            Some(&value),
        )
        .unwrap_err();
        assert_eq!(
            error,
            "RENDER_BACKEND_VALIDATION_INVALID: expected on or off"
        );
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "actual DX12 device; core resource and Naga errors with native validation off"]
    fn dx12_without_native_validation_rejects_invalid_resources_and_shaders() {
        let descriptor = configure_backend(
            wgpu::InstanceDescriptor::new_without_display_handle(),
            Some(OsStr::new("dx12")),
            wgpu::Instance::enabled_backend_features(),
        )
        .unwrap();
        let descriptor =
            super::configure_backend_validation(descriptor, Some(OsStr::new("off"))).unwrap();
        assert!(!descriptor.flags.contains(wgpu::InstanceFlags::VALIDATION));
        assert!(
            descriptor
                .flags
                .contains(wgpu::InstanceFlags::VALIDATION_INDIRECT_CALL)
        );
        let instance = wgpu::Instance::new(descriptor);
        let adapter =
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()))
                .expect("actual DX12 adapter required; no skipped or alternate backend");
        assert_eq!(adapter.get_info().backend, wgpu::Backend::Dx12);
        assert_ne!(adapter.get_info().device_type, wgpu::DeviceType::Cpu);
        let (device, queue) =
            pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default())).unwrap();

        // wgpu-core rejects empty usage before HAL resource creation.
        let resource_errors = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let invalid_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("validation-policy-invalid-buffer"),
            size: 16,
            usage: wgpu::BufferUsages::empty(),
            mapped_at_creation: false,
        });
        let error =
            pollster::block_on(resource_errors.pop()).expect("core resource error required");
        assert!(matches!(&error, wgpu::Error::Validation { .. }));
        assert!(error.to_string().contains("Invalid usage flags"), "{error}");
        drop(invalid_buffer);

        // Valid WGSL syntax, invalid vertex interface: Naga rejects it before
        // HAL compilation. No invalid pipeline or command reaches the driver.
        let shader_errors = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let invalid_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("validation-policy-invalid-shader"),
            source: wgpu::ShaderSource::Wgsl("@vertex fn main() {}".into()),
        });
        let error = pollster::block_on(shader_errors.pop()).expect("Naga interface error required");
        assert!(matches!(&error, wgpu::Error::Validation { .. }));
        assert!(
            error
                .to_string()
                .contains("Vertex shaders must return a `@builtin(position)` output value"),
            "{error}"
        );
        drop(invalid_shader);

        let valid_errors = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let valid_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("validation-policy-valid-buffer"),
            size: 16,
            usage: wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let valid_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("validation-policy-valid-shader"),
            source: wgpu::ShaderSource::Wgsl("@compute @workgroup_size(1) fn main() {}".into()),
        });
        assert!(pollster::block_on(valid_errors.pop()).is_none());
        drop((valid_buffer, valid_shader));
        device.destroy();
        drop((queue, device, adapter, instance));
    }
}
