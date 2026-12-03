//! Bounded diagnostic timestamps. Readback occurs after the window loop has
//! ended, never by waiting for the GPU on input dispatch or ordinary rendering.
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[path = "window_exposure_profile.rs"]
mod exposure;
pub use exposure::Inputs as ExposureInputs;
#[path = "window_exposure_compute_profile.rs"]
mod compute;
#[path = "window_gpu_pass_profile.rs"]
mod nodes;
pub use nodes::required_features as pass_profile_features;
#[cfg(test)]
#[path = "window_exposure_profile_tests.rs"]
mod exposure_tests;

const FRAMES_PER_SET: u32 = wgpu::QUERY_SET_MAX_QUERIES / 2;

fn timestamp_slot(frame: u32) -> (usize, u32) {
    (
        (frame / FRAMES_PER_SET) as usize,
        (frame % FRAMES_PER_SET) * 2,
    )
}

#[derive(Debug)]
pub struct WindowGpuProfile {
    queries: Vec<wgpu::QuerySet>,
    pub limit: u32,
    frames: u32,
    observation: Option<Value>,
    submissions: Vec<Value>,
    omitted: u64,
    last_submission: Option<usize>,
    started: Instant,
    exposure: exposure::Capture,
    compute: compute::Capture,
    nodes: Option<nodes::Capture>,
}
impl WindowGpuProfile {
    pub fn new(device: &wgpu::Device, limit: u32) -> Result<Self, String> {
        if !(1..=32768).contains(&limit) {
            return Err("GPU_PROFILE_CAPACITY: expected 1..32768 frames".into());
        }
        let enabled = nodes::enabled(std::env::var_os("AIGAME_GPU_PASS_PROFILE").as_deref())?;
        let nodes = enabled
            .then(|| nodes::Capture::new(device, limit))
            .transpose()?;
        let queries = (0..limit.div_ceil(FRAMES_PER_SET))
            .map(|chunk| {
                device.create_query_set(&wgpu::QuerySetDescriptor {
                    label: Some("ordinary-window-frame-timestamps"),
                    ty: wgpu::QueryType::Timestamp,
                    count: (limit - chunk * FRAMES_PER_SET).min(FRAMES_PER_SET) * 2,
                })
            })
            .collect();
        Ok(Self {
            queries,
            limit,
            frames: 0,
            observation: None,
            submissions: Vec::new(),
            omitted: 0,
            last_submission: None,
            started: Instant::now(),
            exposure: Default::default(),
            compute: compute::Capture::new(device, limit),
            nodes,
        })
    }
    pub fn writes(&self) -> Option<wgpu::RenderPassTimestampWrites<'_>> {
        (self.frames < self.limit).then(|| {
            let (chunk, start) = timestamp_slot(self.frames);
            wgpu::RenderPassTimestampWrites {
                query_set: &self.queries[chunk],
                beginning_of_pass_write_index: Some(start),
                end_of_pass_write_index: Some(start + 1),
            }
        })
    }
    pub fn exposure_compute_writes(
        &self,
        begin: bool,
    ) -> Option<wgpu::ComputePassTimestampWrites<'_>> {
        (self.frames < self.limit && self.compute.slots < self.limit)
            .then(|| self.compute.writes(begin))
    }
    pub fn begin_node(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        node: usize,
        descriptor: impl FnOnce() -> Value,
    ) -> Option<u32> {
        let capture = self.nodes.as_ref()?;
        if self.frames >= self.limit {
            return None;
        }
        capture.begin(encoder, node, descriptor())
    }
    pub fn end_node(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        token: u32,
        auxiliary_work: [u64; 3],
    ) {
        if let Some(nodes) = &self.nodes {
            nodes.end(encoder, token, auxiliary_work);
        }
    }
    pub fn discard_nodes(&self) {
        if let Some(nodes) = &self.nodes {
            nodes.discard();
        }
    }
    pub fn observe(&mut self, observation: Value) {
        self.discard_nodes();
        self.observation = Some(observation);
        self.last_submission = None;
        self.exposure.pending = None;
        self.compute.reset_pending();
    }
    pub fn capture_exposure(
        &mut self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        source: Option<(&wgpu::Buffer, &str, ExposureInputs)>,
    ) {
        self.exposure.encode(
            device,
            encoder,
            self.frames,
            self.limit,
            self.started,
            source,
        );
    }
    pub fn exposure_buffer(&self) -> Option<&wgpu::Buffer> {
        self.exposure.buffer.as_ref()
    }
    pub fn submitted(&mut self, device_generation: u64) {
        self.last_submission = None;
        if self.frames == self.limit {
            self.omitted += 1;
            self.observation = None;
            self.exposure.pending = None;
            self.compute.reset_pending();
            return;
        }
        let mut exposure =
            self.exposure.pending.take().unwrap_or_else(
                || json!({"status":"NOT_CAPTURED","reason":"NO_PIPELINE_OBSERVATION"}),
            );
        self.compute.submitted(&mut exposure);
        self.last_submission = Some(self.submissions.len());
        let mut row = json!({"observation":self.observation.take(),"deviceGeneration":device_generation,
            "submissionOrdinal":self.frames,"submitMicros":self.started.elapsed().as_micros(),
            "presentMicros":null,"presentSubmitted":false,"rawStart":null,"rawEnd":null,
            "renderPassMs":null,"colorPassSpanMs":null,
            "exposure":exposure});
        if let Some(nodes) = &self.nodes {
            nodes.submitted(&mut row);
        }
        self.submissions.push(row);
        self.frames += 1;
    }
    pub fn presented(&mut self) {
        if let Some(index) = self.last_submission.take() {
            self.submissions[index]["presentSubmitted"] = json!(true);
            self.submissions[index]["presentMicros"] = json!(self.started.elapsed().as_micros());
        }
    }
    pub fn unavailable(&self, reason: &str) -> Value {
        self.report(
            "INCOMPLETE",
            Some(reason),
            None,
            self.submissions.clone(),
            0,
            0,
        )
    }
    fn report(
        &self,
        status: &str,
        reason: Option<&str>,
        period: Option<f64>,
        samples: Vec<Value>,
        compute_readback_bytes: u64,
        node_readback_bytes: u64,
    ) -> Value {
        let count = |status| {
            samples
                .iter()
                .filter(|s| s["exposure"]["status"] == status)
                .count()
        };
        let measured = count("MEASURED");
        let inactive = count("NOT_ACTIVE");
        let missing = count("NOT_CAPTURED");
        let pending = count("PENDING_READBACK");
        let exposure_status = if pending != 0 {
            "INCOMPLETE"
        } else if missing != 0 {
            "NOT_CAPTURED"
        } else if measured != 0 {
            if status == "MEASURED" {
                "MEASURED"
            } else {
                "INCOMPLETE"
            }
        } else {
            "NOT_ACTIVE"
        };
        let render_nodes = self
            .nodes
            .as_ref()
            .map(|n| n.report(&samples, node_readback_bytes, self.omitted))
            .unwrap_or_else(|| json!({"version":"render-node-profile/1","status":"DISABLED"}));
        json!({"version":"player-gpu-frame-profile/4","renderNodes":render_nodes,"status":status,"reason":reason,
            "scope":"First-to-last color-pass GPU elapsed span, including intervening capture/compute/copy work. Excludes preceding/following commands, initial queue wait, CPU preparation, present and compositor; not main-pass-only or GPU residency. renderPassMs is a legacy alias of colorPassSpanMs, not an isolated main pass.",
            "clock":"submitMicros/presentMicros/exposure.clock.sampleMicros share the profile's monotonic origin; GPU timestamps are a different clock, without calibrated CPU alignment.",
            "exposureObservation":{"version":"submitted-exposure-observation/1","status":exposure_status,"measured":measured,"inactive":inactive,"notCaptured":missing,"pendingReadback":pending,"stateBytesPerSlot":16,"gpuBufferBytes":self.exposure.bytes(),"maxGpuBufferBytes":u64::from(self.limit)*16,"computeDuration":self.compute.report(&samples,status,self.limit,compute_readback_bytes),"parameters":"Exact uploaded f32[12]: minEV,maxEV,compensationEV,keyValue,deltaSeconds,brightenHalfLifeSeconds,darkenHalfLifeSeconds,reserved,lowPercentile,highPercentile,reset,paused"},
            "timestampPeriodNs":period,"readback":"AFTER_WINDOW_LOOP","capacity":self.limit,
            "queryPairs":self.frames,"omittedSubmissions":self.omitted,"samples":samples})
    }
    pub fn finish(&self, device: &wgpu::Device, queue: &wgpu::Queue, deadline: Instant) -> Value {
        let started = Instant::now();
        // A device can disappear after the last presentation. Readback then
        // creates invalid buffers; wgpu's default validation handler panics.
        // Capture only this final diagnostic operation, without changing the
        // renderer's normal error handler or allowing a failed device to resume.
        let memory_scope = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let internal_scope = device.push_error_scope(wgpu::ErrorFilter::Internal);
        let validation_scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let mut compute_readback_bytes = 0;
        let mut node_readback_bytes = 0;
        let result = self.readback(
            device,
            queue,
            deadline,
            &mut compute_readback_bytes,
            &mut node_readback_bytes,
        );
        let mut scope_errors = Vec::new();
        for scope in [validation_scope, internal_scope, memory_scope] {
            // Native wgpu-core returns Ready here. Never introduce a second,
            // unbounded wait if another backend changes that contract.
            let mut future = std::pin::pin!(scope.pop());
            let mut context = std::task::Context::from_waker(std::task::Waker::noop());
            match std::future::Future::poll(future.as_mut(), &mut context) {
                std::task::Poll::Ready(None) => {}
                std::task::Poll::Ready(Some(error)) => scope_errors.push(error.to_string()),
                std::task::Poll::Pending => {
                    scope_errors.push("GPU_PROFILE_ERROR_SCOPE_PENDING".into())
                }
            }
        }
        let result = if scope_errors.is_empty() {
            result
        } else {
            Err(format!(
                "GPU_PROFILE_SCOPED_ERROR: {}",
                scope_errors.join("; ")
            ))
        };
        let mut report = match result {
            Ok((period, samples)) => {
                let complete =
                    self.omitted == 0 && samples.iter().all(|s| s["presentSubmitted"] == true);
                self.report(
                    if complete { "MEASURED" } else { "INCOMPLETE" },
                    if complete {
                        None
                    } else {
                        Some("CAPACITY_OR_UNPRESENTED_SUBMISSION")
                    },
                    Some(period),
                    samples,
                    compute_readback_bytes,
                    node_readback_bytes,
                )
            }
            Err(error) => self.report(
                "FAIL",
                Some(&error),
                None,
                self.submissions.clone(),
                compute_readback_bytes,
                node_readback_bytes,
            ),
        };
        report["observerMs"] = json!(started.elapsed().as_secs_f64() * 1000.);
        report["scopeErrors"] = json!(scope_errors);
        report
    }
    fn readback(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        deadline: Instant,
        compute_readback_bytes: &mut u64,
        node_readback_bytes: &mut u64,
    ) -> Result<(f64, Vec<Value>), String> {
        if self.frames == 0 {
            return Err("GPU_PROFILE_EMPTY".into());
        }
        remaining(deadline)?;
        let bytes = u64::from(self.frames) * 16;
        let resolved = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("window-timestamp-resolve"),
            size: bytes,
            usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("window-timestamp-readback"),
            size: bytes,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        for (chunk, queries) in self.queries.iter().enumerate() {
            let first = chunk as u32 * FRAMES_PER_SET;
            let frames = self.frames.saturating_sub(first).min(FRAMES_PER_SET);
            if frames == 0 {
                break;
            }
            let offset = u64::from(first) * 16;
            debug_assert_eq!(offset % wgpu::QUERY_RESOLVE_BUFFER_ALIGNMENT, 0);
            encoder.resolve_query_set(queries, 0..frames * 2, &resolved, offset);
        }
        encoder.copy_buffer_to_buffer(&resolved, 0, &readback, 0, bytes);
        let compute_readback = compute::Readback::new(&self.compute, device, &mut encoder);
        *compute_readback_bytes = compute_readback
            .as_ref()
            .map_or(0, compute::Readback::bytes);
        let node_readback = self
            .nodes
            .as_ref()
            .and_then(|n| n.readback(device, &mut encoder));
        *node_readback_bytes = node_readback.as_ref().map_or(0, nodes::Readback::bytes);
        let submission = queue.submit(Some(encoder.finish()));
        let (send, receive) = std::sync::mpsc::channel();
        readback
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                let _ = send.send(result);
            });
        let exposure_receive = self.exposure.buffer.as_ref().map(|buffer| {
            let (send, receive) = std::sync::mpsc::channel();
            buffer
                .slice(0..bytes)
                .map_async(wgpu::MapMode::Read, move |result| {
                    let _ = send.send(result);
                });
            receive
        });
        let compute_receive = compute_readback.as_ref().map(compute::Readback::map);
        let node_receive = node_readback.as_ref().map(nodes::Readback::map);
        // The poll itself is bounded, not merely the callback receive. The same
        // deadline covers both and leaves time for ordinary resource retirement.
        let result = (|| {
            device
                .poll(wgpu::PollType::Wait {
                    submission_index: Some(submission),
                    timeout: Some(remaining(deadline)?),
                })
                .map_err(|e| format!("GPU_PROFILE_POLL: {e}"))?;
            receive
                .recv_timeout(remaining(deadline)?)
                .map_err(|e| format!("GPU_PROFILE_CALLBACK: {e}"))?
                .map_err(|e| format!("GPU_PROFILE_MAP: {e}"))?;
            let mapped = readback
                .slice(..)
                .get_mapped_range()
                .map_err(|e| e.to_string())?;
            let period = f64::from(queue.get_timestamp_period());
            let mut samples = decode(&mapped, period, &self.submissions)?;
            if let Some(receive) = &exposure_receive {
                receive
                    .recv_timeout(remaining(deadline)?)
                    .map_err(|e| format!("GPU_EXPOSURE_CALLBACK: {e}"))?
                    .map_err(|e| format!("GPU_EXPOSURE_MAP: {e}"))?;
                let exposure = self
                    .exposure
                    .buffer
                    .as_ref()
                    .unwrap()
                    .slice(0..bytes)
                    .get_mapped_range()
                    .map_err(|e| format!("GPU_EXPOSURE_MAP_RANGE: {e}"))?;
                exposure::decode(Some(&exposure), &mut samples)?;
            } else {
                exposure::decode(None, &mut samples)?;
            }
            if let (Some(readback), Some(receive)) = (&compute_readback, &compute_receive) {
                readback.decode(receive, period, &mut samples, self.compute.slots, deadline)?;
            } else {
                compute::decode(None, period, &mut samples, self.compute.slots)?;
            }
            if let Some(capture) = &self.nodes {
                if let (Some(readback), Some(receive)) = (&node_readback, &node_receive) {
                    readback.decode(capture, receive, period, &mut samples, deadline)?;
                } else {
                    capture.decode(None, period, &mut samples)?;
                }
            }
            remaining(deadline)?;
            Ok((period, samples))
        })();
        // Also cancel pending mapping on every error/timeout path.
        readback.unmap();
        if let Some(buffer) = &self.exposure.buffer {
            buffer.unmap();
        }
        result
    }
}

