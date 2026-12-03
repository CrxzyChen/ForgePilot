//! Two timestamps per successfully submitted exposure update. Slots are dense
//! across automatic frames; manual frames never resolve unwritten queries.
use super::{FRAMES_PER_SET, remaining, timestamp_slot};
use serde_json::{Value, json};
use std::{cell::Cell, sync::mpsc, time::Instant};

pub(super) const SCOPE: &str = "First exposure compute pass begin through second compute pass end, including their synchronization gap; excludes preceding histogram clear and subsequent display/state copy. Not pure ALU time; already contained in colorPassSpanMs and must not be added to it.";

#[derive(Debug, Default)]
pub(super) struct Capture {
    queries: Vec<wgpu::QuerySet>,
    pub slots: u32,
    pending: Cell<u8>,
}
impl Capture {
    pub fn new(device: &wgpu::Device, limit: u32) -> Self {
        Self {
            queries: (0..limit.div_ceil(FRAMES_PER_SET))
                .map(|chunk| {
                    device.create_query_set(&wgpu::QuerySetDescriptor {
                        label: Some("window-exposure-compute-timestamps"),
                        ty: wgpu::QueryType::Timestamp,
                        count: (limit - chunk * FRAMES_PER_SET).min(FRAMES_PER_SET) * 2,
                    })
                })
                .collect(),
            ..Default::default()
        }
    }
    pub fn reset_pending(&self) {
        self.pending.set(0);
    }
    pub fn writes(&self, begin: bool) -> wgpu::ComputePassTimestampWrites<'_> {
        let (chunk, start) = timestamp_slot(self.slots);
        self.pending
            .set(self.pending.get() | if begin { 1 } else { 2 });
        wgpu::ComputePassTimestampWrites {
            query_set: &self.queries[chunk],
            beginning_of_pass_write_index: begin.then_some(start),
            end_of_pass_write_index: (!begin).then_some(start + 1),
        }
    }
    pub fn submitted(&mut self, exposure: &mut Value) {
        let pending = self.pending.replace(0);
        exposure["computeDuration"] = match (exposure["status"].as_str(), pending) {
            (Some("PENDING_READBACK"), 3) => {
                let slot = self.slots;
                self.slots += 1;
                json!({"status":"PENDING_READBACK","slot":slot,"rawStart":null,"rawEnd":null,"computePassSpanMs":null})
            }
            (Some("NOT_ACTIVE"), 0) => json!({"status":"NOT_ACTIVE"}),
            _ => {
                json!({"status":"NOT_CAPTURED","reason":if pending == 0 { "NO_COMPUTE_OBSERVATION" } else { "INCOMPLETE_COMPUTE_OBSERVATION" }})
            }
        };
    }
    pub fn report(
        &self,
        samples: &[Value],
        overall: &str,
        limit: u32,
        allocated_bytes: u64,
    ) -> Value {
        let count = |status| {
            samples
                .iter()
                .filter(|s| s["exposure"]["computeDuration"]["status"] == status)
                .count()
        };
        let measured = count("MEASURED");
        let inactive = count("NOT_ACTIVE");
        let missing = count("NOT_CAPTURED");
        let pending = count("PENDING_READBACK");
        let status = if pending != 0 || (measured != 0 && overall != "MEASURED") {
            "INCOMPLETE"
        } else if missing != 0 {
            "NOT_CAPTURED"
        } else if measured != 0 {
            "MEASURED"
        } else {
            "NOT_ACTIVE"
        };
        json!({"version":"submitted-exposure-compute-span/1","status":status,"scope":SCOPE,
            "measured":measured,"inactive":inactive,"notCaptured":missing,"pendingReadback":pending,
            "capacity":limit,"queryPairs":self.slots,"readback":"AFTER_WINDOW_LOOP",
            "resolveBytes":allocated_bytes,"readbackBytes":allocated_bytes,"maxBytesPerBuffer":u64::from(limit)*16,
            "querySetBackendBytes":"NOT_MEASURED"})
    }
}

