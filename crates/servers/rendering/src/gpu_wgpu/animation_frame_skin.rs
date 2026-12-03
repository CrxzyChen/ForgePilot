//! Frame-local deformation results and device-owned immutable skin inputs.
//! Producers precede consumers in the ordered frame batch. Only admitted static
//! inputs survive a frame; palettes and computed outputs never do.
use crate::{
    animation_skinning::{GpuSkinner, SkinVertex},
    gpu_wgpu::drawing::Vertex3D,
};
use std::collections::BTreeMap;
use std::sync::{Arc, Weak};

struct SelectedEntry {
    // Keep bound input immutable and the model allocation's identity reserved.
    // Copied GPU data does not require retaining the model's CPU images.
    _bound: Arc<crate::animation_mesh::BoundMesh>,
    _model: Weak<crate::animation_selected_resources::Model>,
    buffers: (wgpu::Buffer, Option<wgpu::Buffer>),
}

struct InputEntry {
    _vertices: Arc<Vec<SkinVertex>>,
    _model: Weak<crate::animation_selected_resources::Model>,
    inputs: crate::animation_skinning::PreparedSkinInputs,
    bytes: usize,
    used: bool,
}

#[derive(Default)]
pub struct FrameSkinCache {
    values: BTreeMap<Vec<u8>, (wgpu::Buffer, Option<wgpu::Buffer>)>,
    selected_values: BTreeMap<(usize, usize, usize, bool), SelectedEntry>,
    inputs: BTreeMap<(usize, usize, usize), InputEntry>,
    bytes: usize,
    input_limit: Option<u64>,
    input_owner: Weak<()>,
    pub encoded: usize,
    pub reused: usize,
    pub input_uploads: u64,
    /// Actual newly allocated GPU payload in this frame, not resident inputs.
    pub encoded_bytes: u64,
}

fn key(vertices: &[SkinVertex], palette: &[[f32; 16]], original: &[Vertex3D]) -> Vec<u8> {
    let mut key = Vec::new();
    for bytes in [
        bytemuck::cast_slice(vertices),
        bytemuck::cast_slice(palette),
        bytemuck::cast_slice(original),
    ] {
        key.extend_from_slice(&(bytes.len() as u64).to_le_bytes());
        key.extend_from_slice(bytes);
    }
    key
}

impl std::fmt::Debug for FrameSkinCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FrameSkinCache")
            .field("input_entries", &self.inputs.len())
            .field("bytes", &self.bytes)
            .field("input_gpu_bytes", &self.input_gpu_bytes())
            .finish()
    }
}

