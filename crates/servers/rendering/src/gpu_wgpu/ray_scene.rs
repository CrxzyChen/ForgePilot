//! Device-local rigid triangle scene shared by inline ray-query consumers.
use super::render_pipeline::{DrawResources, MeshDraw, OrderedDraw};
use crate::{draw_types::Vertex3D, static_glb};
use glam::{Mat4, Vec3};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
};
use wgpu::util::DeviceExt;

pub fn vertex_usage(device: &wgpu::Device) -> wgpu::BufferUsages {
    if device
        .features()
        .contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY)
    {
        wgpu::BufferUsages::BLAS_INPUT
    } else {
        wgpu::BufferUsages::empty()
    }
}

// Secondary rays use one filtered texture sample and one geometric normal per triangle.
pub fn surface(
    part: &static_glb::StaticPart,
    model: &static_glb::StaticModel,
) -> Option<Arc<[[u8; 8]]>> {
    if part.water.is_some()
        || part.alpha_blend
        || part.alpha_cutoff >= 0.
        || part.blade_wind.is_some()
    {
        return None;
    }
    let texture = part
        .texture
        .as_ref()
        .and_then(|t| model.images.get(t.image).map(|im| (t, im)));
    let coord = |uv: f32, wrap, size: u32| {
        use gltf::texture::WrappingMode::*;
        let v = match wrap {
            ClampToEdge => uv.clamp(0., 1.),
            Repeat => uv.rem_euclid(1.),
            MirroredRepeat => 1. - (uv.rem_euclid(2.) - 1.).abs(),
        };
        ((v * size as f32) as u32).min(size - 1)
    };
    Some(
        part.vertices
            .chunks_exact(3)
            .map(|v| {
                let mut rgb = [255u8; 3];
                if let Some((t, img)) = texture {
                    let sample = |i: usize, j| {
                        coord(
                            (v[0].uv[i] + v[1].uv[i] + v[2].uv[i]) / 3.,
                            j,
                            if i == 0 { img.width() } else { img.height() },
                        )
                    };
                    let pixel = img.get_pixel(sample(0usize, t.wrap_s), sample(1usize, t.wrap_t));
                    rgb.copy_from_slice(&pixel.0[..3]);
                }
                let [a, b, c] = [0, 1, 2].map(|i| Vec3::from_array(v[i].position));
                let n = (b - a)
                    .cross(c - a)
                    .normalize_or_zero()
                    .to_array()
                    .map(|x| ((x * 0.5 + 0.5) * 255.).round() as u8);
                [rgb[0], rgb[1], rgb[2], 255, n[0], n[1], n[2], 0]
            })
            .collect::<Vec<_>>()
            .into(),
    )
}

type Geometry = (wgpu::Buffer, u32, u32); // backing buffer, first vertex, vertex count
// Keep in sync with the camera cutoff and trace length in ray-reflection.wgsl.
const WATER_RAY_RANGE: f32 = 180.;
pub(super) const SCENE_RADIUS: f32 = 2. * WATER_RAY_RANGE;

fn world_bounds(bounds: [[f32; 3]; 2], matrix: Mat4) -> [Vec3; 2] {
    let [lo, hi] = bounds.map(Vec3::from_array);
    let center = matrix.transform_point3((lo + hi) * 0.5);
    let half = (hi - lo) * 0.5;
    let extent = matrix.x_axis.truncate().abs() * half.x
        + matrix.y_axis.truncate().abs() * half.y + matrix.z_axis.truncate().abs() * half.z;
    [center - extent, center + extent]
}

fn near_water([lo, hi]: [Vec3; 2], eye: Vec3, range: f32) -> Option<[Vec3; 2]> {
    // Both displaced wave packets in mobile-ocean.wgsl fit in two world metres
    // on every axis, including the horizontal drift at maximum authored strength.
    let lo = lo - 2.;
    let hi = hi + 2.;
    if eye.clamp(lo, hi).distance_squared(eye) > range * range {return None;}
    Some([lo.max(eye - range), hi.min(eye + range)])
}

