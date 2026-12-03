//! A requested geometry-to-display GPU span. No waiting or pipe I/O on the window.
use crate::renderer_diagnostics::Request;
use serde_json::{Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
    mpsc::{self, Receiver, TryRecvError},
};

pub struct Sample {
    request: Option<Request>,
    queries: wgpu::QuerySet,
    resolved: wgpu::Buffer,
    readback: wgpu::Buffer,
    mapped: Option<Receiver<Result<(), wgpu::BufferAsyncError>>>,
    observation: Value,
    period: f64,
    presented: bool,
    mapping_active: Arc<AtomicBool>,
    shadow_enabled: bool,
    shadow_written: std::cell::Cell<bool>,
}
impl std::fmt::Debug for Sample {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RequestedGpuSample")
            .field("submitted", &self.mapped.is_some())
            .field("presented", &self.presented)
            .finish_non_exhaustive()
    }
}
impl Sample {
    pub fn arm(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        request: Request,
        observation: Value,
    ) -> Option<Self> {
        Self::arm_mode(device, queue, request, observation, false)
    }
    pub fn arm_with_shadow(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        request: Request,
        observation: Value,
    ) -> Option<Self> {
        Self::arm_mode(device, queue, request, observation, true)
    }
    fn arm_mode(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        request: Request,
        observation: Value,
        shadow_enabled: bool,
    ) -> Option<Self> {
        if !request.active() {
            return None;
        }
        if !device.features().contains(wgpu::Features::TIMESTAMP_QUERY) {
            request.fulfill(|| Err("PLAYER_CONTROL_GPU_TIMESTAMP_UNAVAILABLE".into()));
            return None;
        }
        Some(Self {
            request: Some(request),
            queries: device.create_query_set(&wgpu::QuerySetDescriptor {
                label: Some("requested-main-pass"),
                ty: wgpu::QueryType::Timestamp,
                count: if shadow_enabled { 4 } else { 2 },
            }),
            resolved: device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("requested-timestamp-resolve"),
                size: if shadow_enabled { 32 } else { 16 },
                usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
                mapped_at_creation: false,
            }),
            readback: device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("requested-timestamp-readback"),
                size: if shadow_enabled { 32 } else { 16 },
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }),
            mapped: None,
            observation,
            period: f64::from(queue.get_timestamp_period()),
            presented: false,
            mapping_active: Arc::new(AtomicBool::new(false)),
            shadow_enabled,
            shadow_written: std::cell::Cell::new(false),
        })
    }
    pub fn writes(&self) -> Option<wgpu::RenderPassTimestampWrites<'_>> {
        self.mapped
            .is_none()
            .then_some(wgpu::RenderPassTimestampWrites {
                query_set: &self.queries,
                beginning_of_pass_write_index: Some(0),
                end_of_pass_write_index: Some(1),
            })
    }
    pub fn resolve(&self, encoder: &mut wgpu::CommandEncoder) {
        if self.mapped.is_none() {
            let count = if self.shadow_written.get() { 4 } else { 2 };
            encoder.resolve_query_set(&self.queries, 0..count, &self.resolved, 0);
            encoder.copy_buffer_to_buffer(
                &self.resolved,
                0,
                &self.readback,
                0,
                u64::from(count) * 8,
            );
        }
    }
    pub fn shadow_writes(&self) -> Option<wgpu::RenderPassTimestampWrites<'_>> {
        if !self.shadow_enabled || self.mapped.is_some() {
            return None;
        }
        self.shadow_written.set(true);
        Some(wgpu::RenderPassTimestampWrites {
            query_set: &self.queries,
            beginning_of_pass_write_index: Some(2),
            end_of_pass_write_index: Some(3),
        })
    }
    pub fn submitted(&mut self) {
        if self.mapped.is_some() {
            return;
        }
        let (send, receive) = mpsc::sync_channel(1);
        self.mapping_active.store(true, Ordering::Release);
        let active = self.mapping_active.clone();
        self.readback
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |value| {
                if value.is_err() {
                    active.store(false, Ordering::Release);
                }
                let _ = send.try_send(value);
            });
        self.mapped = Some(receive);
    }
    pub fn presented(&mut self) {
        self.presented = true;
    }
    pub fn poll(slot: &mut Option<Self>) {
        let Some(sample) = slot.as_ref() else {
            return;
        };
        if !sample.request.as_ref().unwrap().active() {
            slot.take(); // Drop cancels mapping; callback owns no request or new slot.
            return;
        }
        let Some(receive) = &sample.mapped else {
            return;
        };
        let result = match receive.try_recv() {
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => Err("PLAYER_CONTROL_GPU_CALLBACK_CLOSED".into()),
            Ok(Err(_)) => Err("PLAYER_CONTROL_GPU_MAP_FAILED".into()),
            Ok(Ok(())) => sample.read(),
        };
        let sample = slot.take().unwrap();
        sample.finish(result);
    }
    fn read(&self) -> Result<Value, String> {
        if !self.presented {
            return Err("PLAYER_CONTROL_GPU_UNPRESENTED".into());
        }
        let mapped = self
            .readback
            .slice(..)
            .get_mapped_range()
            .map_err(|_| "PLAYER_CONTROL_GPU_MAP_RANGE")?;
        let mut value = self.observation.clone();
        let (start, end, ms) = decode(&mapped[..16], self.period)?;
        value["format"] = json!("native-player-gpu-observation/1");
        value["rawStart"] = json!(start.to_string());
        value["rawEnd"] = json!(end.to_string());
        value["mainRenderPassMs"] = json!(ms);
        value["timestampPeriodNs"] = json!(self.period);
        value["presentSubmitted"] = json!(true);
        value["scope"] = json!(
            "Geometry-to-display GPU elapsed span, including intervening compute/copy work (such as automatic exposure), not an isolated main render pass. mainRenderPassMs is the legacy field name. Excludes preceding/following commands, initial queue wait, presentation, compositor and physical scanout."
        );
        value["qualification"] = json!("NOT_EVALUATED");
        if self.shadow_enabled {
            value["format"] = json!("native-player-gpu-observation/2");
            value["shadowRenderPass"] = if self.shadow_written.get() {
                let (start, end, ms) = decode(&mapped[16..32], self.period)?;
                json!({"status":"MEASURED","rawStart":start.to_string(),"rawEnd":end.to_string(),"durationMs":ms})
            } else {
                json!({"status":"NOT_EXECUTED","rawStart":null,"rawEnd":null,"durationMs":null})
            };
            value["scope"] = json!(
                "Geometry-to-display GPU elapsed span, including intervening compute/copy work (such as automatic exposure), plus an optional separately timed shadow depth pass. mainRenderPassMs is the legacy span field, not an isolated main pass. Excludes preceding/following commands, initial queue wait, presentation, compositor and physical scanout; overlapping spans must not be summed."
            );
        }
        Ok(value)
    }
    fn finish(mut self, result: Result<Value, String>) {
        // Unmap before handing off. The request remains the sole slot owner.
        self.unmap();
        self.request.take().unwrap().fulfill(|| result);
    }
    fn unmap(&self) {
        if self.mapping_active.swap(false, Ordering::AcqRel) {
            self.readback.unmap();
        }
    }
    pub fn fail(slot: &mut Option<Self>, code: &'static str) {
        if let Some(sample) = slot.take() {
            sample.finish(Err(code.into()));
        }
    }
}
impl Drop for Sample {
    fn drop(&mut self) {
        self.unmap();
    }
}
// Expiry/teardown cancels mapping before dropping the slot-owning request.
pub fn decode(bytes: &[u8], period: f64) -> Result<(u64, u64, f64), String> {
    if bytes.len() != 16 || !period.is_finite() || period <= 0. {
        return Err("PLAYER_CONTROL_GPU_TIMESTAMP_INVALID".into());
    }
    let start = u64::from_le_bytes(bytes[..8].try_into().unwrap());
    let end = u64::from_le_bytes(bytes[8..].try_into().unwrap());
    let elapsed = end
        .checked_sub(start)
        .ok_or("PLAYER_CONTROL_GPU_TIMESTAMP_REVERSED")?;
    let ms = elapsed as f64 * period / 1_000_000.;
    if !ms.is_finite() {
        return Err("PLAYER_CONTROL_GPU_TIMESTAMP_INVALID".into());
    }
    Ok((start, end, ms))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn integer_difference_preserves_small_durations_above_js_precision() {
        let start = u64::MAX - 9;
        let bytes = [start.to_le_bytes(), (start + 3).to_le_bytes()].concat();
        assert_eq!(decode(&bytes, 2.).unwrap(), (start, start + 3, 0.000006));
    }
    #[test]
    fn rejects_bad_size_period_and_reverse_clock() {
        for period in [0., -1., f64::NAN, f64::INFINITY] {
            assert!(decode(&[0; 16], period).is_err());
        }
        assert!(decode(&[0; 15], 1.).is_err());
        assert!(decode(&[9u64.to_le_bytes(), 8u64.to_le_bytes()].concat(), 1.).is_err());
        assert_eq!(decode(&[0; 16], 1.).unwrap().2, 0.);
    }
    fn owned_request() -> (Request, std::thread::JoinHandle<Result<Value, String>>) {
        let (send, receive) = mpsc::sync_channel(1);
        let handle = std::thread::spawn(move || {
            crate::renderer_diagnostics::Port::default()
                .request(|request| send.send(request).map_err(|_| ()))
        });
        (
            receive
                .recv_timeout(std::time::Duration::from_secs(1))
                .unwrap(),
            handle,
        )
    }
    #[test]
    #[ignore = "requires a real timestamp-query device; run explicitly with --include-ignored"]
    fn actual_gpu_readback_unsupported_cancellation_and_device_loss() {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let adapter =
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()))
                .unwrap();
        assert!(adapter.features().contains(wgpu::Features::TIMESTAMP_QUERY));
        let (plain, plain_queue) =
            pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default())).unwrap();
        let (request, handle) = owned_request();
        assert!(Sample::arm(&plain, &plain_queue, request, json!({})).is_none());
        assert_eq!(
            handle.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_GPU_TIMESTAMP_UNAVAILABLE"
        );
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            required_features: wgpu::Features::TIMESTAMP_QUERY,
            ..Default::default()
        }))
        .unwrap();
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: 4,
                height: 4,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        let view = texture.create_view(&Default::default());
        for presented in [true, false] {
            let (request, handle) = owned_request();
            let mut slot = Sample::arm(&device, &queue, request, json!({"frame":7}));
            let sample = slot.as_mut().unwrap();
            let mut encoder = device.create_command_encoder(&Default::default());
            {
                let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: None,
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &view,
                        resolve_target: None,
                        depth_slice: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: sample.writes(),
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
            }
            sample.resolve(&mut encoder);
            queue.submit(Some(encoder.finish()));
            sample.submitted();
            assert!(sample.writes().is_none());
            if presented {
                sample.presented();
            }
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(1);
            while slot.is_some() && std::time::Instant::now() < deadline {
                device.poll(wgpu::PollType::Poll).unwrap();
                Sample::poll(&mut slot);
                std::thread::yield_now();
            }
            assert!(slot.is_none());
            let result = handle.join().unwrap();
            if presented {
                let value = result.unwrap();
                assert_eq!(value["frame"], 7);
                assert!(value["mainRenderPassMs"].as_f64().unwrap() >= 0.);
            } else {
                assert_eq!(result.unwrap_err(), "PLAYER_CONTROL_GPU_UNPRESENTED");
            }
        }
        for mapping in [false, true] {
            let (request, handle) = owned_request();
            let mut slot = Sample::arm(&device, &queue, request, json!({}));
            if mapping {
                slot.as_mut().unwrap().submitted();
            }
            assert_eq!(
                handle.join().unwrap().unwrap_err(),
                "PLAYER_CONTROL_RENDERER_TIMEOUT"
            );
            Sample::poll(&mut slot);
            assert!(slot.is_none());
            // Dispatch any cancelled map callback after the old request retired.
            device.poll(wgpu::PollType::Poll).unwrap();
        }
        let (request, handle) = owned_request();
        let mut slot = Sample::arm(&device, &queue, request, json!({}));
        device.destroy();
        Sample::fail(&mut slot, "PLAYER_CONTROL_GPU_DEVICE_LOST");
        assert!(slot.is_none());
        assert_eq!(
            handle.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_GPU_DEVICE_LOST"
        );
    }
}