impl FrameSkinCache {
    pub fn input_gpu_bytes(&self) -> u64 {
        self.inputs.values().map(|v| v.inputs.bytes() as u64).sum()
    }
    pub fn begin_frame(&mut self) {
        self.encoded = 0;
        self.reused = 0;
        self.encoded_bytes = 0;
        for entry in self.inputs.values_mut() {
            entry.used = false;
        }
    }
    pub fn hold_model(&mut self, model: &Arc<crate::animation_selected_resources::Model>) {
        for entry in self.inputs.values_mut() {
            if entry._model.as_ptr() == Arc::as_ptr(model) {
                entry.used = true;
            }
        }
    }
    pub fn input_budget(&mut self, limit: u64) {
        self.input_limit = Some(limit);
        if self.input_gpu_bytes() > limit {
            self.bytes -= self.inputs.values().map(|v| v.bytes).sum::<usize>();
            self.inputs.clear();
        }
    }
    pub fn finish_frame(&mut self, success: bool) {
        self.values.clear();
        self.selected_values.clear();
        self.inputs
            .retain(|_, v| success && v.used && v._model.strong_count() > 0);
        self.bytes = self.inputs.values().map(|v| v.bytes).sum();
    }
    /// Restore invalidates dynamic outputs, not admitted immutable inputs.
    /// Retained payload remains charged until actual eviction or terminal clear.
    pub fn discard_frame(&mut self) {
        self.values.clear();
        self.selected_values.clear();
        self.inputs.retain(|_, v| v._model.strong_count() > 0);
        self.bytes = self.inputs.values().map(|v| v.bytes).sum();
        for entry in self.inputs.values_mut() {
            entry.used = false;
        }
        self.encoded = 0;
        self.reused = 0;
        self.encoded_bytes = 0;
    }
    fn bind_input_owner(&mut self, skinner: &GpuSkinner) {
        if self.input_owner.as_ptr() != Arc::as_ptr(skinner.input_owner()) {
            self.values.clear();
            self.selected_values.clear();
            self.inputs.clear();
            self.bytes = 0;
            // Weak reserves identity against address reuse without owning the
            // pipeline or device. A rebuilt skinner conservatively misses.
            self.input_owner = Arc::downgrade(skinner.input_owner());
        }
    }
    pub fn clear(&mut self) {
        *self = Self::default();
    }
    /// The selected admission path owns both the complete bound input and the
    /// immutable original part. No caller array or public handle can name a hit.
    pub fn encode_selected(
        &mut self,
        skinner: &GpuSkinner,
        device: &wgpu::Device,
        commands: &mut crate::animation_gpu_batch::Batch,
        bound: &Arc<crate::animation_mesh::BoundMesh>,
        model: &Arc<crate::animation_selected_resources::Model>,
        part: usize,
        needs_bounds: bool,
    ) -> Result<(wgpu::Buffer, Option<wgpu::Buffer>), String> {
        self.encode_selected_observed(
            skinner,
            device,
            commands,
            bound,
            model,
            part,
            needs_bounds,
            None,
        )
    }
    pub fn encode_selected_observed(
        &mut self,
        skinner: &GpuSkinner,
        device: &wgpu::Device,
        commands: &mut crate::animation_gpu_batch::Batch,
        bound: &Arc<crate::animation_mesh::BoundMesh>,
        model: &Arc<crate::animation_selected_resources::Model>,
        part: usize,
        needs_bounds: bool,
        mut observation: Option<&mut crate::frame_upload_events::AnimationUpload<'_>>,
    ) -> Result<(wgpu::Buffer, Option<wgpu::Buffer>), String> {
        let original = &model
            .resource()
            .parts
            .get(part)
            .ok_or("Unknown animation part")?
            .vertices;
        self.bind_input_owner(skinner);
        #[cfg(test)]
        let enabled = crate::animation_frame_batch::ENABLED.with(|v| v.get());
        #[cfg(not(test))]
        let enabled = true;
        if !enabled {
            let result = self.encode_observed(
                skinner,
                device,
                commands.encoder(device),
                &bound.vertices,
                &bound.palette,
                original,
                needs_bounds,
                observation,
            )?;
            commands.encoded();
            return Ok(result);
        }
        let key = (
            Arc::as_ptr(bound) as usize,
            Arc::as_ptr(model) as usize,
            part,
            needs_bounds,
        );
        if let Some(entry) = self.selected_values.get(&key) {
            self.reused += 1;
            return Ok(entry.buffers.clone());
        }
        // Distinct poses of the same admitted immutable mesh share only static
        // GPU inputs. Each palette is still validated and encoded independently.
        let input_key = (
            Arc::as_ptr(&bound.vertices) as usize,
            Arc::as_ptr(model) as usize,
            part,
        );
        let cached_inputs = self.inputs.get_mut(&input_key).map(|v| {
            v.used = true;
            v.inputs.clone()
        });
        let inputs = if let Some(inputs) = &cached_inputs {
            inputs.clone()
        } else {
            self.input_uploads += 1;
            skinner.prepare_inputs(
                device,
                &bound.vertices,
                &bound.palette,
                original,
                observation.as_deref_mut(),
            )?
        };
        if cached_inputs.is_none() {
            self.encoded_bytes += inputs.bytes() as u64;
        }
        let (deformed, packed, palette_bytes) = skinner.encode_prepared(
            device,
            commands,
            &inputs,
            &bound.palette,
            needs_bounds,
            observation,
        )?;
        self.encoded_bytes +=
            packed.size() + deformed.as_ref().map_or(0, |v| v.size()) + palette_bytes;
        let bounds = if let Some(deformed) = &deformed {
            let (buffer, bytes) =
                skinner.encode_bounds(device, commands.encoder(device), deformed)?;
            self.encoded_bytes += bytes;
            Some(buffer)
        } else {
            None
        };
        if cached_inputs.is_none() {
            // The weak model reserves its allocation/control block without
            // retaining encoded files, decoded geometry, textures or mip levels.
            let bytes = bound
                .vertices
                .capacity()
                .saturating_mul(std::mem::size_of::<SkinVertex>())
                .saturating_add(
                    std::mem::size_of::<crate::animation_selected_resources::Model>()
                        + 2 * std::mem::size_of::<usize>(),
                )
                .saturating_add(inputs.bytes())
                .saturating_add(std::mem::size_of::<InputEntry>() + 256);
            if self.values.len() + self.selected_values.len() + self.inputs.len() < 256
                && bytes <= 64 * 1024 * 1024 - self.bytes
                && self.input_gpu_bytes().saturating_add(inputs.bytes() as u64)
                    <= self.input_limit.unwrap_or(u64::MAX)
            {
                self.bytes += bytes;
                self.inputs.insert(
                    input_key,
                    InputEntry {
                        _vertices: Arc::clone(&bound.vertices),
                        _model: Arc::downgrade(model),
                        inputs,
                        bytes,
                        used: true,
                    },
                );
            }
        }
        self.encoded += 1;
        let bytes = bound.vertices.capacity().saturating_mul(std::mem::size_of::<SkinVertex>())
            .saturating_add(bound.palette.capacity().saturating_mul(64))
            .saturating_add(bound.bone_ids.capacity().saturating_mul(std::mem::size_of::<String>()))
            .saturating_add(bound.bone_ids.iter().map(String::capacity).sum::<usize>())
            // Budget actual retained data; the resource owner budgets model pixels.
            .saturating_add(std::mem::size_of::<crate::animation_selected_resources::Model>() + 2 * std::mem::size_of::<usize>())
            .saturating_add(packed.size() as usize)
            .saturating_add(bounds.as_ref().map_or(0, |v| v.size() as usize))
            .saturating_add(std::mem::size_of::<SelectedEntry>() + 256);
        if self.values.len() + self.selected_values.len() + self.inputs.len() < 256
            && bytes <= 64 * 1024 * 1024 - self.bytes
        {
            self.bytes += bytes;
            self.selected_values.insert(
                key,
                SelectedEntry {
                    _bound: Arc::clone(bound),
                    _model: Arc::downgrade(model),
                    buffers: (packed.clone(), bounds.clone()),
                },
            );
        }
        Ok((packed, bounds))
    }
    pub fn encode(
        &mut self,
        skinner: &GpuSkinner,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        vertices: &[SkinVertex],
        palette: &[[f32; 16]],
        original: &[Vertex3D],
        needs_bounds: bool,
    ) -> Result<(wgpu::Buffer, Option<wgpu::Buffer>), String> {
        self.encode_observed(
            skinner,
            device,
            encoder,
            vertices,
            palette,
            original,
            needs_bounds,
            None,
        )
    }
    fn encode_observed(
        &mut self,
        skinner: &GpuSkinner,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        vertices: &[SkinVertex],
        palette: &[[f32; 16]],
        original: &[Vertex3D],
        needs_bounds: bool,
        mut observation: Option<&mut crate::frame_upload_events::AnimationUpload<'_>>,
    ) -> Result<(wgpu::Buffer, Option<wgpu::Buffer>), String> {
        self.bind_input_owner(skinner);
        #[cfg(test)]
        let enabled = crate::animation_frame_batch::ENABLED.with(|v| v.get());
        #[cfg(not(test))]
        let enabled = true;
        let mut input = key(vertices, palette, original);
        input.push(u8::from(needs_bounds));
        if enabled && let Some(buffers) = self.values.get(&input) {
            self.reused += 1;
            return Ok(buffers.clone());
        }
        let deformed = skinner.encode_observed(
            device,
            encoder,
            vertices,
            palette,
            observation.as_deref_mut(),
        )?;
        let packed = skinner.encode_render_vertices_observed(
            device,
            encoder,
            &deformed,
            original,
            observation,
        )?;
        self.encoded_bytes += (std::mem::size_of_val(vertices)
            + std::mem::size_of_val(palette)
            + std::mem::size_of_val(original)) as u64
            + deformed.size()
            + packed.size();
        let bounds = if needs_bounds {
            let (buffer, bytes) = skinner.encode_bounds(device, encoder, &deformed)?;
            self.encoded_bytes += bytes;
            Some(buffer)
        } else {
            None
        };
        self.encoded += 1;
        let bytes = input.len() as u64 + packed.size() + bounds.as_ref().map_or(0, |v| v.size());
        if enabled
            && self.values.len() + self.selected_values.len() + self.inputs.len() < 256
            && bytes <= 64 * 1024 * 1024 - self.bytes as u64
        {
            self.bytes += bytes as usize;
            self.values.insert(input, (packed.clone(), bounds.clone()));
        }
        Ok((packed, bounds))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytemuck::Zeroable;
    #[test]
    fn identity_includes_weights_palette_and_original_attributes() {
        let mut skin = [SkinVertex::zeroed()];
        let mut palette = [[0.0; 16]];
        let mut original = [Vertex3D::zeroed()];
        let baseline = key(&skin, &palette, &original);
        palette[0][12] = 1.0;
        assert_ne!(baseline, key(&skin, &palette, &original));
        palette[0][12] = 0.0;
        skin[0].weights0[0] = 1.0;
        assert_ne!(baseline, key(&skin, &palette, &original));
        skin[0].weights0[0] = 0.0;
        original[0].uv[0] = 1.0;
        assert_ne!(baseline, key(&skin, &palette, &original));
    }
}

/// Extends the original actual-device case without changing its identity or ignore.
#[cfg(test)]
pub fn verify_selected_owned_inputs(root: &std::path::Path, output: &std::path::Path) {
    use crate::{animation_mesh::BoundMesh, animation_selected_resources::Resources};
    use sha2::{Digest, Sha256};
    fn read(renderer: &crate::Renderer, source: &wgpu::Buffer) -> Vec<u8> {
        let staging = renderer
            .graphics
            .device
            .create_buffer(&wgpu::BufferDescriptor {
                label: Some("selected-skin-parity-readback"),
                size: source.size(),
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
        let mut encoder = renderer
            .graphics
            .device
            .create_command_encoder(&Default::default());
        encoder.copy_buffer_to_buffer(source, 0, &staging, 0, source.size());
        renderer.graphics.queue.submit(Some(encoder.finish()));
        let (sender, receiver) = std::sync::mpsc::channel();
        staging
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                sender.send(result).unwrap();
            });
        renderer
            .graphics
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .unwrap();
        receiver
            .recv_timeout(std::time::Duration::from_secs(10))
            .unwrap()
            .unwrap();
        let bytes = staging.slice(..).get_mapped_range().unwrap().to_vec();
        staging.unmap();
        bytes
    }
    let hash = format!(
        "{:x}",
        Sha256::digest(std::fs::read(root.join("part-0.glb")).unwrap())
    );
    let mut resources = Resources::default();
    let model = resources.model(root, "part-0.glb", &hash).unwrap();
    let original = &model.resource().parts[0].vertices;
    let make_bound = |translation: f32| {
        Arc::new(BoundMesh {
            vertices: Arc::new(
                original
                    .iter()
                    .map(|vertex| SkinVertex {
                        position: [
                            vertex.position[0],
                            vertex.position[1],
                            vertex.position[2],
                            1.,
                        ],
                        normal: [0., 1., 0., 0.],
                        tangent: [1., 0., 0., 1.],
                        outline_normal: [0., 1., 0., 0.],
                        joints0: [0; 4],
                        joints1: [0; 4],
                        weights0: [1., 0., 0., 0.],
                        weights1: [0.; 4],
                    })
                    .collect(),
            ),
            palette: vec![
                glam::Mat4::from_translation(glam::vec3(translation, 0., 0.)).to_cols_array(),
            ],
            bone_ids: Arc::new(vec!["bone:root".into()]),
            source_bounds: None,
        })
    };
    let mut bound = make_bound(0.25);
    let renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
    let skinner = GpuSkinner::new(&renderer.graphics.device);
    let mut cache = FrameSkinCache::default();
    let mut reference = FrameSkinCache::default();
    let mut comparisons = 0;
    let mut commands = crate::animation_gpu_batch::Batch::default();
    for needs_bounds in [false, true] {
        let mut encoder = renderer
            .graphics
            .device
            .create_command_encoder(&Default::default());
        let allocated_before = cache.encoded_bytes;
        let uploads_before = cache.input_uploads;
        let selected = cache
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &bound,
                &model,
                0,
                needs_bounds,
            )
            .unwrap();
        let mut count = bound.vertices.len() as u64;
        let mut bounds_bytes = 0;
        loop {
            count = count.div_ceil(64);
            bounds_bytes += count * 32;
            if count == 1 {
                break;
            }
        }
        let expected_bytes = selected.0.size()
            + 64 * 1024
            + if needs_bounds {
                bound.vertices.len() as u64 * 64 + bounds_bytes
            } else {
                0
            }
            + if cache.input_uploads != uploads_before {
                bound.vertices.len() as u64 * 128 + original.len() as u64 * 60
            } else {
                0
            };
        assert_eq!(cache.encoded_bytes - allocated_before, expected_bytes);
        let repeated = cache
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &Arc::clone(&bound),
                &Arc::clone(&model),
                0,
                needs_bounds,
            )
            .unwrap();
        assert_eq!(
            cache.encoded_bytes - allocated_before,
            expected_bytes,
            "cache hits allocate no new payload"
        );
        let exact = reference
            .encode(
                &skinner,
                &renderer.graphics.device,
                &mut encoder,
                &bound.vertices,
                &bound.palette,
                original,
                needs_bounds,
            )
            .unwrap();
        assert_eq!(selected.0, repeated.0);
        assert_eq!(selected.1, repeated.1);
        commands.submit(&renderer.graphics.queue);
        renderer.graphics.queue.submit(Some(encoder.finish()));
        assert_eq!(read(&renderer, &selected.0), read(&renderer, &exact.0));
        if let (Some(selected), Some(exact)) = (&selected.1, &exact.1) {
            assert_eq!(read(&renderer, selected), read(&renderer, exact));
        }
        comparisons += 1;
    }
    assert_eq!((cache.encoded, cache.reused), (2, 2));
    assert!(Arc::get_mut(&mut bound).is_none());
    // A changed pose owner, even equal-valued owners, and a fresh model must miss.
    let mut another_resources = Resources::default();
    let another_model = another_resources.model(root, "part-0.glb", &hash).unwrap();
    let changed = make_bound(0.5);
    let equal = make_bound(0.25);
    let mut encoder = renderer
        .graphics
        .device
        .create_command_encoder(&Default::default());
    for (input, owner) in [
        (&changed, &model),
        (&equal, &model),
        (&bound, &another_model),
    ] {
        let selected = cache
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                input,
                owner,
                0,
                false,
            )
            .unwrap();
        let exact = reference
            .encode(
                &skinner,
                &renderer.graphics.device,
                &mut encoder,
                &input.vertices,
                &input.palette,
                &owner.resource().parts[0].vertices,
                false,
            )
            .unwrap();
        commands.submit(&renderer.graphics.queue);
        renderer.graphics.queue.submit(Some(encoder.finish()));
        assert_eq!(read(&renderer, &selected.0), read(&renderer, &exact.0));
        encoder = renderer
            .graphics
            .device
            .create_command_encoder(&Default::default());
        comparisons += 1;
    }
    assert_eq!((cache.encoded, cache.reused), (5, 2));
    let successes = cache.encoded;
    for bad_kind in 0..4 {
        let mut bad = make_bound(0.25);
        let input = Arc::get_mut(&mut bad).unwrap();
        match bad_kind {
            0 => input.palette.clear(),
            1 => input.palette[0][0] = f32::NAN,
            2 => Arc::make_mut(&mut input.vertices)[0].weights0[0] = 0.,
            _ => Arc::make_mut(&mut input.vertices)[0].position[0] = f32::INFINITY,
        }
        let selected = cache
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &bad,
                &model,
                0,
                false,
            )
            .err()
            .unwrap();
        let exact = reference
            .encode(
                &skinner,
                &renderer.graphics.device,
                &mut encoder,
                &bad.vertices,
                &bad.palette,
                original,
                false,
            )
            .err()
            .unwrap();
        assert_eq!(selected, exact);
    }
    assert!(
        cache
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &bound,
                &model,
                usize::MAX,
                false
            )
            .is_err()
    );
    assert_eq!(cache.encoded, successes);
    assert_eq!(cache.selected_values.len(), 5);
    // Different poses share immutable GPU inputs, never their dynamic outputs.
    let mut shared = FrameSkinCache::default();
    let mut outputs = Vec::new();
    for translation in [0.25, 0.75] {
        let pose = Arc::new(BoundMesh {
            vertices: Arc::clone(&bound.vertices),
            palette: vec![
                glam::Mat4::from_translation(glam::vec3(translation, 0., 0.)).to_cols_array(),
            ],
            bone_ids: Arc::clone(&bound.bone_ids),
            source_bounds: bound.source_bounds,
        });
        let selected = shared
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &pose,
                &model,
                0,
                false,
            )
            .unwrap();
        let exact = reference
            .encode(
                &skinner,
                &renderer.graphics.device,
                &mut encoder,
                &pose.vertices,
                &pose.palette,
                original,
                false,
            )
            .unwrap();
        commands.submit(&renderer.graphics.queue);
        renderer.graphics.queue.submit(Some(encoder.finish()));
        let bytes = read(&renderer, &selected.0);
        assert_eq!(bytes, read(&renderer, &exact.0));
        outputs.push(bytes);
        encoder = renderer
            .graphics
            .device
            .create_command_encoder(&Default::default());
        comparisons += 1;
    }
    assert_ne!(outputs[0], outputs[1]);
    assert_eq!(shared.inputs.len(), 1);
    assert_eq!(shared.selected_values.len(), 2);
    for palette in [Vec::new(), vec![[f32::NAN; 16]]] {
        let bad = Arc::new(BoundMesh {
            vertices: Arc::clone(&bound.vertices),
            palette,
            bone_ids: Arc::clone(&bound.bone_ids),
            source_bounds: bound.source_bounds,
        });
        assert!(
            shared
                .encode_selected(
                    &skinner,
                    &renderer.graphics.device,
                    &mut commands,
                    &bad,
                    &model,
                    0,
                    false
                )
                .is_err()
        );
    }
    assert_eq!(shared.encoded, 2);
    drop(shared);
    // Cross-frame lifetime retains only immutable inputs, with a fresh palette
    // and deformation every frame. Exercise the same boundary the scene owns.
    let mut across = FrameSkinCache::default();
    for (frame, translation) in [0.25, 0.75].into_iter().enumerate() {
        across.begin_frame();
        across.input_budget(64 * 1024 * 1024);
        let pose = Arc::new(BoundMesh {
            vertices: Arc::clone(&bound.vertices),
            palette: vec![
                glam::Mat4::from_translation(glam::vec3(translation, 0., 0.)).to_cols_array(),
            ],
            bone_ids: Arc::clone(&bound.bone_ids),
            source_bounds: bound.source_bounds,
        });
        let actual = across
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &pose,
                &model,
                0,
                false,
            )
            .unwrap();
        let exact = reference
            .encode(
                &skinner,
                &renderer.graphics.device,
                &mut encoder,
                &pose.vertices,
                &pose.palette,
                original,
                false,
            )
            .unwrap();
        commands.submit(&renderer.graphics.queue);
        renderer.graphics.queue.submit(Some(encoder.finish()));
        assert_eq!(read(&renderer, &actual.0), read(&renderer, &exact.0));
        assert_eq!(
            across.input_uploads, 1,
            "frame {frame} must reuse immutable uploads"
        );
        across.finish_frame(true);
        assert!(across.values.is_empty() && across.selected_values.is_empty());
        assert_eq!(across.inputs.len(), 1);
        encoder = renderer
            .graphics
            .device
            .create_command_encoder(&Default::default());
        comparisons += 1;
    }
    across.begin_frame();
    across.hold_model(&model);
    across.finish_frame(true);
    assert_eq!(across.inputs.len(), 1); // Held cadence still references the model.
    across.begin_frame();
    across.finish_frame(true);
    assert_eq!(across.input_gpu_bytes(), 0); // No referencing draw: immediate release.
    across.begin_frame();
    across.input_budget(0);
    let transient = across
        .encode_selected(
            &skinner,
            &renderer.graphics.device,
            &mut commands,
            &bound,
            &model,
            0,
            false,
        )
        .unwrap();
    let expected = reference
        .encode(
            &skinner,
            &renderer.graphics.device,
            &mut encoder,
            &bound.vertices,
            &bound.palette,
            original,
            false,
        )
        .unwrap();
    commands.submit(&renderer.graphics.queue);
    renderer.graphics.queue.submit(Some(encoder.finish()));
    assert_eq!(read(&renderer, &transient.0), read(&renderer, &expected.0));
    assert!(across.inputs.is_empty());
    across.finish_frame(true);
    encoder = renderer
        .graphics
        .device
        .create_command_encoder(&Default::default());
    across.begin_frame();
    across.input_budget(64 * 1024 * 1024);
    across
        .encode_selected(
            &skinner,
            &renderer.graphics.device,
            &mut commands,
            &bound,
            &model,
            0,
            false,
        )
        .unwrap();
    assert_eq!(across.inputs.len(), 1);
    let invalid = Arc::new(BoundMesh {
        vertices: Arc::clone(&bound.vertices),
        palette: Vec::new(),
        bone_ids: Arc::clone(&bound.bone_ids),
        source_bounds: bound.source_bounds,
    });
    assert!(
        across
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &invalid,
                &model,
                0,
                false
            )
            .is_err()
    );
    across.finish_frame(false);
    assert_eq!(across.bytes, 0);
    assert!(across.selected_values.is_empty());
    encoder = renderer
        .graphics
        .device
        .create_command_encoder(&Default::default());
    // Entry and retained-byte exhaustion preserve successful uncached computation.
    for entries_full in [false, true] {
        let mut full = FrameSkinCache::default();
        if entries_full {
            let buffer = renderer
                .graphics
                .device
                .create_buffer(&wgpu::BufferDescriptor {
                    label: None,
                    size: 4,
                    usage: wgpu::BufferUsages::VERTEX,
                    mapped_at_creation: false,
                });
            for id in 0u32..256 {
                full.values
                    .insert(id.to_le_bytes().to_vec(), (buffer.clone(), None));
            }
        } else {
            full.bytes = 64 * 1024 * 1024;
        }
        let a = full
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &bound,
                &model,
                0,
                false,
            )
            .unwrap();
        let b = full
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &bound,
                &model,
                0,
                false,
            )
            .unwrap();
        assert_ne!(a.0, b.0);
        assert_eq!((full.encoded, full.reused), (2, 0));
        assert!(full.selected_values.is_empty());
        assert!(full.inputs.is_empty());
    }
    commands.submit(&renderer.graphics.queue);
    renderer.graphics.queue.submit(Some(encoder.finish()));
    // Real decoded pixels may exceed the frame scratch budget while the skin
    // inputs fit comfortably. They belong to the model resource domain.
    {
        use image::ImageEncoder;
        let raw = std::fs::read(root.join("part-0.glb")).unwrap();
        let json_len = u32::from_le_bytes(raw[12..16].try_into().unwrap()) as usize;
        let mut doc: serde_json::Value = serde_json::from_slice(&raw[20..20 + json_len]).unwrap();
        let binary_len = doc["buffers"][0]["byteLength"].as_u64().unwrap() as usize;
        let mut binary = raw[28 + json_len..28 + json_len + binary_len].to_vec();
        while binary.len() % 4 != 0 {
            binary.push(0);
        }
        let mut png = Vec::new();
        image::codecs::png::PngEncoder::new(&mut png)
            .write_image(
                &vec![128; 4096 * 4096],
                4096,
                4096,
                image::ExtendedColorType::L8,
            )
            .unwrap();
        let image_view = doc["bufferViews"].as_array().unwrap().len();
        doc["bufferViews"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({
                "buffer":0,"byteOffset":binary.len(),"byteLength":png.len()
            }));
        binary.extend_from_slice(&png);
        doc["buffers"][0]["byteLength"] = binary.len().into();
        if doc["images"].is_null() {
            doc["images"] = serde_json::json!([]);
        }
        doc["images"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"bufferView":image_view,"mimeType":"image/png"}));
        let raw = crate::static_glb::tests::glb(&doc, &binary);
        std::fs::write(output.join("skin-image-owner.glb"), &raw).unwrap();
        let digest = format!("{:x}", Sha256::digest(&raw));
        let mut owner = Resources::default();
        let large = owner
            .model(output, "skin-image-owner.glb", &digest)
            .unwrap();
        let model_bytes = large.bytes().len() + large.allocation_bytes();
        assert!(model_bytes > 64 * 1024 * 1024);
        let weak_large = Arc::downgrade(&large);
        let mut cached = FrameSkinCache::default();
        let mut encoder = renderer
            .graphics
            .device
            .create_command_encoder(&Default::default());
        let a = cached
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &bound,
                &large,
                0,
                false,
            )
            .unwrap();
        let b = cached
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &bound,
                &large,
                0,
                false,
            )
            .unwrap();
        assert_eq!(a.0, b.0);
        assert_eq!((cached.encoded, cached.reused), (1, 1));
        assert_eq!(cached.inputs.len(), 1);
        assert!(cached.bytes < 64 * 1024 * 1024);
        drop(large);
        drop(owner);
        assert!(weak_large.upgrade().is_none());
        let mut fresh_owner = Resources::default();
        let fresh = fresh_owner
            .model(output, "skin-image-owner.glb", &digest)
            .unwrap();
        assert_ne!(weak_large.as_ptr(), Arc::as_ptr(&fresh));
        let fresh_result = cached
            .encode_selected(
                &skinner,
                &renderer.graphics.device,
                &mut commands,
                &bound,
                &fresh,
                0,
                false,
            )
            .unwrap();
        assert_ne!(a.0, fresh_result.0);
        let mut exact = FrameSkinCache::default();
        let expected = exact
            .encode(
                &skinner,
                &renderer.graphics.device,
                &mut encoder,
                &bound.vertices,
                &bound.palette,
                &fresh.resource().parts[0].vertices,
                false,
            )
            .unwrap();
        commands.submit(&renderer.graphics.queue);
        renderer.graphics.queue.submit(Some(encoder.finish()));
        assert_eq!(read(&renderer, &a.0), read(&renderer, &expected.0));
        assert_eq!(
            read(&renderer, &fresh_result.0),
            read(&renderer, &expected.0)
        );
        std::fs::write(output.join("skin-image-owner.json"), serde_json::to_vec_pretty(&serde_json::json!({
            "result":"PASS", "modelRetainedBytes":model_bytes, "frameRetainedBytes":cached.bytes,
            "frameBudgetBytes":64*1024*1024, "sameInputReused":true, "newModelMiss":true,
            "modelPayloadReleasedBeforeFrame":true, "actualGpuPixelDataEqual":true
        })).unwrap()).unwrap();
        cached.finish_frame(true);
        assert_eq!(cached.inputs.len(), 1); // The expired model's inputs are gone.
        drop(fresh);
        drop(fresh_owner);
        cached.finish_frame(true);
        assert_eq!(cached.input_gpu_bytes(), 0);
    }
    let weak_bound = Arc::downgrade(&bound);
    let weak_model = Arc::downgrade(&model);
    drop(resources);
    drop(another_resources);
    drop(changed);
    drop(equal);
    drop(another_model);
    drop(bound);
    drop(model);
    assert!(weak_bound.upgrade().is_some());
    // Frame GPU data keeps its own inputs; only the model identity allocation
    // remains reserved after the resource domain releases the model.
    assert!(weak_model.upgrade().is_none());
    drop(cache);
    assert!(weak_bound.upgrade().is_none());
    assert!(weak_model.upgrade().is_none());
    std::fs::write(
        output.join("selected-owned-skin-parity.json"),
        serde_json::to_vec_pretty(&serde_json::json!({
            "result": "PASS", "actualGpuComparisons": comparisons,
            "exactGpuBounds": true, "invalidInputsRejected": 5,
            "firstValidationPreserved": true, "arcOwnersImmutableWhileCached": true,
            "entryAndBytePressureUncached": true, "frameOwnersReleased": true,
            "distinctPoseInputsShared": true, "dynamicPaletteFailureOnHit": true,
            "originalCaseIdentityAndIgnorePreserved": true,
            "performanceQualification": "NOT_RUN"
        }))
        .unwrap(),
    )
    .unwrap();
}

#[cfg(test)]
#[path = "animation_frame_skin_restore_tests.rs"]
mod restore_tests;