fn receiver_bounds(part: &super::drawing::MeshPartBinding, matrix: Mat4, eye: Vec3, view: Option<Mat4>) -> Option<[Vec3; 2]> {
    part.water.as_ref()?;
    let envelope = |bounds| {
        let range = if view.is_some() { WATER_RAY_RANGE } else { WATER_RAY_RANGE + PREWARM_METRES };
        let near = near_water(world_bounds(bounds, matrix), eye, range)?;
        // Within a long shore or river only the intersection with the actual shader
        // ray range can launch a ray. Reject a cluster only when entirely offscreen.
        if view.is_some_and(|vp| !crate::visibility::visible(near.map(|v| v.to_array()), vp, 0.).unwrap_or(true)) {
            return None;
        }
        Some(near)
    };
    let whole = envelope(part.static_bounds)?;
    match &part.geometry.clusters {
        None => Some(whole),
        Some(clusters) => clusters.iter().filter_map(|cluster| envelope(cluster.bounds)).reduce(union),
    }
}

fn union([lo, hi]: [Vec3; 2], [a, b]: [Vec3; 2]) -> [Vec3; 2] { [lo.min(a),hi.max(b)] }

pub(super) fn receivers(ordered: &[OrderedDraw<'_>], eye: [f32; 4], view: Mat4) -> Option<[Vec3; 2]> {
    let eye = Vec3::from_slice(&eye);
    ordered.iter().filter_map(|row| {
        let (instance, model) = row.5?;
        receiver_bounds(&model?.parts[row.1], Mat4::from_cols_array_2d(&instance.gpu.model), eye, Some(view))
    }).reduce(union)
}

pub(super) fn resident_receivers(meshes: &[MeshDraw<'_>], eye: [f32; 4]) -> Option<[Vec3; 2]> {
    let eye = Vec3::from_slice(&eye);
    meshes.iter().filter_map(|&(_, index, model, instance)| {
        receiver_bounds(&model?.parts[index], Mat4::from_cols_array_2d(&instance.gpu.model), eye, None)
    }).reduce(union)
}

fn reachable([lo, hi]: [Vec3; 2], [water_lo, water_hi]: [Vec3; 2]) -> bool {
    // The shader nudges the ray origin by 0.035 m. Include that and rounding.
    let gap = (water_lo - hi).max(lo - water_hi).max(Vec3::ZERO);
    gap.length_squared() <= (WATER_RAY_RANGE + 0.05).powi(2)
}
#[derive(Debug, PartialEq)]
struct Instance {
    geometry: Geometry,
    blas: wgpu::Blas,
    transform: [f32; 12],
    tint: [f32; 4],
    emissive: [f32; 3],
}
#[derive(Debug)]
struct Bottom {
    blas: wgpu::Blas,
    surface: Option<Arc<[[u8; 8]]>>,
}
// Look ahead by a short camera move. This changes accelerator residency only.
const PREWARM_METRES: f32 = 160.;
const KEEP_LAST_VIEW_METRES: f32 = 24.;

struct BuildGeometry {
    key: Geometry,
    first_index: Option<u32>,
    vertex_count: u32,
    surface: Option<Arc<[[u8;8]]>>,
}
impl BuildGeometry {
    fn allocate(&self, device: &wgpu::Device) -> ColdPart {
        let size = wgpu::BlasTriangleGeometrySizeDescriptor {
            vertex_format: wgpu::VertexFormat::Float32x3,
            vertex_count: self.vertex_count,
            index_format: self.first_index.map(|_| wgpu::IndexFormat::Uint32),
            index_count: self.first_index.map(|_| self.key.2),
            flags: wgpu::AccelerationStructureGeometryFlags::OPAQUE,
        };
        let blas = device.create_blas(&wgpu::CreateBlasDescriptor {
            label: Some("rigid mesh triangles"),
            flags: if cfg!(target_os = "android") {
                // Rigid geometry is built once per residency and traced on every
                // visible reflection frame. Retain the mobile memory preference.
                wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE | wgpu::AccelerationStructureFlags::LOW_MEMORY
            } else {wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE},
            update_mode: wgpu::AccelerationStructureUpdateMode::Build,
        },wgpu::BlasGeometrySizeDescriptors::Triangles {descriptors: vec![size.clone()]});
        ColdPart {geometry:self.key.clone(),first_index:self.first_index,size,blas}
    }
}

struct ColdPart {
    geometry: Geometry,
    first_index: Option<u32>,
    size: wgpu::BlasTriangleGeometrySizeDescriptor,
    blas: wgpu::Blas,
}

fn submit_parts(device: &wgpu::Device, queue: &wgpu::Queue, parts: &mut Vec<ColdPart>) -> wgpu::SubmissionIndex {
    let _span = crate::render_timeline::device_section(c"farmengine.ray-build-batch");
    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("mobile rigid geometry builds") });
    // One driver build with one shared scratch allocation for the entire
    // bounded batch. Instances in this batch have no build dependencies.
    let entries: Vec<_> = parts.iter().map(|part| wgpu::BlasBuildEntry {
        blas: &part.blas,
        geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
            size: &part.size, vertex_buffer: &part.geometry.0, first_vertex: part.geometry.1,
            vertex_stride: std::mem::size_of::<Vertex3D>() as u64,
            index_buffer: part.first_index.map(|_| &part.geometry.0), first_index: part.first_index,
            transform_buffer: None, transform_buffer_offset: None,
        }]),
    }).collect();
    encoder.build_acceleration_structures(entries.iter(), []);
    let index = queue.submit([encoder.finish()]);
    parts.clear();
    index
}
#[derive(Debug)]
pub struct Scene {
    pub layout: wgpu::BindGroupLayout,
    pub group: Option<wgpu::BindGroup>,
    bottom: BTreeMap<Geometry, Bottom>,
    previous: Vec<Instance>,
    atlas: Option<wgpu::Buffer>,
    offsets: BTreeMap<Geometry, u32>,
    tlas: Option<wgpu::Tlas>,
    materials: Option<wgpu::Buffer>,
    capacity: usize,
    populated: usize,
    input: Option<std::sync::Weak<crate::visual::draw::InputIdentity>>,
    resources: Option<super::mesh_resources::InstanceStamp>,
    eye: [f32; 4],
    water_bounds: Option<[Vec3; 2]>,
    visible_bounds: Option<[Vec3; 2]>,
    warmed: bool,
    last_visible_eye: Option<Vec3>,
    warm_anchor: Option<Vec3>,
    warm_resources: Option<super::mesh_resources::InstanceStamp>,
    build_completion: Option<(Arc<std::sync::atomic::AtomicBool>, wgpu::SubmissionIndex)>,
}
impl Scene {
    pub fn new(device: &wgpu::Device) -> Self {
        let entry = |binding, ty| wgpu::BindGroupLayoutEntry {
            binding,
            ty,
            visibility: wgpu::ShaderStages::FRAGMENT,
            count: None,
        };
        let storage = wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: None,
        };
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("rigid ray scene"),
            entries: &[
                entry(
                    0,
                    wgpu::BindingType::AccelerationStructure {
                        vertex_return: false,
                    },
                ),
                entry(1, storage),
                entry(2, storage),
            ],
        });
        Self {
            layout,
            group: None,
            bottom: Default::default(),
            previous: vec![],
            atlas: None,
            offsets: Default::default(),
            tlas: None,
            materials: None,
            capacity: 0,
            populated: 0,
            input: None,
            resources: None,
            eye: [0.; 4],
            water_bounds: None,
            visible_bounds: None,
            warmed: false,
            last_visible_eye: None,
            warm_anchor: None,
            warm_resources: None,
            build_completion: None,
        }
    }
    pub(super) fn has_geometry(&self) -> bool { !self.bottom.is_empty() || self.group.is_some() }
    pub fn retire(&mut self) {
        self.bottom.clear();
        self.clear_top();
        self.input = None;
        self.resources = None;
        self.water_bounds = None;
        self.visible_bounds = None;
        self.warmed = false;
        self.warm_anchor = None;
        self.warm_resources = None;
    }
    fn clear_top(&mut self) {
        self.last_visible_eye = None;
        self.previous.clear();
        self.offsets.clear();
        self.group = None;
        self.tlas = None;
        self.atlas = None;
        self.materials = None;
        self.capacity = 0;
        self.populated = 0;
    }
    pub(super) fn finish_batch_within(&self, device: &wgpu::Device, timeout: std::time::Duration) -> Result<bool, String> {
        let Some((done, index)) = &self.build_completion else { return Ok(false) };
        if done.load(std::sync::atomic::Ordering::Acquire) {return Ok(true);}
        match device.poll(wgpu::PollType::Wait { submission_index: Some(index.clone()), timeout: Some(timeout) }) {
            Ok(_) => Ok(true),
            Err(wgpu::PollError::Timeout) => Ok(false),
            Err(e) => Err(e.to_string()),
        }
    }
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        meshes: &[MeshDraw<'_>],
        draw: &DrawResources<'_>,
        eye: [f32; 4],
        water_bounds: [Vec3; 2],
        visible_bounds: Option<[Vec3; 2]>,
        opening: bool,
        input: Option<std::sync::Weak<crate::visual::draw::InputIdentity>>,
    ) -> Result<bool, String> {
        use std::sync::atomic::{AtomicBool, Ordering};
        let mut scratch_busy = false;
        if let Some((done, _)) = &self.build_completion {
            device.poll(wgpu::PollType::Poll).map_err(|e|e.to_string())?;
            scratch_busy = !done.load(Ordering::Acquire);
            if scratch_busy && visible_bounds.is_none() && !opening {return Ok(false);}
            if !scratch_busy {self.build_completion = None;}
        }
        let resources = draw.resources.gpu.mesh_cache.instance_stamp();
        let camera = Vec3::from_slice(&eye);
        // This is only a speculative preload cadence. A visible water pass always
        // validates the actual view, draw identity, transforms and resource versions.
        if visible_bounds.is_none() && !opening
            && self.warm_anchor.is_some_and(|p| p.distance_squared(camera) <= 36.)
            && resources.as_ref().zip(self.warm_resources.as_ref()).is_some_and(|(a,b)| a.matches(b)) {
            return Ok(true);
        }
        // Resident draw identities include transforms and material revisions. A borrowed
        // snapshot still takes the value comparison path. Dynamic skin outputs are excluded.
        let prewarm = opening || visible_bounds.is_none();
        let warm_current = self.warm_anchor.is_some_and(|p| p.distance_squared(camera) <= 36.)
            && resources.as_ref().zip(self.warm_resources.as_ref()).is_some_and(|(a,b)| a.matches(b));
        // Jobs outside the visible receiver set must never hold up its publication.
        // Take a single speculative batch only after the entire required set is known.
        let scout = cfg!(target_os="android") && !prewarm && !scratch_busy && !warm_current;
        let mut speculative = BTreeMap::<Geometry, BuildGeometry>::new();
        let mut speculative_triangles = 0u32;
        let mut speculative_full = false;
        if !scout && self.eye == eye && self.water_bounds == Some(water_bounds)
            && self.visible_bounds == visible_bounds && (!prewarm || self.warmed)
            && (visible_bounds.is_none() || self.group.is_some())
            && input
                .as_ref()
                .zip(self.input.as_ref())
                .is_some_and(|(a, b)| a.ptr_eq(b))
            && resources
                .as_ref()
                .zip(self.resources.as_ref())
                .is_some_and(|(a, b)| a.matches(b))
        {
            return Ok(true);
        }
        let mut batch = Vec::new();
        let mut triangles_scheduled = 0u32;
        let mut builds_scheduled = 0u32;
        let mut more_builds = false;
        let stride = std::mem::size_of::<Vertex3D>() as u64;
        let mut next = Vec::new();
        let mut used = BTreeSet::new();
        let mut resident = BTreeSet::new();
        let limits = device.limits();
        for &(mesh, index, model, row) in meshes {
            if mesh.animation.is_some() || mesh.sprite_surface.is_some() || mesh.terrain.is_some() {
                continue;
            }
            let matrix = Mat4::from_cols_array_2d(&row.gpu.model);
            let (buffer, first, count, first_index, vertex_count, surface, bounds) = if let Some(m) = model {
                let p = &m.parts[index];
                let Some(shading) = p.ray_surface.as_ref() else {
                    continue;
                };
                (
                    &p.geometry.buffer,
                    (p.geometry.bytes.start / stride) as u32,
                    p.vertex_count,
                    p.geometry.raster_indices.as_ref().map(|indices| (indices.start / 4) as u32),
                    ((p.geometry.bytes.end - p.geometry.bytes.start) / stride) as u32,
                    Some(shading),
                    p.static_bounds,
                )
            } else {
                (
                    draw.mesh_vertex_buffer,
                    0,
                    draw.mesh_vertex_count,
                    None,
                    draw.mesh_vertex_count,
                    None,
                    [[-1.; 3], [1.; 3]],
                )
            };
            let lo = Vec3::from_array(bounds[0]);
            let hi = Vec3::from_array(bounds[1]);
            let half = (hi - lo) * 0.5;
            let center = matrix.transform_point3((hi + lo) * 0.5);
            let ext = matrix.x_axis.truncate().abs() * half.x
                + matrix.y_axis.truncate().abs() * half.y
                + matrix.z_axis.truncate().abs() * half.z;
            let distance = ((center - Vec3::new(eye[0], eye[1], eye[2])).abs() - ext)
                .max(Vec3::ZERO)
                .length();
            if distance > SCENE_RADIUS + PREWARM_METRES || !reachable([center - ext, center + ext], water_bounds)
                || count < 3
                || !buffer.usage().contains(wgpu::BufferUsages::BLAS_INPUT)
            {
                continue;
            }
            let band = row.gpu.outline;
            let active_band = band[0] >= 0. || ((band[3] <= 0. || distance < band[3])
                && distance + ext.length() * 2. >= -1. - band[0]);
            if !active_band && ((band[3] > 0. && distance >= band[3] + PREWARM_METRES)
                || distance + ext.length() * 2. + PREWARM_METRES < -1. - band[0])
            {
                continue;
            }
            if count / 3 > limits.max_blas_primitive_count {
                self.retire();
                return Ok(true);
            }
            let key = (buffer.clone(), first, count);
            resident.insert(key.clone());
            let active = active_band && distance <= SCENE_RADIUS
                && visible_bounds.is_some_and(|water| reachable([center-ext,center+ext],water));
            if !active && !prewarm {
                if scout && !self.bottom.contains_key(&key) && !speculative.contains_key(&key) {
                    if !speculative.is_empty() && (speculative.len()>=32 || speculative_triangles.saturating_add(count/3)>32_768) {
                        speculative_full=true;
                    } else {
                        speculative_triangles=speculative_triangles.saturating_add(count/3);
                        speculative.insert(key.clone(),BuildGeometry {key,first_index,vertex_count,surface:surface.cloned()});
                    }
                }
                continue;
            }
            if !self.bottom.contains_key(&key) {
                // Scratch belongs to the submission. Keep just one cold batch in
                // flight on mobile, then publish the fully populated scene. A
                // single large part can always make progress without decimation.
                // Existing BLAS are already enqueued, so a TLAS using only those
                // may follow them immediately. Only new allocations need scratch.
                if scratch_busy {more_builds = true;}
                if more_builds {continue;}
                if cfg!(target_os = "android") && builds_scheduled > 0
                    && (triangles_scheduled.saturating_add(count / 3) > 32_768 || builds_scheduled >= 32) {
                    if visible_bounds.is_none() && !opening {
                        more_builds = true;
                        continue;
                    }
                    // Reuse the validated draw list across cold batches. Bound GPU
                    // scratch to one submission even when a single part is large.
                    let submitted = submit_parts(device, queue, &mut batch);
                    match device.poll(wgpu::PollType::Wait {
                        submission_index: Some(submitted.clone()),
                        timeout: Some(std::time::Duration::from_millis(24)),
                    }) {
                        Ok(_) => {
                            builds_scheduled = 0;
                            triangles_scheduled = 0;
                        }
                        Err(wgpu::PollError::Timeout) => {
                            let done = Arc::new(AtomicBool::new(false));
                            self.build_completion = Some((done.clone(), submitted));
                            queue.on_submitted_work_done(move || done.store(true, Ordering::Release));
                            more_builds = true;
                            continue;
                        }
                        Err(e) => return Err(e.to_string()),
                    }
                }
                let build=BuildGeometry {key:key.clone(),first_index,vertex_count,surface:surface.cloned()}.allocate(device);
                let blas=build.blas.clone();
                let geom = wgpu::BlasTriangleGeometry {
                    size: &build.size,
                    vertex_buffer: buffer,
                    first_vertex: first,
                    vertex_stride: stride,
                    index_buffer: first_index.map(|_| buffer),
                    first_index,
                    transform_buffer: None,
                    transform_buffer_offset: None,
                };
                if cfg!(target_os = "android") {
                    builds_scheduled += 1;
                    triangles_scheduled = triangles_scheduled.saturating_add(count/3);
                    batch.push(build);
                } else { encoder.build_acceleration_structures(
                    [&wgpu::BlasBuildEntry {
                        blas: &blas,
                        geometry: wgpu::BlasGeometries::TriangleGeometries(vec![geom]),
                    }],
                    [],
                ); }
                self.bottom.insert(
                    key.clone(),
                    Bottom {
                        blas,
                        surface: surface.cloned(),
                    },
                );
            }
            if !active {continue;}
            used.insert(key.clone());
            let transform = matrix.transpose().to_cols_array()[..12].try_into().unwrap();
            next.push(Instance {
                blas: self.bottom[&key].blas.clone(),
                geometry: key,
                transform,
                tint: row.gpu.color,
                emissive: row.gpu.emissive,
            });
        }
        // Do not build a shared mesh twice when it is required by another instance.
        if scout && batch.is_empty() && !more_builds {
            for (key,geo) in speculative {
                if let std::collections::btree_map::Entry::Vacant(slot)=self.bottom.entry(key) {
                    let build=geo.allocate(device);
                    slot.insert(Bottom {blas:build.blas.clone(),surface:geo.surface});
                    batch.push(build);
                }
            }
            if !speculative_full {
                self.warm_anchor=Some(camera);
                self.warm_resources=resources.clone();
            }
        }
        self.bottom.retain(|k, _| resident.contains(k));
        if !batch.is_empty() {
            let submitted = submit_parts(device, queue, &mut batch);
            let done = Arc::new(AtomicBool::new(false));
            self.build_completion = Some((done.clone(), submitted));
            queue.on_submitted_work_done(move || done.store(true, Ordering::Release));
        }
        if more_builds {
            self.input = None;
            self.warm_anchor = None;
            return Ok(false);
        }
        if prewarm {
            self.warm_anchor = Some(camera);
            self.warm_resources = draw.resources.gpu.mesh_cache.instance_stamp();
        }
        self.input = input;
        self.resources = resources;
        self.eye = eye;
        self.water_bounds = Some(water_bounds);
        self.visible_bounds = visible_bounds;
        self.warmed = prewarm;
        if visible_bounds.is_none() {
            // Preserve the last complete reflection bindings through a short turn.
            // Retire their references as soon as their geometry leaves this region.
            if self.last_visible_eye.is_some_and(|p| p.distance_squared(camera)>KEEP_LAST_VIEW_METRES*KEEP_LAST_VIEW_METRES)
                || self.previous.iter().any(|instance| !self.bottom.contains_key(&instance.geometry)) {
                self.clear_top();
            }
            return Ok(true);
        }
        if next.is_empty() {
            self.clear_top();
            return Ok(true);
        }
        if next.len() > limits.max_tlas_instance_count.min(1 << 24) as usize {
            self.retire();
            return Ok(true);
        }
        if next == self.previous && self.group.is_some() {
            self.last_visible_eye = Some(camera);
            return Ok(true);
        }
        let mut rebind = self.group.is_none();
        // An offscreen but resident mesh can return on the next turn. Its bytes
        // are still in this atlas. Retire its key only at resource eviction.
        self.offsets.retain(|key, _| self.bottom.contains_key(key));
        let repack = self.atlas.is_none() || used.iter().any(|key| !self.offsets.contains_key(key));
        if repack {
            let bytes: u64 = 8 + used
                .iter()
                .map(|k| {
                    self.bottom[k]
                        .surface
                        .as_ref()
                        .map_or(0, |s| s.len() as u64 * 8)
                })
                .sum::<u64>();
            if bytes > u64::from(limits.max_storage_buffer_binding_size) {
                self.retire();
                return Ok(true);
            }
            let mut triangles = Vec::with_capacity((bytes / 8) as usize);
            triangles.push([255, 255, 255, 255, 128, 255, 128, 0]);
            self.offsets.clear();
            for k in used {
                let start = if let Some(data) = &self.bottom[&k].surface {
                    let off = triangles.len() as u32;
                    triangles.extend_from_slice(data);
                    off
                } else {
                    0
                };
                self.offsets.insert(k, start);
            }
            self.atlas = Some(
                device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("ray triangle radiance"),
                    usage: wgpu::BufferUsages::STORAGE,
                    contents: bytemuck::cast_slice(&triangles),
                }),
            );
            rebind = true;
        }
        if next.len() > self.capacity {
            let max_capacity = (limits.max_storage_buffer_binding_size as usize / 32)
                .min(limits.max_tlas_instance_count as usize);
            if next.len() > max_capacity {
                self.retire();
                return Ok(true);
            }
            self.capacity = next.len().next_power_of_two().min(max_capacity);
            self.populated = 0;
            self.tlas = Some(device.create_tlas(&wgpu::CreateTlasDescriptor {
                label: Some("rigid scene instances"),
                max_instances: self.capacity as u32,
                flags: wgpu::AccelerationStructureFlags::PREFER_FAST_BUILD,
                update_mode: wgpu::AccelerationStructureUpdateMode::Build,
            }));
            self.materials = Some(device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("ray instance materials"),
                size: (self.capacity * 32) as u64,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }));
            rebind = true;
        }
        let fresh = self.populated == 0;
        let top = self.tlas.as_mut().unwrap();
        let mut update_geometry = fresh || self.populated != next.len();
        let mut material_range = next.len()..0;
        for (i, item) in next.iter().enumerate() {
            let old = self.previous.get(i);
            if fresh || old.is_none_or(|p| p.blas != item.blas || p.transform != item.transform) {
                top[i] = Some(wgpu::TlasInstance::new(&item.blas, item.transform, i as u32, 255));
                update_geometry = true;
            }
            if fresh || repack || old.is_none_or(|p| p.geometry != item.geometry
                || p.tint != item.tint || p.emissive != item.emissive) {
                material_range.start = material_range.start.min(i);
                material_range.end = i+1;
            }
        }
        for i in next.len()..self.populated {
            top[i] = None;
        }
        let buffer = self.materials.as_ref().unwrap();
        if !material_range.is_empty() {
            let materials: Vec<_> = next[material_range.clone()].iter().map(|item| {
                let [r,g,b,_]=item.tint;
                let [er,eg,eb]=item.emissive;
                [r,g,b,f32::from_bits(self.offsets[&item.geometry]),er,eg,eb,0.]
            }).collect();
            queue.write_buffer(buffer, (material_range.start * 32) as u64, bytemuck::cast_slice(&materials));
        }
        if update_geometry { encoder.build_acceleration_structures([], [&*top]); }
        if rebind {
            self.group = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("ray scene"),
                layout: &self.layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: top.as_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: buffer.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: self.atlas.as_ref().unwrap().as_entire_binding(),
                    },
                ],
            }));
        }
        self.populated = next.len();
        self.previous = next;
        self.last_visible_eye = Some(camera);
        Ok(true)
    }
}
