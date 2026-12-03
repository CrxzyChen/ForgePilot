//! Bounded, device-free adapter for published opaque/alpha-mask static GLB.
//! Runtime-only structures below are not authoring IDs or a public protocol.

use crate::{gpu_wgpu::drawing::Vertex3D, model_image_inspection::decode_model_image_with_budget};
use glam::{Mat4, Vec3};
use gltf::{buffer::Source, mesh::Mode};
use image::RgbaImage;
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeSet;

pub const MAX_BYTES: usize = 128 * 1024 * 1024;

// Derived expansion directions only: never change authored lighting normals.
// Weld within one primitive at a relative tolerance to join UV/hard-normal seams.
fn smooth_outline_normals(vertices: &mut [Vertex3D]) {
    let mut min = Vec3::splat(f32::INFINITY);
    let mut max = Vec3::splat(f32::NEG_INFINITY);
    for v in vertices.iter() {
        let p = Vec3::from_array(v.position);
        min = min.min(p);
        max = max.max(p);
    }
    let scale = ((max - min).max_element() as f64 * 1e-6).max(1e-12);
    let key = |p: [f32; 3]| p.map(|n| (n as f64 / scale).round() as i64);
    // Hash lookup only assigns a slot; never iterate it for float accumulation.
    // Preserve original corner order, including repeated indices and hard seams.
    let mut slots = std::collections::HashMap::<[i64; 3], usize>::new();
    let mut sums = Vec::<Vec3>::new();
    let mut corners = Vec::with_capacity(vertices.len());
    for v in vertices.iter() {
        let slot = *slots.entry(key(v.position)).or_insert_with(|| {
            sums.push(Vec3::ZERO);
            sums.len() - 1
        });
        sums[slot] += Vec3::from_array(v.normal);
        corners.push(slot);
    }
    for (v, slot) in vertices.iter_mut().zip(corners) {
        v.outline_normal = sums[slot]
            .normalize_or(Vec3::from_array(v.normal))
            .to_array();
    }
}

#[derive(Debug)]
pub struct StaticModel {
    pub parts: Vec<StaticPart>,
    pub images: Vec<RgbaImage>,
    pub texture_mips: crate::content::mip::Prepared,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum BladeWind {
    Individual(f32),
    Meadow(f32),
    ContactMeadow(f32),
}

impl BladeWind {
    pub fn gpu_factor(self) -> f32 {
        match self {
            Self::Individual(strength) => -strength,
            Self::Meadow(strength) => -(2.0 + strength),
            Self::ContactMeadow(strength) => -(4.0 + strength),
        }
    }
}

/// The four distances delimit entry and exit ramps. A missing ramp is always open.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DistanceBand {
    pub enter: [f32; 2],
    pub exit: [f32; 2],
    pub surface: bool,
    pub(crate) cover: bool,
    pub(crate) cover_bounds: Option<[f32; 4]>,
}
impl DistanceBand {
    fn read(settings: &Value) -> Result<Self, String> {
        ensure(settings.as_object().is_some_and(|v| v.len() == 4)
            && settings["version"] == 1 && settings.get("enter").is_some()
            && settings.get("exit").is_some(), "distance band fields")?;
        let ramp = |v: &Value| -> Result<[f32; 2], String> {
            if v.is_null() { return Ok([0., 0.]); }
            let values: [f32; 2] = serde_json::from_value(v.clone()).map_err(|_| "MODEL_GLB_INVALID: distance ramp")?;
            ensure(0. <= values[0] && values[0] < values[1] && values[1] <= 100000., "distance ramp order")?;
            Ok(values)
        };
        let enter = ramp(&settings["enter"])?;
        let exit = ramp(&settings["exit"])?;
        ensure((enter[1] > 0. || exit[1] > 0.) && (exit[1] == 0. || enter[1] <= exit[0]), "distance band order")?;
        let surface = match settings["surface"].as_str() {
            Some("model") => false, Some("triangulated-grid/1" | "triangulated-grid/2") => true,
            _ => return Err("MODEL_GLB_INVALID: distance band surface".into()),
        };
        Ok(Self { enter, exit, surface, cover: settings["surface"] == "triangulated-grid/2", cover_bounds: None })
    }
    // Opaque static bands and outlines occupy disjoint variants of the same
    // instance channel, keeping the portable 16-attribute desktop vertex layout.
    pub fn gpu(self) -> [f32; 4] {
        [-1.-self.enter[0], if self.surface { -1.-self.enter[1] } else { self.enter[1] }, if self.cover { -1.-self.exit[0] } else { self.exit[0] }, self.exit[1]]
    }
}
#[derive(Clone, Debug)]
pub(crate) struct TriangleCluster {
    pub(crate) first: u32,
    pub(crate) end: u32,
    pub(crate) bounds: [[f32; 3]; 2],
}

#[path = "surface_grid_bounds.rs"]
pub(crate) mod surface_grid_bounds;
#[derive(Clone, Debug)]
pub(crate) struct MobileUpload {
    pub(crate) survey: Option<std::sync::Arc<surface_grid_bounds::Bounds>>,
    pub bounds: [[f32; 3]; 2],
    pub blade_height: f32,
    pub ray_surface: Option<std::sync::Arc<[[u8; 8]]>>,
    // Packed corner order, including enough trailing zeros to align the next vertex range.
    pub indices: std::sync::Arc<[u32]>,
    pub corner_count: usize,
    pub(crate) clusters: std::sync::Arc<[TriangleCluster]>,
}

#[derive(Debug)]
pub struct StaticPart {
    pub vertex_mapping: Option<VertexMapping>,
    pub vertices: Vec<Vertex3D>,
    pub(crate) mobile_upload: Option<Box<MobileUpload>>,

    pub color: [f32; 4],
    pub texture: Option<StaticTexture>,
    pub emissive_texture: Option<StaticTexture>,
    pub normal_texture: Option<StaticTexture>,
    pub metallic_roughness_texture: Option<StaticTexture>,
    pub occlusion_texture: Option<StaticTexture>,
    pub occlusion_strength: f32,
    pub normal_scale: f32,
    pub blade_wind: Option<BladeWind>,
    pub distance_band: Option<DistanceBand>,
    pub water: Option<crate::material::water::Water>,
    pub graph: Option<std::sync::Arc<crate::material::graph::Program>>,
    pub auxiliary_texture: Option<StaticTexture>,
    pub pbr_factors: [f32; 2],
    pub double_sided: bool,
    pub alpha_cutoff: f32,
    pub alpha_blend: bool,
    pub toon: [f32; 3],
    pub toon_shadow: [f32; 3],
    pub toon_direction: [f32; 3],
    pub outline: [f32; 4],
    pub emissive: [f32; 3],
}

#[derive(Debug)]
pub struct VertexMapping {
    pub part_id: String,
    pub source_part_id: String,
    pub vertex_ids: Vec<String>,
}

fn expand_vertex_mapping(
    mut mapping: Value,
    indices: &[u32],
    count: usize,
) -> Result<VertexMapping, String> {
    let validation = crate::render_timeline::sum_scope("animation.glb-mapping-validation");
    ensure(
        mapping.as_object().is_some_and(|v| v.len() == 4) && mapping["version"] == 1,
        "vertex mapping version/shape",
    )?;
    fn semantic(v: &Value) -> Result<&str, String> {
        let id = v.as_str().ok_or("MODEL_GLB_INVALID: vertex mapping ID")?;
        // Eager byte predicates keep the same ASCII language while allowing
        // vectorized validation instead of a branch for every ID character.
        ensure(
            !id.is_empty()
                && id.len() <= 160
                && id.contains(':')
                && id.bytes().fold(true, |valid, b| {
                    valid
                        & (b.is_ascii_lowercase()
                            | b.is_ascii_digit()
                            | matches!(b, b'_' | b':' | b'.' | b'/' | b'-'))
                }),
            "vertex mapping semantic ID",
        )?;
        Ok(id)
    }
    let ids = mapping["vertexIds"]
        .as_array()
        .ok_or("MODEL_GLB_INVALID: vertex IDs")?;
    ensure(ids.len() == count, "vertex mapping count")?;
    for id in ids {
        semantic(id)?;
    } // Validate even unreferenced vertices.
    semantic(&mapping["partId"])?;
    semantic(&mapping["sourcePartId"])?;
    drop(validation);
    let _expansion = crate::render_timeline::sum_scope("animation.glb-mapping-expand");
    // The validated JSON is disposable. Move each first occurrence instead of
    // retaining its string and allocating an identical copy for the render mesh.
    let Value::Array(ids) = mapping["vertexIds"].take() else {
        unreachable!()
    };
    let mut ids = ids
        .into_iter()
        .map(|v| {
            let Value::String(id) = v else { unreachable!() };
            Some(id)
        })
        .collect::<Vec<_>>();
    let mut first = vec![0usize; count];
    let mut expanded: Vec<String> = Vec::with_capacity(indices.len());
    for &index in indices {
        let index = index as usize; // All accessor indices were checked before entry.
        if let Some(id) = ids[index].take() {
            first[index] = expanded.len();
            expanded.push(id);
        } else {
            expanded.push(expanded[first[index]].clone());
        }
    }
    let Value::String(part_id) = mapping["partId"].take() else {
        unreachable!()
    };
    let Value::String(source_part_id) = mapping["sourcePartId"].take() else {
        unreachable!()
    };
    Ok(VertexMapping {
        part_id,
        source_part_id,
        vertex_ids: expanded,
    })
}

#[derive(Debug, Clone)]
pub struct StaticTexture {
    pub image: usize,
    pub wrap_s: gltf::texture::WrappingMode,
    pub wrap_t: gltf::texture::WrappingMode,
    pub min_filter: Option<gltf::texture::MinFilter>,
    pub mag_filter: Option<gltf::texture::MagFilter>,
}

fn ensure(condition: bool, message: &str) -> Result<(), String> {
    if condition {
        Ok(())
    } else {
        Err(format!("MODEL_GLB_INVALID: {message}"))
    }
}

fn no_extensions(value: &Value, depth: usize) -> Result<(), String> {
    ensure(depth <= 128, "JSON depth budget")?;
    match value {
        Value::Object(fields) => {
            for (key, child) in fields {
                // Extras are uninterpreted metadata, not features or executable code.
                if key == "extras" || (depth == 0 && key == "extensions") {
                    continue;
                }
                ensure(
                    key != "extensions",
                    "extensions require an explicit supported conversion",
                )?;
                no_extensions(child, depth + 1)?;
            }
        }
        Value::Array(items) => {
            for child in items {
                no_extensions(child, depth + 1)?;
            }
        }
        _ => {}
    }
    Ok(())
}

pub fn decode(bytes: &[u8]) -> Result<StaticModel, String> {
    decode_with_image_budget(bytes, 256 * 1024 * 1024)
}

fn decode_with_image_budget(bytes: &[u8], image_budget: usize) -> Result<StaticModel, String> {
    crate::resource_decode_cost::measure(
        "glb-decode",
        bytes.len(),
        || decode_with_image_budget_inner(bytes, image_budget),
        |value| {
            let vertices = value
                .parts
                .iter()
                .map(|p| p.vertices.len() as u64)
                .sum::<u64>();
            (
                vertices * std::mem::size_of::<crate::gpu_wgpu::drawing::Vertex3D>() as u64
                    + value
                        .images
                        .iter()
                        .map(|i| i.as_raw().len() as u64)
                        .sum::<u64>()
                    + value.texture_mips.allocation_bytes() as u64,
                vertices,
            )
        },
    )
}

