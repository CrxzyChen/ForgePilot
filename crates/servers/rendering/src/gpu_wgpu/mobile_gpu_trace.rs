//! Sparse device timestamps for an explicitly running Android system trace.
//! Dropping an unfinished frame drops its unsubmitted queries as well.
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

#[derive(Debug, Default)]
pub(super) struct Sampler {
    last: Option<Instant>,
    reading: Arc<AtomicBool>,
}

pub(super) fn features() -> wgpu::Features {
    wgpu::Features::TIMESTAMP_QUERY | wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS
}

pub(super) struct Span {
    queries: wgpu::QuerySet,
    resolve: wgpu::Buffer,
    readback: wgpu::Buffer,
    period: f64,
    reading: Arc<AtomicBool>,
}

impl Sampler {
    pub(super) fn begin(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) -> Option<Span> {
        if !ai_game_platform_wait::device_trace_active()
            || !device.features().contains(features())
            || self
                .last
                .is_some_and(|last| last.elapsed() < Duration::from_millis(500))
        {
            return None;
        }
        self.last = Some(Instant::now());
        if self.reading.load(Ordering::Acquire) {
            let _ = device.poll(wgpu::PollType::Poll);
            if self.reading.load(Ordering::Acquire) {
                return None;
            }
        }
        let queries = device.create_query_set(&wgpu::QuerySetDescriptor {
            label: Some("mobile trace pass boundaries"),
            ty: wgpu::QueryType::Timestamp,
            count: 4,
        });
        let buffer = |usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("mobile trace timestamps"),
                size: 32,
                usage,
                mapped_at_creation: false,
            })
        };
        Some(Span {
            queries,
            resolve: buffer(wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC),
            readback: buffer(wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ),
            period: f64::from(queue.get_timestamp_period()),
            reading: self.reading.clone(),
        })
    }
}
impl Span {
    pub(super) fn mark(&self, encoder: &mut wgpu::CommandEncoder, index: u32) {
        encoder.write_timestamp(&self.queries, index);
    }
    pub(super) fn resolve(&self, encoder: &mut wgpu::CommandEncoder) {
        encoder.resolve_query_set(&self.queries, 0..4, &self.resolve, 0);
        encoder.copy_buffer_to_buffer(&self.resolve, 0, &self.readback, 0, 32);
    }
    pub(super) fn submitted(self) {
        let readback = self.readback.clone();
        self.reading.store(true, Ordering::Release);
        self.readback
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                if result.is_ok() {
                    if let Ok(mapped) = readback.slice(..).get_mapped_range() {
                        let values: &[u64] = bytemuck::cast_slice(&mapped);
                        if let (Some(depth), Some(color)) = (
                            values[1].checked_sub(values[0]),
                            values[3].checked_sub(values[2]),
                        ) {
                            eprintln!(
                                "mobile-gpu-pass/1 shadowMs={:.3} surfaceMs={:.3}",
                                depth as f64 * self.period / 1e6,
                                color as f64 * self.period / 1e6
                            );
                        }
                    }
                    readback.unmap();
                }
                self.reading.store(false, Ordering::Release);
            });
    }
}
