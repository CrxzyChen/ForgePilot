//! Private bounded double-buffered GPU ownership. Ordinary window installation is separate.
#![allow(dead_code)] // Construction is staged; no ordinary host capability is granted here.
use crate::{
    native_controller_palette::{Frame, Plan},
    native_controller_resources::Verified,
};
use serde_json::Value;
use std::{
    future::Future,
    pin::Pin,
    sync::mpsc,
    task::{Context, Poll, Waker},
    time::Instant,
};
use wgpu::util::DeviceExt;
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_RESIDENCY_INVALID".into()
}
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct Identity {
    session: String,
    revision: String,
    scene: String,
}
impl Identity {
    pub fn retained_bytes(&self) -> usize {
        std::mem::size_of::<Self>()
            + self.session.capacity()
            + self.revision.capacity()
            + self.scene.capacity()
    }
    pub fn revision(&self) -> &str {
        &self.revision
    }
    pub fn from_snapshot(snapshot: &Value, revision: &str, frame: &Frame) -> Result<Self, String> {
        let observation = &snapshot["payload"]["controller"]["observation"];
        let session = snapshot["sessionId"].as_str().ok_or_else(invalid)?;
        let scene = snapshot["payload"]["activeSceneId"]
            .as_str()
            .ok_or_else(invalid)?;
        let context = matches!(
            (
                snapshot["payload"]["controller"]["version"].as_str(),
                observation["version"].as_str()
            ),
            (
                Some("native-controller-render/1"),
                Some("native-animation-pose-observation/1")
            ) | (
                Some("native-controller-frame/1"),
                Some("native-controller-frame-context/1")
            )
        );
        if snapshot["kind"] != "render.snapshot"
            || snapshot["protocolVersion"] != "3.0.0-preview.1"
            || !session.starts_with("session:")
            || !context
            || !ai_game_core::canonical_semantic_id(session)
            || !ai_game_core::canonical_semantic_id(scene)
            || revision.is_empty()
            || revision.len() > 256
            || snapshot["tick"].as_u64() != Some(frame.tick())
            || observation["session"] != session
            || observation["revision"] != revision
            || observation["tick"] != snapshot["tick"]
        {
            return Err(invalid());
        }
        Ok(Self {
            session: session.into(),
            revision: revision.into(),
            scene: scene.into(),
        })
    }
}
#[derive(Clone, Copy, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub cold_vertex_uploads: u64,
    pub cold_delta_uploads: u64,
    pub cold_attribute_uploads: u64,
    pub palette_updates: u64,
    pub weight_updates: u64,
    pub part_deformations: u64,
    pub native_packs: u64,
    pub publications: u64,
    pub holds: u64,
    pub hot_vertex_uploads: u64,
    pub gpu_payload_bytes: u64,
    pub compact_readback_bytes: u64,
}
struct Output {
    deformed: wgpu::Buffer,
    native: wgpu::Buffer,
    skin_group: wgpu::BindGroup,
    pack_group: wgpu::BindGroup,
}
struct Slot {
    palettes: Vec<Vec<wgpu::Buffer>>,
    weights: Vec<wgpu::Buffer>,
    outputs: Vec<Output>,
}
type ErrorFuture = Pin<Box<dyn Future<Output = Option<wgpu::Error>> + Send>>;
struct Pending {
    slots: Vec<usize>,
    updated: Vec<bool>,
    identity: Identity,
    frame: Frame,
    ready: mpsc::Receiver<Result<(), wgpu::BufferAsyncError>>,
    errors: Vec<ErrorFuture>,
    deadline: Instant,
    profile: Option<crate::render_timeline::GpuWait>,
}
struct Published {
    slots: Vec<usize>,
    identity: Identity,
    frame: Frame,
    bounds: Vec<[f32; 6]>,
}
pub struct Resident {
    plan: Plan,
    parts: usize,
    corners: usize,
    skin: wgpu::ComputePipeline,
    pack: wgpu::ComputePipeline,
    slots: [Slot; 2],
    part_status: Vec<wgpu::Buffer>,
    readback: wgpu::Buffer,
    pending: Option<Pending>,
    published: Option<Published>,
    failed: bool,
    pub work: Work,
}
pub enum Submission {
    Pending,
    Held,
}
impl Resident {
    /// Revoke consumption without waiting for submitted GPU commands. Queue
    /// order protects subsequent writes; a late map callback has no receiver.
    pub fn retire_pending(&mut self) {
        if self.pending.take().is_some() {
            self.readback.unmap();
        }
    }
    pub fn deadline(&self) -> Option<Instant> {
        self.pending.as_ref().map(|p| p.deadline)
    }
    pub fn expire_pending(&mut self, now: Instant) -> Result<(), String> {
        if self.failed {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED".into());
        }
        if crate::native_gpu_candidate_deadline::expired(self.deadline(), now) {
            self.failed = true;
            self.pending = None;
            // Cancels a pending map or releases a completed unconsumed map.
            // Its late callback owns only a dropped receiver, never publication.
            self.readback.unmap();
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_TIMEOUT".into());
        }
        Ok(())
    }
    pub fn part_count(&self) -> usize {
        self.parts
    }
    pub fn published_tick(&self) -> Option<u64> {
        self.published.as_ref().map(|p| p.frame.tick())
    }
    /// Cold template only: the consumer replaces this buffer after validated publication.
    pub fn material_geometry(&self, part: usize) -> Result<wgpu::Buffer, String> {
        if self.failed || self.pending.is_some() || self.published.is_some() || part >= self.parts {
            return Err(invalid());
        }
        Ok(self.slots[0].outputs[part].native.clone())
    }
    pub fn new(
        device: &wgpu::Device,
        version: &Verified,
        gpu_allowance: u64,
    ) -> Result<Self, String> {
        Self::new_upload_observed(device, version, gpu_allowance, None)
    }
    pub fn new_upload_observed(
        device: &wgpu::Device,
        version: &Verified,
        gpu_allowance: u64,
        mut uploads: Option<&mut crate::controller_upload_events::Capture>,
    ) -> Result<Self, String> {
        let actors = version.palette.actor_count();
        let groups = version.palette.group_count();
        let parts = version.palette.part_count();
        let rows = actors * parts;
        if actors == 0
            || actors > 32
            || groups == 0
            || groups > parts
            || !matches!(parts, 1 | 4)
            || version.models.len() != parts
            || version.skinned_inputs.len() != parts
            || std::mem::size_of::<crate::gpu_wgpu::drawing::Vertex3D>() != 60
        {
            return Err(invalid());
        }
        let corners = 1536 / parts;
        for part in 0..parts {
            if version.models[part].resource().parts.len() != 1
                || version.models[part].resource().parts[0].vertices.len() != corners
                || version.skinned_inputs[part].len() != corners
            {
                return Err(invalid());
            }
            version.gpu_morph.range_bytes(part * corners, corners)?;
        }
        let status_bytes = (16 + rows * 32) as u64;
        let gpu_bytes = 1536 * (128 + 96 + 60)
            + 144
            + rows * 16
            + 2 * (rows * corners * (64 + 60) + actors * groups * 1024 + actors * 16)
            + rows * 48
            + status_bytes as usize;
        if gpu_bytes as u64 > gpu_allowance.min(256 * 1024 * 1024) {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_GPU_BUDGET".into());
        }
        if status_bytes * 2 > 16 * 1024 * 1024 {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_STAGING_BUDGET".into());
        }
        let oom = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let validation = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let pipeline = |label, code: &'static str| {
            let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(label),
                source: wgpu::ShaderSource::Wgsl(code.into()),
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: None,
                module: &shader,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        let skin = pipeline(
            "controller-resident-morph-skin",
            include_str!("../native-controller-morph-skin.wgsl"),
        );
        let pack = pipeline(
            "controller-resident-validate-pack",
            include_str!("../native-controller-validate-pack.wgsl"),
        );
        let mut init =
            |label, category, bytes: &[u8], usage, instance: Option<&str>, parts: &[usize]| {
                let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some(label),
                    contents: bytes,
                    usage,
                });
                if let Some(capture) = uploads.as_deref_mut() {
                    capture.record(category, "buffer-initialize", bytes.len(), instance, parts);
                }
                buffer
            };
        let empty = |label, size, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size,
                usage,
                mapped_at_creation: false,
            })
        };
        let transform = init(
            "controller-resident-transform",
            "controller-transform",
            version.gpu_morph.transform_bytes(),
            wgpu::BufferUsages::UNIFORM,
            None,
            &[],
        );
        let vertices = version
            .skinned_inputs
            .iter()
            .enumerate()
            .map(|(p, v)| {
                init(
                    "controller-resident-input",
                    "controller-skin-input",
                    bytemuck::cast_slice(v),
                    wgpu::BufferUsages::STORAGE,
                    None,
                    &[p],
                )
            })
            .collect::<Vec<_>>();
        let deltas = (0..parts)
            .map(|p| {
                version
                    .gpu_morph
                    .range_bytes(p * corners, corners)
                    .map(|v| {
                        init(
                            "controller-resident-deltas",
                            "controller-morph-deltas",
                            v,
                            wgpu::BufferUsages::STORAGE,
                            None,
                            &[p],
                        )
                    })
            })
            .collect::<Result<Vec<_>, _>>()?;
        let attributes = version
            .models
            .iter()
            .enumerate()
            .map(|(p, m)| {
                init(
                    "controller-resident-attributes",
                    "controller-vertex-attributes",
                    bytemuck::cast_slice(&m.resource().parts[0].vertices),
                    wgpu::BufferUsages::STORAGE,
                    None,
                    &[p],
                )
            })
            .collect::<Vec<_>>();
        // Each part has a single local status row. Sharing one writable status
        // buffer made otherwise independent dispatches require write barriers.
        let row_ids = (0..rows)
            .map(|r| {
                init(
                    "controller-resident-local-status-row",
                    "controller-dispatch-parameters",
                    bytemuck::cast_slice(&[0u32, 0, 0, 0]),
                    wgpu::BufferUsages::UNIFORM,
                    version.palette.actor_id(r / parts).ok(),
                    &[r % parts],
                )
            })
            .collect::<Vec<_>>();
        let part_status = (0..rows)
            .map(|_| {
                empty(
                    "controller-resident-part-status",
                    48,
                    wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
                )
            })
            .collect::<Vec<_>>();
        let readback = empty(
            "controller-resident-status-readback",
            status_bytes,
            wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        );
        let mut slots = Vec::new();
        for _ in 0..2 {
            let palettes = (0..actors)
                .map(|_| {
                    (0..groups)
                        .map(|_| {
                            empty(
                                "controller-resident-palette",
                                1024,
                                wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
                            )
                        })
                        .collect::<Vec<_>>()
                })
                .collect::<Vec<_>>();
            let weights = (0..actors)
                .map(|_| {
                    empty(
                        "controller-resident-weights",
                        16,
                        wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                    )
                })
                .collect::<Vec<_>>();
            let mut outputs = Vec::new();
            for actor in 0..actors {
                for part in 0..parts {
                    let row = actor * parts + part;
                    let deformed = empty(
                        "controller-resident-candidate-deformed",
                        (corners * 64) as u64,
                        wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
                    );
                    let native = empty(
                        "controller-resident-candidate-native",
                        (corners * 60) as u64,
                        wgpu::BufferUsages::STORAGE
                            | wgpu::BufferUsages::VERTEX
                            | wgpu::BufferUsages::COPY_SRC,
                    );
                    let skin_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("controller-resident-skin-part"),
                        layout: &skin.get_bind_group_layout(0),
                        entries: &[
                            wgpu::BindGroupEntry {
                                binding: 0,
                                resource: vertices[part].as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 1,
                                resource: deltas[part].as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 2,
                                resource: palettes[actor][version.palette.skin_group(part)?]
                                    .as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 3,
                                resource: deformed.as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 4,
                                resource: transform.as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 5,
                                resource: weights[actor].as_entire_binding(),
                            },
                        ],
                    });
                    let pack_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("controller-resident-pack-part"),
                        layout: &pack.get_bind_group_layout(0),
                        entries: &[
                            wgpu::BindGroupEntry {
                                binding: 0,
                                resource: deformed.as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 1,
                                resource: attributes[part].as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 2,
                                resource: native.as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 3,
                                resource: part_status[row].as_entire_binding(),
                            },
                            wgpu::BindGroupEntry {
                                binding: 4,
                                resource: row_ids[row].as_entire_binding(),
                            },
                        ],
                    });
                    outputs.push(Output {
                        deformed,
                        native,
                        skin_group,
                        pack_group,
                    });
                }
            }
            slots.push(Slot {
                palettes,
                weights,
                outputs,
            });
        }
        for error in [
            pollster::block_on(validation.pop()),
            pollster::block_on(oom.pop()),
        ] {
            if let Some(e) = error {
                return Err(format!("NATIVE_CONTROLLER_PLAYER_RESIDENCY_DEVICE:{e}"));
            }
        }
        Ok(Self {
            plan: version.palette.clone(),
            parts,
            corners,
            skin,
            pack,
            slots: slots.try_into().map_err(|_| invalid())?,
            part_status,
            readback,
            pending: None,
            published: None,
            failed: false,
            work: Work {
                cold_vertex_uploads: parts as u64,
                cold_delta_uploads: parts as u64,
                cold_attribute_uploads: parts as u64,
                gpu_payload_bytes: gpu_bytes as u64,
                compact_readback_bytes: status_bytes,
                ..Work::default()
            },
        })
    }
    pub fn submit(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        identity: Identity,
        frame: &Frame,
    ) -> Result<Submission, String> {
        self.submit_selected(
            device,
            queue,
            identity,
            frame,
            &vec![true; self.plan.actor_count()],
        )
    }
    /// Internal actor decisions only. Cold identity changes require a complete fresh publication.
    pub fn submit_selected(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        identity: Identity,
        frame: &Frame,
        selected: &[bool],
    ) -> Result<Submission, String> {
        self.submit_selected_observed(device, queue, identity, frame, selected, None)
    }
    pub fn submit_selected_observed(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        identity: Identity,
        frame: &Frame,
        selected: &[bool],
        observation: Option<crate::controller_gpu_diagnostics::Context<'_>>,
    ) -> Result<Submission, String> {
        self.submit_upload_observed(device, queue, identity, frame, selected, observation, None)
    }
    pub fn submit_upload_observed(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        identity: Identity,
        frame: &Frame,
        selected: &[bool],
        mut observation: Option<crate::controller_gpu_diagnostics::Context<'_>>,
        mut uploads: Option<&mut crate::controller_upload_events::Capture>,
    ) -> Result<Submission, String> {
        if self.failed {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED".into());
        }
        if self.pending.is_some() {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_BUSY".into());
        }
        let validation_span = crate::render_timeline::scope("controller.frame-validation");
        let actors = frame.actors(&self.plan)?;
        if actors != self.plan.actor_count() || selected.len() != actors {
            return Err(invalid());
        }
        // Resolve every part accessor before any queue mutation, including late rows.
        for actor in 0..actors {
            for part in 0..self.parts {
                frame.palette(&self.plan, actor, part)?;
            }
            frame.weights(&self.plan, actor)?;
        }
        drop(validation_span);
        let selection_span = crate::render_timeline::scope("controller.selection-merge");
        let mut updated = vec![true; actors];
        let mut candidates = vec![0; actors];
        let mut merged = frame.clone();
        if let Some(front) = &self.published {
            candidates = front.slots.iter().map(|slot| 1 - slot).collect();
            if front.identity == identity {
                if frame.tick() < front.frame.tick() {
                    return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_ORDER".into());
                }
                for actor in 0..actors {
                    updated[actor] = selected[actor] && !frame.same_actor(&front.frame, actor)?;
                }
                merged = frame.merge_selected(&front.frame, &updated)?;
                if !updated.iter().any(|v| *v) {
                    self.published.as_mut().unwrap().frame = merged;
                    self.work.holds += 1;
                    return Ok(Submission::Held);
                }
                for actor in 0..actors {
                    if !updated[actor] {
                        candidates[actor] = front.slots[actor];
                    }
                }
            }
        }
        drop(selection_span);
        if let Some(context) = &mut observation {
            if context.slot.waiting() {
                let instances = updated
                    .iter()
                    .enumerate()
                    .filter(|(_, changed)| **changed)
                    .map(|(i, _)| self.plan.actor_id(i).map(str::to_owned))
                    .collect::<Result<Vec<_>, _>>()?;
                let scope =
                    crate::controller_gpu_diagnostics::source_scope(&identity, context.catalog);
                let mut source =
                    serde_json::to_value(&identity).expect("controller identity is serializable");
                source["tick"] = frame.tick().into();
                let catalog = context.catalog;
                let parts=catalog["parts"].as_array().expect("verified controller parts").iter().map(|p|serde_json::json!({"resource":p["resource"],"sourceHash":p["sourceHash"],"skinId":p["skinId"],"animationPath":p["animationPath"],"animationHash":p["animationHash"]})).collect::<Vec<_>>();
                let data = serde_json::json!({"source":source,"deviceGeneration":context.device_generation,"backend":format!("{:?}",context.backend),
                "updatedInstances":instances,"partDeformations":instances.len()*self.parts,
                "resources":{"controller":{"path":catalog["controllerPath"],"sha256":catalog["controllerHash"]},"base":{"path":catalog["basePath"],"sha256":catalog["baseHash"]},"parts":parts}});
                context.slot.arm(device, queue, scope, data);
            }
        }
        let upload_span = crate::render_timeline::scope("controller.upload");
        let oom = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let validation = device.push_error_scope(wgpu::ErrorFilter::Validation);
        for actor in 0..actors {
            if !updated[actor] {
                continue;
            }
            let slot = &self.slots[candidates[actor]];
            let mut seen = [false; 4];
            for part in 0..self.parts {
                let group = self.plan.skin_group(part)?;
                if !seen[group] {
                    let payload = bytemuck::cast_slice(frame.palette(&self.plan, actor, part)?);
                    {
                        let _cost = crate::render_timeline::sum_scope("controller.upload-palette");
                        queue.write_buffer(&slot.palettes[actor][group], 0, payload);
                    }
                    self.work.palette_updates += 1;
                    seen[group] = true;
                    if let Some(capture) = uploads.as_deref_mut() {
                        let dependencies = (0..self.parts)
                            .filter(|p| self.plan.skin_group(*p).ok() == Some(group))
                            .collect::<Vec<_>>();
                        capture.record(
                            "controller-palette",
                            "buffer-write",
                            payload.len(),
                            self.plan.actor_id(actor).ok(),
                            &dependencies,
                        );
                    }
                }
            }
            let weights = frame.weights(&self.plan, actor)?;
            let packed = [weights[0], weights[1], 0., 0.];
            let payload = bytemuck::cast_slice(&packed);
            {
                let _cost = crate::render_timeline::sum_scope("controller.upload-weights");
                queue.write_buffer(&slot.weights[actor], 0, payload);
            }
            self.work.weight_updates += 1;
            if let Some(capture) = uploads.as_deref_mut() {
                capture.record(
                    "controller-weights",
                    "buffer-write",
                    payload.len(),
                    self.plan.actor_id(actor).ok(),
                    &[],
                );
            }
        }
        drop(upload_span);
        let encode_span = crate::render_timeline::scope("controller.encode");
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.clear_buffer(&self.readback, 0, Some(16));
        {
            let _cost = crate::render_timeline::scope("controller.encode-skin");
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("controller-resident-stage-skin"),
                timestamp_writes: observation
                    .as_ref()
                    .and_then(|context| context.slot.writes(0)),
            });
            pass.set_pipeline(&self.skin);
            for actor in 0..actors {
                if updated[actor] {
                    for output in &self.slots[candidates[actor]].outputs
                        [actor * self.parts..(actor + 1) * self.parts]
                    {
                        pass.set_bind_group(0, &output.skin_group, &[]);
                        pass.dispatch_workgroups(self.corners.div_ceil(64) as u32, 1, 1);
                    }
                }
            }
        }
        {
            let _cost = crate::render_timeline::scope("controller.encode-pack");
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("controller-resident-stage-validate-pack"),
                timestamp_writes: observation
                    .as_ref()
                    .and_then(|context| context.slot.writes(1)),
            });
            pass.set_pipeline(&self.pack);
            for actor in 0..actors {
                if updated[actor] {
                    for output in &self.slots[candidates[actor]].outputs
                        [actor * self.parts..(actor + 1) * self.parts]
                    {
                        pass.set_bind_group(0, &output.pack_group, &[]);
                        pass.dispatch_workgroups(1, 1, 1);
                    }
                }
            }
        }
        let copy_cost = crate::render_timeline::scope("controller.encode-status-copy");
        // The compact ABI stays 16 + 32 bytes per part. minimum.w carries the
        // part's invalid flag; untouched actors retain their published bounds.
        for actor in 0..actors {
            if updated[actor] {
                for part in 0..self.parts {
                    let row = actor * self.parts + part;
                    encoder.copy_buffer_to_buffer(
                        &self.part_status[row],
                        16,
                        &self.readback,
                        16 + row as u64 * 32,
                        32,
                    );
                }
            }
        }
        drop(copy_cost);
        if let Some(context) = &observation {
            context.slot.resolve(&mut encoder);
        }
        drop(encode_span);
        let deadline = Instant::now() + crate::native_gpu_candidate_deadline::MAX_AGE;
        let profile = crate::render_timeline::GpuWait::start(frame.tick());
        let finish_span = crate::render_timeline::scope("controller.encoder-finish");
        let command = encoder.finish();
        drop(finish_span);
        let submit_span = crate::render_timeline::resource_scope("controller.queue-submit");
        queue.submit(Some(command));
        drop(submit_span);
        let map_span = crate::render_timeline::scope("controller.map-setup");
        if let Some(context) = &mut observation {
            context.slot.submitted();
        }
        let errors: Vec<ErrorFuture> = vec![Box::pin(validation.pop()), Box::pin(oom.pop())];
        let (tx, rx) = mpsc::channel();
        let callback = profile.as_ref().map(|p| p.callback());
        self.readback
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |r| {
                crate::render_timeline::mapped(callback);
                let _ = tx.send(r);
            });
        let count = updated.iter().filter(|v| **v).count() as u64 * self.parts as u64;
        self.pending = Some(Pending {
            slots: candidates,
            updated,
            identity,
            frame: merged,
            ready: rx,
            errors,
            deadline,
            profile,
        });
        self.work.part_deformations += count;
        self.work.native_packs += count;
        drop(map_span);
        Ok(Submission::Pending)
    }
    /// Never waits for GPU completion; caller keeps only its latest pending DTO.
    pub fn poll(&mut self, device: &wgpu::Device) -> Result<bool, String> {
        self.expire_pending(Instant::now())?;
        if self.failed {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED".into());
        }
        if self.pending.is_none() {
            return Ok(false);
        }
        if let Err(e) = device.poll(wgpu::PollType::Poll) {
            self.failed = true;
            return Err(format!("NATIVE_CONTROLLER_PLAYER_RESIDENCY_POLL:{e}"));
        }
        self.collect_ready()
    }
    /// Queue submission can already dispatch a map callback. Collect its
    /// validated result without another device poll or a completion wait.
    pub fn collect_ready(&mut self) -> Result<bool, String> {
        self.expire_pending(Instant::now())?;
        if self.failed {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED".into());
        }
        if self.pending.is_none() {
            return Ok(false);
        }
        let pending = self.pending.as_mut().unwrap();
        let mut cx = Context::from_waker(Waker::noop());
        while !pending.errors.is_empty() {
            match pending.errors[0].as_mut().poll(&mut cx) {
                Poll::Pending => return Ok(false),
                Poll::Ready(Some(e)) => {
                    self.failed = true;
                    return Err(format!("NATIVE_CONTROLLER_PLAYER_RESIDENCY_DEVICE:{e}"));
                }
                Poll::Ready(None) => {
                    drop(pending.errors.remove(0));
                }
            }
        }
        match pending.ready.try_recv() {
            Err(mpsc::TryRecvError::Empty) => return Ok(false),
            Ok(Ok(())) => {}
            other => {
                self.failed = true;
                return Err(format!("NATIVE_CONTROLLER_PLAYER_RESIDENCY_MAP:{other:?}"));
            }
        }
        let pending = self.pending.take().unwrap();
        let rows = self.plan.actor_count() * self.parts;
        let mut bounds = self
            .published
            .as_ref()
            .map_or_else(|| vec![[0.; 6]; rows], |p| p.bounds.clone());
        let result = (|| {
            let mapped = self
                .readback
                .slice(..)
                .get_mapped_range()
                .map_err(|_| invalid())?;
            if u32::from_le_bytes(mapped[..4].try_into().map_err(|_| invalid())?) != 0 {
                return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_INVALID_OUTPUT".into());
            }
            if mapped.len() != 16 + rows * 32 {
                return Err(invalid());
            }
            for (index, row) in mapped[16..].chunks_exact(32).enumerate() {
                if !pending.updated[index / self.parts] {
                    continue;
                }
                let v: [f32; 8] = bytemuck::pod_read_unaligned(row);
                if v[3] != 0. {
                    return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_INVALID_OUTPUT".into());
                }
                if v.iter().any(|v| !v.is_finite()) || v[7] != 0. || (0..3).any(|i| v[i] > v[4 + i])
                {
                    return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_INVALID_BOUNDS".into());
                }
                bounds[index] = [v[0], v[1], v[2], v[4], v[5], v[6]];
            }
            Ok(())
        })();
        self.readback.unmap();
        if let Err(e) = result {
            self.failed = true;
            return Err(e);
        }
        if let Some(profile) = &pending.profile {
            profile.published();
        }
        self.published = Some(Published {
            slots: pending.slots,
            identity: pending.identity,
            frame: pending.frame,
            bounds,
        });
        self.work.publications += 1;
        Ok(true)
    }
    pub fn native_buffer(
        &self,
        identity: &Identity,
        actor: usize,
        part: usize,
    ) -> Result<&wgpu::Buffer, String> {
        if self.failed {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED".into());
        }
        let front = self.published.as_ref().ok_or_else(invalid)?;
        if &front.identity != identity || actor >= self.plan.actor_count() || part >= self.parts {
            return Err(invalid());
        }
        Ok(&self.slots[front.slots[actor]].outputs[actor * self.parts + part].native)
    }
    pub fn deformed_buffer(
        &self,
        identity: &Identity,
        actor: usize,
        part: usize,
    ) -> Result<&wgpu::Buffer, String> {
        if self.failed {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED".into());
        }
        let front = self.published.as_ref().ok_or_else(invalid)?;
        if &front.identity != identity || actor >= self.plan.actor_count() || part >= self.parts {
            return Err(invalid());
        }
        Ok(&self.slots[front.slots[actor]].outputs[actor * self.parts + part].deformed)
    }
    pub fn bounds(
        &self,
        identity: &Identity,
        actor: usize,
        part: usize,
    ) -> Result<[f32; 6], String> {
        if self.failed {
            return Err("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED".into());
        }
        let front = self.published.as_ref().ok_or_else(invalid)?;
        if &front.identity != identity || actor >= self.plan.actor_count() || part >= self.parts {
            return Err(invalid());
        }
        Ok(front.bounds[actor * self.parts + part])
    }
}