fn decode_with_image_budget_inner(
    source: &[u8],
    image_budget: usize,
) -> Result<StaticModel, String> {
    let cooked = super::mesh_lod_delivery::materialize(source)?;
    let bytes = cooked.as_deref().unwrap_or(source);
    ensure(
        bytes.len() >= 28 && bytes.len() <= MAX_BYTES,
        "container size budget",
    )?;
    let container_cost = crate::render_timeline::sum_scope("animation.glb-container");
    let container =
        gltf::binary::Glb::from_slice(bytes).map_err(|e| format!("MODEL_GLB_CONTAINER: {e}"))?;
    ensure(
        container.header.length as usize == bytes.len() && bytes.len() % 4 == 0,
        "container length or alignment",
    )?;
    ensure(container.json.len() <= 16 * 1024 * 1024, "JSON size budget")?;
    drop(container_cost);
    let json_cost = crate::render_timeline::sum_scope("animation.glb-json");
    let mut json: Value =
        serde_json::from_slice(&container.json).map_err(|e| format!("MODEL_GLB_JSON: {e}"))?;
    drop(json_cost);
    let admission_cost = crate::render_timeline::sum_scope("animation.glb-admission");
    // This root extension is a required native capability marker, not executable
    // source. Old readers reject it instead of silently dropping graph effects.
    const GRAPH_EXTENSION: &str = "FORGEPILOT_material_graph";
    let graph_material = json
        .get("materials")
        .and_then(Value::as_array)
        .is_some_and(|materials| {
            materials.iter().any(|m| {
                m.get("extras")
                    .and_then(|e| e.get("forgepilotMaterialGraph"))
                    .is_some()
            })
        });
    if graph_material {
        ensure(
            json.get("extensions")
                == Some(&serde_json::json!({"FORGEPILOT_material_graph":{"version":1}}))
                && json.get("extensionsUsed") == Some(&serde_json::json!([GRAPH_EXTENSION]))
                && json.get("extensionsRequired") == Some(&serde_json::json!([GRAPH_EXTENSION])),
            "MATERIAL_GRAPH_CAPABILITY_REQUIRED",
        )?;
    } else {
        ensure(
            json.get("extensions").is_none(),
            "extensions require supported conversion",
        )?;
    }
    no_extensions(&json, 0)?;
    for key in [
        "animations",
        "skins",
        "extensionsRequired",
        "extensionsUsed",
    ] {
        if let Some(value) = json.get(key) {
            ensure(
                value.as_array().is_some_and(Vec::is_empty)
                    || (graph_material && matches!(key, "extensionsRequired" | "extensionsUsed")),
                "animated or extended asset",
            )?;
        }
    }
    for (key, limit) in [
        ("nodes", 2048),
        ("scenes", 256),
        ("meshes", 250),
        ("materials", 16),
        ("images", 256),
        ("textures", 256),
        ("samplers", 256),
        ("accessors", 4096),
        ("bufferViews", 4096),
    ] {
        if let Some(value) = json.get(key) {
            ensure(
                value.as_array().is_some_and(|items| items.len() <= limit),
                "table size budget",
            )?;
        }
    }
    // The generic geometry reader does not know our extension. Only after exact
    // capability admission remove the root marker from its disposable input;
    // its full standard glTF validation remains enabled. The graph stays in extras.
    drop(admission_cost);
    let schema_cost = crate::render_timeline::sum_scope("animation.glb-schema");
    if graph_material {
        for key in ["extensions", "extensionsRequired", "extensionsUsed"] {
            json.as_object_mut().unwrap().remove(key);
        }
    }
    // Graph conversion previously serialized the admitted Value into a rebuilt
    // GLB; deserialize that same Value directly. Unconverted assets still parse
    // the original JSON, preserving duplicate-field rejection by the glTF reader.
    // Borrow the binary chunk; from_json runs the full original schema validator.
    let root = if graph_material {
        gltf::json::Root::deserialize(&json)
    } else {
        serde_json::from_slice(&container.json)
    }
    .map_err(|e| format!("MODEL_GLB_SCHEMA: {e}"))?;
    // gltf-json 1.4's POSITION min/max hook indexes before its range diagnostic.
    // Reject bad attributes before entering that hook; retain all other validation.
    for primitive in root.meshes.iter().flat_map(|mesh| &mesh.primitives) {
        if primitive
            .attributes
            .values()
            .any(|index| index.value() >= root.accessors.len())
        {
            return Err("MODEL_GLB_SCHEMA: primitive attribute accessor out of range".into());
        }
    }
    let model = gltf::Document::from_json(root).map_err(|e| format!("MODEL_GLB_SCHEMA: {e}"))?;
    drop(schema_cost);
    let _geometry_cost = crate::render_timeline::sum_scope("animation.glb-geometry");
    let blob = container.bin.as_deref().ok_or("MODEL_GLB_BINARY_MISSING")?;
    ensure(model.buffers().len() == 1, "one embedded buffer required")?;
    let buffer = model.buffers().next().ok_or("MODEL_GLB_BINARY_MISSING")?;
    ensure(
        matches!(buffer.source(), Source::Bin)
            && buffer.length() <= blob.len()
            && blob.len() - buffer.length() <= 3,
        "external or inconsistent buffer",
    )?;
    let blob = &blob[..buffer.length()];
    for view in model.views() {
        ensure(
            view.buffer().index() == 0
                && view
                    .offset()
                    .checked_add(view.length())
                    .is_some_and(|end| end <= blob.len()),
            "buffer view range",
        )?;
    }
    for accessor in model.accessors() {
        ensure(
            accessor.sparse().is_none() && accessor.count() > 0 && accessor.count() <= 300000,
            "sparse accessor or count budget",
        )?;
        let view = accessor.view().ok_or("MODEL_GLB_ACCESSOR_VIEW_MISSING")?;
        let stride = view.stride().unwrap_or(accessor.size());
        ensure(
            stride >= accessor.size()
                && view
                    .offset()
                    .checked_add(accessor.offset())
                    .is_some_and(|offset| offset % accessor.data_type().size() == 0)
                && stride % accessor.data_type().size() == 0
                && accessor
                    .offset()
                    .checked_add(
                        stride
                            .checked_mul(accessor.count() - 1)
                            .ok_or("MODEL_GLB_ACCESSOR_OVERFLOW")?,
                    )
                    .and_then(|n| n.checked_add(accessor.size()))
                    .is_some_and(|end| end <= view.length()),
            "accessor byte range",
        )?;
    }
    let derived =
        crate::content::texture_delivery::load(source, model.images().len(), image_budget)?;
    let mut supplied = derived.map(|data| (data.images.into_iter(), data.mips));
    let mut images = Vec::new();
    let mut decoded_bytes = 0usize;
    for image in model.images() {
        let gltf::image::Source::View { view, mime_type } = image.source() else {
            return Err("MODEL_GLB_EXTERNAL_IMAGE_UNSUPPORTED".into());
        };
        ensure(
            mime_type == "image/png" || mime_type == "image/jpeg",
            "image MIME",
        )?;
        let encoded = &blob[view.offset()..view.offset() + view.length()];
        let (decoded, actual_mime) = if let Some((images, _)) = &mut supplied {
            // Full decoding was verified by the pinned preparation algorithm.
            // The original content hash, GLB schema and MIME remain admitted here.
            let actual =
                match image::guess_format(encoded).map_err(|_| "MODEL_IMAGE_FORMAT_INVALID")? {
                    image::ImageFormat::Png
                        if encoded.ends_with(&[0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]) =>
                    {
                        "image/png"
                    }
                    image::ImageFormat::Jpeg if encoded.ends_with(&[255, 217]) => "image/jpeg",
                    _ => return Err("MODEL_IMAGE_FORMAT_INVALID".into()),
                };
            (images.next().ok_or("TEXTURE_DELIVERY_IMAGE_COUNT")?, actual)
        } else {
            decode_model_image_with_budget(encoded, (image_budget - decoded_bytes) as u64)?
        };
        ensure(actual_mime == mime_type, "image MIME mismatch")?;
        decoded_bytes += decoded.as_raw().len();
        ensure(decoded_bytes <= image_budget, "decoded image budget")?;
        images.push(decoded);
    }
    let mut parents = vec![None; model.nodes().len()];
    for node in model.nodes() {
        ensure(
            node.skin().is_none() && node.weights().is_none(),
            "deformation unsupported",
        )?;
        for child in node.children() {
            ensure(
                parents[child.index()].is_none(),
                "duplicate parent or child",
            )?;
            parents[child.index()] = Some(node.index());
        }
    }
    for node in model.nodes() {
        let mut chain = BTreeSet::new();
        let mut current = Some(node.index());
        while let Some(index) = current {
            ensure(
                chain.len() <= 128 && chain.insert(index),
                "hierarchy depth or cycle",
            )?;
            current = parents[index];
        }
    }
    let scene = model
        .default_scene()
        .or_else(|| model.scenes().next())
        .ok_or("MODEL_GLB_SCENE_MISSING")?;
    let mut visited = BTreeSet::new();
    let mut queue = Vec::new();
    for root in scene.nodes() {
        ensure(parents[root.index()].is_none(), "scene root has a parent")?;
        queue.push((root, Mat4::IDENTITY));
    }
    let mut parts = Vec::new();
    let mut triangles = 0usize;
    let mut checked_surveys = BTreeSet::new();
    let mut mesh_uses = vec![0usize; model.meshes().len()];
    for node in model.nodes() {
        if let Some(mesh) = node.mesh() {
            mesh_uses[mesh.index()] += 1;
        }
    }
    while let Some((node, parent)) = queue.pop() {
        ensure(visited.insert(node.index()), "duplicate selected node")?;
        if let gltf::scene::Transform::Decomposed { rotation, .. } = node.transform() {
            let norm = rotation.iter().map(|v| v * v).sum::<f32>();
            ensure(
                norm.is_finite() && (norm - 1.0).abs() <= 1e-4,
                "nonunit rotation",
            )?;
        }
        let local = Mat4::from_cols_array_2d(&node.transform().matrix());
        ensure(
            local.x_axis.w == 0.0
                && local.y_axis.w == 0.0
                && local.z_axis.w == 0.0
                && local.w_axis.w == 1.0,
            "non-affine transform",
        )?;
        let world = parent * local;
        let scale_product = world.x_axis.truncate().length()
            * world.y_axis.truncate().length()
            * world.z_axis.truncate().length();
        ensure(
            world.is_finite()
                && world.determinant().is_finite()
                && scale_product.is_finite()
                && scale_product > 0.0
                && world.determinant().abs() / scale_product > 1e-8,
            "singular or nonfinite transform",
        )?;
        let normal_matrix = world.inverse().transpose();
        ensure(normal_matrix.is_finite(), "nonfinite inverse transform")?;
        for child in node.children() {
            queue.push((child, world));
        }
        let Some(mesh) = node.mesh() else {
            continue;
        };
        ensure(mesh.weights().is_none(), "morph weights unsupported")?;
        for primitive in mesh.primitives() {
            ensure(
                parts.len() < 250
                    && primitive.mode() == Mode::Triangles
                    && primitive.morph_targets().len() == 0,
                "primitive mode or budget",
            )?;
            for (semantic, accessor) in primitive.attributes() {
                ensure(
                    matches!(
                        semantic,
                        gltf::Semantic::Positions
                            | gltf::Semantic::Normals
                            | gltf::Semantic::TexCoords(0)
                            | gltf::Semantic::Tangents
                    ),
                    "unsupported vertex attribute",
                )?;
                use gltf::accessor::{DataType, Dimensions};
                let supported = match semantic {
                    gltf::Semantic::Tangents => {
                        accessor.data_type() == DataType::F32
                            && accessor.dimensions() == Dimensions::Vec4
                            && !accessor.normalized()
                    }
                    gltf::Semantic::Positions | gltf::Semantic::Normals => {
                        accessor.data_type() == DataType::F32
                            && accessor.dimensions() == Dimensions::Vec3
                            && !accessor.normalized()
                    }
                    gltf::Semantic::TexCoords(0) => {
                        accessor.dimensions() == Dimensions::Vec2
                            && match accessor.data_type() {
                                DataType::F32 => !accessor.normalized(),
                                DataType::U8 | DataType::U16 => accessor.normalized(),
                                _ => false,
                            }
                    }
                    _ => false,
                };
                ensure(supported, "vertex accessor encoding")?;
            }
            if let Some(indices) = primitive.indices() {
                use gltf::accessor::{DataType, Dimensions};
                ensure(
                    indices.dimensions() == Dimensions::Scalar
                        && !indices.normalized()
                        && matches!(
                            indices.data_type(),
                            DataType::U8 | DataType::U16 | DataType::U32
                        )
                        && indices.view().is_some_and(|v| v.stride().is_none()),
                    "index accessor encoding",
                )?;
            }
            let material = primitive.material();
            let mut outline = [0.0; 4];
            if let Some(settings) = material.index().and_then(|index| {
                json.get("materials")?
                    .get(index)?
                    .get("extras")?
                    .get("forgepilotOutline")
            }) {
                let object = settings
                    .as_object()
                    .ok_or("MODEL_GLB_INVALID: outline object")?;
                ensure(
                    object.len() == 3 && settings["version"].as_u64() == Some(1),
                    "outline version/fields",
                )?;
                let unit = |v: &Value| -> Result<f32, String> {
                    let n = v.as_f64().ok_or("MODEL_GLB_INVALID: outline number")?;
                    ensure(n.is_finite() && (0.0..=1.0).contains(&n), "outline range")?;
                    Ok(n as f32)
                };
                let color = settings["color"]
                    .as_array()
                    .ok_or("MODEL_GLB_INVALID: outline color")?;
                ensure(color.len() == 3, "outline color length")?;
                outline = [
                    unit(&settings["width"])?,
                    unit(&color[0])?,
                    unit(&color[1])?,
                    unit(&color[2])?,
                ];
            }
            let mut toon = [-1.0, 0.0, 2.0];
            let mut toon_shadow = [1.0; 3];
            let mut toon_direction = [0.0; 3];
            if let Some(settings) = material.index().and_then(|index| {
                json.get("materials")?
                    .get(index)?
                    .get("extras")?
                    .get("forgepilotToon")
            }) {
                let object = settings
                    .as_object()
                    .ok_or("MODEL_GLB_INVALID: toon object")?;
                ensure(
                    object.keys().all(|k| {
                        [
                            "version",
                            "threshold",
                            "softness",
                            "shadowColor",
                            "bands",
                            "lightDirection",
                        ]
                        .contains(&k.as_str())
                    }) && settings["version"].as_u64() == Some(1),
                    "toon version/fields",
                )?;
                let bands = match settings.get("bands") {
                    None => 2,
                    Some(v) => v.as_u64().ok_or("MODEL_GLB_INVALID: toon bands integer")?,
                };
                ensure((2..=8).contains(&bands), "toon bands range")?;
                let unit = |value: &Value| -> Result<f32, String> {
                    let n = value.as_f64().ok_or("MODEL_GLB_INVALID: toon number")?;
                    ensure(n.is_finite() && (0.0..=1.0).contains(&n), "toon range")?;
                    Ok(n as f32)
                };
                toon = [
                    unit(&settings["threshold"])?,
                    unit(&settings["softness"])?,
                    bands as f32,
                ];
                let colors = settings["shadowColor"]
                    .as_array()
                    .ok_or("MODEL_GLB_INVALID: toon color")?;
                ensure(colors.len() == 3, "toon color length")?;
                toon_shadow = [unit(&colors[0])?, unit(&colors[1])?, unit(&colors[2])?];
                if let Some(direction) = settings.get("lightDirection") {
                    let values = direction
                        .as_array()
                        .ok_or("MODEL_GLB_INVALID: toon light direction")?;
                    ensure(values.len() == 3, "toon light direction length")?;
                    let mut length_squared = 0.0_f64;
                    for (index, value) in values.iter().enumerate() {
                        let n = value
                            .as_f64()
                            .ok_or("MODEL_GLB_INVALID: toon light direction number")?;
                        ensure(
                            n.is_finite() && (-1.0..=1.0).contains(&n),
                            "toon light direction range",
                        )?;
                        length_squared += n * n;
                        toon_direction[index] = n as f32;
                    }
                    ensure(length_squared >= 1e-16, "toon light direction is zero")?;
                }
            }
            let pbr = material.pbr_metallic_roughness();
            let pbr_settings = material.index().and_then(|index| {
                json.get("materials")?
                    .get(index)?
                    .get("extras")?
                    .get("forgepilotPbr")
            });
            let pbr_factors = if let Some(settings) = pbr_settings {
                ensure(
                    settings.as_object().is_some_and(|o| o.len() == 1) && settings["version"] == 1,
                    "PBR version",
                )?;
                ensure(toon[0] < 0.0, "PBR and Toon modes are exclusive")?;
                let factors = [pbr.metallic_factor(), pbr.roughness_factor()];
                ensure(
                    factors
                        .iter()
                        .all(|v| v.is_finite() && (0.0..=1.0).contains(v)),
                    "PBR factor range",
                )?;
                factors
            } else {
                [-1.0, 1.0]
            };
            ensure(
                (pbr_settings.is_some() || pbr.metallic_roughness_texture().is_none())
                    && (pbr_settings.is_some()
                        || (pbr.metallic_factor() == 0.0 && pbr.roughness_factor() == 1.0)),
                "material needs explicit base-color conversion",
            )?;
            let mut color = pbr.base_color_factor();
            ensure(
                material.alpha_mode() != gltf::material::AlphaMode::Blend || outline[0] == 0.0,
                "BLEND with outline is not supported; preserve the source and use a separate opaque outline part",
            )?;
            let emissive = material.emissive_factor();
            ensure(
                emissive
                    .iter()
                    .all(|v| v.is_finite() && (0.0..=1.0).contains(v)),
                "emissive factor",
            )?;
            ensure(
                color
                    .iter()
                    .all(|v| v.is_finite() && (0.0..=1.0).contains(v)),
                "base color factor",
            )?;
            let alpha_cutoff = if material.alpha_mode() == gltf::material::AlphaMode::Mask {
                let cutoff = material.alpha_cutoff().unwrap_or(0.5);
                ensure(
                    cutoff.is_finite() && (0.0..=1.0).contains(&cutoff),
                    "alpha cutoff",
                )?;
                cutoff
            } else {
                if material.alpha_mode() != gltf::material::AlphaMode::Blend {
                    color[3] = 1.0;
                }
                -1.0
            };
            let read_texture = |info: gltf::texture::Info| {
                ensure(info.tex_coord() == 0, "only UV0 supported")?;
                let texture = info.texture();
                let sampler = texture.sampler();
                Ok::<_, String>(StaticTexture {
                    image: texture.source().index(),
                    wrap_s: sampler.wrap_s(),
                    wrap_t: sampler.wrap_t(),
                    min_filter: sampler.min_filter(),
                    mag_filter: sampler.mag_filter(),
                })
            };
            let water = material
                .index()
                .and_then(|index| {
                    json.get("materials")?
                        .get(index)?
                        .get("extras")?
                        .get("forgepilotWater")
                })
                .map(crate::material::water::Water::parse)
                .transpose()?;
            let graph = material
                .index()
                .and_then(|index| {
                    json.get("materials")?
                        .get(index)?
                        .get("extras")?
                        .get("forgepilotMaterialGraph")
                })
                .map(crate::material::graph::compile)
                .transpose()?
                .map(std::sync::Arc::new);
            if graph.is_some() {
                ensure(
                    pbr_settings.is_some()
                        && toon[0] < 0.
                        && water.is_none()
                        && material
                            .index()
                            .and_then(|index| {
                                json.get("materials")?
                                    .get(index)?
                                    .get("extras")?
                                    .get("forgepilotOutline")
                            })
                            .is_none()
                        && material.alpha_mode() == gltf::material::AlphaMode::Opaque
                        && pbr.base_color_factor()[3] == 1.,
                    "MATERIAL_GRAPH_COMBINATION",
                )?;
            }
            let auxiliary_texture = if let Some(w) = &water {
                ensure(
                    pbr_factors[0] == 0.
                        && toon[0] < 0.
                        && outline[0] == 0.
                        && material.alpha_mode() == gltf::material::AlphaMode::Opaque
                        && pbr.base_color_factor()[3] == 1.
                        && material.normal_texture().is_none()
                        && pbr.metallic_roughness_texture().is_none()
                        && material.emissive_texture().is_none()
                        && emissive == [0.; 3],
                    "water material combination",
                )?;
                let sky = model
                    .textures()
                    .nth(w.sky_texture.index)
                    .ok_or("MATERIAL_WATER_SKY_MISSING")?;
                Some(StaticTexture {
                    image: sky.source().index(),
                    wrap_s: gltf::texture::WrappingMode::Repeat,
                    wrap_t: gltf::texture::WrappingMode::ClampToEdge,
                    min_filter: Some(gltf::texture::MinFilter::LinearMipmapLinear),
                    mag_filter: Some(gltf::texture::MagFilter::Linear),
                })
            } else if let Some(index) = graph.as_ref().and_then(|g| g.layer_texture) {
                let layer = model
                    .textures()
                    .nth(index)
                    .ok_or("MATERIAL_GRAPH_LAYER_MISSING")?;
                let sampler = layer.sampler();
                Some(StaticTexture {
                    image: layer.source().index(),
                    wrap_s: sampler.wrap_s(),
                    wrap_t: sampler.wrap_t(),
                    min_filter: sampler.min_filter(),
                    mag_filter: sampler.mag_filter(),
                })
            } else {
                None
            };
            let texture = pbr.base_color_texture().map(read_texture).transpose()?;
            let emissive_texture = material.emissive_texture().map(read_texture).transpose()?;
            let metallic_roughness_texture = pbr
                .metallic_roughness_texture()
                .map(read_texture)
                .transpose()?;
            let mut occlusion_strength = 0.0;
            let occlusion_texture = if let Some(info) = material.occlusion_texture() {
                occlusion_strength = info.strength();
                ensure(
                    info.tex_coord() == 0
                        && occlusion_strength.is_finite()
                        && (0.0..=1.0).contains(&occlusion_strength),
                    "occlusion texture UV0 or strength",
                )?;
                let texture = info.texture();
                let sampler = texture.sampler();
                Some(StaticTexture {
                    image: texture.source().index(),
                    wrap_s: sampler.wrap_s(),
                    wrap_t: sampler.wrap_t(),
                    min_filter: sampler.min_filter(),
                    mag_filter: sampler.mag_filter(),
                })
            } else {
                None
            };
            let mut normal_scale = 0.0;
            let normal_texture = if let Some(info) = material.normal_texture() {
                normal_scale = info.scale();
                ensure(
                    info.tex_coord() == 0
                        && normal_scale.is_finite()
                        && (0.0..=4.0).contains(&normal_scale),
                    "normal texture UV0 or scale",
                )?;
                let texture = info.texture();
                let sampler = texture.sampler();
                Some(StaticTexture {
                    image: texture.source().index(),
                    wrap_s: sampler.wrap_s(),
                    wrap_t: sampler.wrap_t(),
                    min_filter: sampler.min_filter(),
                    mag_filter: sampler.mag_filter(),
                })
            } else {
                None
            };
            let accessor_cost = crate::render_timeline::sum_scope("animation.glb-accessors");
            let mut distance_band = material.index().and_then(|i| json["materials"][i]["extras"].get("forgepilotDistanceBand"))
                .map(DistanceBand::read).transpose()?;
            let projected = distance_band.is_some_and(|band| band.surface);
            if distance_band.is_some() {
                ensure(material.alpha_mode() == gltf::material::AlphaMode::Opaque && water.is_none()
                    && graph.is_none() && outline[0] == 0., "distance band requires opaque static material")?;
            }
            if projected {
                let image_index = texture.as_ref().ok_or("MODEL_GLB_INVALID: missing surface grid")?.image;
                let image = &images[image_index];
                let cover = distance_band.is_some_and(|band| band.cover);
                if checked_surveys.insert((image_index,cover)) {
                    let word = |i: u32| u32::from_le_bytes(image.get_pixel(i % image.width(), i / image.width()).0);
                    ensure(image.width() >= 4 && image.height() >= 1, "surface grid header")?;
                    let sizes = word(1); let dims = word(2);
                    let (sx,sz) = (sizes & 65535,sizes >> 16); let (nx,nz) = (dims & 65535,dims >> 16);
                    let count=4 + u64::from(sx+sz) + u64::from(nx)*u64::from(nz);
                    ensure(word(3) == 1 && sx > 0 && sz > 0 && nx >= 2 && nz >= 2
                        && count <= u64::from(image.width())*u64::from(image.height()), "surface grid dimensions")?;
                    for (start, span, knots) in [(4,sx,nx),(4+sx,sz,nz)] {
                        let mut offset=0;
                        for cell in 0..knots-1 {
                            ensure(offset<span, "surface grid incomplete axis")?;
                            let width=word(start+offset)>>24;
                            ensure(width>0 && offset+width<=span, "surface grid cell width")?;
                            for dx in 0..width {
                                ensure(word(start+offset+dx)==cell|(dx<<16)|(width<<24), "surface grid axis lookup")?;
                            }
                            offset+=width;
                        }
                        ensure(offset==span, "surface grid axis span")?;
                    }
                    ensure(((4+sx+sz)..count as u32).all(|i| word(i)<=16_000_000), "surface grid elevation range")?;
                    if cover {
                        let end = u64::from(image.width())*u64::from(image.height());
                        let count=count.div_ceil(u64::from(image.width()))*u64::from(image.width());
                        ensure(count+3 <= end, "missing vegetation cover grid")?;
                        let dimensions = word(count as u32+1);
                        let (w,h) = (dimensions & 65535, dimensions >> 16);
                        let step = f32::from_bits(word(count as u32+2));
                        ensure(w>=2 && h>=2 && (0.125..=64.).contains(&step) &&
                            count+3+(u64::from(w)*u64::from(h)).div_ceil(4)<=end, "vegetation cover grid bounds")?;
                    }
                }
                if let Some(band)=distance_band.as_mut().filter(|b|b.cover) {
                    let word=|i:u32| u32::from_le_bytes(image.get_pixel(i%image.width(),i/image.width()).0);
                    let spans=word(1); let knots=word(2);
                    let end=4+(spans&65535)+(spans>>16)+(knots&65535)*(knots>>16);
                    let offset=end.div_ceil(image.width())*image.width();
                    let origin=word(offset); let size=word(offset+1); let step=f32::from_bits(word(offset+2));
                    let x=(origin&65535) as f32-32768.; let z=(origin>>16) as f32-32768.;
                    band.cover_bounds=Some([x,z,x+((size&65535)-1) as f32*step,z+((size>>16)-1) as f32*step]);
                }
            }
            let blade_wind = material.index().and_then(|i| {
                json["materials"][i]["extras"].get("forgepilotBladeWind")
            }).map(|settings| -> Result<BladeWind, String> {
                let strength = settings["strength"].as_f64().unwrap_or(f64::NAN);
                let contact = settings["version"].as_u64() == Some(3) && settings["contact"] == "leg-sweep";
                ensure(settings.as_object().is_some_and(|o| o.len() == if contact {3} else {2})
                    && (contact || matches!(settings["version"].as_u64(), Some(1 | 2)))
                    && (0.01..=1.5).contains(&strength), "blade wind settings")?;
                ensure(material.alpha_mode() == gltf::material::AlphaMode::Opaque
                    && (texture.is_none() || projected) && normal_texture.is_none() && water.is_none()
                    && graph.is_none() && metallic_roughness_texture.is_none()
                    && emissive_texture.is_none() && occlusion_texture.is_none()
                    && toon[0] < 0. && outline[0] == 0. && pbr_factors[0] < 0.,
                    "blade wind requires untextured diffuse geometry")?;
                Ok(if settings["version"].as_u64() == Some(3) {
                    BladeWind::ContactMeadow(strength as f32)
                } else if settings["version"].as_u64() == Some(2) {
                    BladeWind::Meadow(strength as f32)
                } else {
                    BladeWind::Individual(strength as f32)
                })
            }).transpose()?;
            if distance_band.is_some_and(|band|band.cover) {
                ensure(matches!(blade_wind,Some(BladeWind::Meadow(_) | BladeWind::ContactMeadow(_))),
                    "vegetation cover requires meadow blade coordinates")?;
            }
            let reader = primitive.reader(|_| Some(blob));
            let positions = reader
                .read_positions()
                .ok_or("MODEL_GLB_POSITIONS_MISSING")?
                .collect::<Vec<_>>();
            let normals = reader
                .read_normals()
                .ok_or("MODEL_GLB_NORMALS_MISSING")?
                .collect::<Vec<_>>();
            let uvs = reader
                .read_tex_coords(0)
                .map(|v| v.into_f32().collect::<Vec<_>>());
            let tangents = reader.read_tangents().map(|v| v.collect::<Vec<_>>());
            if blade_wind.is_some() {
                ensure(uvs.as_ref().is_some_and(|v| v.iter().all(|p|
                    (0.0..=1.0).contains(&p[0]) && (0.0..=2.0).contains(&p[1]))),
                    "blade wind needs UV0 tone and height above the root in metres")?;
            }
            ensure(
                tangents.as_ref().is_none_or(|v| v.len() == positions.len())
                    && (normal_texture.is_none() || (tangents.is_some() && uvs.is_some())),
                "normal mapping requires prepared tangents and UV0",
            )?;
            ensure(
                normals.len() == positions.len()
                    && uvs.as_ref().is_none_or(|v| v.len() == positions.len())
                    && ((texture.is_none()
                        && emissive_texture.is_none()
                        && metallic_roughness_texture.is_none()
                        && occlusion_texture.is_none())
                        || uvs.is_some()),
                "vertex attribute counts or missing UV0",
            )?;
            let mut indices = reader
                .read_indices()
                .map(|v| v.into_u32().collect::<Vec<_>>())
                .unwrap_or_else(|| (0..positions.len() as u32).collect());
            ensure(
                !indices.is_empty()
                    && indices.len() % 3 == 0
                    && indices.iter().all(|i| (*i as usize) < positions.len()),
                "triangle indices",
            )?;
            triangles += indices.len() / 3;
            ensure(triangles <= 100000, "triangle budget")?;
            if world.determinant() < 0.0 {
                for face in indices.chunks_exact_mut(3) {
                    face.swap(1, 2);
                }
            }
            drop(accessor_cost);
            let mut vertices = Vec::with_capacity(indices.len());
            let mapping_cost = crate::render_timeline::sum_scope("animation.glb-mapping");
            let vertex_mapping = if let Some(mapping) = json
                .get_mut("meshes")
                .and_then(|v| v.get_mut(mesh.index()))
                .and_then(|v| v.get_mut("primitives"))
                .and_then(|v| v.get_mut(primitive.index()))
                .and_then(|v| v.get_mut("extras"))
                .and_then(|v| v.get_mut("forgepilotVertexMapping"))
            {
                // A GLB mesh may be instanced by multiple nodes (with different
                // mirrored winding). Preserve metadata until the final user.
                let owned = if mesh_uses[mesh.index()] == 1 {
                    mapping.take()
                } else {
                    mapping.clone()
                };
                Some(expand_vertex_mapping(owned, &indices, positions.len())?)
            } else {
                None
            };
            drop(mapping_cost);
            let corners_cost = crate::render_timeline::sum_scope("animation.glb-corners");
            // An indexed vertex has the same attributes and node transform at
            // every corner. Reuse only after its complete original validation.
            let mut first_corner = primitive.indices().map(|_| vec![u32::MAX; positions.len()]);
            for index in indices {
                let index = index as usize;
                if let Some(first) = &first_corner
                    && first[index] != u32::MAX
                {
                    vertices.push(vertices[first[index] as usize]);
                    continue;
                }
                let position = world.transform_point3(Vec3::from_array(positions[index]));
                let normal = normal_matrix.transform_vector3(Vec3::from_array(normals[index]));
                let uv = uvs.as_ref().map_or([0.0; 2], |values| values[index]);
                ensure(
                    position.is_finite()
                        && position.abs().max_element() <= 1e6
                        && normal.is_finite()
                        && normal.length_squared() > 1e-20
                        && uv.iter().all(|v| v.is_finite()),
                    "nonfinite or out-of-budget vertex",
                )?;
                let vertex = Vertex3D {
                    position: position.to_array(),
                    normal: normal.normalize().to_array(),
                    outline_normal: normal.normalize().to_array(),
                    uv,
                    tangent: if let Some(values) = &tangents {
                        let value = values[index];
                        let authored = Vec3::new(value[0], value[1], value[2]);
                        let authored_normal = Vec3::from_array(normals[index]);
                        ensure(
                            authored.is_finite()
                                && (authored.length() - 1.0).abs() < 1e-4
                                && (value[3] == 1.0 || value[3] == -1.0)
                                && authored.dot(authored_normal.normalize()).abs() < 1e-4,
                            "invalid authored tangent",
                        )?;
                        let transformed = world.transform_vector3(authored);
                        let n = normal.normalize();
                        let t = (transformed - n * transformed.dot(n)).normalize();
                        ensure(t.is_finite(), "invalid transformed tangent")?;
                        [t.x, t.y, t.z, value[3] * world.determinant().signum()]
                    } else {
                        [1.0, 0.0, 0.0, 1.0]
                    },
                };
                if let Some(first) = &mut first_corner {
                    first[index] = vertices.len() as u32;
                }
                vertices.push(vertex);
            }
            drop(corners_cost);
            // Only the immutable material's outline pass consumes welded
            // directions. Keep validated lighting normals for ordinary parts;
            // a new outlined material arrives under a new content version.
            if outline[0] > 0.0 {
                let _smoothing_cost = crate::render_timeline::sum_scope("animation.glb-outline");
                smooth_outline_normals(&mut vertices);
            }
            parts.push(StaticPart {
            mobile_upload: None,
                vertex_mapping,
                vertices,
                color,
                texture,
                emissive_texture,
                normal_texture,
                metallic_roughness_texture,
                occlusion_texture,
                occlusion_strength,
                normal_scale,
                blade_wind,
                distance_band,
                water,
                graph,
                auxiliary_texture,
                pbr_factors,
                double_sided: material.double_sided(),
                alpha_cutoff,
                alpha_blend: material.alpha_mode() == gltf::material::AlphaMode::Blend,
                toon,
                toon_shadow,
                toon_direction,
                outline,
                emissive,
            });
        }
        mesh_uses[mesh.index()] -= 1;
    }
    ensure(!parts.is_empty(), "empty selected scene")?;
    let texture_mips = if let Some((mut unused, mips)) = supplied {
        ensure(unused.next().is_none(), "derived image count")?;
        mips.validate(&parts, &images, image_budget)?;
        mips
    } else {
        crate::content::mip::Prepared::for_model(&parts, &images, image_budget)?
    };
    Ok(StaticModel {
        parts,
        images,
        texture_mips,
    })
}

