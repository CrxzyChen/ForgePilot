//! Scene-owned final instance output shared by the main/depth shader layout.
//! Private semantic keys and part indices never enter authoring/SDK/protocol.

use crate::instance_upload_batch::Updates;
use crate::{
    gpu_wgpu::drawing::GpuMesh3D, gpu_wgpu::drawing::MeshBinding, visual::draw::MeshDraw,
    visual::draw::RenderItem,
};
use std::{
    borrow::Cow,
    collections::BTreeMap,
    ops::Range,
    sync::{Arc, Weak},
};
#[derive(Debug, Default, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub buffer_allocations: u64,
    pub retained_key_allocations: u64,
    pub buffer_releases: u64,
    pub output_uploads: u64,
    pub output_bytes: u64,
    pub upload_batches: u64,
}
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Key(String, usize);
#[derive(Debug)]
pub struct Row {
    resource_version: String,
    pub buffer: wgpu::Buffer,
    pub sprite_buffer: Option<(wgpu::Buffer, [f32; 16])>,
    pub gpu: GpuMesh3D,
    pub visibility: crate::visibility::Cache,
}
impl Row {
    fn update_gpu(
        &mut self,
        value: GpuMesh3D,
        id: Option<&str>,
        updates: &mut Updates,
        work: &mut Work,
        observation: &mut Option<&mut crate::mesh_upload_events::Capture>,
    ) {
        if bytemuck::bytes_of(&self.gpu) == bytemuck::bytes_of(&value) {
            return;
        }
        let bytes = bytemuck::bytes_of(&value);
        updates.push(&self.buffer, bytes);
        if let Some(trace) = observation {
            trace.instance(id, "buffer-write", Some(&self.gpu), &value, bytes.len());
        }
        self.gpu = value;
        work.output_uploads += 1;
        work.output_bytes += bytes.len() as u64;
    }
}
#[derive(Debug, Default)]
pub struct Instances {
    // One canonical owner; input slots address rows only inside an admitted plan.
    rows: Vec<(Key, Row)>,
    slots: Vec<Option<Slot>>,
    input: Option<Weak<crate::visual::draw::InputIdentity>>,
    resource_stamp: Option<crate::gpu_wgpu::mesh_resources::InstanceStamp>,
    payload: u64,
    pub work: Work,
    pub preparation_work: PreparationWork,
}
type KeyRef<'a> = (Cow<'a, str>, usize);
fn key(mesh: &MeshDraw, slot: usize, part: usize) -> KeyRef<'_> {
    (
        mesh.semantic_id
            .as_deref()
            .map(Cow::Borrowed)
            .unwrap_or_else(|| Cow::Owned(format!("private-draw-slot:{slot}"))),
        // Two admitted parts may temporarily share a semantic object and part number.
        if mesh.lod_coverage < 0 { part | (1 << (usize::BITS - 1)) } else { part },
    )
}
// Semantic and private-slot keys share one ordering for admission merges and
// diagnostic binary search; ordinary selection addresses admitted rows directly.
trait KeyView {
    fn parts(&self) -> (&str, usize);
}
impl KeyView for Key {
    fn parts(&self) -> (&str, usize) {
        (&self.0, self.1)
    }
}
impl KeyView for KeyRef<'_> {
    fn parts(&self) -> (&str, usize) {
        (self.0.as_ref(), self.1)
    }
}
#[derive(Debug)]
struct Slot {
    source: Weak<MeshDraw>,
    range: Range<usize>,
}
#[derive(Debug, Default, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparationWork {
    pub admission_rebuilds: u64,
    pub unchanged_input_reuses: u64,
    pub candidate_rows_validated: u64,
    pub candidate_sorts: u64,
}
pub struct PreparedParts<'a>(&'a [(Key, Row)]);
impl<'a> PreparedParts<'a> {
    pub fn get(&self, part: usize) -> Result<&'a Row, String> {
        self.0
            .get(part)
            .map(|(_, row)| row)
            .ok_or_else(|| "NATIVE_MESH_INSTANCE_MISSING".into())
    }
}
pub fn gpu(mesh: &MeshDraw, part: Option<&crate::gpu_wgpu::drawing::MeshPartBinding>) -> GpuMesh3D {
    let mut gpu = mesh.gpu;
    if let Some(part) = part {
        gpu.alpha_cutoff = if part.alpha_blend {
            -2.
        } else {
            part.alpha_cutoff
        };
        gpu.toon = part.toon;
        gpu.toon_shadow = part.toon_shadow;
        gpu.emissive = part.emissive;
        gpu.material_factors = [part.normal_scale, part.pbr_factors[0], part.pbr_factors[1]];
        gpu.outline = part.outline;
        if let Some([left,top,right,bottom])=part.cover_bounds {
            let model=glam::Mat4::from_cols_array_2d(&gpu.model);
            let [a,b]=part.static_bounds.map(glam::Vec3::from_array);
            let half=(b-a)*0.5;
            let center=model.transform_point3((a+b)*0.5);
            let span=model.x_axis.truncate().abs()*half.x+model.y_axis.truncate().abs()*half.y+model.z_axis.truncate().abs()*half.z;
            if center.x+span.x<left || center.x-span.x>right || center.z+span.z<top || center.z-span.z>bottom {
                // Outside this material's painted area use the original height-only GPU path.
                gpu.outline[2]=-1.-gpu.outline[2];
            }
        }
        for (channel, factor) in gpu.color.iter_mut().zip(part.color) {
            *channel *= factor;
        }
    }
    if let Some(material) = &mesh.material {
        material.apply(&mut gpu);
    }
    if mesh.lod_coverage != 0 {
        // Keep the ordinary 148-byte instance ABI. Roughness is in [0,1];
        // only a fading row uses the negative range to carry a 6-bit screen mask.
        let rank = i16::from(mesh.lod_coverage);
        let mask = if rank > 0 { rank } else { 64 - rank };
        gpu.material_factors[2] = -(2.0 * mask as f32 + gpu.material_factors[2]);
    }
    gpu
}
impl Instances {
    pub fn payload_bytes(&self) -> u64 {
        let _cost = crate::render_timeline::sum_scope("budget.mesh-instances");
        self.payload
    }
    pub fn live_outputs(&self) -> usize {
        self.rows.len()
    }
    pub fn invalidate(&mut self) {
        self.input = None;
        self.resource_stamp = None;
        self.slots.clear();
    }
    pub fn needs_resource_refresh(
        &self,
        meshes: &crate::gpu_wgpu::mesh_resources::MeshBindings,
    ) -> bool {
        match (&self.resource_stamp, meshes.instance_stamp()) {
            (Some(old), Some(current)) => !old.matches(&current),
            _ => true,
        }
    }
    pub fn clear(&mut self) {
        self.invalidate();
        self.work.buffer_releases += self
            .rows
            .iter()
            .map(|(_, row)| 1 + u64::from(row.sprite_buffer.is_some()))
            .sum::<u64>();
        self.rows.clear();
        self.payload = 0;
    }
    pub fn get(&self, mesh: &MeshDraw, slot: usize, part: usize) -> Result<&Row, String> {
        let key = key(mesh, slot, part);
        self.rows
            .binary_search_by(|(stored, _)| stored.parts().cmp(&key.parts()))
            .ok()
            .and_then(|index| self.rows.get(index))
            .map(|(_, row)| row)
            .filter(|row| row.resource_version == mesh.cache_key)
            .ok_or_else(|| "NATIVE_MESH_INSTANCE_MISSING".into())
    }
    pub fn prepared_parts(
        &self,
        slot: usize,
        mesh: &Arc<MeshDraw>,
    ) -> Result<PreparedParts<'_>, String> {
        // A Weak retains the allocation identity without retaining assets; pointer
        // equality cannot accept an allocation reused after an old draw expired.
        let slot = self
            .slots
            .get(slot)
            .and_then(Option::as_ref)
            .filter(|slot| slot.source.as_ptr() == Arc::as_ptr(mesh))
            .ok_or("NATIVE_MESH_INSTANCE_MISSING")?;
        let rows = self
            .rows
            .get(slot.range.clone())
            .ok_or("NATIVE_MESH_INSTANCE_MISSING")?;
        if rows
            .first()
            .is_some_and(|(_, row)| row.resource_version != mesh.cache_key)
        {
            return Err("NATIVE_MESH_INSTANCE_MISSING".into());
        }
        Ok(PreparedParts(rows))
    }
    pub fn retain_draws(&mut self, items: &[RenderItem]) {
        self.invalidate();
        let mut live: Vec<_> = items
            .iter()
            .enumerate()
            .filter_map(|(slot, item)| {
                if let RenderItem::Mesh3D(mesh) = item {
                    let identity = mesh
                        .semantic_id
                        .as_deref()
                        .map(std::borrow::Cow::Borrowed)
                        .unwrap_or_else(|| {
                            std::borrow::Cow::Owned(format!("private-draw-slot:{slot}"))
                        });
                    Some(identity)
                } else {
                    None
                }
            })
            .collect();
        live.sort_unstable();
        live.dedup();
        let mut cursor = 0;
        let before = self.rows.len()
            + self
                .rows
                .iter()
                .filter(|(_, r)| r.sprite_buffer.is_some())
                .count();
        // Both sides have the same semantic ordering. Retire stale allocations
        // before resource admission without rebuilding/searching a tree per row.
        self.rows.retain(|(k, _)| {
            let identity = Cow::Borrowed(k.0.as_str());
            while cursor < live.len() && live[cursor] < identity {
                cursor += 1;
            }
            live.get(cursor).is_some_and(|entry| *entry == identity)
        });
        self.work.buffer_releases += (before
            - self.rows.len()
            - self
                .rows
                .iter()
                .filter(|(_, r)| r.sprite_buffer.is_some())
                .count()) as u64;
        self.payload = self
            .rows
            .iter()
            .map(|(_, row)| {
                row.buffer.size() + row.sprite_buffer.as_ref().map_or(0, |v| v.0.size())
            })
            .sum();
    }
    pub fn prepare(
        &mut self,
        items: &[RenderItem],
        meshes: &BTreeMap<String, MeshBinding>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        max_bytes: u64,
    ) -> Result<(), String> {
        self.prepare_observed(items, meshes, device, queue, max_bytes, None)
    }

    pub fn prepare_observed(
        &mut self,
        items: &[RenderItem],
        meshes: &BTreeMap<String, MeshBinding>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        max_bytes: u64,
        observation: Option<&mut crate::mesh_upload_events::Capture>,
    ) -> Result<(), String> {
        self.prepare_inner(
            crate::visual::draw::DrawInput::Borrowed(items),
            meshes,
            None,
            device,
            queue,
            max_bytes,
            observation,
        )
    }
    pub fn prepare_resident(
        &mut self,
        input: crate::visual::draw::DrawInput<'_>,
        meshes: &crate::gpu_wgpu::mesh_resources::MeshBindings,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        max_bytes: u64,
        observation: Option<&mut crate::mesh_upload_events::Capture>,
    ) -> Result<(), String> {
        self.prepare_inner(
            input,
            meshes,
            meshes.instance_stamp(),
            device,
            queue,
            max_bytes,
            observation,
        )
    }
    fn prepare_inner(
        &mut self,
        input: crate::visual::draw::DrawInput<'_>,
        meshes: &BTreeMap<String, MeshBinding>,
        resource_stamp: Option<crate::gpu_wgpu::mesh_resources::InstanceStamp>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        max_bytes: u64,
        mut observation: Option<&mut crate::mesh_upload_events::Capture>,
    ) -> Result<(), String> {
        let identity = input.identity();
        let same_resources =
            matches!((&self.resource_stamp, &resource_stamp), (Some(a), Some(b)) if a.matches(b));
        let unchanged =
            same_resources && matches!((&self.input, &identity), (Some(a), Some(b)) if a.ptr_eq(b));
        if unchanged {
            if self.payload > max_bytes {
                self.invalidate();
                return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into());
            }
            self.preparation_work.unchanged_input_reuses += 1;
            return Ok(());
        }
        if same_resources
            && !self.slots.is_empty()
            && self.payload <= max_bytes
            && self.update_resident_slots(input.items(), meshes, device, queue, &mut observation)
        {
            self.input = identity;
            self.preparation_work.admission_rebuilds += 1;
            return Ok(());
        }
        self.invalidate();
        let items = input.items();
        self.preparation_work.admission_rebuilds += 1;
        let mut slots: Vec<_> = items
            .iter()
            .map(|item| match item {
                RenderItem::Mesh3D(mesh) => Some(Slot {
                    source: Arc::downgrade(mesh),
                    range: 0..0,
                }),
                _ => None,
            })
            .collect();
        let candidate_span =
            crate::render_timeline::resource_scope("instances.validate-candidates");
        // Only changed admissions build candidates. Validate every row before
        // retiring or writing any canonical output allocation.
        let mut candidates = Vec::with_capacity(items.len().min(65536));
        for (slot, item) in items.iter().enumerate() {
            let RenderItem::Mesh3D(mesh) = item else {
                continue;
            };
            let imported = mesh
                .project_path
                .as_ref()
                .map(|_| {
                    meshes
                        .get(&mesh.cache_key)
                        .ok_or("NATIVE_MESH_INSTANCE_RESOURCE_MISSING")
                })
                .transpose()?;
            for part_index in 0..imported.map_or(1, |m| m.parts.len()) {
                let gpu = gpu(mesh, imported.map(|m| &m.parts[part_index]));
                if bytemuck::cast_slice::<GpuMesh3D, f32>(&[gpu])
                    .iter()
                    .any(|v| !v.is_finite())
                {
                    return Err("NATIVE_MESH_INSTANCE_INVALID".into());
                }
                if candidates.len() == 65536 {
                    return Err("NATIVE_MESH_INSTANCE_BUDGET".into());
                }
                let uv = mesh.sprite_surface.map(|s| s.instance());
                if mesh.sprite_surface.is_some_and(|s| !s.valid()) {
                    return Err("SPRITE_SURFACE_INVALID".into());
                }
                candidates.push((
                    key(mesh, slot, part_index),
                    (
                        gpu,
                        mesh.semantic_id.as_deref(),
                        uv,
                        mesh.cache_key.as_str(),
                        slot,
                    ),
                ));
            }
        }
        self.preparation_work.candidate_rows_validated += candidates.len() as u64;
        self.preparation_work.candidate_sorts += 1;
        candidates.sort_unstable_by(|a, b| a.0.cmp(&b.0));
        if candidates.windows(2).any(|pair| pair[0].0 == pair[1].0) {
            return Err("NATIVE_MESH_INSTANCE_DUPLICATE".into());
        }
        if (candidates.len() as u64) * std::mem::size_of::<GpuMesh3D>() as u64
            + candidates.iter().filter(|c| c.1.2.is_some()).count() as u64 * 64
            > max_bytes
        {
            return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into());
        }
        drop(candidate_span);
        // All identities/values/resource demands validated before cache mutation.
        let retire_span = crate::render_timeline::resource_scope("instances.retire");
        let before = self.rows.len()
            + self
                .rows
                .iter()
                .filter(|(_, r)| r.sprite_buffer.is_some())
                .count();
        let mut cursor = 0;
        self.rows.retain(|(key, _)| {
            while cursor < candidates.len() && candidates[cursor].0.parts() < key.parts() {
                cursor += 1;
            }
            candidates
                .get(cursor)
                .is_some_and(|(candidate, _)| candidate.parts() == key.parts())
        });
        self.work.buffer_releases += (before
            - self.rows.len()
            - self
                .rows
                .iter()
                .filter(|(_, r)| r.sprite_buffer.is_some())
                .count()) as u64;
        drop(retire_span);
        let write_span = crate::render_timeline::resource_scope("instances.compare-write");
        let mut updates = Updates::default();
        // Both sets are sorted and unique. Retain made rows a subset of the
        // candidates, so equal lengths prove identical keys without another scan.
        // Keep the canonical allocation in that case, including removal-only
        // admissions; only new keys require moving rows into a merged owner.
        let in_place = self.rows.len() == candidates.len();
        let mut existing = if in_place {
            Vec::new()
        } else {
            std::mem::take(&mut self.rows)
        }
        .into_iter()
        .peekable();
        let mut next_rows = if in_place {
            Vec::new()
        } else {
            Vec::with_capacity(candidates.len())
        };
        let mut payload = 0;
        for (index, (key, (gpu, render_id, uv, resource_version, slot))) in
            candidates.into_iter().enumerate()
        {
            let lookup_cost = crate::render_timeline::sum_scope("instances.lookup-compare");
            let mut moved_row = if !in_place
                && existing
                    .peek()
                    .is_some_and(|(stored, _)| stored.parts() == key.parts())
            {
                existing.next()
            } else {
                None
            };
            let row = if in_place {
                Some(&mut self.rows[index].1)
            } else {
                moved_row.as_mut().map(|(_, row)| row)
            };
            if let Some(row) = row {
                // Allocation is object/part-owned. Revalidate each version and
                // upload changed numeric output without recreating the buffer.
                if row.resource_version != resource_version {
                    row.resource_version = resource_version.into();
                }
                match (uv, row.sprite_buffer.as_mut()) {
                    (Some(value), Some((buffer, previous))) if value != *previous => {
                        updates.push(buffer, bytemuck::bytes_of(&value));
                        *previous = value;
                        self.work.output_uploads += 1;
                        self.work.output_bytes += 64;
                    }
                    (Some(value), None) => {
                        row.sprite_buffer =
                            Some((sprite_buffer(device, value, &mut updates), value));
                        self.work.buffer_allocations += 1;
                        self.work.output_uploads += 1;
                        self.work.output_bytes += 64;
                    }
                    (None, Some(_)) => {
                        row.sprite_buffer = None;
                        self.work.buffer_releases += 1;
                    }
                    _ => {}
                }
                drop(lookup_cost);
                row.update_gpu(
                    gpu,
                    render_id,
                    &mut updates,
                    &mut self.work,
                    &mut observation,
                );
            } else {
                drop(lookup_cost);
                let _allocate_cost = crate::render_timeline::sum_scope("instances.buffer-create");
                let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("native-mesh-instance-output"),
                    size: std::mem::size_of::<GpuMesh3D>() as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                updates.push(&buffer, bytemuck::bytes_of(&gpu));
                if let Some(trace) = &mut observation {
                    trace.instance(
                        render_id,
                        "buffer-initialize",
                        None,
                        &gpu,
                        bytemuck::bytes_of(&gpu).len(),
                    );
                }
                self.work.buffer_allocations += 1;
                self.work.output_uploads += 1;
                self.work.output_bytes += buffer.size();
                self.work.retained_key_allocations += 1;
                let sprite_buffer = uv.map(|value| {
                    self.work.buffer_allocations += 1;
                    self.work.output_uploads += 1;
                    self.work.output_bytes += 64;
                    (sprite_buffer(device, value, &mut updates), value)
                });
                moved_row = Some((
                    Key(key.0.into_owned(), key.1),
                    Row {
                        resource_version: resource_version.into(),
                        buffer,
                        gpu,
                        sprite_buffer,
                        visibility: Default::default(),
                    },
                ));
            }
            let range = &mut slots[slot].as_mut().expect("validated mesh slot").range;
            if range.is_empty() {
                range.start = index;
            }
            range.end = index + 1;
            let row = if in_place {
                &self.rows[index].1
            } else {
                &moved_row.as_ref().expect("admitted merged row").1
            };
            payload += row.buffer.size() + row.sprite_buffer.as_ref().map_or(0, |v| v.0.size());
            if let Some(row) = moved_row {
                next_rows.push(row);
            }
        }
        debug_assert!(existing.next().is_none());
        drop(existing);
        if !in_place {
            self.rows = next_rows;
        }
        self.payload = payload;
        drop(write_span);
        // Validation bounds temporary bytes by the already admitted output set.
        debug_assert!(updates.bytes.len() as u64 <= max_bytes);
        self.work.upload_batches += u64::from(updates.flush(device, queue));
        self.slots = slots;
        self.input = identity;
        self.resource_stamp = resource_stamp;
        Ok(())
    }

    // An immutable resource stamp fixes the material and vertex inputs. A new
    // publication often replaces only a few actor transforms. Every changed
    // slot must still name precisely the same previously admitted output rows.
    fn update_resident_slots(
        &mut self,
        items: &[RenderItem],
        meshes: &BTreeMap<String, MeshBinding>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        observation: &mut Option<&mut crate::mesh_upload_events::Capture>,
    ) -> bool {
        if self.slots.len() != items.len() {
            return false;
        }
        let mut replacements = Vec::new();
        let mut values = Vec::new();
        for (index, (item, old)) in items.iter().zip(&self.slots).enumerate() {
            let RenderItem::Mesh3D(mesh) = item else {
                if old.is_some() {
                    return false;
                }
                continue;
            };
            let Some(slot) = old else {
                return false;
            };
            if slot.source.as_ptr() == Arc::as_ptr(mesh) {
                continue;
            }
            let imported = if mesh.project_path.is_some() {
                let Some(binding) = meshes.get(&mesh.cache_key) else {
                    return false;
                };
                Some(binding)
            } else {
                None
            };
            if slot.range.is_empty()
                || slot.range.len() != imported.map_or(1, |m| m.parts.len())
                || mesh.sprite_surface.is_some_and(|s| !s.valid())
            {
                return false;
            }
            let uv = mesh.sprite_surface.map(|s| s.instance());
            let identity = key(mesh, index, 0);
            for (part, row_index) in slot.range.clone().enumerate() {
                let (stored, row) = &self.rows[row_index];
                if stored.0 != identity.0
                    || stored.1 != identity.1 + part
                    || row.resource_version != mesh.cache_key
                    || row.sprite_buffer.as_ref().map(|entry| entry.1) != uv
                {
                    return false;
                }
                let value = gpu(mesh, imported.map(|m| &m.parts[part]));
                if bytemuck::cast_slice::<GpuMesh3D, f32>(std::slice::from_ref(&value))
                    .iter()
                    .any(|v| !v.is_finite())
                {
                    return false;
                }
                values.push((row_index, mesh.semantic_id.as_deref(), value));
            }
            replacements.push((index, mesh));
        }
        // No output or identity has changed before every slot passes. A layout
        // change or invalid value goes through the original full admission.
        self.preparation_work.candidate_rows_validated += values.len() as u64;
        let mut updates = Updates::default();
        for (row_index, id, value) in values {
            self.rows[row_index]
                .1
                .update_gpu(value, id, &mut updates, &mut self.work, observation);
        }
        for (index, mesh) in replacements {
            self.slots[index]
                .as_mut()
                .expect("validated resident slot")
                .source = Arc::downgrade(mesh);
        }
        self.work.upload_batches += u64::from(updates.flush(device, queue));
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "local GPU; sorted candidate merge with interleaved additions/removals"]
    fn ordered_merge_keeps_survivor_and_retires_only_removed_rows() {
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let items = |ids: &[&str]| {
            crate::visual::snapshot::snapshot_render_items(&serde_json::json!({"payload":{"drawables":ids.iter().map(|id|serde_json::json!({"id":id,"space":"3d","primitive":"mesh3d","visible":true,"tint":[1,1,1,1],"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}})).collect::<Vec<_>>()}})).unwrap()
        };
        let prepare = |r: &mut crate::Renderer, v: &[RenderItem]| {
            r.scene.mesh_instances.prepare(
                v,
                &r.scene.resources.gpu.mesh_cache,
                &r.graphics.device,
                &r.graphics.queue,
                65536,
            )
        };
        let first = items(&["neutral:a", "neutral:c"]);
        prepare(&mut renderer, &first).unwrap();
        let RenderItem::Mesh3D(c) = &first[1] else {
            panic!()
        };
        let buffer = renderer
            .scene
            .mesh_instances
            .get(c, 1, 0)
            .unwrap()
            .buffer
            .clone();
        let cold = renderer.scene.mesh_instances.work;
        let next = items(&["neutral:d", "neutral:c", "neutral:b"]);
        prepare(&mut renderer, &next).unwrap();
        assert_eq!(
            renderer.scene.mesh_instances.get(c, 1, 0).unwrap().buffer,
            buffer
        );
        assert_eq!(renderer.scene.mesh_instances.live_outputs(), 3);
        assert_eq!(
            renderer.scene.mesh_instances.work.buffer_allocations,
            cold.buffer_allocations + 2
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.buffer_releases,
            cold.buffer_releases + 1
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            cold.output_uploads + 2
        );
        let mut duplicate = next.clone();
        duplicate.push(next[0].clone());
        let before = renderer.scene.mesh_instances.work;
        assert_eq!(
            prepare(&mut renderer, &duplicate).unwrap_err(),
            "NATIVE_MESH_INSTANCE_DUPLICATE"
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            before.output_uploads
        );
        assert_eq!(renderer.scene.mesh_instances.live_outputs(), 3);
        prepare(&mut renderer, &items(&["neutral:c"])).unwrap();
        assert_eq!(
            renderer.scene.mesh_instances.get(c, 1, 0).unwrap().buffer,
            buffer
        );
        renderer.release_presentation_resources();
        assert_eq!(renderer.scene.mesh_instances.payload_bytes(), 0);
        assert_eq!(
            renderer.scene.mesh_instances.work.buffer_releases,
            renderer.scene.mesh_instances.work.buffer_allocations
        );
    }
    #[test]
    #[ignore = "local GPU; changed-instance upload offsets, data and single-update boundary"]
    fn batched_changes_preserve_gpu_bytes_and_single_update() {
        let renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let device = &renderer.graphics.device;
        let queue = &renderer.graphics.queue;
        let make = |size| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size,
                usage: wgpu::BufferUsages::COPY_SRC | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let read = |buffer: &wgpu::Buffer| {
            let staging = device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: buffer.size(),
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            let mut encoder = device.create_command_encoder(&Default::default());
            encoder.copy_buffer_to_buffer(buffer, 0, &staging, 0, buffer.size());
            queue.submit([encoder.finish()]);
            let (tx, rx) = std::sync::mpsc::channel();
            staging.slice(..).map_async(wgpu::MapMode::Read, move |v| {
                let _ = tx.send(v);
            });
            device
                .poll(wgpu::PollType::Wait {
                    submission_index: None,
                    timeout: Some(std::time::Duration::from_secs(10)),
                })
                .unwrap();
            rx.recv_timeout(std::time::Duration::from_secs(1))
                .unwrap()
                .unwrap();
            let result = staging.slice(..).get_mapped_range().unwrap().to_vec();
            staging.unmap();
            result
        };
        let expected = [
            vec![17u8; std::mem::size_of::<GpuMesh3D>()],
            vec![29u8; 64],
            vec![41u8; 4],
        ];
        let buffers = expected
            .iter()
            .map(|v| make(v.len() as u64))
            .collect::<Vec<_>>();
        let mut updates = Updates::default();
        for (buffer, bytes) in buffers.iter().zip(&expected) {
            updates.push(buffer, bytes);
        }
        assert_eq!(
            updates.bytes.len(),
            expected.iter().map(Vec::len).sum::<usize>()
        );
        assert!(updates.flush(device, queue));
        for (buffer, bytes) in buffers.iter().zip(&expected) {
            assert_eq!(read(buffer), *bytes);
        }
        assert!(!Updates::default().flush(device, queue));
        let next = vec![73; 64];
        let mut updates = Updates::default();
        updates.push(&buffers[1], &next);
        assert!(!updates.flush(device, queue));
        assert_eq!(read(&buffers[0]), expected[0]);
        assert_eq!(read(&buffers[1]), next);
        assert_eq!(read(&buffers[2]), expected[2]);
    }
    #[test]
    #[ignore = "local GPU; borrowed semantic/fallback lookup and atomic late failure"]
    fn borrowed_lookup_preserves_late_failure_and_private_slot_identity() {
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let snapshot = serde_json::json!({"payload":{"drawables":[
            {"id":"render:a","space":"3d","primitive":"mesh3d","visible":true,"tint":[1,1,1,1],"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}},
            {"id":"render:b","space":"3d","primitive":"mesh3d","visible":true,"tint":[1,1,1,1],"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}
        ]}});
        let mut items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
        if let RenderItem::Mesh3D(draw) = &mut items[1] {
            let draw = std::sync::Arc::make_mut(draw);
            draw.semantic_id = None;
        }
        let prepare = |renderer: &mut crate::Renderer, items: &[RenderItem]| {
            renderer.scene.mesh_instances.prepare(
                items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
        };
        prepare(&mut renderer, &items).unwrap();
        let work = renderer.scene.mesh_instances.work;
        let original = match &items[0] {
            RenderItem::Mesh3D(draw) => draw.clone(),
            _ => unreachable!(),
        };
        let bytes = bytemuck::bytes_of(
            &renderer
                .scene
                .mesh_instances
                .get(&original, 0, 0)
                .unwrap()
                .gpu,
        )
        .to_vec();
        if let RenderItem::Mesh3D(draw) = &mut items[0] {
            let draw = std::sync::Arc::make_mut(draw);
            draw.gpu.color[0] = 0.25;
        }
        if let RenderItem::Mesh3D(draw) = &mut items[1] {
            let draw = std::sync::Arc::make_mut(draw);
            draw.gpu.color[0] = f32::NAN;
        }
        assert_eq!(
            prepare(&mut renderer, &items).unwrap_err(),
            "NATIVE_MESH_INSTANCE_INVALID"
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            work.output_uploads
        );
        assert_eq!(
            bytemuck::bytes_of(
                &renderer
                    .scene
                    .mesh_instances
                    .get(&original, 99, 0)
                    .unwrap()
                    .gpu
            ),
            bytes
        );
        if let RenderItem::Mesh3D(draw) = &mut items[1] {
            let draw = std::sync::Arc::make_mut(draw);
            draw.gpu.color[0] = 1.;
            assert!(renderer.scene.mesh_instances.get(draw, 1, 0).is_ok());
            assert!(renderer.scene.mesh_instances.get(draw, 0, 0).is_err());
        }
        prepare(&mut renderer, &items).unwrap();
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            work.output_uploads + 1
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.retained_key_allocations,
            work.retained_key_allocations
        );
        renderer.release_presentation_resources();
        assert_eq!(renderer.scene.mesh_instances.live_outputs(), 0);
    }
    #[test]
    #[ignore = "local GPU; actual private mesh instance allocations, updates and release"]
    fn unchanged_mesh_output_has_zero_hot_uploads_and_shared_shadow_buffer() {
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let snapshot = serde_json::json!({"payload":{"drawables":[{"id":"render:instance-a","objectId":"object:a","space":"3d","primitive":"mesh3d","visible":true,"tint":[1,1,1,1],"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}]}});
        let mut items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        let cold = renderer.scene.mesh_instances.work;
        assert_eq!(cold.retained_key_allocations, 1);
        if let RenderItem::Mesh3D(mesh) = &items[0] {
            let row = renderer.scene.mesh_instances.get(mesh, 0, 0).unwrap();
            assert_eq!(
                row.visibility
                    .mesh(false, mesh.as_ref(), None, glam::Mat4::IDENTITY, 0.)
                    .unwrap(),
                (true, false)
            );
        }
        assert_eq!(cold.buffer_allocations, 1);
        assert_eq!(cold.output_bytes, std::mem::size_of::<GpuMesh3D>() as u64);
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            cold.output_uploads
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.buffer_allocations,
            cold.buffer_allocations
        );
        // A changed geometry version invalidates lookup until admission, but
        // identical per-instance output can keep the same GPU allocation.
        let buffer = if let RenderItem::Mesh3D(mesh) = &items[0] {
            renderer
                .scene
                .mesh_instances
                .get(mesh, 0, 0)
                .unwrap()
                .buffer
                .clone()
        } else {
            unreachable!()
        };
        if let RenderItem::Mesh3D(mesh) = &mut items[0] {
            std::sync::Arc::make_mut(mesh).cache_key = "new-version".into();
        }
        if let RenderItem::Mesh3D(mesh) = &items[0] {
            assert!(renderer.scene.mesh_instances.get(mesh, 0, 0).is_err());
        }
        renderer.scene.mesh_instances.retain_draws(&items);
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        if let RenderItem::Mesh3D(mesh) = &items[0] {
            assert_eq!(
                renderer
                    .scene
                    .mesh_instances
                    .get(mesh, 0, 0)
                    .unwrap()
                    .buffer,
                buffer
            );
        }
        assert_eq!(
            renderer.scene.mesh_instances.work.buffer_allocations,
            cold.buffer_allocations
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            cold.output_uploads
        );
        if let RenderItem::Mesh3D(mesh) = &items[0] {
            let row = renderer.scene.mesh_instances.get(mesh, 0, 0).unwrap();
            assert_eq!(
                row.visibility
                    .mesh(false, mesh.as_ref(), None, glam::Mat4::IDENTITY, 0.)
                    .unwrap(),
                (true, true)
            );
        }
        if let RenderItem::Mesh3D(mesh) = &mut items[0] {
            let mesh = std::sync::Arc::make_mut(mesh);
            mesh.gpu.color[0] = 0.5;
        }
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        assert_eq!(renderer.scene.mesh_instances.work.buffer_allocations, 1);
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            cold.output_uploads + 1
        );
        let before = renderer.scene.mesh_instances.payload_bytes();
        assert_eq!(before, std::mem::size_of::<GpuMesh3D>() as u64);
        assert!(
            renderer
                .scene
                .mesh_instances
                .prepare(
                    &items,
                    &renderer.scene.resources.gpu.mesh_cache,
                    &renderer.graphics.device,
                    &renderer.graphics.queue,
                    before - 1
                )
                .is_err()
        );
        assert_eq!(renderer.scene.mesh_instances.payload_bytes(), before);
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            cold.output_uploads + 1
        );
        let mesh = match &items[0] {
            RenderItem::Mesh3D(mesh) => mesh.clone(),
            _ => unreachable!(),
        };
        items.push(RenderItem::Mesh3D(mesh.clone()));
        assert!(
            renderer
                .scene
                .mesh_instances
                .prepare(
                    &items,
                    &renderer.scene.resources.gpu.mesh_cache,
                    &renderer.graphics.device,
                    &renderer.graphics.queue,
                    65536
                )
                .is_err()
        );
        items.pop();
        assert_eq!(renderer.scene.mesh_instances.payload_bytes(), before);
        let mut second = mesh;
        std::sync::Arc::make_mut(&mut second).semantic_id = Some("render:instance-b".into());
        items.push(RenderItem::Mesh3D(second));
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        let reordered = renderer.scene.mesh_instances.work;
        items.reverse();
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        assert_eq!(
            renderer.scene.mesh_instances.work.output_uploads,
            reordered.output_uploads
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.buffer_allocations,
            reordered.buffer_allocations
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.retained_key_allocations,
            reordered.retained_key_allocations
        );
        items.pop();
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        assert_eq!(renderer.scene.mesh_instances.work.buffer_releases, 1);
        assert_eq!(renderer.scene.mesh_instances.live_outputs(), 1);
        if let RenderItem::Mesh3D(mesh) = &mut items[0] {
            let mesh = std::sync::Arc::make_mut(mesh);
            mesh.cache_key = "resource-revision-two".into();
        }
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        // A new version re-admits output, without retiring its same-size buffer.
        assert_eq!(renderer.scene.mesh_instances.work.buffer_releases, 1);
        assert_eq!(renderer.scene.mesh_instances.work.buffer_allocations, 2);
        if let RenderItem::Mesh3D(mesh) = &items[0] {
            let row = renderer.scene.mesh_instances.get(mesh, 0, 0).unwrap();
            assert_eq!(
                row.visibility
                    .mesh(false, mesh.as_ref(), None, glam::Mat4::IDENTITY, 0.)
                    .unwrap(),
                (true, false)
            );
        }
        if let RenderItem::Mesh3D(mesh) = &mut items[0] {
            let mesh = std::sync::Arc::make_mut(mesh);
            mesh.gpu.color[0] = f32::NAN;
        }
        assert!(
            renderer
                .scene
                .mesh_instances
                .prepare(
                    &items,
                    &renderer.scene.resources.gpu.mesh_cache,
                    &renderer.graphics.device,
                    &renderer.graphics.queue,
                    65536
                )
                .is_err()
        );
        assert_eq!(renderer.scene.mesh_instances.payload_bytes(), before);
        renderer.release_presentation_resources();
        assert_eq!(renderer.scene.mesh_instances.live_outputs(), 0);
        assert_eq!(renderer.scene.mesh_instances.payload_bytes(), 0);
        assert_eq!(renderer.scene.mesh_instances.work.buffer_releases, 2);
        if let RenderItem::Mesh3D(mesh) = &mut items[0] {
            let mesh = std::sync::Arc::make_mut(mesh);
            mesh.gpu.color[0] = 0.5;
        }
        renderer
            .scene
            .mesh_instances
            .prepare(
                &items,
                &renderer.scene.resources.gpu.mesh_cache,
                &renderer.graphics.device,
                &renderer.graphics.queue,
                65536,
            )
            .unwrap();
        assert_eq!(renderer.scene.mesh_instances.work.buffer_allocations, 3);
        assert_eq!(renderer.scene.mesh_instances.live_outputs(), 1);
        let mut recreated = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        assert_eq!(recreated.scene.mesh_instances.live_outputs(), 0);
        recreated
            .scene
            .mesh_instances
            .prepare(
                &items,
                &recreated.scene.resources.gpu.mesh_cache,
                &recreated.graphics.device,
                &recreated.graphics.queue,
                65536,
            )
            .unwrap();
        assert_eq!(recreated.scene.mesh_instances.work.buffer_allocations, 1);
    }
}

fn sprite_buffer(device: &wgpu::Device, uv: [f32; 16], updates: &mut Updates) -> wgpu::Buffer {
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("sprite-surface-uv"),
        size: 64,
        usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    updates.push(&buffer, bytemuck::bytes_of(&uv));
    buffer
}

#[cfg(test)]
#[path = "native_instance_residency_tests.rs"]
mod residency_tests;
