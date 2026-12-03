//! Derived GPU resources for the same bounded mesh reader used by package validation.

use crate::{
    gpu_wgpu::drawing::{MeshBinding, MeshGeometry, MeshPartBinding, TextureBinding},
    static_glb,
    visual::mesh::parse_obj_mesh,
};
use ai_game_platform_api::files::Files;
use ai_game_platform_drivers::files::{NativeFiles, NativePackageFiles};
use image::RgbaImage;
#[path = "static_mesh_gpu/textures.rs"]
pub mod textures;
#[path = "static_mesh_gpu/upload.rs"]
pub mod upload;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs, io::Read, path::Path};

pub use ai_game_resources::identity::{artifact_hash, validate_hash, versioned_key};
pub fn read_model(
    project_path: &str,
    root: &Path,
    expected_hash: Option<&str>,
) -> Result<static_glb::StaticModel, String> {
    read_model_data(project_path, root, expected_hash)
        .map_err(|error| format!("MODEL_RESOURCE_READ_FAILED: mesh {project_path}: {error}"))
}

fn part_bounds(part: &static_glb::StaticPart) -> ([[f32;3];2], f32) {
    let mut min = glam::Vec3::splat(f32::INFINITY);
    let mut max = glam::Vec3::splat(f32::NEG_INFINITY);
    let mut max_blade_height = 0.0_f32;
    for vertex in &part.vertices {
        let p = glam::Vec3::from_array(vertex.position);
        min = min.min(p);
        max = max.max(p);
        if part.blade_wind.is_some() {
            max_blade_height = if vertex.uv[1] < 0. { f32::INFINITY } else { max_blade_height.max(vertex.uv[1]) };
        }
    }
    let static_bounds = [min.to_array(), max.to_array()];
    (static_bounds, max_blade_height)
}

fn geometry_bytes(part: &static_glb::StaticPart) -> u64 {
    std::mem::size_of_val(part.vertices.as_slice()) as u64 +
        part.mobile_upload.as_ref().map_or(0, |p| std::mem::size_of_val(p.indices.as_ref()) as u64)
}

fn prepare_mobile_upload(model: &mut static_glb::StaticModel, ray: bool) {
    let mut surveys = BTreeMap::new();
    for index in 0..model.parts.len() {
        let part = &model.parts[index];
        let (bounds, blade_height) = part_bounds(part);
        let ray_surface = ray.then(|| crate::gpu_wgpu::ray_scene::surface(part, model)).flatten();
        let survey=if part.distance_band.is_some_and(|band|band.surface) {
            part.texture.as_ref().and_then(|t|model.images.get(t.image).and_then(|image|
                surveys.entry(t.image).or_insert_with(||static_glb::surface_grid_bounds::Bounds::from_image(image).map(std::sync::Arc::new)).clone()))
        } else {None};
        let corner_count = part.vertices.len();
        let chunk = if part.water.is_some() { 24 * 3 } else { 384 * 3 };
        let clusters = if corner_count >= chunk * 2 {
            let mut out=Vec::new();
            let mesh_extent=glam::Vec3::from_array(bounds[1])-glam::Vec3::from_array(bounds[0]);
            for (i,vertices) in part.vertices.chunks(chunk).enumerate() {
                append_clusters(vertices,i*chunk,mesh_extent.length_squared(),&mut out);
            }
            out
        } else { Vec::new() };
        let indices = if part.vertices.len() >= 96 && part.water.is_none() && !part.alpha_blend {
            raster_indices(&mut model.parts[index].vertices)
        } else { Vec::new() };
        model.parts[index].mobile_upload = Some(Box::new(static_glb::MobileUpload {
            survey, bounds, blade_height, ray_surface, indices: indices.into(), corner_count, clusters: clusters.into(),
        }));
    }
}

// Long ordered strips can cross an entire map in a single nominal batch.
// Split long spans without reordering a triangle (including coincident surfaces
// and the original ray primitive-to-material identity).
fn append_clusters(vertices:&[crate::draw_types::Vertex3D], first:usize, mesh_span2:f32,
    out:&mut Vec<static_glb::TriangleCluster>) {
    let mut lo=glam::Vec3::splat(f32::INFINITY);
    let mut hi=glam::Vec3::splat(f32::NEG_INFINITY);
    for vertex in vertices {
        let point=glam::Vec3::from_array(vertex.position);
        lo=lo.min(point);hi=hi.max(point);
    }
    if vertices.len()>48*3 && (hi-lo).length_squared()>mesh_span2*0.10 {
        let split=(vertices.len()/6)*3;
        append_clusters(&vertices[..split],first,mesh_span2,out);
        append_clusters(&vertices[split..],first+split,mesh_span2,out);
    } else {
        out.push(static_glb::TriangleCluster {first:first as u32,end:(first+vertices.len()) as u32,
            bounds:[lo.to_array(),hi.to_array()]});
    }
}