fn remaining(deadline: Instant) -> Result<Duration, String> {
    deadline
        .checked_duration_since(Instant::now())
        .filter(|v| !v.is_zero())
        .ok_or_else(|| "GPU_PROFILE_DEADLINE".into())
}

fn decode(bytes: &[u8], period: f64, submissions: &[Value]) -> Result<Vec<Value>, String> {
    if !period.is_finite() || period <= 0. {
        return Err("GPU_PROFILE_PERIOD".into());
    }
    if bytes.len() != submissions.len() * 16 {
        return Err("GPU_PROFILE_COVERAGE".into());
    }
    let mut ids = std::collections::BTreeSet::new();
    let mut samples = Vec::with_capacity(submissions.len());
    for (pair, submission) in bytes.chunks_exact(16).zip(submissions) {
        let observation = &submission["observation"];
        let id = observation["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("GPU_PROFILE_IDENTITY")?;
        if !ids.insert(id)
            || observation["deviceGeneration"].as_u64().is_none()
            || observation["deviceGeneration"] != submission["deviceGeneration"]
            || observation["scopeEpoch"].as_u64().is_none()
            || observation["tick"].as_u64().is_none()
        {
            return Err("GPU_PROFILE_IDENTITY".into());
        }
        let start = u64::from_le_bytes(pair[..8].try_into().unwrap());
        let end = u64::from_le_bytes(pair[8..].try_into().unwrap());
        let elapsed = end
            .checked_sub(start)
            .ok_or("GPU_PROFILE_TIMESTAMP_ORDER")? as f64
            * period
            / 1_000_000.;
        if !elapsed.is_finite() {
            return Err("GPU_PROFILE_TIMESTAMP_NONFINITE".into());
        }
        let mut sample = submission.clone();
        // Decimal strings preserve all 64 device bits through JSON/JavaScript.
        sample["rawStart"] = json!(start.to_string());
        sample["rawEnd"] = json!(end.to_string());
        sample["renderPassMs"] = json!(elapsed);
        sample["colorPassSpanMs"] = json!(elapsed);
        samples.push(sample);
    }
    Ok(samples)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn qualification_third_query_chunk_preserves_alignment_and_unique_pairs() {
        let mut slots = std::collections::BTreeSet::new();
        for frame in 0..4200 {
            let (chunk, start) = timestamp_slot(frame);
            let count = (4200 - chunk as u32 * FRAMES_PER_SET).min(FRAMES_PER_SET) * 2;
            assert!(start + 1 < count && count <= wgpu::QUERY_SET_MAX_QUERIES);
            assert!(slots.insert((chunk, start)));
            assert_eq!(
                (chunk as u64 * u64::from(FRAMES_PER_SET) * 16)
                    % wgpu::QUERY_RESOLVE_BUFFER_ALIGNMENT,
                0
            );
        }
        assert_eq!(timestamp_slot(4095), (1, 4094));
        assert_eq!(timestamp_slot(4096), (2, 0));
        assert_eq!(timestamp_slot(4199), (2, 206));
    }
    #[test]
    fn expanded_query_chunks_preserve_alignment_and_unique_pairs() {
        let mut slots = std::collections::BTreeSet::new();
        for frame in 0..32768 {
            let (chunk, start) = timestamp_slot(frame);
            let count = (32768 - chunk as u32 * FRAMES_PER_SET).min(FRAMES_PER_SET) * 2;
            assert!(start + 1 < count && count <= wgpu::QUERY_SET_MAX_QUERIES);
            assert!(slots.insert((chunk, start)));
            assert_eq!(
                (chunk as u64 * u64::from(FRAMES_PER_SET) * 16)
                    % wgpu::QUERY_RESOLVE_BUFFER_ALIGNMENT,
                0
            );
        }
        assert_eq!(slots.len(), 32768);
        assert_eq!(timestamp_slot(32767), (15, 4094));
    }
    #[test]
    #[ignore = "Explicit hardware GPU readback; execute separately with --ignored --exact"]
    fn qualification_4200_pairs_read_back_on_real_hardware() {
        qualification_pairs_read_back(4200);
    }
    #[test]
    #[ignore = "Explicit hardware GPU readback; execute separately with --ignored --exact"]
    fn qualification_32768_pairs_read_back_on_real_hardware() {
        qualification_pairs_read_back(32768);
    }
    fn qualification_pairs_read_back(limit: u32) {
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        let info = adapter.get_info();
        assert!(matches!(
            info.device_type,
            wgpu::DeviceType::DiscreteGpu | wgpu::DeviceType::IntegratedGpu
        ));
        eprintln!("profile-window-adapter {info:?}");
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            required_features: wgpu::Features::TIMESTAMP_QUERY,
            ..Default::default()
        }))
        .unwrap();
        for invalid in [0, 32769, u32::MAX] {
            assert!(WindowGpuProfile::new(&device, invalid).is_err());
        }
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("qualification-profile-capacity"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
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
        let mut profile = WindowGpuProfile::new(&device, limit).unwrap();
        let mut encoder = device.create_command_encoder(&Default::default());
        for i in 0..limit {
            profile.observe(submission(&format!("hardware:{i}"))["observation"].clone());
            {
                let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("qualification-profile-capacity"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: profile.writes(),
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
            }
            profile.submitted(2);
            // This test exercises GPU readback, not window presentation.
            profile.presented();
        }
        queue.submit(Some(encoder.finish()));
        assert!(profile.writes().is_none());
        let report = profile.finish(&device, &queue, Instant::now() + Duration::from_secs(10));
        eprintln!(
            "profile-window-readback status={} queryPairs={} omitted={}",
            report["status"], report["queryPairs"], report["omittedSubmissions"]
        );
        assert_eq!(report["status"], "MEASURED");
        assert_eq!(report["queryPairs"], limit);
        let samples = report["samples"].as_array().unwrap();
        assert_eq!(samples.len(), limit as usize);
        for (i, sample) in samples.iter().enumerate() {
            assert_eq!(sample["observation"]["id"], format!("hardware:{i}"));
            let start = sample["rawStart"].as_str().unwrap().parse::<u64>().unwrap();
            let end = sample["rawEnd"].as_str().unwrap().parse::<u64>().unwrap();
            assert!(end >= start);
            assert!(sample["renderPassMs"].as_f64().unwrap().is_finite());
        }
        profile.submitted(2);
        profile.presented();
        assert_eq!(profile.unavailable("overflow")["omittedSubmissions"], 1);
    }
    fn submission(id: &str) -> Value {
        json!({"observation":{"id":id,"source":null,"scopeEpoch":1,"deviceGeneration":2,"tick":5},
            "deviceGeneration":2,"presentSubmitted":true})
    }
    #[test]
    fn raw_device_bits_and_explicit_identity_survive_decode() {
        let start = u64::MAX - 200;
        let bytes = [start.to_le_bytes(), (start + 100).to_le_bytes()].concat();
        let rows = decode(&bytes, 2., &[submission("a")]).unwrap();
        assert_eq!(rows[0]["rawStart"], start.to_string());
        assert_eq!(rows[0]["rawEnd"], (start + 100).to_string());
        assert_eq!(rows[0]["renderPassMs"], 0.0002);
        assert_eq!(rows[0]["observation"], submission("a")["observation"]);
    }
    #[test]
    fn malformed_coverage_identity_generation_period_and_order_are_rejected() {
        let bytes = [10u64.to_le_bytes(), 20u64.to_le_bytes()].concat();
        for period in [0., -1., f64::NAN, f64::INFINITY] {
            assert!(decode(&bytes, period, &[submission("a")]).is_err());
        }
        assert!(decode(&bytes[..15], 1., &[submission("a")]).is_err());
        assert!(decode(&bytes.repeat(2), 1., &[submission("a"), submission("a")]).is_err());
        for field in ["id", "deviceGeneration", "scopeEpoch", "tick"] {
            let mut row = submission("a");
            row["observation"].as_object_mut().unwrap().remove(field);
            assert!(decode(&bytes, 1., &[row]).is_err());
        }
        let mut wrong = submission("a");
        wrong["deviceGeneration"] = json!(3);
        assert!(decode(&bytes, 1., &[wrong]).is_err());
        let reversed = [20u64.to_le_bytes(), 10u64.to_le_bytes()].concat();
        assert!(decode(&reversed, 1., &[submission("a")]).is_err());
        assert!(remaining(Instant::now() - Duration::from_millis(1)).is_err());
    }
    #[test]
    fn capacity_and_unpresented_submissions_stay_explicit() {
        // Exercise the actual ledger without allocating a device/query set.
        let mut p = WindowGpuProfile {
            queries: vec![],
            limit: 1,
            frames: 0,
            observation: None,
            submissions: vec![],
            omitted: 0,
            last_submission: None,
            started: Instant::now(),
            exposure: Default::default(),
            compute: Default::default(),
            nodes: None,
        };
        p.observe(submission("a")["observation"].clone());
        p.submitted(2);
        assert_eq!(
            p.unavailable("device-lost")["samples"][0]["presentSubmitted"],
            false
        );
        p.observe(submission("b")["observation"].clone());
        p.submitted(2);
        p.presented();
        let lost = p.unavailable("device-lost");
        assert_eq!(lost["status"], "INCOMPLETE");
        assert_eq!(lost["omittedSubmissions"], 1);
        assert_eq!(lost["samples"][0]["presentSubmitted"], false);
        assert_eq!(lost["samples"][0]["observation"]["id"], "a");
    }
    #[test]
    fn all_admitted_frame_pairs_fit_distinct_query_slots_and_aligned_contiguous_chunks() {
        for limit in 1..=3600 {
            let mut previous: Option<(usize, u32)> = None;
            for frame in 0..limit {
                let (chunk, start) = timestamp_slot(frame);
                let count = (limit - chunk as u32 * FRAMES_PER_SET).min(FRAMES_PER_SET) * 2;
                assert!(count > 0 && count <= wgpu::QUERY_SET_MAX_QUERIES);
                assert!(start + 1 < count);
                if let Some((old_chunk, old_start)) = previous {
                    assert!(chunk > old_chunk || start == old_start + 2);
                }
                assert_eq!(chunk as u32 * FRAMES_PER_SET + start / 2, frame);
                assert_eq!(
                    (chunk as u64 * u64::from(FRAMES_PER_SET) * 16)
                        % wgpu::QUERY_RESOLVE_BUFFER_ALIGNMENT,
                    0
                );
                previous = Some((chunk, start));
            }
        }
        assert_eq!(timestamp_slot(2047), (0, 4094));
        assert_eq!(timestamp_slot(2048), (1, 0));
        assert_eq!(timestamp_slot(3599), (1, 3102));
    }
}
