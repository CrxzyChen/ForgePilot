//! Optional bounded timestamps around executed graph nodes, never live readback.
use super::{FRAMES_PER_SET, remaining, timestamp_slot};
use serde_json::{Value, json};
use std::{cell::RefCell, ffi::OsStr, sync::mpsc, time::Instant};

const NODES: u32 = 32;
const CATALOG: usize = 128;
const SCOPE: &str = "Encoder timestamp before/after one executed render-plan node. GPU elapsed includes dependency/scheduling gaps; not GPU active. Color/exposure spans overlap these nodes and must not be added. CPU acquisition and commands outside nodes are excluded. Uncalibrated GPU clock.";

pub(super) fn enabled(value: Option<&OsStr>) -> Result<bool, String> {
    match value.map(OsStr::to_str) {
        None | Some(Some("off")) => Ok(false),
        Some(Some("on")) => Ok(true),
        _ => Err("GPU_PASS_PROFILE_INVALID: expected on or off".into()),
    }
}
pub fn required_features(
    available: wgpu::Features,
    timestamps: bool,
    limit: Option<u32>,
    value: Option<&OsStr>,
) -> Result<wgpu::Features, String> {
    if enabled(value)? {
        let limit = limit.ok_or("GPU_PASS_PROFILE_REQUIRES_BOUNDED_PROFILE")?;
        if !(1..=4200).contains(&limit) {
            return Err("GPU_PROFILE_CAPACITY: expected 1..4200 frames".into());
        }
        let required =
            wgpu::Features::TIMESTAMP_QUERY | wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS;
        if !available.contains(required) {
            return Err("GPU_PASS_PROFILE_UNSUPPORTED: encoder timestamps required".into());
        }
        Ok(required)
    } else {
        Ok(if timestamps {
            available & wgpu::Features::TIMESTAMP_QUERY
        } else {
            wgpu::Features::empty()
        })
    }
}

#[derive(Debug)]
struct Pending {
    slot: u32,
    descriptor: usize,
    node: usize,
    ended: bool,
    auxiliary_work: [u64; 3],
}
#[derive(Debug, Default)]
struct Ledger {
    catalog: Vec<Value>,
    committed: u32,
    pending: Vec<Pending>,
    pending_omitted: u64,
    omitted: u64,
    discarded_nodes: u64,
    discarded_frames: u64,
    error: Option<&'static str>,
}
impl Ledger {
    fn discard(&mut self) {
        if !self.pending.is_empty() || self.pending_omitted != 0 {
            self.discarded_frames += 1;
            self.discarded_nodes += self.pending.len() as u64;
        }
        self.pending.clear();
        self.pending_omitted = 0;
    }
    fn omit(&mut self) -> Option<u32> {
        self.omitted += 1;
        self.pending_omitted += 1;
        None
    }
    fn begin(&mut self, capacity: u32, node: usize, descriptor: Value) -> Option<u32> {
        if self.error.is_some() {
            return self.omit();
        }
        if self.pending.last().is_some_and(|p| !p.ended)
            || self.pending.iter().any(|p| p.node == node)
        {
            self.error = Some("GPU_PASS_PROFILE_NODE_SEQUENCE");
            return self.omit();
        }
        if self.pending.len() >= NODES as usize
            || self.committed + self.pending.len() as u32 >= capacity
        {
            return self.omit();
        }
        let descriptor = if let Some(i) = self.catalog.iter().position(|d| d == &descriptor) {
            i
        } else {
            if self.catalog.len() == CATALOG {
                return self.omit();
            }
            self.catalog.push(descriptor);
            self.catalog.len() - 1
        };
        let slot = self.committed + self.pending.len() as u32;
        self.pending.push(Pending {
            slot,
            descriptor,
            node,
            ended: false,
            auxiliary_work: [0; 3],
        });
        Some(slot)
    }
    fn end(&mut self, slot: u32, auxiliary_work: [u64; 3]) -> bool {
        if let Some(p) = self.pending.last_mut()
            && p.slot == slot
            && !p.ended
        {
            p.ended = true;
            p.auxiliary_work = auxiliary_work;
            true
        } else {
            self.error = Some("GPU_PASS_PROFILE_NODE_SEQUENCE");
            false
        }
    }
    fn submitted(&mut self, row: &mut Value) {
        if self.pending.iter().any(|p| !p.ended) {
            self.error = Some("GPU_PASS_PROFILE_NODE_INCOMPLETE");
            self.discard();
        }
        let nodes: Vec<_> = self
            .pending
            .drain(..)
            .map(|p| {
                json!({
                    "slot":p.slot,"descriptor":p.descriptor,"planNode":p.node,
                    "status":"PENDING_READBACK","rawStart":null,"rawEnd":null,"elapsedSpanMs":null,
                "auxiliaryDraws":{"candidates":p.auxiliary_work[0],"culled":p.auxiliary_work[1],"submitted":p.auxiliary_work[2]}
                })
            })
            .collect();
        self.committed += nodes.len() as u32;
        let status = if self.error.is_some() || self.pending_omitted != 0 {
            "INCOMPLETE"
        } else if nodes.is_empty() {
            "NOT_CAPTURED"
        } else {
            "PENDING_READBACK"
        };
        row["renderNodes"] = json!({"status":status,"omitted":self.pending_omitted,
            "reason":self.error,"nodes":nodes});
        self.pending_omitted = 0;
    }
}