fn raster_indices(vertices: &mut Vec<crate::draw_types::Vertex3D>) -> Vec<u32> {
    use std::collections::HashMap;
    let mut corners = HashMap::<[u32; 15], u32>::new();
    let mut unique = Vec::new();
    let mut indices: Vec<u32> = vertices.iter().map(|v| {
        *corners.entry(bytemuck::cast(*v)).or_insert_with(|| {
            let index = unique.len() as u32;
            unique.push(*v);
            index
        })
    }).collect();
    // Only keep a stream with significant post-transform reuse.
    if corners.len() * 4 > vertices.len() * 3 { return Vec::new(); }
    *vertices = unique;
    let alignment = size_of::<crate::draw_types::Vertex3D>() / size_of::<u32>();
    indices.resize(indices.len().next_multiple_of(alignment), 0);
    indices
}

/// Only static rendering consumes this result. Semantic mappings have already
/// been validated by read_model; release their CPU storage on the resource lane.
/// Animation/controller callers keep the complete read_model result instead.
pub fn read_upload_model(
    project_path: &str,
    root: &Path,
    expected_hash: Option<&str>,
) -> Result<static_glb::StaticModel, String> {
    let mut model = read_model(project_path, root, expected_hash)?;
    model
        .texture_mips
        .identify_missing(&model.parts, &model.images, 256 * 1024 * 1024)?;
    let _release = crate::render_timeline::resource_scope("mesh.release-mapping");
    for part in &mut model.parts {
        part.vertex_mapping = None;
    }
    Ok(model)
}

