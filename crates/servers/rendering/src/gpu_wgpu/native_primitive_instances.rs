//! Private final rectangle batches. Derived slots are never authoring identities.

use crate::native_mesh_instances::Work;
use crate::{gpu_wgpu::drawing::GpuPrimitive, visual::draw::RenderItem};
use std::collections::{BTreeMap, BTreeSet};
use wgpu::util::DeviceExt;

type Key = (bool, usize);
struct Candidate {
    key: Key,
    values: Vec<GpuPrimitive>,
}
#[derive(Debug)]
pub struct Row {
    pub buffer: wgpu::Buffer,
    values: Vec<GpuPrimitive>,
}
#[derive(Debug, Default)]
pub struct Instances {
    rows: BTreeMap<Key, Row>,
    pub work: Work,
}
pub fn space(item: &RenderItem) -> Option<bool> {
    match item {
        RenderItem::Primitive(_) => Some(false),
        RenderItem::UiPrimitive(_) => Some(true),
        _ => None,
    }
}
fn candidates<'a>(
    items: impl IntoIterator<Item = &'a RenderItem>,
    max_bytes: u64,
) -> Result<Vec<Candidate>, String> {
    let mut groups: Vec<Candidate> = Vec::new();
    let mut previous = None;
    let mut count = 0u64;
    for (slot, item) in items.into_iter().enumerate() {
        let screen = space(item);
        let value = match item {
            RenderItem::Primitive(value) | RenderItem::UiPrimitive(value) => value,
            _ => {
                previous = None;
                continue;
            }
        };
        if bytemuck::cast_slice::<GpuPrimitive, f32>(&[*value])
            .iter()
            .any(|v| !v.is_finite())
        {
            return Err("NATIVE_PRIMITIVE_INSTANCE_INVALID".into());
        }
        count += 1;
        if count > 65536 || count * std::mem::size_of::<GpuPrimitive>() as u64 > max_bytes {
            return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into());
        }
        if previous != screen {
            groups.push(Candidate {
                key: (screen.unwrap(), slot),
                values: Vec::new(),
            });
        }
        groups.last_mut().unwrap().values.push(*value);
        previous = screen;
    }
    Ok(groups)
}
impl Instances {
    pub fn payload_bytes(&self) -> u64 {
        self.rows.values().map(|r| r.buffer.size()).sum()
    }
    pub fn live_outputs(&self) -> usize {
        self.rows.len()
    }
    pub fn clear(&mut self) {
        self.work.buffer_releases += self.rows.len() as u64;
        self.rows.clear();
    }
    pub fn retain_draws(&mut self, items: &[RenderItem]) {
        let mut desired = [0usize; 2];
        for item in items {
            if let Some(screen) = space(item) {
                desired[usize::from(screen)] += 1;
            }
        }
        let mut resident = [0usize; 2];
        for (key, row) in &self.rows {
            resident[usize::from(key.0)] += row.values.len();
        }
        let before = self.rows.len();
        // Release obsolete cardinalities before resource admission can charge
        // their old payload against a new scene's resource budget.
        self.rows
            .retain(|key, _| desired[usize::from(key.0)] == resident[usize::from(key.0)]);
        self.work.buffer_releases += (before - self.rows.len()) as u64;
    }
    pub fn get(&self, screen: bool, start: usize) -> Result<&Row, String> {
        self.rows
            .get(&(screen, start))
            .ok_or_else(|| "NATIVE_PRIMITIVE_INSTANCE_MISSING".into())
    }
    pub fn prepare<'a>(
        &mut self,
        items: impl IntoIterator<Item = &'a RenderItem>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        max_bytes: u64,
    ) -> Result<(), String> {
        self.prepare_observed(items, device, queue, max_bytes, None)
    }
    pub fn prepare_observed<'a>(
        &mut self,
        items: impl IntoIterator<Item = &'a RenderItem>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        max_bytes: u64,
        mut trace: Option<&mut crate::frame_upload_events::Capture>,
    ) -> Result<(), String> {
        // All values and the entire final payload are admitted before publication.
        let candidates = candidates(items, max_bytes)?;
        let live = candidates.iter().map(|c| c.key).collect::<BTreeSet<_>>();
        let before = self.rows.len();
        self.rows.retain(|key, _| live.contains(key));
        self.work.buffer_releases += (before - self.rows.len()) as u64;
        for candidate in candidates {
            if self
                .rows
                .get(&candidate.key)
                .is_some_and(|r| r.values.len() != candidate.values.len())
            {
                self.rows.remove(&candidate.key);
                self.work.buffer_releases += 1;
            }
            if let Some(row) = self.rows.get_mut(&candidate.key) {
                let mut index = 0;
                while index < candidate.values.len() {
                    if bytemuck::bytes_of(&row.values[index])
                        == bytemuck::bytes_of(&candidate.values[index])
                    {
                        index += 1;
                        continue;
                    }
                    let start = index;
                    while index < candidate.values.len()
                        && bytemuck::bytes_of(&row.values[index])
                            != bytemuck::bytes_of(&candidate.values[index])
                    {
                        index += 1;
                    }
                    let bytes = bytemuck::cast_slice(&candidate.values[start..index]);
                    queue.write_buffer(
                        &row.buffer,
                        (start * std::mem::size_of::<GpuPrimitive>()) as u64,
                        bytes,
                    );
                    if let Some(trace) = trace.as_deref_mut() {
                        trace.buffer(
                            if candidate.key.0 {
                                "ui-rectangle-instances"
                            } else {
                                "world-rectangle-instances"
                            },
                            bytes.len(),
                            false,
                        );
                    }
                    self.work.output_uploads += 1;
                    self.work.output_bytes += bytes.len() as u64;
                }
                row.values = candidate.values;
            } else {
                let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("native-rectangle-instance-batch"),
                    contents: bytemuck::cast_slice(&candidate.values),
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                });
                if let Some(trace) = trace.as_deref_mut() {
                    trace.buffer(
                        if candidate.key.0 {
                            "ui-rectangle-instances"
                        } else {
                            "world-rectangle-instances"
                        },
                        bytemuck::cast_slice::<GpuPrimitive, u8>(&candidate.values).len(),
                        true,
                    );
                }
                self.work.buffer_allocations += 1;
                self.work.output_uploads += 1;
                self.work.output_bytes += buffer.size();
                self.rows.insert(
                    candidate.key,
                    Row {
                        buffer,
                        values: candidate.values,
                    },
                );
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn value() -> GpuPrimitive {
        GpuPrimitive {
            position: [0.; 2],
            size: [1.; 2],
            layer: 0.,
            color: [1.; 4],
            basis: [1., 0., 0., 1.],
        }
    }
    #[test]
    fn rectangle_batches_preserve_coordinate_boundaries_and_admit_all_values_before_publication() {
        let rows = [
            RenderItem::Primitive(value()),
            RenderItem::Primitive(value()),
            RenderItem::UiPrimitive(value()),
            RenderItem::Primitive(value()),
        ];
        let groups = candidates(rows.iter(), 4 * 52).unwrap();
        assert_eq!(
            groups
                .iter()
                .map(|c| (c.key, c.values.len()))
                .collect::<Vec<_>>(),
            vec![((false, 0), 2), ((true, 2), 1), ((false, 3), 1)]
        );
        assert!(candidates(rows.iter(), 4 * 52 - 1).is_err());
        let mut invalid = value();
        invalid.basis[0] = f32::NAN;
        assert!(candidates([&RenderItem::Primitive(invalid)], 4096).is_err());
    }
    #[test]
    #[ignore = "requires GPU adapter; executed explicitly by R15 primitive cache gate"]
    fn rectangle_cache_real_gpu_static_partial_updates_budgets_release_and_new_device() {
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let mut items = (0..64)
            .map(|_| RenderItem::Primitive(value()))
            .collect::<Vec<_>>();
        let cache = &mut renderer.scene.primitive_instances;
        cache
            .prepare(
                items.iter(),
                &renderer.graphics.device,
                &renderer.graphics.queue,
                4096,
            )
            .unwrap();
        assert_eq!(cache.payload_bytes(), 64 * 52);
        assert_eq!(cache.live_outputs(), 1);
        assert_eq!(cache.work.buffer_allocations, 1);
        assert_eq!(cache.work.output_uploads, 1);
        let cold = cache.work;
        for _ in 0..10 {
            cache
                .prepare(
                    items.iter(),
                    &renderer.graphics.device,
                    &renderer.graphics.queue,
                    4096,
                )
                .unwrap();
        }
        assert_eq!(cache.work.output_uploads, cold.output_uploads);
        assert_eq!(cache.work.buffer_allocations, cold.buffer_allocations);
        if let RenderItem::Primitive(v) = &mut items[31] {
            v.color[0] = 0.5;
        }
        cache
            .prepare(
                items.iter(),
                &renderer.graphics.device,
                &renderer.graphics.queue,
                4096,
            )
            .unwrap();
        assert_eq!(cache.work.buffer_allocations, 1);
        assert_eq!(cache.work.output_uploads, 2);
        assert_eq!(cache.work.output_bytes, 65 * 52);
        let before = cache.work;
        assert!(
            cache
                .prepare(
                    items.iter(),
                    &renderer.graphics.device,
                    &renderer.graphics.queue,
                    3327
                )
                .is_err()
        );
        assert_eq!(cache.payload_bytes(), 3328);
        assert_eq!(cache.work.output_uploads, before.output_uploads);
        let mut invalid = value();
        invalid.layer = f32::INFINITY;
        items.push(RenderItem::Primitive(invalid));
        assert!(
            cache
                .prepare(
                    items.iter(),
                    &renderer.graphics.device,
                    &renderer.graphics.queue,
                    4096
                )
                .is_err()
        );
        items.pop();
        assert_eq!(cache.live_outputs(), 1);
        assert_eq!(cache.work.output_uploads, before.output_uploads);
        items.pop();
        cache
            .prepare(
                items.iter(),
                &renderer.graphics.device,
                &renderer.graphics.queue,
                4096,
            )
            .unwrap();
        assert_eq!(cache.payload_bytes(), 63 * 52);
        assert_eq!(cache.work.buffer_releases, 1);
        assert_eq!(cache.work.buffer_allocations, 2);
        cache.clear();
        assert_eq!(cache.payload_bytes(), 0);
        assert_eq!(cache.live_outputs(), 0);
        assert_eq!(cache.work.buffer_releases, 2);
        cache
            .prepare(
                items.iter(),
                &renderer.graphics.device,
                &renderer.graphics.queue,
                4096,
            )
            .unwrap();
        assert_eq!(cache.work.buffer_allocations, 3);
        renderer.scene.replace_native_scene_resources(&[]);
        assert_eq!(renderer.scene.primitive_instances.live_outputs(), 0);
        assert_eq!(renderer.scene.primitive_instances.payload_bytes(), 0);
        assert_eq!(renderer.scene.primitive_instances.work.buffer_releases, 3);
        renderer
            .scene
            .primitive_instances
            .prepare(
                items.iter(),
                &renderer.graphics.device,
                &renderer.graphics.queue,
                4096,
            )
            .unwrap();
        assert_eq!(
            renderer.scene.primitive_instances.work.buffer_allocations,
            4
        );
        renderer.release_presentation_resources();
        assert_eq!(renderer.scene.primitive_instances.live_outputs(), 0);
        assert_eq!(renderer.scene.primitive_instances.payload_bytes(), 0);
        assert_eq!(renderer.scene.primitive_instances.work.buffer_releases, 4);
        let mut recreated = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        recreated
            .scene
            .primitive_instances
            .prepare(
                items.iter(),
                &recreated.graphics.device,
                &recreated.graphics.queue,
                4096,
            )
            .unwrap();
        assert_eq!(
            recreated.scene.primitive_instances.work.buffer_allocations,
            1
        );
        assert_eq!(recreated.scene.primitive_instances.payload_bytes(), 63 * 52);
    }
}