#[derive(Debug)]
pub(super) struct Capture {
    queries: Vec<wgpu::QuerySet>,
    capacity: u32,
    ledger: RefCell<Ledger>,
}
impl Capture {
    pub fn new(device: &wgpu::Device, limit: u32) -> Result<Self, String> {
        required_features(device.features(), true, Some(limit), Some(OsStr::new("on")))?;
        let capacity = limit * NODES;
        let queries = (0..capacity.div_ceil(FRAMES_PER_SET))
            .map(|chunk| {
                device.create_query_set(&wgpu::QuerySetDescriptor {
                    label: Some("window-render-node-timestamps"),
                    ty: wgpu::QueryType::Timestamp,
                    count: (capacity - chunk * FRAMES_PER_SET).min(FRAMES_PER_SET) * 2,
                })
            })
            .collect();
        Ok(Self {
            queries,
            capacity,
            ledger: RefCell::new(Ledger::default()),
        })
    }
    pub fn discard(&self) {
        self.ledger.borrow_mut().discard();
    }
    pub fn begin(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        node: usize,
        descriptor: Value,
    ) -> Option<u32> {
        let slot = self
            .ledger
            .borrow_mut()
            .begin(self.capacity, node, descriptor)?;
        let (chunk, index) = timestamp_slot(slot);
        encoder.write_timestamp(&self.queries[chunk], index);
        Some(slot)
    }
    pub fn end(&self, encoder: &mut wgpu::CommandEncoder, slot: u32, auxiliary_work: [u64; 3]) {
        if self.ledger.borrow_mut().end(slot, auxiliary_work) {
            let (chunk, index) = timestamp_slot(slot);
            encoder.write_timestamp(&self.queries[chunk], index + 1);
        }
    }
    pub fn submitted(&self, row: &mut Value) {
        self.ledger.borrow_mut().submitted(row);
    }
    pub fn report(&self, samples: &[Value], readback_bytes: u64, omitted_frames: u64) -> Value {
        let l = self.ledger.borrow();
        let complete = l.pending.is_empty()
            && l.pending_omitted == 0
            && !samples.is_empty()
            && l.error.is_none()
            && l.omitted == 0
            && omitted_frames == 0
            && samples
                .iter()
                .all(|r| r["renderNodes"]["status"] == "MEASURED");
        json!({"version":"render-node-profile/1","status":if complete {"MEASURED"} else {"INCOMPLETE"},
            "scope":SCOPE,"capacityPairs":self.capacity,"maxNodesPerFrame":NODES,"catalogCapacity":CATALOG,
            "catalog":l.catalog,"queryPairs":l.committed,"omittedNodes":l.omitted,"omittedSubmissions":omitted_frames,
            "discardedFrames":l.discarded_frames,"discardedNodes":l.discarded_nodes,
            "pendingUnsubmittedNodes":l.pending.len(),"reason":l.error,
            "resolveBytes":readback_bytes,"readbackBytes":readback_bytes,
            "maximumBytesPerBuffer":u64::from(self.capacity)*16,"querySetBackendBytes":"NOT_MEASURED",
            "readback":"AFTER_WINDOW_LOOP"})
    }
    pub fn readback(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
    ) -> Option<Readback> {
        let pairs = self.ledger.borrow().committed;
        if pairs == 0 {
            return None;
        }
        let bytes = u64::from(pairs) * 16;
        let resolved = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("window-render-node-resolve"),
            size: bytes,
            usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("window-render-node-readback"),
            size: bytes,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        for (chunk, queries) in self.queries.iter().enumerate() {
            let first = chunk as u32 * FRAMES_PER_SET;
            let count = pairs.saturating_sub(first).min(FRAMES_PER_SET);
            if count == 0 {
                break;
            }
            encoder.resolve_query_set(queries, 0..count * 2, &resolved, u64::from(first) * 16);
        }
        encoder.copy_buffer_to_buffer(&resolved, 0, &buffer, 0, bytes);
        Some(Readback {
            _resolved: resolved,
            buffer,
            pairs,
        })
    }
    pub fn decode(
        &self,
        bytes: Option<&[u8]>,
        period: f64,
        samples: &mut [Value],
    ) -> Result<(), String> {
        let l = self.ledger.borrow();
        decode(bytes, period, samples, l.committed, l.catalog.len())
    }
}
pub(super) struct Readback {
    _resolved: wgpu::Buffer,
    buffer: wgpu::Buffer,
    pairs: u32,
}
impl Readback {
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
        capture: &Capture,
        receive: &mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>,
        period: f64,
        samples: &mut [Value],
        deadline: Instant,
    ) -> Result<(), String> {
        receive
            .recv_timeout(remaining(deadline)?)
            .map_err(|e| format!("GPU_PASS_PROFILE_CALLBACK: {e}"))?
            .map_err(|e| format!("GPU_PASS_PROFILE_MAP: {e}"))?;
        let mapped = self
            .buffer
            .slice(..)
            .get_mapped_range()
            .map_err(|e| format!("GPU_PASS_PROFILE_RANGE: {e}"))?;
        if mapped.len() != self.pairs as usize * 16 {
            return Err("GPU_PASS_PROFILE_COVERAGE".into());
        }
        capture.decode(Some(&mapped), period, samples)
    }
}
impl Drop for Readback {
    fn drop(&mut self) {
        // One-shot owner: destroy safely cancels a pending map or releases a
        // completed one, and also accepts a never-mapped or failed-map buffer.
        self.buffer.destroy();
    }
}
fn decode(
    bytes: Option<&[u8]>,
    period: f64,
    samples: &mut [Value],
    pairs: u32,
    catalog: usize,
) -> Result<(), String> {
    if !period.is_finite() || period <= 0. {
        return Err("GPU_PASS_PROFILE_PERIOD".into());
    }
    if bytes.map_or(0, |b| b.len()) != pairs as usize * 16 {
        return Err("GPU_PASS_PROFILE_COVERAGE".into());
    }
    let mut expected = 0u64;
    for row in samples {
        let observation = row
            .get_mut("renderNodes")
            .ok_or("GPU_PASS_PROFILE_OBSERVATION")?;
        let status = observation["status"]
            .as_str()
            .ok_or("GPU_PASS_PROFILE_STATUS")?
            .to_owned();
        if !["PENDING_READBACK", "INCOMPLETE", "NOT_CAPTURED"].contains(&status.as_str()) {
            return Err("GPU_PASS_PROFILE_STATUS".into());
        }
        let nodes = observation["nodes"]
            .as_array_mut()
            .ok_or("GPU_PASS_PROFILE_NODES")?;
        if nodes.len() > NODES as usize {
            return Err("GPU_PASS_PROFILE_NODE_CAPACITY".into());
        }
        let mut plan_nodes = std::collections::BTreeSet::new();
        for node in nodes.iter_mut() {
            if node["slot"].as_u64() != Some(expected)
                || expected >= u64::from(pairs)
                || node["descriptor"]
                    .as_u64()
                    .is_none_or(|v| v >= catalog as u64)
                || node["planNode"]
                    .as_u64()
                    .is_none_or(|v| v >= u64::from(NODES) || !plan_nodes.insert(v))
                || node["status"] != "PENDING_READBACK"
            {
                return Err("GPU_PASS_PROFILE_SLOT_IDENTITY".into());
            }
            let pair = &bytes.ok_or("GPU_PASS_PROFILE_COVERAGE")?
                [expected as usize * 16..(expected as usize + 1) * 16];
            let start = u64::from_le_bytes(pair[..8].try_into().unwrap());
            let end = u64::from_le_bytes(pair[8..].try_into().unwrap());
            let elapsed = end
                .checked_sub(start)
                .ok_or("GPU_PASS_PROFILE_TIMESTAMP_ORDER")? as f64
                * period
                / 1e6;
            if !elapsed.is_finite() {
                return Err("GPU_PASS_PROFILE_TIMESTAMP_NONFINITE".into());
            }
            node["status"] = json!("MEASURED");
            node["rawStart"] = json!(start.to_string());
            node["rawEnd"] = json!(end.to_string());
            node["elapsedSpanMs"] = json!(elapsed);
            expected += 1;
        }
        if status == "PENDING_READBACK" {
            observation["status"] = json!("MEASURED");
        }
    }
    if expected != u64::from(pairs) {
        return Err("GPU_PASS_PROFILE_COVERAGE".into());
    }
    Ok(())
}

#[cfg(test)]
#[path = "window_gpu_pass_profile_tests.rs"]
mod tests;