pub(super) fn read_upload_model_for_device(path: &str, root: &Path, hash: Option<&str>, mobile: bool, ray: bool)
    -> Result<static_glb::StaticModel, String> {
    let mut model = read_upload_model(path, root, hash)?;
    if mobile { prepare_mobile_upload(&mut model, ray); }
    Ok(model)
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct MaterialDataKey {
    textures: [Option<String>; 4],
    settings: [u8; crate::material_data_binding::SETTINGS_BYTES],
}
fn material_data_key(part: &static_glb::StaticPart) -> MaterialDataKey {
    let texture = |value: Option<&static_glb::StaticTexture>, srgb: bool| {
        value.map(|v| format!("{srgb}:{v:?}"))
    };
    MaterialDataKey {
        textures: [
            texture(part.normal_texture.as_ref(), false),
            texture(part.metallic_roughness_texture.as_ref(), false),
            texture(part.occlusion_texture.as_ref(), false),
            if part.auxiliary_texture.is_some() {
                texture(part.auxiliary_texture.as_ref(), true)
            } else {
                texture(part.metallic_roughness_texture.as_ref(), false)
            },
        ],
        settings: crate::material_data_binding::settings_key(
            part.occlusion_strength,
            part.toon_direction,
            part.water.as_ref(),
        ),
    }
}

fn read_model_data(
    project_path: &str,
    root: &Path,
    expected_hash: Option<&str>,
) -> Result<static_glb::StaticModel, String> {
    let read_cost = crate::render_timeline::sum_scope("mesh.path-read");
    if let Some(hash) = expected_hash {
        validate_hash(hash)?;
    }
    let phase = crate::render_timeline::resource_scope("mesh.root-canonicalize");
    let canonical_root = NativeFiles::canonicalize(root).map_err(|e| format!("mesh root: {e}"))?;
    drop(phase);
    let phase = crate::render_timeline::resource_scope("mesh.target-canonicalize");
    let path = NativeFiles::canonicalize(&root.join(project_path))
        .map_err(|e| format!("mesh {project_path}: {e}"))?;
    if !path.starts_with(canonical_root) {
        return Err(format!("mesh asset escapes package root: {project_path}"));
    }
    drop(phase);
    let phase = crate::render_timeline::resource_scope("mesh.file-open");
    let mut file = ai_game_resources::source::open::<NativePackageFiles>(&path)
        .map_err(|e| format!("mesh open: {e}"))?;
    drop(phase);
    let phase = crate::render_timeline::resource_scope("mesh.file-metadata");
    let length = file
        .metadata()
        .map_err(|e| format!("mesh metadata: {e}"))?
        .len();
    drop(phase);
    let bytes = read_sized_model_bytes(&mut file, length)?;
    drop(read_cost);
    let hash_cost = crate::render_timeline::sum_scope("mesh.content-hash");
    if let Some(expected) = expected_hash {
        let actual = format!("{:x}", Sha256::digest(&bytes));
        if actual != expected {
            return Err("RESOURCE_CONTENT_HASH_MISMATCH".into());
        }
    }
    drop(hash_cost);
    let _decode_cost = crate::render_timeline::resource_scope("mesh.decode");
    // Decode format follows the admitted project reference, also used in the cache key.
    crate::resource_decode_live::with_bytes(
        project_path,
        &bytes,
        expected_hash,
        || match Path::new(project_path)
            .extension()
            .and_then(|v| v.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref()
        {
            Some("glb") => static_glb::decode(&bytes),
            Some("obj") => Ok(static_glb::StaticModel {
                images: vec![],
                texture_mips: Default::default(),
                parts: vec![static_glb::StaticPart {
            mobile_upload: None,
                    vertex_mapping: None,
                    blade_wind: None,
                    distance_band: None,
                    alpha_cutoff: -1.0,
                    alpha_blend: false,
                    toon: [-1.0, 0.0, 2.0],
                    toon_shadow: [1.0; 3],
                    toon_direction: [0.0; 3],
                    outline: [0.0; 4],
                    emissive: [0.0; 3],
                    emissive_texture: None,
                    normal_texture: None,
                    metallic_roughness_texture: None,
                    occlusion_texture: None,
                    occlusion_strength: 0.0,
                    normal_scale: 0.0,
                    water: None,
                    graph: None,
                    auxiliary_texture: None,
                    pbr_factors: [-1.0, 1.0],
                    vertices: parse_obj_mesh(
                        std::str::from_utf8(&bytes).map_err(|e| format!("OBJ encoding: {e}"))?,
                    )?,
                    color: [1.0; 4],
                    texture: None,
                    double_sided: false,
                }],
            }),
            _ => Err(format!("unsupported static mesh format: {project_path}")),
        },
    )
}

/// Published meshes have a bounded known length. Avoid the generic stream
/// reader's growing sequence of I/O requests; short reads still loop/retry in
/// read_exact. A concurrent length change fails before hash/decode/publication.
fn read_sized_model_bytes(
    file: &mut ai_game_platform_drivers::files::NativeRead,
    length: u64,
) -> Result<Vec<u8>, String> {
    if length > static_glb::MAX_BYTES as u64 {
        return Err("mesh byte budget exceeded".into());
    }
    let phase = crate::render_timeline::resource_scope("mesh.buffer-allocation");
    let mut bytes = vec![0; length as usize];
    drop(phase);
    let phase = crate::render_timeline::resource_scope("mesh.file-read");
    file.read_exact(&mut bytes)
        .map_err(|e| format!("mesh read: {e}"))?;
    drop(phase);
    let _phase = crate::render_timeline::resource_scope("mesh.file-size-recheck");
    let after = file
        .metadata()
        .map_err(|e| format!("mesh metadata: {e}"))?
        .len();
    if after > static_glb::MAX_BYTES as u64 {
        return Err("mesh byte budget exceeded".into());
    }
    if after != length {
        return Err("RESOURCE_SIZE_CHANGED".into());
    }
    Ok(bytes)
}

fn address(value: gltf::texture::WrappingMode) -> wgpu::AddressMode {
    match value {
        gltf::texture::WrappingMode::ClampToEdge => wgpu::AddressMode::ClampToEdge,
        gltf::texture::WrappingMode::MirroredRepeat => wgpu::AddressMode::MirrorRepeat,
        gltf::texture::WrappingMode::Repeat => wgpu::AddressMode::Repeat,
    }
}

fn sampler(value: &static_glb::StaticTexture) -> wgpu::SamplerDescriptor<'static> {
    use gltf::texture::{MagFilter as Mag, MinFilter as Min};
    let min = value.min_filter.unwrap_or(Min::LinearMipmapLinear);
    let mipmaps = !matches!(min, Min::Nearest | Min::Linear);
    wgpu::SamplerDescriptor {
        label: Some("static-glb-sampler"),
        address_mode_u: address(value.wrap_s),
        address_mode_v: address(value.wrap_t),
        mag_filter: if value.mag_filter == Some(Mag::Nearest) {
            wgpu::FilterMode::Nearest
        } else {
            wgpu::FilterMode::Linear
        },
        min_filter: if matches!(
            min,
            Min::Nearest | Min::NearestMipmapNearest | Min::NearestMipmapLinear
        ) {
            wgpu::FilterMode::Nearest
        } else {
            wgpu::FilterMode::Linear
        },
        mipmap_filter: if matches!(min, Min::NearestMipmapLinear | Min::LinearMipmapLinear) {
            wgpu::MipmapFilterMode::Linear
        } else {
            wgpu::MipmapFilterMode::Nearest
        },
        lod_max_clamp: if mipmaps { 32.0 } else { 0.0 },
        ..Default::default()
    }
}

#[cfg(test)]
use crate::content::mip::next_mip;

pub fn upload(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    layout: &wgpu::BindGroupLayout,
    data_layout: &wgpu::BindGroupLayout,
    white: &TextureBinding,
    model: &static_glb::StaticModel,
) -> Result<MeshBinding, String> {
    upload_impl(
        device,
        queue,
        layout,
        data_layout,
        white,
        model,
        None,
        None,
        None,
    )
}
pub fn upload_observed(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    layout: &wgpu::BindGroupLayout,
    data_layout: &wgpu::BindGroupLayout,
    white: &TextureBinding,
    model: &static_glb::StaticModel,
    observation: Option<(
        &mut crate::static_upload_events::Capture,
        crate::static_upload_events::Resource<'_>,
    )>,
) -> Result<MeshBinding, String> {
    upload_impl(
        device,
        queue,
        layout,
        data_layout,
        white,
        model,
        None,
        observation,
        None,
    )
}
/// Cold material bindings sharing geometry already owned by the private controller.
pub fn upload_with_geometry(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    layout: &wgpu::BindGroupLayout,
    data_layout: &wgpu::BindGroupLayout,
    white: &TextureBinding,
    model: &static_glb::StaticModel,
    geometry: &[MeshGeometry],
) -> Result<MeshBinding, String> {
    upload_with_geometry_observed(
        device,
        queue,
        layout,
        data_layout,
        white,
        model,
        geometry,
        None,
    )
}
pub fn upload_with_geometry_observed(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    layout: &wgpu::BindGroupLayout,
    data_layout: &wgpu::BindGroupLayout,
    white: &TextureBinding,
    model: &static_glb::StaticModel,
    geometry: &[MeshGeometry],
    controller: Option<(&mut crate::controller_upload_events::Capture, usize)>,
) -> Result<MeshBinding, String> {
    if geometry.len() != model.parts.len()
        || geometry.iter().zip(&model.parts).any(|(g, part)| {
            !g.buffer.usage().contains(wgpu::BufferUsages::VERTEX)
                || g.bytes.start % wgpu::VERTEX_ALIGNMENT != 0
                || g.bytes.end > g.buffer.size()
                || g.bytes.end.checked_sub(g.bytes.start)
                    != Some(
                        (part.vertices.len()
                            * std::mem::size_of::<crate::gpu_wgpu::drawing::Vertex3D>())
                            as u64,
                    )
        })
    {
        return Err("NATIVE_CONTROLLER_PLAYER_MATERIAL_GEOMETRY_INVALID".into());
    }
    upload_impl(
        device,
        queue,
        layout,
        data_layout,
        white,
        model,
        Some(geometry),
        None,
        controller,
    )
}
pub fn material_gpu_bytes(model: &static_glb::StaticModel) -> Result<u64, String> {
    estimated_gpu_bytes(model)?
        .checked_sub(
            model
                .parts
                .iter()
                .map(geometry_bytes)
                .sum(),
        )
        .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
}

/// Preserve part boundaries while grouping immutable vertices by the actual
/// device allocation limit. No concatenated CPU copy or cross-model arena.
fn geometry_groups(
    model: &static_glb::StaticModel,
    limit: u64,
) -> Result<Vec<std::ops::Range<usize>>, String> {
    let mut groups = Vec::new();
    let mut start = 0;
    let mut bytes = 0u64;
    for (index, part) in model.parts.iter().enumerate() {
        let size = geometry_bytes(part);
        if size == 0 || size > limit || size % wgpu::COPY_BUFFER_ALIGNMENT != 0 {
            return Err("STATIC_MESH_GEOMETRY_BUFFER_LIMIT".into());
        }
        if size > limit - bytes {
            groups.push(start..index);
            start = index;
            bytes = 0;
        }
        bytes += size;
    }
    if start < model.parts.len() {
        groups.push(start..model.parts.len());
    }
    Ok(groups)
}
fn upload_impl(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    layout: &wgpu::BindGroupLayout,
    data_layout: &wgpu::BindGroupLayout,
    white: &TextureBinding,
    model: &static_glb::StaticModel,
    geometry: Option<&[MeshGeometry]>,
    mut observation: Option<(
        &mut crate::static_upload_events::Capture,
        crate::static_upload_events::Resource<'_>,
    )>,
    mut controller: Option<(&mut crate::controller_upload_events::Capture, usize)>,
) -> Result<MeshBinding, String> {
    let bytes = if geometry.is_some() {
        material_gpu_bytes(model)?
    } else {
        estimated_gpu_bytes(model)?
    };
    if bytes > STATIC_MESH_GPU_BUDGET {
        return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into());
    }
    let mut upload = geometry.map_or_else(upload::Upload::default, upload::Upload::with_geometry);
    loop {
        let phase = crate::render_timeline::resource_scope("static-upload.synchronous-advance");
        let result = upload.advance(
            device,
            queue,
            layout,
            data_layout,
            white,
            model,
            &mut upload::Budget::default(),
            observation.as_mut().map(|(t, r)| (&mut **t, *r)),
            controller.as_mut().map(|(t, p)| (&mut **t, *p)),
            None,
        )?;
        drop(phase);
        if let Some(binding) = result {
            return Ok(binding);
        }
        let _submit = crate::render_timeline::resource_scope("static-upload.synchronous-submit");
        queue.submit([]);
    }
}
fn assemble_part(
    device: &wgpu::Device,
    data_layout: &wgpu::BindGroupLayout,
    white: &TextureBinding,
    part: &static_glb::StaticPart,
    geometry: &MeshGeometry,
    model: &static_glb::StaticModel,
    prepare_waterlines: bool,
    uploaded: [Option<usize>; 6],
    textures: &[std::sync::Arc<textures::Binding>],
    data_bindings: &mut BTreeMap<MaterialDataKey, wgpu::BindGroup>,
    mut observation: Option<(
        &mut crate::static_upload_events::Capture,
        crate::static_upload_events::Resource<'_>,
    )>,
    mut controller: Option<(&mut crate::controller_upload_events::Capture, usize)>,
) -> Result<MeshPartBinding, String> {
    let vertex_count = u32::try_from(part.mobile_upload.as_ref().map_or(part.vertices.len(), |p| p.corner_count)).map_err(|_| "mesh vertex budget")?;
    let bounds_cost = crate::render_timeline::sum_scope("static-upload.bounds");
    let (static_bounds, max_blade_height) = part.mobile_upload.as_ref()
        .map_or_else(|| part_bounds(part), |prepared| (prepared.bounds, prepared.blade_height));
    let [min,max] = static_bounds.map(glam::Vec3::from_array);
    let sort_center = ((min + max) * 0.5).to_array();
    drop(bounds_cost);
    Ok(MeshPartBinding {
        ray_surface: if geometry.buffer.usage().contains(wgpu::BufferUsages::BLAS_INPUT) {
            part.mobile_upload.as_ref().map_or_else(|| crate::gpu_wgpu::ray_scene::surface(part,model), |p| p.ray_surface.clone())
        } else { None },
        mobile_skin: None,
        water: part.water.clone(),
        graph: part.graph.clone(),
        static_bounds,
        max_blade_height,
        waterline: if prepare_waterlines && part.water.is_none() && !part.alpha_blend && part.alpha_cutoff < 0. {
            crate::waterline::Sections::from_mesh(&part.vertices, min, max)
        } else { None },
        material_data_sources: crate::native_material_images::ImportedSources {
            water: part.water.is_some(),
            auxiliary: uploaded[5],
            normal: uploaded[2],
            pbr: uploaded[3],
            occlusion: uploaded[4],
            strength: part.occlusion_strength,
            direction: part.toon_direction,
        },
        animated_bounds: None,
        data_bind_group: {
            let _cost = crate::render_timeline::sum_scope("static-upload.material-bind");
            let key = material_data_key(part);
            if let Some(binding) = data_bindings.get(&key) {
                binding.clone()
            } else {
                let _create = crate::render_timeline::sum_scope("static-upload.material-create");
                let binding = if controller.is_some() {
                    crate::material_data_binding::bind_controller_observed(
                        device,
                        data_layout,
                        uploaded[2].map(|i| &textures[i].texture).unwrap_or(white),
                        uploaded[3].map(|i| &textures[i].texture).unwrap_or(white),
                        uploaded[4].map(|i| &textures[i].texture).unwrap_or(white),
                        part.occlusion_strength,
                        part.toon_direction,
                        uploaded[5].map(|i| crate::material_data_binding::AuxiliaryBinding {
                            water: part.water.as_ref(),
                            texture: &textures[i],
                        }),
                        controller
                            .as_mut()
                            .map(|(trace, part)| (&mut **trace, *part)),
                    )
                } else {
                    crate::material_data_binding::bind_observed(
                        device,
                        data_layout,
                        uploaded[2].map(|i| &textures[i].texture).unwrap_or(white),
                        uploaded[3].map(|i| &textures[i].texture).unwrap_or(white),
                        uploaded[4].map(|i| &textures[i].texture).unwrap_or(white),
                        part.occlusion_strength,
                        part.toon_direction,
                        uploaded[5].map(|i| crate::material_data_binding::AuxiliaryBinding {
                            water: part.water.as_ref(),
                            texture: &textures[i],
                        }),
                        observation
                            .as_mut()
                            .map(|(trace, resource)| (&mut **trace, *resource)),
                    )
                };
                data_bindings.insert(key, binding.clone());
                binding
            }
        },
        geometry: geometry.clone(),
        vertex_count,
        color: part.color,
        texture: uploaded[0],
        emissive_texture: uploaded[1],
        // Negative values select an untextured blade, mutually exclusive with a normal map.
        normal_scale: part.blade_wind.map_or(part.normal_scale, |wind| wind.gpu_factor()),
        pbr_factors: part.pbr_factors,
        double_sided: part.double_sided,
        alpha_cutoff: part.alpha_cutoff,
        alpha_blend: part.alpha_blend,
        sort_center,
        toon: part.toon,
        toon_shadow: part.toon_shadow,
        cover_bounds: part.distance_band.and_then(|band|band.cover_bounds),
        outline: part.distance_band.map_or(part.outline, |band| band.gpu()),
        emissive: part.emissive,
    })
}

