//! One requested controller submission. Never forces cadence or waits on a GPU.
use crate::renderer_diagnostics::Request;
use serde_json::{Value, json};
use std::{
    cell::Cell,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, TryRecvError},
    },
};

#[derive(Default)]
pub struct Slot {
    request: Option<Request>,
    sample: Option<Sample>,
}
impl std::fmt::Debug for Slot {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ControllerGpuObservation")
            .field("waiting", &self.waiting())
            .field("sampling", &self.sample.is_some())
            .finish()
    }
}
struct Sample {
    request: Option<Request>,
    scope: Value,
    data: Value,
    queries: wgpu::QuerySet,
    resolved: wgpu::Buffer,
    readback: wgpu::Buffer,
    written: Cell<u8>,
    mapped: Option<Receiver<Result<(), wgpu::BufferAsyncError>>>,
    mapping_active: Arc<AtomicBool>,
    period: f64,
}
pub struct Context<'a> {
    pub slot: &'a mut Slot,
    pub device_generation: u64,
    pub backend: wgpu::Backend,
    pub catalog: &'a Value,
}
pub fn source_scope(
    identity: &crate::native_controller_residency::Identity,
    catalog: &Value,
) -> Value {
    json!({"identity":identity,"catalog":catalog})
}
impl Slot {
    pub fn accept(&mut self, request: Request) {
        if self
            .sample
            .as_ref()
            .is_some_and(|s| s.request.as_ref().unwrap().active())
        {
            request.fulfill(|| Err("PLAYER_CONTROL_RENDERER_BUSY".into()));
            return;
        }
        self.sample.take();
        crate::renderer_diagnostics::accept(&mut self.request, request);
    }
    pub fn waiting(&self) -> bool {
        self.request.as_ref().is_some_and(Request::active)
    }
    pub fn occupied(&self) -> bool {
        self.request.is_some() || self.sample.is_some()
    }
    pub fn arm(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, scope: Value, data: Value) {
        let Some(request) = self.request.take() else {
            return;
        };
        if !request.active() {
            return;
        }
        if !device.features().contains(wgpu::Features::TIMESTAMP_QUERY) {
            request.fulfill(|| Err("PLAYER_CONTROL_GPU_TIMESTAMP_UNAVAILABLE".into()));
            return;
        }
        // Reserve room for fixed pass/clock fields before allocating queries.
        if !serde_json::to_vec(&data).is_ok_and(|v| v.len() <= 15360) {
            request.fulfill(|| Err("PLAYER_CONTROL_CONTROLLER_REPLY_LIMIT".into()));
            return;
        }
        self.sample = Some(Sample {
            request: Some(request),
            scope,
            data,
            queries: device.create_query_set(&wgpu::QuerySetDescriptor {
                label: Some("requested-controller-stages"),
                ty: wgpu::QueryType::Timestamp,
                count: 4,
            }),
            resolved: device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("controller-stage-resolve"),
                size: 32,
                usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
                mapped_at_creation: false,
            }),
            readback: device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("controller-stage-readback"),
                size: 32,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            }),
            written: Cell::new(0),
            mapped: None,
            mapping_active: Arc::new(AtomicBool::new(false)),
            period: f64::from(queue.get_timestamp_period()),
        });
    }
    pub fn writes(&self, stage: u32) -> Option<wgpu::ComputePassTimestampWrites<'_>> {
        let sample = self.sample.as_ref()?;
        if stage > 1 || sample.mapped.is_some() || sample.written.get() & (1 << stage) != 0 {
            return None;
        }
        sample.written.set(sample.written.get() | (1 << stage));
        Some(wgpu::ComputePassTimestampWrites {
            query_set: &sample.queries,
            beginning_of_pass_write_index: Some(stage * 2),
            end_of_pass_write_index: Some(stage * 2 + 1),
        })
    }
    pub fn resolve(&self, encoder: &mut wgpu::CommandEncoder) {
        if let Some(sample) = &self.sample {
            if sample.mapped.is_none() && sample.written.get() == 3 {
                encoder.resolve_query_set(&sample.queries, 0..4, &sample.resolved, 0);
                encoder.copy_buffer_to_buffer(&sample.resolved, 0, &sample.readback, 0, 32);
            }
        }
    }
    pub fn submitted(&mut self) {
        let Some(sample) = &mut self.sample else {
            return;
        };
        if sample.mapped.is_some() {
            return;
        }
        if sample.written.get() != 3 {
            self.fail("PLAYER_CONTROL_CONTROLLER_STAGES_INCOMPLETE");
            return;
        }
        let (send, receive) = mpsc::sync_channel(1);
        sample.mapping_active.store(true, Ordering::Release);
        let active = sample.mapping_active.clone();
        sample
            .readback
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |value| {
                if value.is_err() {
                    active.store(false, Ordering::Release);
                }
                let _ = send.try_send(value);
            });
        sample.mapped = Some(receive);
    }
    pub fn poll(&mut self, current_scope: Option<&Value>) {
        if self.request.as_ref().is_some_and(|r| !r.active()) {
            self.request.take();
        }
        let Some(sample) = &self.sample else { return };
        if !sample.request.as_ref().unwrap().active() {
            self.sample.take();
            return;
        }
        if current_scope != Some(&sample.scope) {
            self.fail("PLAYER_CONTROL_CONTROLLER_SOURCE_CHANGED");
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
        self.sample.take().unwrap().finish(result);
    }
    pub fn fail(&mut self, code: &'static str) {
        if let Some(request) = self.request.take() {
            request.fulfill(|| Err(code.into()));
        }
        if let Some(sample) = self.sample.take() {
            sample.finish(Err(code.into()));
        }
    }
}
impl Sample {
    fn read(&self) -> Result<Value, String> {
        let bytes = self
            .readback
            .slice(..)
            .get_mapped_range()
            .map_err(|_| "PLAYER_CONTROL_GPU_MAP_RANGE")?;
        if bytes.len() != 32 {
            return Err("PLAYER_CONTROL_GPU_TIMESTAMP_INVALID".into());
        }
        let mut passes = Vec::with_capacity(2);
        for (index, stage) in ["morph-skin", "validate-pack"].iter().enumerate() {
            let (start, end, ms) = crate::renderer_gpu_diagnostics::decode(
                &bytes[index * 16..(index + 1) * 16],
                self.period,
            )?;
            passes.push(json!({"stage":stage,"rawStart":start.to_string(),"rawEnd":end.to_string(),"durationMs":ms}));
        }
        if u64::from_le_bytes(bytes[8..16].try_into().unwrap())
            > u64::from_le_bytes(bytes[16..24].try_into().unwrap())
        {
            return Err("PLAYER_CONTROL_GPU_TIMESTAMP_REVERSED".into());
        }
        let mut value = self.data.clone();
        value["format"] = json!("native-player-controller-gpu/1");
        value["timestampPeriodNs"] = json!(self.period);
        value["passes"] = json!(passes);
        value["scope"] = json!(
            "Two controller compute passes for the listed updated inputs; source Tick is submission input, not display/publication. Aggregate stage costs; excludes uploads, other animation, queue wait, render/presentation/compositor and scanout."
        );
        value["qualification"] = json!("NOT_EVALUATED");
        if !serde_json::to_vec(&value).is_ok_and(|v| v.len() <= 16384) {
            return Err("PLAYER_CONTROL_CONTROLLER_REPLY_LIMIT".into());
        }
        Ok(value)
    }
    fn finish(mut self, result: Result<Value, String>) {
        self.unmap();
        self.request.take().unwrap().fulfill(|| result);
    }
    fn unmap(&self) {
        if self.mapping_active.swap(false, Ordering::AcqRel) {
            self.readback.unmap();
        }
    }
}
impl Drop for Sample {
    fn drop(&mut self) {
        self.unmap();
    }
}