pub(super) struct Readback {
    _resolved: wgpu::Buffer,
    buffer: wgpu::Buffer,
}
impl Readback {
    pub fn new(
        capture: &Capture,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
    ) -> Option<Self> {
        if capture.slots == 0 {
            return None;
        }
        let bytes = u64::from(capture.slots) * 16;
        let resolved = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("window-exposure-compute-resolve"),
            size: bytes,
            usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("window-exposure-compute-readback"),
            size: bytes,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        for (chunk, queries) in capture.queries.iter().enumerate() {
            let first = chunk as u32 * FRAMES_PER_SET;
            let count = capture.slots.saturating_sub(first).min(FRAMES_PER_SET);
            if count == 0 {
                break;
            }
            let offset = u64::from(first) * 16;
            debug_assert_eq!(offset % wgpu::QUERY_RESOLVE_BUFFER_ALIGNMENT, 0);
            encoder.resolve_query_set(queries, 0..count * 2, &resolved, offset);
        }
        encoder.copy_buffer_to_buffer(&resolved, 0, &buffer, 0, bytes);
        Some(Self {
            _resolved: resolved,
            buffer,
        })
    }
    pub fn bytes(&self) -> u64 {
        self.buffer.size()
    }
    pub fn map(&self) -> mpsc::Receiver<Result<(), wgpu::BufferAsyncError>> {
        let (send, receive) = mpsc::channel();
        self.buffer
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                let _ = send.send(result);
            });
        receive
    }
    pub fn decode(
        &self,
        receive: &mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>,
        period: f64,
        samples: &mut [Value],
        slots: u32,
        deadline: Instant,
    ) -> Result<(), String> {
        receive
            .recv_timeout(remaining(deadline)?)
            .map_err(|e| format!("GPU_EXPOSURE_COMPUTE_CALLBACK: {e}"))?
            .map_err(|e| format!("GPU_EXPOSURE_COMPUTE_MAP: {e}"))?;
        let mapped = self
            .buffer
            .slice(..)
            .get_mapped_range()
            .map_err(|e| format!("GPU_EXPOSURE_COMPUTE_MAP_RANGE: {e}"))?;
        decode(Some(&mapped), period, samples, slots)
    }
}
impl Drop for Readback {
    fn drop(&mut self) {
        self.buffer.unmap();
    }
}

pub(super) fn decode(
    bytes: Option<&[u8]>,
    period: f64,
    samples: &mut [Value],
    slots: u32,
) -> Result<(), String> {
    if !period.is_finite() || period <= 0. {
        return Err("GPU_EXPOSURE_COMPUTE_PERIOD".into());
    }
    if bytes.map_or(0, <[u8]>::len) != slots as usize * 16 {
        return Err("GPU_EXPOSURE_COMPUTE_COVERAGE".into());
    }
    let mut expected = 0u64;
    for row in samples {
        let active = row["exposure"]["status"] == "MEASURED";
        let inactive = row["exposure"]["status"] == "NOT_ACTIVE";
        let compute = &mut row["exposure"]["computeDuration"];
        match compute["status"].as_str() {
            Some("NOT_ACTIVE") if inactive => continue,
            Some("NOT_CAPTURED") => continue,
            Some("PENDING_READBACK") if active => {}
            _ => return Err("GPU_EXPOSURE_COMPUTE_STATUS".into()),
        }
        if compute["slot"].as_u64() != Some(expected) || expected >= u64::from(slots) {
            return Err("GPU_EXPOSURE_COMPUTE_SLOT".into());
        }
        let pair = &bytes.ok_or("GPU_EXPOSURE_COMPUTE_MISSING_BUFFER")?
            [expected as usize * 16..(expected as usize + 1) * 16];
        let start = u64::from_le_bytes(pair[..8].try_into().unwrap());
        let end = u64::from_le_bytes(pair[8..].try_into().unwrap());
        let elapsed = end
            .checked_sub(start)
            .ok_or("GPU_EXPOSURE_COMPUTE_TIMESTAMP_ORDER")? as f64
            * period
            / 1_000_000.;
        if !elapsed.is_finite() {
            return Err("GPU_EXPOSURE_COMPUTE_TIMESTAMP_NONFINITE".into());
        }
        compute["status"] = json!("MEASURED");
        compute["rawStart"] = json!(start.to_string());
        compute["rawEnd"] = json!(end.to_string());
        compute["computePassSpanMs"] = json!(elapsed);
        expected += 1;
    }
    if expected != u64::from(slots) {
        return Err("GPU_EXPOSURE_COMPUTE_COVERAGE".into());
    }
    Ok(())
}

#[cfg(test)]
#[path = "../window_exposure_compute_profile_tests.rs"]
mod tests;