// Bounded resource payload for ordinary native Player / Studio preview. This
// is admission headroom, not an upfront allocation or total device VRAM limit.
pub const STATIC_MESH_GPU_BUDGET: u64 = 768 * 1024 * 1024;

/// Reuse the admitted material/texture bindings; only changed surface vertices upload.
/// Geometry owns a new allocation; shared material payload retains its identity.
pub fn upload_surface(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    template: &MeshBinding,
    model: &static_glb::StaticModel,
) -> Result<MeshBinding, String> {
    validate_surface(template, model)?;
    let mut geometry = upload::Geometry::default();
    loop {
        let ready = geometry.advance(device, queue, model, &mut upload::Budget::default(), None)?;
        queue.submit([]);
        if ready {
            break;
        }
    }
    assemble_surface(template, model, geometry.result)
}
pub fn validate_surface(
    template: &MeshBinding,
    model: &static_glb::StaticModel,
) -> Result<(), String> {
    if template.parts.len() != 1
        || model.parts.is_empty()
        || model.parts.len() > 3
        || template.parts[0].water.is_some()
        || template.parts[0].alpha_blend
        || template.parts[0].alpha_cutoff >= 0.
    {
        return Err("TERRAIN_MATERIAL_UNSUPPORTED".into());
    }
    Ok(())
}
pub fn assemble_surface(
    template: &MeshBinding,
    model: &static_glb::StaticModel,
    geometries: Vec<MeshGeometry>,
) -> Result<MeshBinding, String> {
    validate_surface(template, model)?;
    let mut parts = Vec::with_capacity(model.parts.len());
    for (source, geometry) in model.parts.iter().zip(geometries) {
        // The admitted opaque surface graph is geometry-independent. Retain its
        // Arc identity with the material; MeshPipelines owns hash-based reuse,
        // combination validation and compilation for static and terrain draws.
        let mut part = template.parts[0].clone();
        part.geometry = geometry;
        part.vertex_count = source.vertices.len() as u32;
        let mut min = glam::Vec3::splat(f32::INFINITY);
        let mut max = glam::Vec3::splat(f32::NEG_INFINITY);
        for v in &source.vertices {
            let p = glam::Vec3::from_array(v.position);
            min = min.min(p);
            max = max.max(p);
        }
        part.static_bounds = [min.to_array(), max.to_array()];
        part.sort_center = ((min + max) * 0.5).to_array();
        for i in 0..4 {
            part.color[i] *= source.color[i];
        }
        parts.push(part);
    }
    Ok(MeshBinding {
        gpu_bytes: surface_gpu_bytes(model)?,
        static_allocation: std::sync::Arc::new(()),
        shared_allocations: template
            .payload_allocations()
            .map(|(id, bytes)| (id.clone(), bytes))
            .collect(),
        parts,
        textures: template.textures.clone(),
    })
}
pub fn surface_gpu_bytes(model: &static_glb::StaticModel) -> Result<u64, String> {
    model
        .parts
        .iter()
        .try_fold(0u64, |sum, p| {
            sum.checked_add(std::mem::size_of_val(p.vertices.as_slice()) as u64)
        })
        .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
}

