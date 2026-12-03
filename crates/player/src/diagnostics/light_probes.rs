//! Explicit offline snapshot bake. Uses the ordinary detached draw decoder and
//! model reader; never installs data into a running session or writes a project.
use crate::projection::{
    draw::{MeshDraw, RenderItem},
    light_probe_bake as bake, light_probe_data as data,
};
use crate::{native_light_probes, static_glb, static_mesh_gpu};
use glam::{Mat4, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File, OpenOptions},
    io::{Cursor, Read, Write},
    path::{Path, PathBuf},
};

const INVALID: &str = "LIGHT_PROBE_BAKE_SETTINGS_INVALID";
const UNSUPPORTED: &str = "LIGHT_PROBE_BAKE_CONTRIBUTOR_UNSUPPORTED";
const BUDGET: &str = "LIGHT_PROBE_BAKE_CPU_BUDGET_EXCEEDED";
const MAX_INPUT: usize = 8 * 1024 * 1024;
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Settings {
    version: String,
    contributors: Vec<String>,
    grid: data::Grid,
    range: f32,
    direction_samples: u32,
    sky_samples: u32,
    ray_bias: f32,
}
impl Settings {
    fn parse(value: &Value) -> Result<Self, String> {
        if serialized_size(value, 64 * 1024)? > 64 * 1024 {
            return Err(INVALID.into());
        }
        let s: Self = serde_json::from_value(value.clone()).map_err(|_| INVALID)?;
        let mut ids = BTreeSet::new();
        if s.version != "light-probes-bake/1"
            || s.contributors.is_empty()
            || s.contributors.len() > 1024
            || s.contributors
                .iter()
                .any(|id| id.len() > 256 || !ai_game_core::semantic_id(id) || !ids.insert(id))
            || !(64..=512).contains(&s.direction_samples)
            || !(4..=64).contains(&s.sky_samples)
            || !s.range.is_finite()
            || !(0. ..=100000.).contains(&s.range)
            || s.range == 0.
            || !s.ray_bias.is_finite()
            || !(0.00001..=0.1).contains(&s.ray_bias)
            || s.ray_bias * 2. >= s.range
        {
            return Err(INVALID.into());
        }
        s.grid.probe_count()?;
        Ok(s)
    }
    fn algorithm(&self) -> bake::Settings {
        bake::Settings {
            direction_samples: self.direction_samples,
            sky_samples: self.sky_samples,
            range: self.range,
            ray_bias: self.ray_bias,
            ..Default::default()
        }
    }
}
struct Budget {
    used: usize,
}
impl Budget {
    fn add(&mut self, count: usize, each: usize) -> Result<(), String> {
        self.used = self
            .used
            .checked_add(count.checked_mul(each).ok_or(BUDGET)?)
            .ok_or(BUDGET)?;
        if self.used > bake::MAX_CPU_BYTES {
            return Err(BUDGET.into());
        }
        Ok(())
    }
}
fn serialized_size(value: &impl Serialize, limit: usize) -> Result<usize, String> {
    struct Counter {
        bytes: usize,
        limit: usize,
    }
    impl Write for Counter {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            self.bytes = self
                .bytes
                .checked_add(b.len())
                .ok_or_else(|| std::io::Error::other(BUDGET))?;
            if self.bytes > self.limit {
                return Err(std::io::Error::other(BUDGET));
            }
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut c = Counter { bytes: 0, limit };
    serde_json::to_writer(&mut c, value).map_err(|_| BUDGET)?;
    Ok(c.bytes)
}
fn confined(
    root: &Path,
    reference: &Value,
    kind: &str,
) -> Result<(PathBuf, String, String), String> {
    let fields = reference
        .as_object()
        .ok_or("LIGHT_PROBE_DEPENDENCY_INVALID")?;
    if reference["kind"] != kind
        || !reference["id"]
            .as_str()
            .is_some_and(ai_game_core::semantic_id)
        || fields.keys().any(|k| {
            !matches!(
                k.as_str(),
                "id" | "kind" | "projectPath" | "sourceHash" | "derivedHash" | "variant"
            )
        })
    {
        return Err("LIGHT_PROBE_DEPENDENCY_INVALID".into());
    }
    let p = reference["projectPath"]
        .as_str()
        .ok_or("LIGHT_PROBE_DEPENDENCY_INVALID")?;
    if p.len() > 1024
        || p.chars().any(|c| c.is_control() || matches!(c, '\\' | ':'))
        || p.split('/').any(|c| matches!(c, "" | "." | ".."))
    {
        return Err("LIGHT_PROBE_DEPENDENCY_PATH".into());
    }
    for key in ["sourceHash", "derivedHash"] {
        if key == "sourceHash" || fields.contains_key(key) {
            static_mesh_gpu::validate_hash(
                reference[key].as_str().ok_or("RESOURCE_HASH_INVALID")?,
            )?;
        }
    }
    let hash = if kind == "image" {
        reference["sourceHash"].as_str()
    } else {
        reference
            .get("derivedHash")
            .unwrap_or(&reference["sourceHash"])
            .as_str()
    }
    .ok_or("RESOURCE_HASH_INVALID")?;
    let path = root.join(p).canonicalize().map_err(|e| e.to_string())?;
    if !path.starts_with(root) || !path.is_file() {
        return Err("LIGHT_PROBE_DEPENDENCY_PATH".into());
    }
    let extension = Path::new(p)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if (kind == "mesh" && !matches!(extension.as_str(), "obj" | "glb"))
        || (kind == "image" && !matches!(extension.as_str(), "png" | "jpg" | "jpeg"))
    {
        return Err("LIGHT_PROBE_DEPENDENCY_FORMAT_UNSUPPORTED".into());
    }
    Ok((path, p.to_owned(), hash.to_owned()))
}
fn read_checked(path: &Path, hash: &str, budget: &mut Budget) -> Result<Vec<u8>, String> {
    let mut f = File::open(path).map_err(|e| e.to_string())?;
    let n = usize::try_from(f.metadata().map_err(|e| e.to_string())?.len()).map_err(|_| BUDGET)?;
    if n == 0 || n > MAX_INPUT {
        return Err(BUDGET.into());
    }
    // Include the repeated ordinary reader, schema trees and transient codec
    // storage before reading. This conservative admission is not an RSS claim.
    budget.add(n, 16)?;
    let mut bytes = vec![0; n];
    f.read_exact(&mut bytes).map_err(|e| e.to_string())?;
    if f.metadata().map_err(|e| e.to_string())?.len() != n as u64 {
        return Err("RESOURCE_SIZE_CHANGED".into());
    }
    if format!("{:x}", Sha256::digest(&bytes)) != hash {
        return Err("RESOURCE_CONTENT_HASH_MISMATCH".into());
    }
    Ok(bytes)
}
fn image_dimensions(bytes: &[u8], budget: &mut Budget) -> Result<(), String> {
    let format = image::guess_format(bytes).map_err(|e| e.to_string())?;
    if !matches!(format, image::ImageFormat::Png | image::ImageFormat::Jpeg) {
        return Err("LIGHT_PROBE_IMAGE_FORMAT_UNSUPPORTED".into());
    }
    let (w, h) = image::ImageReader::with_format(Cursor::new(bytes), format)
        .into_dimensions()
        .map_err(|e| e.to_string())?;
    if w == 0 || h == 0 || w > 4096 || h > 4096 {
        return Err("LIGHT_PROBE_IMAGE_DIMENSIONS".into());
    }
    // Original, decoded, conversion, ordinary mips and temporary working pixels.
    budget.add((w as usize).checked_mul(h as usize).ok_or(BUDGET)?, 32)
}
fn preflight_model(bytes: &[u8], path: &str, budget: &mut Budget) -> Result<(), String> {
    if path.to_ascii_lowercase().ends_with(".obj") {
        let text = std::str::from_utf8(bytes).map_err(|_| "LIGHT_PROBE_OBJ_ENCODING")?;
        let mut vertices = 0usize;
        for line in text.lines().map(str::trim) {
            if let Some(face) = line.strip_prefix("f ") {
                vertices = vertices
                    .checked_add(
                        face.split_whitespace()
                            .count()
                            .saturating_sub(2)
                            .checked_mul(3)
                            .ok_or(BUDGET)?,
                    )
                    .ok_or(BUDGET)?;
            }
        }
        budget.add(vertices, 512)?;
        return Ok(());
    }
    let glb = gltf::binary::Glb::from_slice(bytes).map_err(|e| e.to_string())?;
    if glb.json.len() > 2 * 1024 * 1024 {
        return Err(BUDGET.into());
    }
    budget.add(glb.json.len(), 16)?;
    let j: Value = serde_json::from_slice(&glb.json).map_err(|e| e.to_string())?;
    for key in [
        "animations",
        "skins",
        "extensions",
        "extensionsRequired",
        "extensionsUsed",
    ] {
        if j.get(key)
            .is_some_and(|v| !v.as_array().is_some_and(Vec::is_empty))
        {
            return Err(UNSUPPORTED.into());
        }
    }
    let meshes = j["meshes"].as_array().ok_or(UNSUPPORTED)?;
    let accessors = j["accessors"].as_array().ok_or(UNSUPPORTED)?;
    let mut expanded = vec![0usize; meshes.len()];
    for (i, m) in meshes.iter().enumerate() {
        for p in m["primitives"].as_array().ok_or(UNSUPPORTED)? {
            if p.get("targets").is_some() || p.get("extensions").is_some() {
                return Err(UNSUPPORTED.into());
            }
            let accessor = p
                .get("indices")
                .unwrap_or(&p["attributes"]["POSITION"])
                .as_u64()
                .ok_or(UNSUPPORTED)? as usize;
            let count = accessors
                .get(accessor)
                .and_then(|a| a["count"].as_u64())
                .ok_or(UNSUPPORTED)?;
            expanded[i] = expanded[i]
                .checked_add(usize::try_from(count).map_err(|_| BUDGET)?)
                .ok_or(BUDGET)?;
        }
    }
    for node in j["nodes"].as_array().ok_or(UNSUPPORTED)? {
        if let Some(i) = node.get("mesh") {
            budget.add(
                *expanded
                    .get(i.as_u64().ok_or(UNSUPPORTED)? as usize)
                    .ok_or(UNSUPPORTED)?,
                512,
            )?;
        }
    }
    for m in j["materials"].as_array().into_iter().flatten() {
        if m.get("normalTexture").is_some()
            || m.get("occlusionTexture").is_some()
            || m["alphaMode"] == "BLEND"
            || [
                "forgepilotToon",
                "forgepilotWater",
                "forgepilotMaterialGraph",
                "forgepilotOutline",
            ]
            .iter()
            .any(|k| m["extras"].get(*k).is_some())
        {
            return Err(UNSUPPORTED.into());
        }
    }
    let bin = glb.bin.as_deref().ok_or(UNSUPPORTED)?;
    for image in j["images"].as_array().into_iter().flatten() {
        let i = image["bufferView"].as_u64().ok_or(UNSUPPORTED)? as usize;
        let view = j["bufferViews"].get(i).ok_or(UNSUPPORTED)?;
        if view["buffer"].as_u64() != Some(0) {
            return Err(UNSUPPORTED.into());
        }
        let begin = view.get("byteOffset").and_then(Value::as_u64).unwrap_or(0) as usize;
        let size = view["byteLength"].as_u64().ok_or(UNSUPPORTED)? as usize;
        let end = begin.checked_add(size).ok_or(BUDGET)?;
        image_dimensions(bin.get(begin..end).ok_or(UNSUPPORTED)?, budget)?;
    }
    Ok(())
}
struct OneDraw<'a> {
    header: Value,
    draw: &'a Value,
}
impl crate::projection_packet::DrawSource for OneDraw<'_> {
    fn header(&self) -> &Value {
        &self.header
    }
    fn draws(&self) -> crate::projection_packet::DrawIter<'_> {
        crate::projection_packet::DrawIter::Plain(std::slice::from_ref(self.draw).iter())
    }
}
fn selected_draw(raw: &Value, tick: &Value) -> Result<std::sync::Arc<MeshDraw>, String> {
    if raw["primitive"] != "mesh3d"
        || raw["visible"] == false
        || raw["enabled"] == false
        || [
            "animation",
            "morph",
            "constraints",
            "terrain",
            "burst",
            "spriteSurface",
            "water",
            "materialGraph",
            "meshVariants",
            "lod",
            "animationLod",
            "boneLod",
            "rootMotion",
        ]
        .iter()
        .any(|k| raw.get(*k).is_some())
    {
        return Err(UNSUPPORTED.into());
    }
    let source = OneDraw {
        header: json!({"tick":tick,"payload":{}}),
        draw: raw,
    };
    let mut items = crate::projection::snapshot::snapshot_render_items(&source)?;
    if items.len() != 1 {
        return Err(UNSUPPORTED.into());
    }
    let RenderItem::Mesh3D(mesh) = items.remove(0) else {
        return Err(UNSUPPORTED.into());
    };
    if mesh.animation.is_some()
        || mesh.terrain.is_some()
        || mesh.sprite_surface.is_some()
        || !mesh.variant_meshes.is_empty()
        || !mesh.lod_mesh_keys.is_empty()
        || mesh
            .material
            .as_ref()
            .is_some_and(|m| m.mode != "pbr" || m.normal_texture.is_some())
    {
        return Err(UNSUPPORTED.into());
    }
    Ok(mesh)
}
struct Cached {
    parts: Vec<static_glb::StaticPart>,
    image_base: usize,
}
struct Assembly<'a> {
    root: &'a Path,
    catalog: &'a [Value],
    dependencies: BTreeMap<String, Value>,
    models: BTreeMap<String, Cached>,
    images: Vec<image::RgbaImage>,
    image_keys: BTreeMap<String, usize>,
    budget: Budget,
    triangles: Vec<bake::Triangle>,
    materials: Vec<bake::Material>,
}
impl Assembly<'_> {
    fn dependency(&mut self, r: &Value) -> Result<(), String> {
        if !self.catalog.contains(r) {
            return Err("LIGHT_PROBE_RESOURCE_VERSION_MISMATCH".into());
        }
        let id = r["id"].as_str().ok_or("LIGHT_PROBE_DEPENDENCY_INVALID")?;
        if self.dependencies.get(id).is_some_and(|old| old != r) {
            return Err("LIGHT_PROBE_DEPENDENCY_CONFLICT".into());
        }
        if !self.dependencies.contains_key(id) {
            if self.dependencies.len() == 128 {
                return Err(BUDGET.into());
            }
            self.dependencies.insert(id.to_owned(), r.clone());
        }
        Ok(())
    }
    fn image(&mut self, r: &Value) -> Result<bake::Sampler, String> {
        self.dependency(r)?;
        crate::native_material_selected::image(r)?;
        let (path, _, hash) = confined(self.root, r, "image")?;
        if let Some(&index) = self.image_keys.get(&hash) {
            return Ok(linear(index));
        }
        let bytes = read_checked(&path, &hash, &mut self.budget)?;
        image_dimensions(&bytes, &mut self.budget)?;
        let (image, _) = crate::model_image_inspection::decode_model_image_with_budget(
            &bytes,
            bake::MAX_CPU_BYTES as u64,
        )?;
        let index = self.images.len();
        self.images.push(image);
        self.image_keys.insert(hash, index);
        Ok(linear(index))
    }
    fn model(&mut self, r: &Value) -> Result<String, String> {
        self.dependency(r)?;
        let (path, relative, hash) = confined(self.root, r, "mesh")?;
        let key = static_mesh_gpu::versioned_key(&relative, &hash)?;
        if self.models.contains_key(&key) {
            return Ok(key);
        }
        let bytes = read_checked(&path, &hash, &mut self.budget)?;
        preflight_model(&bytes, &relative, &mut self.budget)?;
        drop(bytes);
        // Bake inputs are original hashed geometry and pixels, independent of a
        // previous package's TLS texture-delivery index/derived mip artifacts.
        let _original = crate::content::texture_delivery::enter(None);
        let model = static_mesh_gpu::read_model(&relative, self.root, Some(&hash))?;
        let image_base = self.images.len();
        self.images.extend(model.images);
        self.models.insert(
            key.clone(),
            Cached {
                parts: model.parts,
                image_base,
            },
        );
        Ok(key)
    }
    fn push(&mut self, raw: &Value, mesh: &MeshDraw) -> Result<(), String> {
        let base = raw.get("texture").map(|r| self.image(r)).transpose()?;
        let mr = mesh
            .material
            .as_ref()
            .and_then(|m| m.metallic_roughness_texture.as_ref())
            .map(|r| self.image(r))
            .transpose()?;
        if let Some(asset) = raw.get("asset") {
            let key = self.model(asset)?;
            let cached = self.models.get(&key).unwrap();
            for part in &cached.parts {
                if part.alpha_blend
                    || part.normal_texture.is_some()
                    || part.occlusion_texture.is_some()
                    || part.water.is_some()
                    || part.graph.is_some()
                    || part.auxiliary_texture.is_some()
                    || part.toon[0] >= 0.
                    || part.outline[0] != 0.
                {
                    return Err(UNSUPPORTED.into());
                }
                let sampler = |s: Option<&static_glb::StaticTexture>| {
                    s.map(|s| embedded_sampler(s, cached.image_base))
                };
                let mut material = bake::Material {
                    base_color: std::array::from_fn(|i| mesh.gpu.color[i] * part.color[i]),
                    emissive: part.emissive,
                    metallic: part.pbr_factors[0],
                    roughness: part.pbr_factors[1],
                    base_texture: base.or_else(|| sampler(part.texture.as_ref())),
                    emissive_texture: sampler(part.emissive_texture.as_ref()),
                    metallic_roughness_texture: mr
                        .or_else(|| sampler(part.metallic_roughness_texture.as_ref())),
                    alpha_cutoff: (part.alpha_cutoff >= 0.).then_some(part.alpha_cutoff),
                    double_sided: part.double_sided,
                };
                apply_override(mesh, &mut material)?;
                push_geometry(
                    &mut self.triangles,
                    &mut self.materials,
                    &mut self.budget,
                    &part.vertices,
                    mesh,
                    &material,
                )?;
            }
        } else {
            let mut material = bake::Material {
                base_color: mesh.gpu.color,
                metallic: mesh.gpu.material_factors[1],
                roughness: mesh.gpu.material_factors[2],
                base_texture: base,
                metallic_roughness_texture: mr,
                ..Default::default()
            };
            apply_override(mesh, &mut material)?;
            self.budget.add(
                36,
                std::mem::size_of::<ai_game_rendering::draw_types::Vertex3D>(),
            )?;
            push_geometry(
                &mut self.triangles,
                &mut self.materials,
                &mut self.budget,
                &crate::projection::mesh::cube_vertices(),
                mesh,
                &material,
            )?;
        }
        Ok(())
    }
}
fn linear(texture: usize) -> bake::Sampler {
    bake::Sampler {
        texture,
        wrap_u: bake::Wrap::Repeat,
        wrap_v: bake::Wrap::Repeat,
        filter: bake::Filter::Linear,
    }
}
fn embedded_sampler(s: &static_glb::StaticTexture, base: usize) -> bake::Sampler {
    let wrap = |w| match w {
        gltf::texture::WrappingMode::Repeat => bake::Wrap::Repeat,
        gltf::texture::WrappingMode::MirroredRepeat => bake::Wrap::Mirror,
        gltf::texture::WrappingMode::ClampToEdge => bake::Wrap::Clamp,
    };
    bake::Sampler {
        texture: base + s.image,
        wrap_u: wrap(s.wrap_s),
        wrap_v: wrap(s.wrap_t),
        filter: if s.mag_filter == Some(gltf::texture::MagFilter::Nearest) {
            bake::Filter::Nearest
        } else {
            bake::Filter::Linear
        },
    }
}
fn apply_override(mesh: &MeshDraw, m: &mut bake::Material) -> Result<(), String> {
    if let Some(p) = &mesh.material {
        if p.mode != "pbr" || p.normal_texture.is_some() {
            return Err(UNSUPPORTED.into());
        }
        m.metallic = p.metallic;
        m.roughness = p.roughness;
        m.double_sided = p.double_sided;
        m.alpha_cutoff = (p.alpha == "mask").then_some(p.cutoff);
    }
    // Legacy diffuse/Toon response is not silently presented as physical PBR.
    if m.metallic < 0. {
        return Err("LIGHT_PROBE_BAKE_PBR_REQUIRED".into());
    }
    Ok(())
}
fn push_geometry(
    out: &mut Vec<bake::Triangle>,
    materials: &mut Vec<bake::Material>,
    budget: &mut Budget,
    vertices: &[ai_game_rendering::draw_types::Vertex3D],
    mesh: &MeshDraw,
    material: &bake::Material,
) -> Result<(), String> {
    if vertices.len() % 3 != 0 || vertices.is_empty() {
        return Err(UNSUPPORTED.into());
    }
    budget.add(vertices.len() / 3, 512)?;
    budget.add(1, std::mem::size_of::<bake::Material>() * 2)?;
    let world = Mat4::from_cols_array_2d(&mesh.gpu.model);
    let determinant = world.determinant();
    if !world.is_finite() || !determinant.is_finite() || determinant.abs() < 1e-12 {
        return Err("LIGHT_PROBE_BAKE_WORLD_MATRIX".into());
    }
    let normals = world.inverse().transpose();
    let id = materials.len();
    materials.push(material.clone());
    out.reserve(vertices.len() / 3);
    for face in vertices.chunks_exact(3) {
        let order = if determinant < 0. {
            [0, 2, 1]
        } else {
            [0, 1, 2]
        };
        out.push(bake::Triangle {
            positions: order.map(|i| {
                world
                    .transform_point3(Vec3::from_array(face[i].position))
                    .to_array()
            }),
            normals: order.map(|i| {
                normals
                    .transform_vector3(Vec3::from_array(face[i].normal))
                    .normalize_or_zero()
                    .to_array()
            }),
            uvs: order.map(|i| face[i].uv),
            material: id,
        });
    }
    Ok(())
}
fn array3(v: &Value) -> Result<[f32; 3], String> {
    let a = v
        .as_array()
        .filter(|a| a.len() == 3 || a.len() == 4)
        .ok_or("LIGHT_PROBE_LIGHTING_INVALID")?;
    let mut out = [0.; 3];
    for i in 0..3 {
        out[i] = a[i].as_f64().ok_or("LIGHT_PROBE_LIGHTING_INVALID")? as f32;
        if !out[i].is_finite() {
            return Err("LIGHT_PROBE_LIGHTING_INVALID".into());
        }
    }
    Ok(out)
}
fn lighting(snapshot: &Value, assembly: &mut Assembly<'_>) -> Result<bake::Lighting, String> {
    let rows = snapshot["payload"]["lights"]
        .as_array()
        .ok_or("LIGHT_PROBE_LIGHTING_INVALID")?;
    crate::native_directional_lights::validate_catalog(rows.iter())?;
    native_light_probes::lighting_signature(snapshot)?;
    let scene = crate::projection::snapshot::snapshot_scene3d(snapshot, 1, 1)?;
    let color = [
        scene.light_color[0],
        scene.light_color[1],
        scene.light_color[2],
    ];
    let mut result = bake::Lighting {
        environment: bake::Environment::Constant(color.map(|v| v * scene.ambient_and_intensity[0])),
        directional: vec![bake::DirectionalLight {
            direction: [
                -scene.light_direction[0],
                -scene.light_direction[1],
                -scene.light_direction[2],
            ],
            color,
            intensity: scene.ambient_and_intensity[1],
        }],
        points: vec![],
    };
    if let Some(environment) = crate::native_environment::snapshot(Some(snapshot))? {
        let mut sampler = assembly.image(&environment.image)?;
        sampler.wrap_v = bake::Wrap::Clamp;
        result.environment = bake::Environment::LatLong {
            texture: sampler,
            intensity: environment.intensity,
            tint: environment.tint,
            rotation_radians: environment.rotation_degrees.to_radians(),
        };
    }
    for l in rows.iter().filter(|l| l["kind"] == "point") {
        result.points.push(bake::PointLight {
            position: array3(&l["position"])?,
            color: array3(&l["color"])?,
            intensity: l["intensity"]
                .as_f64()
                .ok_or("LIGHT_PROBE_LIGHTING_INVALID")? as f32,
            radius: l["radius"].as_f64().ok_or("LIGHT_PROBE_LIGHTING_INVALID")? as f32,
        });
    }
    Ok(result)
}
fn output_paths(root: &Path, output: &Path) -> Result<(PathBuf, PathBuf), String> {
    let name = output
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| s.ends_with(".light-probes.json"))
        .ok_or("LIGHT_PROBE_OUTPUT_PATH")?;
    let parent = output
        .parent()
        .ok_or("LIGHT_PROBE_OUTPUT_PATH")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if parent.starts_with(root) {
        return Err("LIGHT_PROBE_OUTPUT_MUST_BE_OUTSIDE_PROJECT".into());
    }
    let output = parent.join(name);
    let source = parent.join(format!("{name}.source.json"));
    if output.exists() || source.exists() {
        return Err("LIGHT_PROBE_OUTPUT_EXISTS".into());
    }
    Ok((output, source))
}
pub(super) fn write_pair(
    output: &Path,
    sidecar: &Path,
    resource: &[u8],
    source: &[u8],
) -> Result<(), String> {
    let mut out = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(output)
        .map_err(|e| e.to_string())?;
    let result = (|| {
        let mut src = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(sidecar)
            .map_err(|e| e.to_string())?;
        let write = (|| {
            out.write_all(resource)?;
            src.write_all(source)?;
            out.sync_all()?;
            src.sync_all()
        })()
        .map_err(|e: std::io::Error| e.to_string());
        drop(src);
        if write.is_err() {
            let _ = fs::remove_file(sidecar);
        }
        write
    })();
    drop(out);
    if result.is_err() {
        let _ = fs::remove_file(output);
    }
    result
}
pub(crate) fn bake_snapshot(
    snapshot: &Value,
    settings: &Value,
    root: &Path,
    output: &Path,
) -> Result<Value, String> {
    let settings = Settings::parse(settings)?;
    let snapshot_bytes = serialized_size(snapshot, MAX_INPUT)?;
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let (output, sidecar) = output_paths(&root, output)?;
    let mut budget = Budget {
        used: 16 * 1024 * 1024,
    }; // output/source serialization and fixed bake scratch
    budget.add(snapshot_bytes, 24)?; // borrowed input + canonical source hashing + selected DTOs
    let draws = snapshot["payload"]["drawables"]
        .as_array()
        .ok_or("LIGHT_PROBE_SNAPSHOT_INVALID")?;
    let catalog = snapshot["payload"]["resources"]
        .as_array()
        .ok_or("LIGHT_PROBE_SNAPSHOT_INVALID")?;
    let mut assembly = Assembly {
        root: &root,
        catalog,
        dependencies: BTreeMap::new(),
        models: BTreeMap::new(),
        images: vec![],
        image_keys: BTreeMap::new(),
        budget,
        triangles: vec![],
        materials: vec![],
    };
    let light = lighting(snapshot, &mut assembly)?;
    let mut contributors = vec![];
    for id in &settings.contributors {
        let mut matches = draws.iter().filter(|d| d["id"].as_str() == Some(id));
        let raw = matches.next().ok_or("LIGHT_PROBE_CONTRIBUTOR_MISSING")?;
        if matches.next().is_some() {
            return Err("LIGHT_PROBE_CONTRIBUTOR_DUPLICATE".into());
        }
        let mesh = selected_draw(raw, &snapshot["tick"])?;
        assembly.push(raw, &mesh)?;
        contributors.push(data::Contributor {
            id: id.clone(),
            signature: native_light_probes::signature(raw),
        });
    }
    let source = data::Source {
        contributors,
        lighting_hash: native_light_probes::lighting_signature(snapshot)?,
        dependencies: assembly.dependencies.into_values().collect(),
    };
    let textures = assembly
        .images
        .iter()
        .map(|i| bake::Texture {
            width: i.width(),
            height: i.height(),
            rgba: i.as_raw(),
        })
        .collect::<Vec<_>>();
    let resource = bake::bake(
        &bake::BakeInput {
            triangles: &assembly.triangles,
            materials: &assembly.materials,
            textures: &textures,
            lighting: &light,
            source: &source,
            grid: settings.grid,
            settings: settings.algorithm(),
        },
        &|| false,
    )?;
    let bytes = serde_json::to_vec(&resource).map_err(|e| e.to_string())?;
    if bytes.len() > data::MAX_FILE_BYTES {
        return Err(BUDGET.into());
    }
    let resource_hash = format!("{:x}", Sha256::digest(&bytes));
    let record = json!({"version":"light-probes-bake-source/1","bakerVersion":data::BAKER_VERSION,"settings":settings,
        "snapshotHash":native_light_probes::signature(snapshot),"source":source,"resourceHash":resource_hash,
        "triangleCount":assembly.triangles.len(),"materialCount":assembly.materials.len(),"imageCount":assembly.images.len(),
        "admittedCpuBytes":assembly.budget.used,"scope":"Fixed lighting, LOD-zero original pixels, one diffuse surface bounce; no dynamic sky, specular bake or multiple bounces"});
    let source_bytes = serde_json::to_vec_pretty(&record).map_err(|e| e.to_string())?;
    write_pair(&output, &sidecar, &bytes, &source_bytes)?;
    Ok(
        json!({"version":"light-probes-bake-result/1","output":output,"sourceRecord":sidecar,"sourceHash":resource_hash,
        "probes":resource.valid.len(),"validProbes":resource.valid.iter().filter(|v|**v).count(),"bytes":bytes.len(),"gpuBytes":resource.gpu_bytes()?,"triangleCount":assembly.triangles.len(),"admittedCpuBytes":assembly.budget.used}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn settings() -> Value {
        json!({"version":"light-probes-bake/1","contributors":["draw:floor"],"grid":{"origin":[-0.5,0.5,-0.5],"spacing":[1,1,1],"counts":[2,2,2]},"range":50,"directionSamples":64,"skySamples":4,"rayBias":0.002})
    }
    fn snapshot() -> Value {
        json!({"tick":1,"payload":{"resources":[],"lights":[{"id":"light:sun","kind":"directional","direction":[0,-1,0],"color":[1,1,1,1],"intensity":3,"ambientIntensity":0.2}],"drawables":[{"id":"draw:floor","space":"3d","primitive":"mesh3d","visible":true,"tint":[0.7,0.1,0.05,1],"roughness":0.8,"transform3d":{"position":[0,-0.5,0],"rotation":[0,0,0,1],"scale":[4,0.5,4]}}]}})
    }
    #[test]
    fn settings_unknown_fields_and_dynamic_contributors_fail_closed() {
        let good = settings();
        Settings::parse(&good).unwrap();
        for (k, v) in [
            ("version", json!("/2")),
            ("hiddenGpuBuffer", json!(1)),
            ("directionSamples", json!(513)),
            ("contributors", json!(["draw:floor", "draw:floor"])),
        ] {
            let mut bad = good.clone();
            bad[k] = v;
            assert!(Settings::parse(&bad).is_err());
        }
        let snapshot = snapshot();
        let draw = &snapshot["payload"]["drawables"][0];
        selected_draw(draw, &json!(1)).unwrap();
        for key in ["animation", "morph", "terrain", "burst", "materialGraph"] {
            let mut bad = draw.clone();
            bad[key] = json!({});
            assert!(selected_draw(&bad, &json!(1)).is_err());
        }
        let mut bad = snapshot.clone();
        bad["payload"]["lights"][0]["dayNight"] = json!({});
        assert!(native_light_probes::lighting_signature(&bad).is_err());
    }
    #[test]
    fn ordinary_cube_snapshot_bakes_reproducible_independent_output_without_project_writes() {
        let temp = std::env::temp_dir().join(format!(
            "light-probe-adapter-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let root = temp.join("project");
        fs::create_dir_all(&root).unwrap();
        let output = temp.join("cube.light-probes.json");
        let snapshot = snapshot();
        let config = settings();
        let a = bake_snapshot(&snapshot, &config, &root, &output).unwrap();
        let bytes = fs::read(&output).unwrap();
        let data = data::Resource::parse(&bytes).unwrap();
        assert_eq!(a["triangleCount"], 12);
        assert_eq!(
            data.source.contributors[0].signature,
            native_light_probes::signature(&snapshot["payload"]["drawables"][0])
        );
        assert!(data.valid.iter().all(|v| *v));
        assert!(data.coefficients.iter().flatten().any(|c| c[0] > c[1]));
        let b = temp.join("repeat.light-probes.json");
        bake_snapshot(&snapshot, &config, &root, &b).unwrap();
        assert_eq!(bytes, fs::read(&b).unwrap());
        assert!(bake_snapshot(&snapshot, &config, &root, &output).is_err());
        assert!(
            bake_snapshot(
                &snapshot,
                &config,
                &root,
                &root.join("forbidden.light-probes.json")
            )
            .is_err()
        );
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        for path in [
            output.clone(),
            temp.join("cube.light-probes.json.source.json"),
            b,
            temp.join("repeat.light-probes.json.source.json"),
        ] {
            fs::remove_file(path).unwrap();
        }
        fs::remove_dir(&root).unwrap();
        fs::remove_dir(&temp).unwrap();
    }
}