#[cfg(any(test, feature = "inspection"))]
pub(crate) mod tests {
    use super::*;
    use std::time::{Duration, Instant};
    use wgpu::util::DeviceExt;

    fn request() -> (Request, std::thread::JoinHandle<Result<Value, String>>) {
        let (send, receive) = mpsc::sync_channel(1);
        let handle = std::thread::spawn(move || {
            crate::renderer_diagnostics::Port::default()
                .request(|request| send.send(request).map_err(|_| ()))
        });
        (
            receive.recv_timeout(Duration::from_secs(1)).unwrap(),
            handle,
        )
    }
    fn device(timestamps: bool) -> (wgpu::Device, wgpu::Queue, wgpu::Backend) {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        assert_ne!(adapter.get_info().device_type, wgpu::DeviceType::Cpu);
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            required_features: if timestamps {
                wgpu::Features::TIMESTAMP_QUERY
            } else {
                wgpu::Features::empty()
            },
            ..Default::default()
        }))
        .unwrap();
        (device, queue, adapter.get_info().backend)
    }
    fn bytes(device: &wgpu::Device, queue: &wgpu::Queue, source: &wgpu::Buffer) -> Vec<u8> {
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: source.size(),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.copy_buffer_to_buffer(source, 0, &readback, 0, source.size());
        queue.submit(Some(encoder.finish()));
        let (send, receive) = mpsc::sync_channel(1);
        readback.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            let _ = send.send(r);
        });
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        receive
            .recv_timeout(Duration::from_secs(2))
            .unwrap()
            .unwrap();
        let result = {
            let mapped = readback.slice(..).get_mapped_range().unwrap();
            mapped.to_vec()
        };
        readback.unmap();
        result
    }
    #[test]
    #[ignore = "actual timestamp-query GPU lifecycle; run explicitly with --include-ignored"]
    fn actual_compute_queries_preserve_work_and_retire_requests() {
        let (plain, plain_queue, _) = device(false);
        let (r, h) = request();
        let mut slot = Slot::default();
        slot.accept(r);
        slot.arm(&plain, &plain_queue, json!({}), json!({}));
        assert!(!slot.occupied());
        assert_eq!(
            h.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_GPU_TIMESTAMP_UNAVAILABLE"
        );
        let (device, queue, _) = device(true);
        let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:None,source:wgpu::ShaderSource::Wgsl("@group(0) @binding(0) var<storage,read_write> v:array<u32>; @compute @workgroup_size(1) fn main(){v[0]=v[0]+1u;}".into())});
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: None,
            layout: None,
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        let scope = json!({"session":"session:query","revision":"revision:1","scene":"scene:test"});
        let dispatch = |slot: &mut Slot| {
            let output = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: &[0; 4],
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
            });
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: output.as_entire_binding(),
                }],
            });
            let mut encoder = device.create_command_encoder(&Default::default());
            for stage in 0..2 {
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: None,
                    timestamp_writes: slot.writes(stage),
                });
                pass.set_pipeline(&pipeline);
                pass.set_bind_group(0, &group, &[]);
                pass.dispatch_workgroups(1, 1, 1);
            }
            slot.resolve(&mut encoder);
            queue.submit(Some(encoder.finish()));
            slot.submitted();
            assert_eq!(bytes(&device, &queue, &output), 2u32.to_le_bytes());
        };
        dispatch(&mut slot);
        assert!(!slot.occupied()); // No request, no query allocation/history.
        for _ in 0..2 {
            let (r, h) = request();
            slot.accept(r);
            slot.arm(&device, &queue, scope.clone(), json!({"source":scope}));
            let (busy, busy_reply) = request();
            slot.accept(busy);
            assert_eq!(
                busy_reply.join().unwrap().unwrap_err(),
                "PLAYER_CONTROL_RENDERER_BUSY"
            );
            dispatch(&mut slot);
            slot.poll(Some(&scope));
            assert!(!slot.occupied());
            let value = h.join().unwrap().unwrap();
            assert_eq!(value["passes"].as_array().unwrap().len(), 2);
            assert_eq!(value["format"], "native-player-controller-gpu/1");
            for p in value["passes"].as_array().unwrap() {
                let start = p["rawStart"].as_str().unwrap().parse::<u64>().unwrap();
                let end = p["rawEnd"].as_str().unwrap().parse::<u64>().unwrap();
                assert!(end >= start);
                assert_eq!(
                    p["durationMs"].as_f64().unwrap(),
                    (end - start) as f64 * value["timestampPeriodNs"].as_f64().unwrap()
                        / 1_000_000.
                );
            }
        }
        let (r, h) = request();
        slot.accept(r);
        slot.arm(
            &device,
            &queue,
            scope.clone(),
            json!({"large":"x".repeat(15360)}),
        );
        assert!(!slot.occupied());
        assert_eq!(
            h.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_CONTROLLER_REPLY_LIMIT"
        );
        let (r, h) = request();
        slot.accept(r);
        slot.arm(&device, &queue, scope.clone(), json!({}));
        slot.submitted();
        assert_eq!(
            h.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_CONTROLLER_STAGES_INCOMPLETE"
        );
        let (r, h) = request();
        slot.accept(r);
        slot.arm(&device, &queue, scope.clone(), json!({}));
        dispatch(&mut slot);
        slot.poll(Some(&json!({"session":"session:new"})));
        assert_eq!(
            h.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_CONTROLLER_SOURCE_CHANGED"
        );
        // Expiry cancels mapping, and the old callback cannot replace a new request.
        let (r, h) = request();
        slot.accept(r);
        slot.arm(&device, &queue, scope.clone(), json!({}));
        // Pending-map cancellation control, not a measured compute sample.
        slot.writes(0);
        slot.writes(1);
        slot.submitted();
        assert_eq!(
            h.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_RENDERER_TIMEOUT"
        );
        slot.poll(Some(&scope));
        assert!(!slot.occupied());
        let (r, h) = request();
        slot.accept(r);
        slot.arm(&device, &queue, scope.clone(), json!({}));
        dispatch(&mut slot);
        slot.poll(Some(&scope));
        assert!(h.join().unwrap().is_ok());
        let (r, h) = request();
        slot.accept(r);
        slot.arm(&device, &queue, scope.clone(), json!({}));
        device.destroy();
        slot.fail("PLAYER_CONTROL_GPU_DEVICE_LOST");
        assert_eq!(
            h.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_GPU_DEVICE_LOST"
        );
        assert!(!slot.occupied());
    }

    #[cfg(feature = "inspection")]
    pub fn actual_resident_observation_preserves_vertices_work_and_held_cadence(
        verified: Arc<crate::native_controller_resources::Batch>,
        first: crate::controller_frame::ControllerFrame,
        advance: impl FnOnce() -> crate::controller_frame::ControllerFrame,
    ) {
        use crate::native_controller_residency::{Resident, Submission};
        let version = verified.version(&first.catalog).unwrap();
        let (device, queue, backend) = device(true);
        let mut off = Resident::new(&device, version, 256 * 1024 * 1024).unwrap();
        let mut on = Resident::new(&device, version, 256 * 1024 * 1024).unwrap();
        let mut slot = Slot::default();
        let selected = vec![true; version.palette.actor_count()];
        let scope = source_scope(&first.identity, version.catalog());
        assert!(matches!(
            off.submit_selected(
                &device,
                &queue,
                first.identity.clone(),
                &first.frame,
                &selected
            )
            .unwrap(),
            Submission::Pending
        ));
        let (r, h) = request();
        slot.accept(r);
        assert!(matches!(
            on.submit_selected_observed(
                &device,
                &queue,
                first.identity.clone(),
                &first.frame,
                &selected,
                Some(Context {
                    slot: &mut slot,
                    device_generation: 1,
                    backend,
                    catalog: version.catalog()
                })
            )
            .unwrap(),
            Submission::Pending
        ));
        let until = Instant::now() + Duration::from_secs(1);
        let (mut off_done, mut on_done) = (false, false);
        while !(off_done && on_done && !slot.occupied()) {
            device.poll(wgpu::PollType::Poll).unwrap();
            if !off_done {
                off_done = off.poll(&device).unwrap();
            }
            if !on_done {
                on_done = on.poll(&device).unwrap();
            }
            slot.poll(Some(&scope));
            assert!(Instant::now() < until);
            std::thread::yield_now();
        }
        let observed = h.join().unwrap().unwrap();
        assert_eq!(observed["updatedInstances"].as_array().unwrap().len(), 32);
        assert_eq!(observed["partDeformations"], 128);
        assert_eq!(
            serde_json::to_value(off.work).unwrap(),
            serde_json::to_value(on.work).unwrap()
        );
        for actor in 0..32 {
            for part in 0..4 {
                assert_eq!(
                    bytes(
                        &device,
                        &queue,
                        off.native_buffer(&first.identity, actor, part).unwrap()
                    ),
                    bytes(
                        &device,
                        &queue,
                        on.native_buffer(&first.identity, actor, part).unwrap()
                    )
                );
            }
        }
        let (r, h) = request();
        slot.accept(r);
        let before = serde_json::to_value(on.work).unwrap();
        assert!(matches!(
            on.submit_selected_observed(
                &device,
                &queue,
                first.identity.clone(),
                &first.frame,
                &selected,
                Some(Context {
                    slot: &mut slot,
                    device_generation: 1,
                    backend,
                    catalog: version.catalog()
                })
            )
            .unwrap(),
            Submission::Held
        ));
        assert!(slot.waiting() && slot.sample.is_none());
        let mut expected = before;
        expected["holds"] = json!(expected["holds"].as_u64().unwrap() + 1);
        assert_eq!(serde_json::to_value(on.work).unwrap(), expected);
        // The pending request survives held work and observes only the next selected changes.
        assert!(matches!(
            off.submit_selected(
                &device,
                &queue,
                first.identity.clone(),
                &first.frame,
                &selected
            )
            .unwrap(),
            Submission::Held
        ));
        let next = advance();

        let selected = (0..32).map(|i| i % 2 == 0).collect::<Vec<_>>();
        let changed = (0..32)
            .filter(|&i| selected[i] && !next.frame.same_actor(&first.frame, i).unwrap())
            .collect::<Vec<_>>();
        assert!(!changed.is_empty() && changed.len() <= 16);
        assert!(matches!(
            off.submit_selected(
                &device,
                &queue,
                next.identity.clone(),
                &next.frame,
                &selected
            )
            .unwrap(),
            Submission::Pending
        ));
        assert!(matches!(
            on.submit_selected_observed(
                &device,
                &queue,
                next.identity.clone(),
                &next.frame,
                &selected,
                Some(Context {
                    slot: &mut slot,
                    device_generation: 1,
                    backend,
                    catalog: version.catalog()
                })
            )
            .unwrap(),
            Submission::Pending
        ));
        let scope = source_scope(&next.identity, version.catalog());
        let until = Instant::now() + Duration::from_secs(1);
        let (mut off_done, mut on_done) = (false, false);
        while !(off_done && on_done && !slot.occupied()) {
            device.poll(wgpu::PollType::Poll).unwrap();
            if !off_done {
                off_done = off.poll(&device).unwrap();
            }
            if !on_done {
                on_done = on.poll(&device).unwrap();
            }
            slot.poll(Some(&scope));
            assert!(Instant::now() < until);
            std::thread::yield_now();
        }
        let observed = h.join().unwrap().unwrap();
        assert_eq!(
            observed["updatedInstances"],
            json!(
                changed
                    .iter()
                    .map(|&i| version.palette.actor_id(i).unwrap())
                    .collect::<Vec<_>>()
            )
        );
        assert_eq!(observed["partDeformations"], changed.len() * 4);
        assert_eq!(observed["source"]["tick"], next.frame.tick());
        assert_eq!(
            serde_json::to_value(off.work).unwrap(),
            serde_json::to_value(on.work).unwrap()
        );
        for actor in 0..32 {
            for part in 0..4 {
                assert_eq!(
                    bytes(
                        &device,
                        &queue,
                        off.native_buffer(&next.identity, actor, part).unwrap()
                    ),
                    bytes(
                        &device,
                        &queue,
                        on.native_buffer(&next.identity, actor, part).unwrap()
                    )
                );
            }
        }
        // Even with the same runtime identity, replacing the verified resource catalog retires the sample.
        let (r, h) = request();
        slot.accept(r);
        slot.arm(&device, &queue, scope.clone(), json!({}));
        let mut replaced = version.catalog().clone();
        replaced["controllerHash"] = json!("0".repeat(64));
        slot.poll(Some(&source_scope(&next.identity, &replaced)));
        assert_eq!(
            h.join().unwrap().unwrap_err(),
            "PLAYER_CONTROL_CONTROLLER_SOURCE_CHANGED"
        );
    }
}