#[cfg(test)]
pub mod tests {
    #[test]
    fn mapping_owned_expansion_keeps_instances_and_validates_unused_ids() {
        let mapping = serde_json::json!({"version":1,"partId":"part:test","sourcePartId":"part:test","vertexIds":["v:0","v:1","v:2","v:unused"]});
        let moved = expand_vertex_mapping(mapping.clone(), &[2, 0, 1, 2, 0, 1], 4).unwrap();
        assert_eq!(moved.vertex_ids, ["v:2", "v:0", "v:1", "v:2", "v:0", "v:1"]);
        let mut bad = mapping;
        bad["vertexIds"][3] = serde_json::json!("Bad ID");
        assert!(
            expand_vertex_mapping(bad, &[0, 1, 2], 4)
                .unwrap_err()
                .contains("semantic ID")
        );
        for byte in 0u8..=255 {
            let id = format!("v:{}", char::from(byte));
            let mapping = serde_json::json!({"version":1,"partId":"part:test","sourcePartId":"part:test","vertexIds":[id]});
            let allowed =
                byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"_:./-".contains(&byte);
            assert_eq!(
                expand_vertex_mapping(mapping, &[0, 0, 0], 1).is_ok(),
                allowed,
                "byte {byte}"
            );
        }
        let (mut doc, bin) = fixture();
        doc["meshes"][0]["primitives"][0]["extras"] = serde_json::json!({"forgepilotVertexMapping":{"version":1,"partId":"part:test","sourcePartId":"part:test","vertexIds":["v:0","v:1","v:2"]}});
        doc["nodes"] = serde_json::json!([{"mesh":0},{"mesh":0,"scale":[-1,1,1]}]);
        doc["scenes"][0]["nodes"] = serde_json::json!([0, 1]);
        let model = decode(&glb(&doc, &bin)).unwrap();
        assert_eq!(model.parts.len(), 2);
        assert_eq!(
            model.parts[0].vertex_mapping.as_ref().unwrap().vertex_ids,
            ["v:0", "v:2", "v:1"]
        );
        assert_eq!(
            model.parts[1].vertex_mapping.as_ref().unwrap().vertex_ids,
            ["v:0", "v:1", "v:2"]
        );
    }
    #[test]
    #[ignore = "requires exported current model fixture"]
    fn reads_semantic_vertex_mapping() {
        let bytes = std::fs::read(std::env::var("AIGAME_MAPPED_GLB").unwrap()).unwrap();
        let expected: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_VERTEX_MAPPING").unwrap()).unwrap(),
        )
        .unwrap();
        let model = super::decode(&bytes).unwrap();
        assert_eq!(model.parts.len(), expected.as_array().unwrap().len());
        for (part, expected) in model.parts.iter().zip(expected.as_array().unwrap()) {
            let mapping = part.vertex_mapping.as_ref().unwrap();
            assert_eq!(mapping.part_id, expected["partId"].as_str().unwrap());
            assert_eq!(
                mapping.source_part_id,
                expected["sourcePartId"].as_str().unwrap()
            );
            assert_eq!(mapping.vertex_ids.len(), part.vertices.len());
            assert_eq!(
                serde_json::to_value(&mapping.vertex_ids).unwrap(),
                expected["vertexIds"]
            );
        }
        let length = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
        let mut json: serde_json::Value = serde_json::from_slice(&bytes[20..20 + length]).unwrap();
        let binary = &bytes[28 + length..];
        json["meshes"][0]["primitives"][0]["extras"]["forgepilotVertexMapping"]["vertexIds"]
            .as_array_mut()
            .unwrap()
            .pop();
        assert!(super::decode(&glb(&json, binary)).is_err());
    }
    use super::*;

    #[test]
    fn outline_seams_join_without_changing_surface_normals() {
        let make = |position, normal| Vertex3D {
            position,
            normal,
            uv: [0.0; 2],
            outline_normal: normal,
            tangent: [1.0, 0.0, 0.0, 1.0],
        };
        let mut vertices = vec![
            make([1.0, 0.0, 0.0], [1.0, 0.0, 0.0]),
            make([1.0, 0.0, 0.0], [0.0, 1.0, 0.0]),
            make([0.0, 0.0, 0.0], [0.0, 0.0, 1.0]),
        ];
        let authored: Vec<_> = vertices.iter().map(|v| v.normal).collect();
        smooth_outline_normals(&mut vertices);
        assert_eq!(vertices[0].outline_normal, vertices[1].outline_normal);
        assert!((vertices[0].outline_normal[0] - std::f32::consts::FRAC_1_SQRT_2).abs() < 1e-6);
        assert_eq!(
            authored,
            vertices.iter().map(|v| v.normal).collect::<Vec<_>>()
        );
        assert_eq!(vertices[2].outline_normal, [0.0, 0.0, 1.0]);
        vertices[1].normal = [-1.0, 0.0, 0.0];
        smooth_outline_normals(&mut vertices);
        assert!(
            vertices
                .iter()
                .all(|v| v.outline_normal.iter().all(|n| n.is_finite()))
        );
        // Compare against the former ordered accumulation, including repeated
        // positions and cancelling hard normals. Hash iteration cannot affect it.
        let mut many = (0..1024)
            .map(|i| {
                make(
                    [(i % 17) as f32, 0., 0.],
                    if i % 3 == 0 {
                        [-1., 0., 0.]
                    } else {
                        [1., 0., 0.]
                    },
                )
            })
            .collect::<Vec<_>>();
        let scale = 16f64 * 1e-6;
        let key = |p: [f32; 3]| p.map(|n| (n as f64 / scale).round() as i64);
        let mut reference = std::collections::BTreeMap::<[i64; 3], Vec3>::new();
        for v in &many {
            *reference.entry(key(v.position)).or_insert(Vec3::ZERO) += Vec3::from_array(v.normal);
        }
        let expected = many
            .iter()
            .map(|v| {
                reference[&key(v.position)]
                    .normalize_or(Vec3::from_array(v.normal))
                    .to_array()
            })
            .collect::<Vec<_>>();
        smooth_outline_normals(&mut many);
        assert_eq!(
            many.iter().map(|v| v.outline_normal).collect::<Vec<_>>(),
            expected
        );
    }
    #[test]
    fn indexed_reuse_preserves_expanded_bytes_mirrored_winding_and_mapping() {
        fn mesh(indexed: bool) -> (Value, Vec<u8>) {
            let order = if indexed {
                vec![0usize, 1, 2]
            } else {
                vec![0, 1, 2, 0, 2, 1]
            };
            let mut bin = Vec::new();
            for i in &order {
                for n in [[0f32, 0., 0.], [1., 0., 0.], [0., 1., 0.]][*i] {
                    bin.extend(n.to_le_bytes());
                }
            }
            let normals = bin.len();
            for _ in &order {
                for n in [0f32, 0., 1.] {
                    bin.extend(n.to_le_bytes());
                }
            }
            let tangents = bin.len();
            for _ in &order {
                for n in [1f32, 0., 0., 1.] {
                    bin.extend(n.to_le_bytes());
                }
            }
            let index_offset = bin.len();
            if indexed {
                for i in [0u16, 1, 2, 0, 2, 1] {
                    bin.extend(i.to_le_bytes());
                }
            }
            let (mut doc, _) = fixture();
            doc["buffers"][0]["byteLength"] = json!(bin.len());
            doc["bufferViews"] = json!([{"buffer":0,"byteOffset":0,"byteLength":normals},
                {"buffer":0,"byteOffset":normals,"byteLength":tangents-normals},
                {"buffer":0,"byteOffset":tangents,"byteLength":index_offset-tangents}]);
            doc["accessors"] = json!([{"bufferView":0,"componentType":5126,"count":order.len(),"type":"VEC3","min":[0,0,0],"max":[1,1,0]},
                {"bufferView":1,"componentType":5126,"count":order.len(),"type":"VEC3"},
                {"bufferView":2,"componentType":5126,"count":order.len(),"type":"VEC4"}]);
            doc["meshes"][0]["primitives"][0] = json!({"attributes":{"POSITION":0,"NORMAL":1,"TANGENT":2},"material":0,
                "extras":{"forgepilotVertexMapping":{"version":1,"partId":"part:test","sourcePartId":"part:test","vertexIds":order.iter().map(|i|format!("v:{i}")).collect::<Vec<_>>()}}});
            if indexed {
                doc["bufferViews"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!({"buffer":0,"byteOffset":index_offset,"byteLength":12}));
                doc["accessors"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!({"bufferView":3,"componentType":5123,"count":6,"type":"SCALAR"}));
                doc["meshes"][0]["primitives"][0]["indices"] = json!(3);
            }
            doc["nodes"][0]["scale"] = json!([-2, 3, 1]);
            doc["nodes"][0]["translation"] = json!([1, 2, 3]);
            (doc, bin)
        }
        let (indexed, bin) = mesh(true);
        let a = decode(&glb(&indexed, &bin)).unwrap();
        let (expanded, expanded_bin) = mesh(false);
        let b = decode(&glb(&expanded, &expanded_bin)).unwrap();
        assert_eq!(
            bytemuck::cast_slice::<_, u8>(&a.parts[0].vertices),
            bytemuck::cast_slice::<_, u8>(&b.parts[0].vertices)
        );
        assert_eq!(
            a.parts[0].vertex_mapping.as_ref().unwrap().vertex_ids,
            b.parts[0].vertex_mapping.as_ref().unwrap().vertex_ids
        );
        let mut bad = bin.clone();
        bad[36..40].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(decode(&glb(&indexed, &bad)).is_err());
    }
    use serde_json::json;

    pub fn fixture() -> (Value, Vec<u8>) {
        let mut binary = Vec::new();
        for value in [
            0.0_f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0,
            0.0, 1.0,
        ] {
            binary.extend(value.to_le_bytes());
        }
        for value in [0_u16, 1, 2] {
            binary.extend(value.to_le_bytes());
        }
        let json = json!({"asset":{"version":"2.0"}, "scene":0,
            "scenes":[{"nodes":[0]}], "nodes":[{"mesh":0}],
            "buffers":[{"byteLength":78}],
            "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36},
                {"buffer":0,"byteOffset":36,"byteLength":36},
                {"buffer":0,"byteOffset":72,"byteLength":6}],
            "accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3","min":[0,0,0],"max":[1,1,0]},
                {"bufferView":1,"componentType":5126,"count":3,"type":"VEC3"},
                {"bufferView":2,"componentType":5123,"count":3,"type":"SCALAR"}],
            "materials":[{"doubleSided":true,"pbrMetallicRoughness":{"metallicFactor":0,"roughnessFactor":1,"baseColorFactor":[0.2,0.4,0.6,1]}}],
            "meshes":[{"primitives":[{"attributes":{"POSITION":0,"NORMAL":1},"indices":2,"material":0}]}]});
        (json, binary)
    }

    #[test]
    fn distance_band_admits_three_opaque_model_levels_and_rejects_invalid_ramps() {
        let (mut doc, bytes) = fixture();
        let geometry = doc["meshes"][0]["primitives"][0].clone();
        let mut primitives = Vec::new();
        let mut materials = Vec::new();
        for (i, (enter, exit)) in [(Value::Null,json!([4,8])),(json!([4,8]),json!([12,20])),(json!([12,20]),Value::Null)].into_iter().enumerate() {
            let mut part = geometry.clone();
            part["material"] = json!(i);
            primitives.push(part);
            let mut material=doc["materials"][0].clone();
            material["extras"]["forgepilotDistanceBand"]=json!({"version":1,"enter":enter,"exit":exit,"surface":"model"});
            materials.push(material);
        }
        doc["materials"]=json!(materials);
        doc["meshes"][0]["primitives"]=json!(primitives);
        let model=decode(&glb(&doc,&bytes)).unwrap();
        assert_eq!(model.parts.len(),3);
        assert_eq!(model.parts[1].distance_band.unwrap().gpu(),[-5.,8.,12.,20.]);
        for invalid in [json!([8,4]),json!([4,4]),json!([4,13]),json!([-1,2])] {
            doc["materials"][1]["extras"]["forgepilotDistanceBand"]["enter"]=invalid;
            assert!(decode(&glb(&doc,&bytes)).is_err());
        }
    }

    #[test]
    fn painted_cover_grid_checks_the_annex_without_changing_the_ground_or_ramps() {
        use image::{ExtendedColorType, ImageEncoder};
        fn source(surface:&str, step:f32, rows:u32, append:bool) -> Vec<u8> {
            let (mut doc,mut bin)=fixture();
            bin.resize(80,0);
            for value in [0_f32,0.,0.4,0.22,1.,0.63] {bin.extend(value.to_le_bytes());}
            doc["bufferViews"].as_array_mut().unwrap().push(json!({"buffer":0,"byteOffset":80,"byteLength":24}));
            doc["accessors"].as_array_mut().unwrap().push(json!({"bufferView":3,"componentType":5126,"count":3,"type":"VEC2"}));
            doc["meshes"][0]["primitives"][0]["attributes"]["TEXCOORD_0"]=json!(3);
            let mut words=vec![32768|(32768<<16),1|(1<<16),2|(2<<16),1,1<<24,1<<24,1_000_000,1_000_150,1_000_200,1_000_100,0,0];
            if append {words.extend([32766|(32771<<16),2|(rows<<16),step.to_bits(),0xff808000]);}
            let pixels:Vec<u8>=words.iter().flat_map(|v|v.to_le_bytes()).collect();
            let mut png=Vec::new();
            image::codecs::png::PngEncoder::new(&mut png).write_image(&pixels,4,words.len() as u32/4,ExtendedColorType::Rgba8).unwrap();
            doc["bufferViews"].as_array_mut().unwrap().push(json!({"buffer":0,"byteOffset":104,"byteLength":png.len()}));
            bin.extend(png);doc["buffers"][0]["byteLength"]=json!(bin.len());
            doc["images"]=json!([{"mimeType":"image/png","bufferView":4}]);doc["textures"]=json!([{"source":0}]);
            doc["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]=json!({"index":0});
            doc["materials"][0]["extras"]=json!({"forgepilotBladeWind":{"version":3,"strength":1,"contact":"leg-sweep"},
                "forgepilotDistanceBand":{"version":1,"enter":null,"exit":[4,6],"surface":surface}});
            glb(&doc,&bin)
        }
        let band=decode(&source("triangulated-grid/2",0.5,2,true)).unwrap().parts[0].distance_band.unwrap();
        assert_eq!(band.cover_bounds,Some([-2.,3.,-1.5,3.5]));
        assert_eq!(band.gpu(),[-1.,-1.,-5.,6.]);
        for (step,rows,append) in [(0.5,2,false),(0.,2,true),(f32::NAN,2,true),(0.5,20,true)] {
            assert!(decode(&source("triangulated-grid/2",step,rows,append)).is_err());
        }
        let old=decode(&source("triangulated-grid/1",0.,0,false)).unwrap();
        assert_eq!(old.parts[0].distance_band.unwrap().gpu(),[-1.,-1.,4.,6.]);
    }

    #[test]
    fn blade_wind_admits_rooted_coordinates_only_when_selected() {
        let (mut doc, mut bytes) = fixture();
        assert!(decode(&glb(&doc, &bytes)).unwrap().parts[0].blade_wind.is_none());
        doc["materials"][0]["extras"]["forgepilotBladeWind"] = json!({"version":1,"strength":0.83});
        assert!(decode(&glb(&doc, &bytes)).is_err());
        bytes.resize(80, 0);
        for n in [0_f32, 0., 0.4, 0.22, 1., 0.63] { bytes.extend(n.to_le_bytes()); }
        doc["buffers"][0]["byteLength"] = json!(104);
        doc["bufferViews"].as_array_mut().unwrap().push(json!({"buffer":0,"byteOffset":80,"byteLength":24}));
        doc["accessors"].as_array_mut().unwrap().push(json!({"bufferView":3,"componentType":5126,"count":3,"type":"VEC2"}));
        doc["meshes"][0]["primitives"][0]["attributes"]["TEXCOORD_0"] = json!(3);
        assert_eq!(decode(&glb(&doc, &bytes)).unwrap().parts[0].blade_wind, Some(BladeWind::Individual(0.83)));
        doc["materials"][0]["extras"]["forgepilotBladeWind"]["version"] = json!(2);
        assert_eq!(decode(&glb(&doc, &bytes)).unwrap().parts[0].blade_wind, Some(BladeWind::Meadow(0.83)));
        doc["materials"][0]["extras"]["forgepilotBladeWind"]["version"] = json!(3);
        assert!(decode(&glb(&doc, &bytes)).is_err());
        doc["materials"][0]["extras"]["forgepilotBladeWind"]["contact"] = json!("leg-sweep");
        assert_eq!(decode(&glb(&doc, &bytes)).unwrap().parts[0].blade_wind, Some(BladeWind::ContactMeadow(0.83)));
        doc["materials"][0]["extras"]["forgepilotBladeWind"].as_object_mut().unwrap().remove("contact");
        doc["materials"][0]["extras"]["forgepilotBladeWind"]["version"] = json!(1);
        bytes[100..104].copy_from_slice(&(-0.2_f32).to_le_bytes());
        assert!(decode(&glb(&doc, &bytes)).is_err());
    }

    #[test]
    fn explicit_pbr_factors_preserve_legacy_and_validate_mode() {
        let (mut doc, binary) = fixture();
        assert_eq!(
            decode(&glb(&doc, &binary)).unwrap().parts[0].pbr_factors,
            [-1.0, 1.0]
        );
        doc["materials"][0]["extras"]["forgepilotPbr"] = json!({"version":1});
        doc["materials"][0]["pbrMetallicRoughness"]["metallicFactor"] = json!(0.8);
        doc["materials"][0]["pbrMetallicRoughness"]["roughnessFactor"] = json!(0.3);
        assert_eq!(
            decode(&glb(&doc, &binary)).unwrap().parts[0].pbr_factors,
            [0.8, 0.3]
        );
        for invalid in [json!(-0.1), json!(1.1)] {
            let mut bad = doc.clone();
            bad["materials"][0]["pbrMetallicRoughness"]["roughnessFactor"] = invalid;
            assert!(decode(&glb(&bad, &binary)).is_err());
        }
        for invalid in [
            json!({"version":2}),
            json!(true),
            json!({"version":1,"extra":0}),
        ] {
            let mut bad = doc.clone();
            bad["materials"][0]["extras"]["forgepilotPbr"] = invalid;
            assert!(decode(&glb(&bad, &binary)).is_err());
        }
        doc["materials"][0]["extras"]["forgepilotToon"] =
            json!({"version":1,"threshold":0.5,"softness":0.1,"shadowColor":[0.2,0.1,0.3]});
        assert!(decode(&glb(&doc, &binary)).is_err());
    }

    pub fn glb(json: &Value, binary: &[u8]) -> Vec<u8> {
        let mut json = serde_json::to_vec(json).unwrap();
        while json.len() % 4 != 0 {
            json.push(b' ');
        }
        let mut binary = binary.to_vec();
        while binary.len() % 4 != 0 {
            binary.push(0);
        }
        let mut bytes = b"glTF".to_vec();
        bytes.extend(2_u32.to_le_bytes());
        bytes.extend(((28 + json.len() + binary.len()) as u32).to_le_bytes());
        bytes.extend((json.len() as u32).to_le_bytes());
        bytes.extend(b"JSON");
        bytes.extend(json);
        bytes.extend((binary.len() as u32).to_le_bytes());
        bytes.extend(b"BIN\0");
        bytes.extend(binary);
        bytes
    }

    #[test]
    fn mirrored_transform_and_material_are_preserved() {
        let (mut json, binary) = fixture();
        json["nodes"][0]["translation"] = json!([2, 0, 0]);
        json["nodes"][0]["scale"] = json!([-2, 3, 1]);
        let model = decode(&glb(&json, &binary)).unwrap();
        let part = &model.parts[0];
        assert_eq!(part.vertices[0].position, [2.0, 0.0, 0.0]);
        assert_eq!(part.vertices[1].position, [2.0, 3.0, 0.0]);
        assert_eq!(part.vertices[2].position, [0.0, 0.0, 0.0]);
        assert_eq!(part.vertices[1].normal, [0.0, 0.0, 1.0]);
        assert_eq!(part.color, [0.2, 0.4, 0.6, 1.0]);
        assert!(part.double_sided && part.texture.is_none() && model.images.is_empty());
    }

    #[test]
    fn embedded_images_share_remaining_decode_budget() {
        use image::{ExtendedColorType, ImageEncoder};
        let (mut doc, mut binary) = fixture();
        while binary.len() % 4 != 0 {
            binary.push(0);
        }
        let offset = binary.len();
        let mut png = Vec::new();
        image::codecs::png::PngEncoder::new(&mut png)
            .write_image(
                &[255, 0, 0, 255, 0, 255, 0, 255],
                2,
                1,
                ExtendedColorType::Rgba8,
            )
            .unwrap();
        binary.extend(&png);
        doc["buffers"][0]["byteLength"] = json!(binary.len());
        doc["bufferViews"]
            .as_array_mut()
            .unwrap()
            .push(json!({"buffer":0,"byteOffset":offset,"byteLength":png.len()}));
        doc["images"] = json!([{"bufferView":3,"mimeType":"image/png"},{"bufferView":3,"mimeType":"image/png"}]);
        let bytes = glb(&doc, &binary);
        assert_eq!(
            decode_with_image_budget(&bytes, 15).err().unwrap(),
            "MODEL_IMAGE_DECODED_BUDGET_EXCEEDED"
        );
        let model = decode_with_image_budget(&bytes, 16).unwrap();
        assert_eq!(model.images.len(), 2);
        assert_eq!(
            model
                .images
                .iter()
                .map(|image| image.as_raw().len())
                .sum::<usize>(),
            16
        );
        assert_eq!(decode(&bytes).unwrap().images, model.images);
    }

    #[test]
    fn normals_use_inverse_transpose_and_small_scale_is_valid() {
        let (mut json, mut binary) = fixture();
        json["nodes"][0]["scale"] = json!([2, 1, 1]);
        for offset in [36, 48, 60] {
            for (i, value) in [1.0_f32, 1.0, 0.0].iter().enumerate() {
                binary[offset + i * 4..offset + i * 4 + 4].copy_from_slice(&value.to_le_bytes());
            }
        }
        let model = decode(&glb(&json, &binary)).unwrap();
        let expected = Vec3::new(0.5, 1.0, 0.0).normalize();
        assert!((Vec3::from_array(model.parts[0].vertices[0].normal) - expected).length() < 1e-6);
        json["nodes"][0]["scale"] = json!([0.00001, 0.00001, 0.00001]);
        assert!(decode(&glb(&json, &binary)).is_ok());
    }

    #[test]
    fn borrowed_geometry_keeps_mapping_graph_and_schema_admission() {
        let (mut doc, bin) = fixture();
        doc["meshes"][0]["primitives"][0]["extras"] = json!({"forgepilotVertexMapping":{
            "version":1,"partId":"part:a","sourcePartId":"part:source","vertexIds":["v:0","v:1","v:2"]}});
        let plain = decode(&glb(&doc, &bin)).unwrap();
        assert_eq!(
            plain.parts[0].vertex_mapping.as_ref().unwrap().vertex_ids,
            ["v:0", "v:1", "v:2"]
        );
        let graph = json!({"version":1,"nodes":[{"id":"color","op":"constant","value":[0.2,0.4,0.6]}],"outputs":{"baseColor":"color"}});
        doc["materials"][0]["extras"] =
            json!({"forgepilotPbr":{"version":1},"forgepilotMaterialGraph":graph});
        doc["extensions"] = json!({"FORGEPILOT_material_graph":{"version":1}});
        doc["extensionsRequired"] = json!(["FORGEPILOT_material_graph"]);
        doc["extensionsUsed"] = json!(["FORGEPILOT_material_graph"]);
        let converted = decode(&glb(&doc, &bin)).unwrap();
        assert_eq!(
            converted.parts[0].graph.as_ref().unwrap().hash,
            crate::material::graph::compile(&graph).unwrap().hash
        );
        assert_eq!(
            bytemuck::cast_slice::<_, u8>(&plain.parts[0].vertices),
            bytemuck::cast_slice::<_, u8>(&converted.parts[0].vertices)
        );
        for pointer in [
            "/nodes/0/mesh",
            "/meshes/0/primitives/0/attributes/POSITION",
        ] {
            let mut bad = doc.clone();
            *bad.pointer_mut(pointer).unwrap() = json!(9000);
            assert!(
                decode(&glb(&bad, &bin))
                    .unwrap_err()
                    .starts_with("MODEL_GLB_SCHEMA")
            );
        }
        let mut bad = doc.clone();
        bad["extensionsRequired"] = json!([]);
        assert!(decode(&glb(&bad, &bin)).is_err());
        let mut bad = doc.clone();
        bad["meshes"][0]["primitives"][0]["extras"]["forgepilotVertexMapping"]["vertexIds"][2] =
            json!("invalid");
        assert!(decode(&glb(&bad, &bin)).is_err());
        let (plain, bin) = fixture();
        let bytes = glb(&plain, &bin);
        let mut container = gltf::binary::Glb::from_slice(&bytes).unwrap();
        let duplicate = std::str::from_utf8(&container.json)
            .unwrap()
            .replace("\"scene\":0", "\"scene\":0,\"scene\":0");
        container.json = std::borrow::Cow::Owned(duplicate.into_bytes());
        assert!(
            decode(&container.to_vec().unwrap())
                .unwrap_err()
                .contains("duplicate field")
        );
    }
    #[test]
    fn malformed_containers_and_nonfinite_vertices_fail() {
        let (json, mut binary) = fixture();
        let valid = glb(&json, &binary);
        for length in 0..valid.len() {
            assert!(decode(&valid[..length]).is_err());
        }
        let mut extra = valid.clone();
        extra.extend([0; 4]);
        assert!(decode(&extra).is_err());
        let mut bad_magic = valid;
        bad_magic[0] = 0;
        assert!(decode(&bad_magic).is_err());
        binary[..4].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(decode(&glb(&json, &binary)).is_err());
    }

    #[test]
    #[ignore = "requires actual GPU and explicit artifact directory"]
    fn embedded_image_gpu_residency() {
        use image::{ExtendedColorType, ImageEncoder};
        let (mut json, mut binary) = fixture();
        binary.extend([0; 2]);
        for value in [0.0_f32, 0.0, 1.0, 0.0, 0.0, 1.0] {
            binary.extend(value.to_le_bytes());
        }
        let pixels = [0, 255, 0, 255, 0, 255, 0, 255];
        let mut png = Vec::new();
        image::codecs::png::PngEncoder::new(&mut png)
            .write_image(&pixels, 2, 1, ExtendedColorType::Rgba8)
            .unwrap();
        binary.extend(&png);
        json["buffers"][0]["byteLength"] = json!(binary.len());
        json["bufferViews"].as_array_mut().unwrap().extend([
            json!({"buffer":0,"byteOffset":80,"byteLength":24}),
            json!({"buffer":0,"byteOffset":104,"byteLength":png.len()}),
        ]);
        json["accessors"]
            .as_array_mut()
            .unwrap()
            .push(json!({"bufferView":3,"componentType":5126,"count":3,"type":"VEC2"}));
        json["meshes"][0]["primitives"][0]["attributes"]["TEXCOORD_0"] = json!(3);
        json["images"] = json!([{"bufferView":4,"mimeType":"image/png"}]);
        json["samplers"] = json!([{"wrapS":33071,"wrapT":33648,"minFilter":9987,"magFilter":9728}]);
        json["textures"] = json!([{"source":0,"sampler":0}]);
        json["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"] = json!({"index":0});

        use sha2::{Digest, Sha256};
        let root =
            std::path::PathBuf::from(std::env::var("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap())
                .join("glb-image");
        std::fs::create_dir_all(&root).unwrap();
        let bytes = glb(&json, &binary);
        std::fs::write(root.join("mesh.glb"), &bytes).unwrap();
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let mut snapshot = json!({"payload":{"drawables":[{"id":"fixture:mesh","objectId":"fixture:mesh","space":"3d","primitive":"mesh3d","visible":true,"layer":0,
          "transform3d":{"position":[-0.5,-0.5,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],
          "asset":{"id":"fixture:mesh","kind":"mesh","projectPath":"mesh.glb","sourceHash":hash,"derivedHash":hash}}],"lights":[],"resources":[],
          "cameras":[{"space":"3d","primary":true,"transform3d":{"position":[0,0,4],"rotation":[0,0,0,1],"scale":[1,1,1]},"verticalFovRadians":1.0,"near":0.1,"far":100}]}});
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(256, 256)).unwrap();
        let render =
            |renderer: &mut crate::Renderer, value: &Value, capture: Option<&std::path::Path>| {
                renderer
                    .render(
                        &crate::visual::snapshot::snapshot_render_items(value).unwrap(),
                        crate::visual::snapshot::snapshot_camera(value, 256, 256),
                        crate::visual::snapshot::snapshot_scene3d(value, 256, 256).unwrap(),
                        &root,
                        capture,
                    )
                    .unwrap()
            };
        let capture = root.join("green.png");
        render(&mut renderer, &snapshot, Some(&capture));
        let cold = renderer.scene.resources.gpu.static_resource_work;
        assert_eq!(
            (cold.read_attempts, cold.decoded_models, cold.gpu_uploads),
            (1, 1, 1)
        );
        assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 1);
        assert_eq!(
            renderer
                .scene
                .resources
                .gpu
                .mesh_cache
                .values()
                .next()
                .unwrap()
                .textures
                .len(),
            1
        );
        let green = image::open(&capture)
            .unwrap()
            .to_rgba8()
            .pixels()
            .filter(|p| p[1] > p[0].saturating_add(30) && p[1] > p[2].saturating_add(30))
            .count();
        assert!(green > 100, "textured triangle must be visible");
        for _ in 0..8 {
            render(&mut renderer, &snapshot, None);
        }
        let warm = renderer.scene.resources.gpu.static_resource_work;
        assert_eq!(
            (warm.read_attempts, warm.decoded_models, warm.gpu_uploads),
            (1, 1, 1)
        );
        let visible = snapshot.clone();
        snapshot["payload"]["drawables"] = json!([]);
        render(&mut renderer, &snapshot, None);
        // Visibility no longer owns immutable cache retirement (G07). Restore
        // the exact version without IO/upload, then explicitly retire the scene.
        assert_eq!(renderer.scene.resources.gpu.mesh_cache.len(), 1);
        render(&mut renderer, &visible, None);
        let restored = renderer.scene.resources.gpu.static_resource_work;
        assert_eq!(
            (
                restored.read_attempts,
                restored.decoded_models,
                restored.gpu_uploads
            ),
            (1, 1, 1)
        );
        renderer.scene.replace_native_scene_resources(&[]);
        assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
        assert_eq!(
            renderer.scene.owned_resource_gpu_payload_bytes().unwrap(),
            0
        );
        std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","qualification":"NOT_RUN","cold":cold,"warm":warm,"greenPixels":green,"remainingMeshes":renderer.scene.resources.gpu.mesh_cache.len()})).unwrap()).unwrap();
    }

    #[test]
    fn embedded_image_uv_and_sampler_are_preserved() {
        use image::{ExtendedColorType, ImageEncoder};
        let (mut json, mut binary) = fixture();
        binary.extend([0; 2]);
        for value in [0.0_f32, 0.0, 1.0, 0.0, 0.0, 1.0] {
            binary.extend(value.to_le_bytes());
        }
        let pixels = [255, 0, 0, 255, 0, 255, 0, 255];
        let mut png = Vec::new();
        image::codecs::png::PngEncoder::new(&mut png)
            .write_image(&pixels, 2, 1, ExtendedColorType::Rgba8)
            .unwrap();
        binary.extend(&png);
        json["buffers"][0]["byteLength"] = json!(binary.len());
        json["bufferViews"].as_array_mut().unwrap().extend([
            json!({"buffer":0,"byteOffset":80,"byteLength":24}),
            json!({"buffer":0,"byteOffset":104,"byteLength":png.len()}),
        ]);
        json["accessors"]
            .as_array_mut()
            .unwrap()
            .push(json!({"bufferView":3,"componentType":5126,"count":3,"type":"VEC2"}));
        json["meshes"][0]["primitives"][0]["attributes"]["TEXCOORD_0"] = json!(3);
        json["images"] = json!([{"bufferView":4,"mimeType":"image/png"}]);
        json["samplers"] = json!([{"wrapS":33071,"wrapT":33648,"minFilter":9987,"magFilter":9728}]);
        json["textures"] = json!([{"source":0,"sampler":0}]);
        json["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"] = json!({"index":0});
        let model = decode(&glb(&json, &binary)).unwrap();
        assert_eq!(model.images[0].as_raw(), &pixels);
        assert_eq!(model.parts[0].vertices[1].uv, [1.0, 0.0]);
        let sampler = model.parts[0].texture.as_ref().unwrap();
        assert_eq!(sampler.image, 0);
        assert_eq!(sampler.wrap_s, gltf::texture::WrappingMode::ClampToEdge);
        assert_eq!(sampler.wrap_t, gltf::texture::WrappingMode::MirroredRepeat);
        assert_eq!(
            sampler.min_filter,
            Some(gltf::texture::MinFilter::LinearMipmapLinear)
        );
        assert_eq!(sampler.mag_filter, Some(gltf::texture::MagFilter::Nearest));
        let mut occluded = json.clone();
        occluded["materials"][0]["occlusionTexture"] = json!({"index":0});
        let decoded = decode(&glb(&occluded, &binary)).unwrap();
        assert_eq!(decoded.parts[0].occlusion_strength, 1.);
        assert_eq!(
            decoded.parts[0]
                .occlusion_texture
                .as_ref()
                .unwrap()
                .mag_filter,
            Some(gltf::texture::MagFilter::Nearest)
        );
        occluded["materials"][0]["occlusionTexture"]["strength"] = json!(0);
        assert_eq!(
            decode(&glb(&occluded, &binary)).unwrap().parts[0].occlusion_strength,
            0.
        );
        for strength in [-0.1, 1.1] {
            occluded["materials"][0]["occlusionTexture"]["strength"] = json!(strength);
            assert!(decode(&glb(&occluded, &binary)).is_err());
        }
        occluded["materials"][0]["occlusionTexture"]["strength"] = json!(1);
        occluded["materials"][0]["occlusionTexture"]["texCoord"] = json!(1);
        assert!(decode(&glb(&occluded, &binary)).is_err());
        occluded["materials"][0]["occlusionTexture"]["texCoord"] = json!(0);
        occluded["materials"][0]["pbrMetallicRoughness"]
            .as_object_mut()
            .unwrap()
            .remove("baseColorTexture");
        occluded["meshes"][0]["primitives"][0]["attributes"]
            .as_object_mut()
            .unwrap()
            .remove("TEXCOORD_0");
        assert!(
            decode(&glb(&occluded, &binary)).is_err(),
            "AO-only material still requires UV0"
        );
        let mut mapped = json.clone();
        mapped["materials"][0]["extras"] = json!({"forgepilotPbr":{"version":1}});
        mapped["materials"][0]["pbrMetallicRoughness"]["metallicRoughnessTexture"] =
            json!({"index":0});
        let decoded = decode(&glb(&mapped, &binary)).unwrap();
        assert_eq!(
            decoded.parts[0]
                .metallic_roughness_texture
                .as_ref()
                .unwrap()
                .mag_filter,
            Some(gltf::texture::MagFilter::Nearest)
        );
        mapped["materials"][0]["pbrMetallicRoughness"]["metallicRoughnessTexture"]["texCoord"] =
            json!(1);
        assert!(decode(&glb(&mapped, &binary)).is_err());
        mapped["materials"][0]["pbrMetallicRoughness"]["metallicRoughnessTexture"]["texCoord"] =
            json!(0);
        mapped["meshes"][0]["primitives"][0]["attributes"]
            .as_object_mut()
            .unwrap()
            .remove("TEXCOORD_0");
        assert!(decode(&glb(&mapped, &binary)).is_err());
        let mut emission_only = json.clone();
        emission_only["materials"][0]["emissiveTexture"] = json!({"index":0});
        emission_only["materials"][0]["emissiveFactor"] = json!([1, 1, 1]);
        emission_only["materials"][0]["pbrMetallicRoughness"]
            .as_object_mut()
            .unwrap()
            .remove("baseColorTexture");
        let decoded = decode(&glb(&emission_only, &binary)).unwrap();
        assert!(decoded.parts[0].texture.is_none());
        assert_eq!(decoded.parts[0].emissive_texture.as_ref().unwrap().image, 0);
        emission_only["materials"][0]["emissiveTexture"]["texCoord"] = json!(1);
        assert!(decode(&glb(&emission_only, &binary)).is_err());
        emission_only["materials"][0]["emissiveTexture"]["texCoord"] = json!(0);
        emission_only["meshes"][0]["primitives"][0]["attributes"]
            .as_object_mut()
            .unwrap()
            .remove("TEXCOORD_0");
        assert!(decode(&glb(&emission_only, &binary)).is_err());
        let mut normal_doc = json.clone();
        let mut normal_bin = binary.clone();
        normal_doc["materials"][0]["normalTexture"] = json!({"index":0,"scale":0.75});
        assert!(
            decode(&glb(&normal_doc, &normal_bin)).is_err(),
            "Normal maps require prepared tangent frames"
        );
        while normal_bin.len() % 4 != 0 {
            normal_bin.push(0);
        }
        let tangent_offset = normal_bin.len();
        for _ in 0..3 {
            for value in [1.0_f32, 0.0, 0.0, -1.0] {
                normal_bin.extend(value.to_le_bytes());
            }
        }
        let view_index = normal_doc["bufferViews"].as_array().unwrap().len();
        normal_doc["bufferViews"]
            .as_array_mut()
            .unwrap()
            .push(json!({"buffer":0,"byteOffset":tangent_offset,"byteLength":48}));
        let accessor_index = normal_doc["accessors"].as_array().unwrap().len();
        normal_doc["accessors"]
            .as_array_mut()
            .unwrap()
            .push(json!({"bufferView":view_index,"componentType":5126,"count":3,"type":"VEC4"}));
        normal_doc["buffers"][0]["byteLength"] = json!(normal_bin.len());
        normal_doc["meshes"][0]["primitives"][0]["attributes"]["TANGENT"] = json!(accessor_index);
        let normal_model = decode(&glb(&normal_doc, &normal_bin)).unwrap();
        assert_eq!(normal_model.parts[0].normal_scale, 0.75);
        assert_eq!(
            normal_model.parts[0].normal_texture.as_ref().unwrap().image,
            0
        );
        assert_eq!(
            normal_model.parts[0].vertices[0].tangent,
            [1.0, 0.0, 0.0, -1.0]
        );
        normal_doc["nodes"][0]["scale"] = json!([-2, 3, 0.5]);
        let reflected = decode(&glb(&normal_doc, &normal_bin)).unwrap();
        assert_eq!(
            reflected.parts[0].vertices[0].tangent,
            [-1.0, 0.0, 0.0, 1.0]
        );
        for value in [json!(-1), json!(4.1)] {
            normal_doc["materials"][0]["normalTexture"]["scale"] = value;
            assert!(decode(&glb(&normal_doc, &normal_bin)).is_err());
        }
        normal_doc["materials"][0]["normalTexture"]["scale"] = json!(1);
        normal_doc["materials"][0]["normalTexture"]["texCoord"] = json!(1);
        assert!(decode(&glb(&normal_doc, &normal_bin)).is_err());
        normal_doc["materials"][0]["normalTexture"]["texCoord"] = json!(0);
        normal_bin[tangent_offset..tangent_offset + 4].copy_from_slice(&0.0_f32.to_le_bytes());
        normal_bin[tangent_offset + 8..tangent_offset + 12].copy_from_slice(&1.0_f32.to_le_bytes());
        assert!(
            decode(&glb(&normal_doc, &normal_bin)).is_err(),
            "Parallel tangent/normal is invalid"
        );
        let mut invalid = json.clone();
        invalid["images"][0]["mimeType"] = json!("image/jpeg");
        assert!(decode(&glb(&invalid, &binary)).is_err());
        invalid["images"][0] = json!({"uri":"https://example.invalid/texture.png"});
        assert!(decode(&glb(&invalid, &binary)).is_err());
        json["meshes"][0]["primitives"][0]["attributes"]
            .as_object_mut()
            .unwrap()
            .remove("TEXCOORD_0");
        assert!(decode(&glb(&json, &binary)).is_err());
    }

    #[test]
    fn unsupported_encodings_hierarchies_and_materials_fail_without_panics() {
        let (json, binary) = fixture();
        let cases = [
            ("/buffers/0/uri", json!("outside.bin")),
            ("/accessors/0/count", json!(300001)),
            ("/accessors/1/componentType", json!(5123)),
            ("/accessors/2/componentType", json!(5126)),
            ("/accessors/2/normalized", json!(true)),
            ("/bufferViews/0/byteLength", json!(4)),
            ("/nodes/0/children", json!([0])),
            ("/nodes/0/scale", json!([0, 1, 1])),
            ("/nodes/0/rotation", json!([0, 0, 0, 2])),
            (
                "/nodes/0/matrix",
                json!([1, 0, 0, 0.5, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
            ),
            ("/materials/0/pbrMetallicRoughness/metallicFactor", json!(1)),
        ];
        for (pointer, value) in cases {
            let mut changed = json.clone();
            let (parent, field) = pointer.rsplit_once('/').unwrap();
            changed.pointer_mut(parent).unwrap()[field] = value;
            assert!(
                decode(&glb(&changed, &binary)).is_err(),
                "accepted {pointer}"
            );
        }
        let mut bad_indices = binary;
        bad_indices[72..74].copy_from_slice(&5_u16.to_le_bytes());
        assert!(decode(&glb(&json, &bad_indices)).is_err());
    }

    #[test]
    fn alpha_blend_keeps_factor_and_is_distinct_from_mask() {
        let (mut json, binary) = fixture();
        json["materials"][0]["alphaMode"] = json!("BLEND");
        for alpha in [0.0, 0.25, 1.0] {
            json["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"][3] = json!(alpha);
            let model = decode(&glb(&json, &binary)).unwrap();
            assert!(model.parts[0].alpha_blend);
            assert_eq!(model.parts[0].color[3], alpha as f32);
            assert_eq!(model.parts[0].alpha_cutoff, -1.0);
        }
        json["materials"][0]["alphaMode"] = json!("OPAQUE");
        let model = decode(&glb(&json, &binary)).unwrap();
        assert!(!model.parts[0].alpha_blend);
        assert_eq!(model.parts[0].color[3], 1.0);
        json["materials"][0]["alphaMode"] = json!("BLEND");
        json["materials"][0]["extras"]["forgepilotOutline"] =
            json!({"version":1,"width":0.05,"color":[0.1,0.1,0.1]});
        assert!(
            decode(&glb(&json, &binary))
                .unwrap_err()
                .contains("BLEND with outline")
        );
    }

    #[test]
    fn alpha_mask_keeps_factor_and_validates_cutoff() {
        let (mut json, binary) = fixture();
        json["materials"][0]["alphaMode"] = json!("MASK");
        json["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"][3] = json!(0.25);
        let model = decode(&glb(&json, &binary)).unwrap();
        assert_eq!(model.parts[0].alpha_cutoff, 0.5);
        assert_eq!(model.parts[0].color[3], 0.25);
        for cutoff in [0.0, 0.25, 1.0] {
            json["materials"][0]["alphaCutoff"] = json!(cutoff);
            assert_eq!(
                decode(&glb(&json, &binary)).unwrap().parts[0].alpha_cutoff,
                cutoff
            );
        }
        for cutoff in [-0.1, 1.1] {
            json["materials"][0]["alphaCutoff"] = json!(cutoff);
            assert!(decode(&glb(&json, &binary)).is_err());
        }
    }

    #[test]
    fn toon_metadata_is_bounded_and_preserved() {
        let (mut json, binary) = fixture();
        assert_eq!(
            decode(&glb(&json, &binary)).unwrap().parts[0].toon,
            [-1.0, 0.0, 2.0]
        );
        json["materials"][0]["extras"]["forgepilotToon"] =
            json!({"version":1,"threshold":0.5,"softness":0.1,"shadowColor":[0.2,0.1,0.3]});
        let model = decode(&glb(&json, &binary)).unwrap();
        assert_eq!(model.parts[0].toon, [0.5, 0.1, 2.0]);
        assert_eq!(model.parts[0].toon_shadow, [0.2, 0.1, 0.3]);
        assert_eq!(model.parts[0].toon_direction, [0.0; 3]);
        json["materials"][0]["extras"]["forgepilotToon"]["lightDirection"] =
            json!([-1.0, 0.2, 0.4]);
        assert_eq!(
            decode(&glb(&json, &binary)).unwrap().parts[0].toon_direction,
            [-1.0, 0.2, 0.4]
        );
        for invalid in [
            json!(null),
            json!([]),
            json!([1, 0]),
            json!([0, 0, 0]),
            json!([1e-12, 0, 0]),
            json!([2, 0, 0]),
            json!(["1", 0, 0]),
        ] {
            json["materials"][0]["extras"]["forgepilotToon"]["lightDirection"] = invalid;
            assert!(decode(&glb(&json, &binary)).is_err());
        }
        json["materials"][0]["extras"]["forgepilotToon"]
            .as_object_mut()
            .unwrap()
            .remove("lightDirection");
        for bands in [2, 4, 8] {
            json["materials"][0]["extras"]["forgepilotToon"]["bands"] = json!(bands);
            assert_eq!(
                decode(&glb(&json, &binary)).unwrap().parts[0].toon[2],
                bands as f32
            );
        }
        for bands in [json!(1), json!(9), json!(2.5), json!(null)] {
            json["materials"][0]["extras"]["forgepilotToon"]["bands"] = bands;
            assert!(decode(&glb(&json, &binary)).is_err());
        }
        for invalid in [
            json!(null),
            json!({}),
            json!({"version":2,"threshold":0.5,"softness":0.1,"shadowColor":[0.2,0.1,0.3]}),
            json!({"version":1,"threshold":2,"softness":0.1,"shadowColor":[0.2,0.1,0.3]}),
        ] {
            json["materials"][0]["extras"]["forgepilotToon"] = invalid;
            assert!(decode(&glb(&json, &binary)).is_err());
        }
    }

    #[test]
    fn outline_metadata_is_bounded() {
        let (mut json, binary) = fixture();
        assert_eq!(
            decode(&glb(&json, &binary)).unwrap().parts[0].outline,
            [0.0; 4]
        );
        json["materials"][0]["extras"]["forgepilotOutline"] =
            json!({"version":1,"width":0.05,"color":[0.9,0.01,0.2]});
        assert_eq!(
            decode(&glb(&json, &binary)).unwrap().parts[0].outline,
            [0.05, 0.9, 0.01, 0.2]
        );
        for value in [
            json!(null),
            json!({"version":2,"width":0.1,"color":[0,0,0]}),
            json!({"version":1,"width":-1,"color":[0,0,0]}),
            json!({"version":1,"width":0.1,"color":[0,0]}),
        ] {
            json["materials"][0]["extras"]["forgepilotOutline"] = value;
            assert!(decode(&glb(&json, &binary)).is_err());
        }
    }

    #[test]
    fn outline_directions_follow_material_without_changing_lighting_normals() {
        let (mut doc, mut binary) = fixture();
        // Two corners share a position but retain different authored normals.
        // Only an enabled outline may weld their expansion directions.
        binary[12..24].copy_from_slice(&[0u8; 12]);
        for (i, value) in [1.0_f32, 0.0, 0.0].iter().enumerate() {
            binary[48 + i * 4..52 + i * 4].copy_from_slice(&value.to_le_bytes());
        }
        let ordinary = decode(&glb(&doc, &binary)).unwrap();
        assert!(
            ordinary.parts[0]
                .vertices
                .iter()
                .all(|v| v.outline_normal == v.normal)
        );
        for width in [0.0, 0.05] {
            doc["materials"][0]["extras"]["forgepilotOutline"] =
                json!({"version":1,"width":width,"color":[0.1,0.2,0.3]});
            let outlined = decode(&glb(&doc, &binary)).unwrap();
            let vertices = &outlined.parts[0].vertices;
            for (before, after) in ordinary.parts[0].vertices.iter().zip(vertices) {
                assert_eq!(before.position, after.position);
                assert_eq!(before.normal, after.normal);
                assert_eq!(before.uv, after.uv);
                assert_eq!(before.tangent, after.tangent);
            }
            if width == 0.0 {
                assert!(vertices.iter().all(|v| v.outline_normal == v.normal));
            } else {
                assert_eq!(vertices[0].outline_normal, vertices[1].outline_normal);
                assert!(
                    (vertices[0].outline_normal[0] - std::f32::consts::FRAC_1_SQRT_2).abs() < 1e-6
                );
                assert_ne!(vertices[0].outline_normal, vertices[0].normal);
            }
        }
        doc["materials"][0]["extras"]["forgepilotOutline"]["width"] = json!(0.0);
        binary[36..40].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(decode(&glb(&doc, &binary)).is_err());
    }

    #[test]
    fn emissive_factor_preserved_and_bounded() {
        let (mut json, binary) = fixture();
        assert_eq!(
            decode(&glb(&json, &binary)).unwrap().parts[0].emissive,
            [0.0; 3]
        );
        json["materials"][0]["emissiveFactor"] = json!([0.2, 0.4, 0.1]);
        assert_eq!(
            decode(&glb(&json, &binary)).unwrap().parts[0].emissive,
            [0.2, 0.4, 0.1]
        );
        for value in [
            json!([-1, 0, 0]),
            json!([0, 2, 0]),
            json!([0, 0]),
            json!(null),
        ] {
            json["materials"][0]["emissiveFactor"] = value;
            assert!(decode(&glb(&json, &binary)).is_err());
        }
    }
}