/// Explicit allocation payload: vertex buffers, distinct material uniforms,
/// and each distinct image/sampler/color-space mip chain. Not driver overhead.
pub fn estimated_gpu_bytes(model: &static_glb::StaticModel) -> Result<u64, String> {
    let mut bytes = 0u64;
    let mut seen = std::collections::BTreeSet::new();
    let mut materials = std::collections::BTreeSet::new();
    let mut add = |count: u64| -> Result<(), String> {
        bytes = bytes
            .checked_add(count)
            .ok_or("STATIC_RESOURCE_GPU_BUDGET_OVERFLOW")?;
        Ok(())
    };
    for part in &model.parts {
        add(geometry_bytes(part))?;
        if materials.insert(material_data_key(part)) {
            add(crate::material_data_binding::SETTINGS_BYTES as u64)?;
        }
        for (settings, srgb) in [
            (part.texture.as_ref(), !part.distance_band.is_some_and(|b| b.surface)),
            (part.emissive_texture.as_ref(), true),
            (part.normal_texture.as_ref(), false),
            (part.metallic_roughness_texture.as_ref(), false),
            (part.occlusion_texture.as_ref(), false),
            (part.auxiliary_texture.as_ref(), true),
        ] {
            let Some(settings) = settings else { continue };
            if !seen.insert(format!("{srgb}:{settings:?}")) {
                continue;
            }
            let image = model
                .images
                .get(settings.image)
                .ok_or("GLB texture image missing")?;
            let (mut width, mut height) = image.dimensions();
            if width == 0 || height == 0 {
                return Err("GLB texture is empty".into());
            }
            let mipmapped = sampler(settings).lod_max_clamp > 0.;
            loop {
                add(u64::from(width) * u64::from(height) * 4)?;
                if !mipmapped || (width == 1 && height == 1) {
                    break;
                }
                width = (width / 2).max(1);
                height = (height / 2).max(1);
            }
        }
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn grouped_geometry_respects_device_limit_and_part_boundaries() {
        let model = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
        let part = std::mem::size_of_val(model.parts[0].vertices.as_slice()) as u64;
        assert_eq!(geometry_groups(&model, part * 2).unwrap(), vec![0..2]);
        assert_eq!(geometry_groups(&model, part).unwrap(), vec![0..1, 1..2]);
        assert_eq!(
            geometry_groups(&model, part * 2 - 1).unwrap(),
            vec![0..1, 1..2]
        );
        assert_eq!(
            geometry_groups(&model, part - 1).unwrap_err(),
            "STATIC_MESH_GEOMETRY_BUFFER_LIMIT"
        );
        assert!(geometry_groups(&model, 0).is_err());
    }
    #[test]
    fn sized_mesh_read_rejects_length_changes_and_preserves_bytes() {
        use std::io::{Seek, SeekFrom, Write};
        let path = std::env::temp_dir().join(format!("g07-sized-mesh-{}.bin", std::process::id()));
        let mut writer = fs::OpenOptions::new()
            .create(true)
            .truncate(true)
            .read(true)
            .write(true)
            .open(&path)
            .unwrap();
        let bytes = (0..348000).map(|i| (i % 251) as u8).collect::<Vec<_>>();
        writer.write_all(&bytes).unwrap();
        let mut file = NativeFiles::open_read(&path).unwrap();
        file.seek(SeekFrom::Start(0)).unwrap();
        let length = file.metadata().unwrap().len();
        assert_eq!(read_sized_model_bytes(&mut file, length).unwrap(), bytes);
        assert_eq!(file.stream_position().unwrap(), length);
        writer.set_len(length + 1).unwrap();
        file.seek(SeekFrom::Start(0)).unwrap();
        assert_eq!(
            read_sized_model_bytes(&mut file, length).unwrap_err(),
            "RESOURCE_SIZE_CHANGED"
        );
        writer.set_len(length - 1).unwrap();
        file.seek(SeekFrom::Start(0)).unwrap();
        assert!(
            read_sized_model_bytes(&mut file, length)
                .unwrap_err()
                .starts_with("mesh read:")
        );
        assert!(
            read_sized_model_bytes(&mut file, static_glb::MAX_BYTES as u64 + 1)
                .unwrap_err()
                .contains("byte budget")
        );
        writer.set_len(0).unwrap();
        file.seek(SeekFrom::Start(0)).unwrap();
        assert!(read_sized_model_bytes(&mut file, 0).unwrap().is_empty());
        drop(file);
        drop(writer);
        fs::remove_file(path).unwrap();
    }
    #[test]
    fn non_mip_filters_clamp_lod_and_keep_wrap_modes() {
        let settings = static_glb::StaticTexture {
            image: 0,
            wrap_s: gltf::texture::WrappingMode::Repeat,
            wrap_t: gltf::texture::WrappingMode::MirroredRepeat,
            min_filter: Some(gltf::texture::MinFilter::Nearest),
            mag_filter: Some(gltf::texture::MagFilter::Linear),
        };
        let actual = sampler(&settings);
        assert_eq!(actual.lod_max_clamp, 0.0);
        assert_eq!(actual.min_filter, wgpu::FilterMode::Nearest);
        assert_eq!(actual.mag_filter, wgpu::FilterMode::Linear);
        assert_eq!(actual.address_mode_u, wgpu::AddressMode::Repeat);
        assert_eq!(actual.address_mode_v, wgpu::AddressMode::MirrorRepeat);
    }
    #[test]
    fn mips_are_linear_and_cover_odd_dimensions() {
        let source = RgbaImage::from_raw(2, 1, vec![0, 0, 0, 255, 255, 255, 255, 255]).unwrap();
        assert_eq!(
            next_mip(&source, true).get_pixel(0, 0).0,
            [188, 188, 188, 255]
        );
        let odd = RgbaImage::from_pixel(3, 5, image::Rgba([80, 120, 220, 255]));
        let mip = next_mip(&odd, true);
        assert_eq!(mip.dimensions(), (1, 2));
        assert!(mip.pixels().all(|pixel| pixel.0 == [80, 120, 220, 255]));
    }
    #[test]
    fn data_mips_do_not_apply_srgb_transfer() {
        let source = RgbaImage::from_raw(2, 1, vec![0, 128, 255, 0, 255, 128, 255, 255]).unwrap();
        assert_eq!(
            next_mip(&source, false).get_pixel(0, 0).0,
            [128, 128, 255, 128]
        );
        assert_eq!(
            next_mip(&source, true).get_pixel(0, 0).0,
            [188, 128, 255, 128]
        );
        let odd = RgbaImage::from_pixel(3, 5, image::Rgba([128, 128, 255, 64]));
        let mip = next_mip(&odd, false);
        assert_eq!(mip.dimensions(), (1, 2));
        assert!(mip.pixels().all(|pixel| pixel.0 == [128, 128, 255, 64]));
    }
}

#[cfg(test)]
mod mip_transfer_tests {
    use super::*;
    fn reference_mip(source: &RgbaImage, srgb: bool) -> RgbaImage {
        let width = (source.width() / 2).max(1);
        let height = (source.height() / 2).max(1);
        RgbaImage::from_fn(width, height, |x, y| {
            let mut sum = [0.0_f32; 4];
            let mut count = 0.0;
            for sy in y * source.height() / height..(y + 1) * source.height() / height {
                for sx in x * source.width() / width..(x + 1) * source.width() / width {
                    for (index, channel) in source.get_pixel(sx, sy).0.iter().enumerate() {
                        let value = f32::from(*channel) / 255.0;
                        sum[index] += if !srgb || index == 3 || value <= 0.04045 {
                            if !srgb || index == 3 {
                                value
                            } else {
                                value / 12.92
                            }
                        } else {
                            ((value + 0.055) / 1.055).powf(2.4)
                        };
                    }
                    count += 1.0;
                }
            }
            image::Rgba(std::array::from_fn(|i| {
                let value = sum[i] / count;
                let encoded = if !srgb || i == 3 {
                    value
                } else if value <= 0.0031308 {
                    12.92 * value
                } else {
                    1.055 * value.powf(1.0 / 2.4) - 0.055
                };
                (encoded * 255.0).round().clamp(0.0, 255.0) as u8
            }))
        })
    }

    #[test]
    fn byte_transfer_reuse_preserves_full_mip_chains() {
        for (width, height) in [(1, 9), (3, 5), (257, 259), (2048, 2048)] {
            for srgb in [false, true] {
                let source = RgbaImage::from_fn(width, height, |x, y| {
                    image::Rgba([
                        (x * 73 + y * 13) as u8,
                        (x * 17 + y * 197) as u8,
                        (x * 29 + y * 31) as u8,
                        (x * 7 + y * 53) as u8,
                    ])
                });
                let chain = |mut image: RgbaImage, f: fn(&RgbaImage, bool) -> RgbaImage| {
                    let mut levels = Vec::new();
                    while image.width() > 1 || image.height() > 1 {
                        image = f(&image, srgb);
                        levels.push(image.clone());
                    }
                    levels
                };
                let started = std::time::Instant::now();
                let expected = chain(source.clone(), reference_mip);
                let reference_ms = started.elapsed().as_secs_f64() * 1000.;
                let started = std::time::Instant::now();
                let actual = chain(source, next_mip);
                let candidate_ms = started.elapsed().as_secs_f64() * 1000.;
                assert_eq!(actual, expected);
                println!(
                    "MIP_COMPARE width={width} height={height} srgb={srgb} reference_ms={reference_ms:.3} candidate_ms={candidate_ms:.3}"
                );
            }
        }
    }
}

#[cfg(test)]
mod packed_raster_tests {
    use super::raster_indices;
    use crate::draw_types::Vertex3D;

    #[test]
    fn dense_indices_replay_all_attributes_and_keep_low_reuse_meshes_expanded() {
        let mut unique = Vec::new();
        for lane in 0..17 {
            let mut words = [0u32; 15];
            if lane < 15 {
                words[lane] = 0x80000000;
            } else {
                words[14] = 0x7fc00000 + lane as u32;
            }
            unique.push(bytemuck::cast::<_, Vertex3D>(words));
        }
        let mut vertices: Vec<_> = (0..99).map(|n| unique[n * 11 % unique.len()]).collect();
        let original = vertices.clone();
        let order = raster_indices(&mut vertices);
        assert_eq!(vertices.len(), 17);
        assert_eq!(order.len(), 105);
        for (corner, index) in original.iter().zip(&order) {
            assert_eq!(bytemuck::bytes_of(corner), bytemuck::bytes_of(&vertices[*index as usize]));
        }
        assert!(raster_indices(&mut unique).is_empty());
        assert_eq!(unique.len(), 17);
    }
}
