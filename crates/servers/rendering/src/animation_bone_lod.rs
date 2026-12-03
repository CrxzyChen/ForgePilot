//! Bone LOD dependency capture with sampled position-error admission.
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    schema_version: String,
    resource_path: String,
    resource_hash: String,
    minimum_distance: f64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Inspection {
    path: String,
    expected_source_hash: String,
    skeleton_id: String,
    keep_bone_ids: Vec<String>,
    max_position_error: f64,
    sample_step_ticks: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Guard {
    path: String,
    sha256: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Recipe {
    schema_version: String,
    id: String,
    inspection: Inspection,
    guards: Vec<Guard>,
}
fn recipe_path(path: &str) -> bool {
    path.len() <= 240
        && path
            .strip_prefix("animations/lod/")
            .and_then(|p| p.strip_suffix(".bone-lod.json"))
            .is_some_and(|p| {
                p.as_bytes()
                    .first()
                    .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
                    && p.bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
            })
}
fn id(value: &str, prefix: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix(prefix).is_some_and(|p| {
            p.as_bytes()
                .first()
                .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
                && p.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
struct Files<'a> {
    root: &'a Path,
    values: BTreeMap<String, (String, Vec<u8>)>,
    bytes: usize,
}
impl Files<'_> {
    fn read(&mut self, path: &str, hash: &str, limit: usize) -> Result<Vec<u8>, String> {
        if let Some((prior, bytes)) = self.values.get(path) {
            if prior != hash || bytes.len() > limit {
                return Err("ANIMATION_BONE_LOD_STALE: conflicting capture".into());
            }
            return Ok(bytes.clone());
        }
        if self.values.len() >= 256 {
            return Err("ANIMATION_BONE_LOD_BUDGET: files".into());
        }
        let bytes = crate::animation_snapshot::read_verified(self.root, path, hash, limit)?;
        if self.bytes + bytes.len() > 64 * 1024 * 1024 {
            return Err("ANIMATION_BONE_LOD_BUDGET: total bytes".into());
        }
        self.bytes += bytes.len();
        self.values
            .insert(path.into(), (hash.into(), bytes.clone()));
        Ok(bytes)
    }
}
pub fn attach(root: &Path, request: &mut Value) -> Result<(), String> {
    let mut files = Files {
        root,
        values: BTreeMap::new(),
        bytes: 0,
    };
    let mut documents = vec![&request["scene"]];
    for key in ["scenes", "prefabs"] {
        if let Some(v) = request[key].as_object() {
            documents.extend(v.values());
        }
    }
    let mut hosts = serde_json::Map::new();
    let mut cache = BTreeSet::new();
    let mut recipes = BTreeSet::new();
    let mut instances = 0;
    for doc in documents {
        for object in doc["objects"].as_array().into_iter().flatten() {
            if object["enabled"] == false {
                continue;
            }
            for mesh in object["components"].as_array().into_iter().flatten() {
                if mesh["enabled"] == false || mesh["type"] != "render:mesh3d" {
                    continue;
                }
                let Some(raw) = mesh.pointer("/data/boneLod") else {
                    continue;
                };
                instances += 1;
                if instances > 4096 {
                    return Err("ANIMATION_BONE_LOD_BUDGET: instances".into());
                }
                let data = &mesh["data"];
                let host = &data["animation"];
                if ["rootMotion", "constraints", "morph"]
                    .iter()
                    .any(|k| data.get(*k).is_some())
                    || !matches!(host["schemaVersion"].as_str(), Some("1.0.0" | "1.3.0"))
                {
                    return Err("ANIMATION_BONE_LOD_GRAPH_PENDING".into());
                }
                let binding: Binding =
                    serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
                if binding.schema_version != "1.0.0"
                    || !recipe_path(&binding.resource_path)
                    || !binding.minimum_distance.is_finite()
                    || binding.minimum_distance <= 0.0
                    || binding.minimum_distance > 1e9
                {
                    return Err("ANIMATION_BONE_LOD_BINDING".into());
                }
                let source_path = host["sourcePath"]
                    .as_str()
                    .ok_or("Missing bone LOD source")?;
                let skin_id = host["skinId"].as_str().ok_or("Missing bone LOD skin")?;
                let mesh_id = data["mesh"].as_str().ok_or("Missing bone LOD mesh")?;
                let key = serde_json::to_string(&json!([
                    source_path,
                    skin_id,
                    mesh_id,
                    binding.resource_path
                ]))
                .map_err(|e| e.to_string())?;
                let revision_key = (key.clone(), binding.resource_hash.clone());
                if !cache.contains(&revision_key) {
                    recipes.insert(binding.resource_path.clone());
                    if recipes.len() > 128 {
                        return Err("ANIMATION_BONE_LOD_BUDGET: recipes".into());
                    }
                    let bytes =
                        files.read(&binding.resource_path, &binding.resource_hash, 1024 * 1024)?;
                    let recipe: Recipe =
                        serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
                    let input = &recipe.inspection;
                    if recipe.schema_version != "1.0.0"
                        || !id(&recipe.id, "bone-lod:")
                        || input.path != source_path
                        || !source_path.starts_with("animations/")
                        || !source_path.ends_with(".animation.json")
                        || source_path.len() > 512
                        || input.keep_bone_ids.len() > 4096
                        || !input.max_position_error.is_finite()
                        || !(0.0..=1e9).contains(&input.max_position_error)
                        || !input.sample_step_ticks.is_finite()
                        || !(0.0001..=1.0).contains(&input.sample_step_ticks)
                        || recipe.guards.is_empty()
                        || recipe.guards.len() > 4096
                    {
                        return Err("ANIMATION_BONE_LOD_RESOURCE: invalid recipe".into());
                    }
                    let mut paths = BTreeMap::new();
                    for guard in &recipe.guards {
                        if !(guard.path == source_path
                            || guard.path == "assets/asset-manifest.json"
                            || (guard.path.starts_with("models/")
                                && guard.path.ends_with(".model.json")))
                            || paths
                                .insert(guard.path.clone(), guard.sha256.clone())
                                .is_some()
                        {
                            return Err("ANIMATION_BONE_LOD_RESOURCE: dependency set".into());
                        }
                        files.read(
                            &guard.path,
                            &guard.sha256,
                            if guard.path.ends_with(".model.json") {
                                16_000_000
                            } else if guard.path == source_path {
                                crate::animation_resource::SOURCE_SAFETY_BYTES
                            } else {
                                4 * 1024 * 1024
                            },
                        )?;
                    }
                    if paths.get(source_path) != Some(&input.expected_source_hash) {
                        return Err("ANIMATION_BONE_LOD_RESOURCE: source guard".into());
                    }
                    let source_bytes = files.read(
                        source_path,
                        &input.expected_source_hash,
                        crate::animation_resource::SOURCE_SAFETY_BYTES,
                    )?;
                    crate::animation_resource::AnimationResource::parse(&source_bytes)?;
                    let source: Value =
                        serde_json::from_slice(&source_bytes).map_err(|e| e.to_string())?;
                    let skeleton = source["skeletons"]
                        .as_array()
                        .and_then(|v| v.iter().find(|s| s["id"] == input.skeleton_id))
                        .ok_or("Unknown bone LOD skeleton")?;
                    let bones: BTreeSet<_> = skeleton["bones"]
                        .as_array()
                        .ok_or("Missing bones")?
                        .iter()
                        .filter_map(|b| b["id"].as_str())
                        .collect();
                    let mut kept = BTreeSet::new();
                    for bone in &input.keep_bone_ids {
                        if !bones.contains(bone.as_str()) || !kept.insert(bone) {
                            return Err("Invalid retained bone".into());
                        }
                    }
                    if !source["skins"].as_array().is_some_and(|v| {
                        v.iter().any(|s| {
                            s["id"] == skin_id
                                && s["meshResourceId"] == mesh_id
                                && s["skeletonId"] == input.skeleton_id
                        })
                    }) {
                        return Err("ANIMATION_BONE_LOD_HOST: mesh mismatch".into());
                    }
                    let manifest_hash = paths
                        .get("assets/asset-manifest.json")
                        .ok_or("Missing bone LOD manifest guard")?;
                    let manifest: Value = serde_json::from_slice(&files.read(
                        "assets/asset-manifest.json",
                        manifest_hash,
                        4 * 1024 * 1024,
                    )?)
                    .map_err(|e| e.to_string())?;
                    let mut expected_paths = BTreeSet::from([
                        source_path.to_owned(),
                        "assets/asset-manifest.json".to_owned(),
                    ]);
                    let mut models = BTreeMap::new();
                    for entry in source["skins"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .chain(source["meshes"].as_array().into_iter().flatten())
                    {
                        let rows: Vec<_> = manifest["assets"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .filter(|a| a["id"] == entry["meshResourceId"])
                            .collect();
                        if rows.len() != 1
                            || rows[0]["kind"] != "mesh"
                            || rows[0]["status"] != "ready"
                            || rows[0]["source"]["type"] != "model-recipe"
                        {
                            return Err("Invalid bone LOD model registration".into());
                        }
                        let origin = &rows[0]["source"];
                        let path = origin["path"].as_str().ok_or("Missing model path")?;
                        let hash = origin["sourceHash"].as_str().ok_or("Missing model hash")?;
                        if paths.get(path).map(String::as_str) != Some(hash) {
                            return Err("Missing model revision guard".into());
                        }
                        let model: Value =
                            serde_json::from_slice(&files.read(path, hash, 16_000_000)?)
                                .map_err(|e| e.to_string())?;
                        if model["modelId"] != origin["modelId"] {
                            return Err("Model identity mismatch".into());
                        }
                        models.insert(
                            entry["meshResourceId"]
                                .as_str()
                                .ok_or("Missing mesh ID")?
                                .to_owned(),
                            model,
                        );
                        expected_paths.insert(path.into());
                    }
                    if paths.keys().cloned().collect::<BTreeSet<_>>() != expected_paths {
                        return Err("Unexpected bone LOD dependency".into());
                    }
                    let derived = crate::animation_bone_lod_derive::derive(
                        &source,
                        &input.skeleton_id,
                        &input.keep_bone_ids,
                    )?;
                    let quality = crate::animation_bone_lod_quality::measure(
                        &source,
                        &derived["source"],
                        &input.skeleton_id,
                        &models,
                        input.max_position_error,
                        input.sample_step_ticks,
                    )?;
                    if quality["accepted"] != true {
                        return Err(
                            "ANIMATION_BONE_LOD_QUALITY: measured position error exceeds limit"
                                .into(),
                        );
                    }
                    cache.insert(revision_key);
                }
                hosts.insert(key, json!(true));
            }
        }
    }
    for (path, (hash, bytes)) in &files.values {
        crate::animation_snapshot::read_verified(root, path, hash, bytes.len())?;
    }
    if instances == 0 {
        request
            .as_object_mut()
            .ok_or("Invalid request")?
            .remove("boneLod");
    } else {
        let revisions: BTreeMap<_, _> = files
            .values
            .iter()
            .map(|(path, (hash, _))| (path, hash))
            .collect();
        request["boneLod"] = json!({"revisions":revisions,"hosts":hosts,"stats":{"instances":instances,"files":files.values.len(),"bytes":files.bytes,"preparedHosts":cache.len()}});
    }
    Ok(())
}
#[derive(Debug)]
pub struct Prepared {
    pub source: Vec<u8>,
    guards: Vec<(String, String, usize)>,
}
impl Prepared {
    fn bytes(&self) -> usize {
        self.source.len()
            + self
                .guards
                .iter()
                .map(|(p, h, _)| p.len() + h.len() + 32)
                .sum::<usize>()
    }
    fn verify(&self, root: &Path) -> Result<(), String> {
        for (path, hash, limit) in &self.guards {
            crate::animation_snapshot::read_verified(root, path, hash, *limit)?;
        }
        Ok(())
    }
}
fn draw_binding(input: &crate::animation_draw::AnimationDraw) -> Result<Option<Binding>, String> {
    let Some(raw) = input.bone_lod.as_ref() else {
        return Ok(None);
    };
    if input.root_motion.is_some()
        || input.constraints.is_some()
        || input.morph.is_some()
        || !matches!(input.binding.schema_version(), Some("1.0.0" | "1.3.0"))
    {
        return Err("ANIMATION_BONE_LOD_GRAPH_PENDING".into());
    }
    let b: Binding = serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
    if b.schema_version != "1.0.0"
        || !recipe_path(&b.resource_path)
        || !b.minimum_distance.is_finite()
        || b.minimum_distance <= 0.0
        || b.minimum_distance > 1e9
    {
        return Err("ANIMATION_BONE_LOD_BINDING".into());
    }
    Ok(Some(b))
}
fn prepare_source(
    root: &Path,
    draw: &crate::visual::draw::MeshDraw,
    binding: &Binding,
) -> Result<Prepared, String> {
    let input = draw.animation.as_ref().ok_or("Missing animation")?;
    let raw = input.bone_lod.as_ref().ok_or("Missing bone LOD")?;
    let mut request = json!({"scene":{"objects":[{"components":[{"type":"render:mesh3d","data":{"mesh":input.mesh_id,"animation":&*input.binding,"boneLod":raw}}]}]}});
    attach(root, &mut request)?;
    let revisions = &request["boneLod"]["revisions"];
    let manifest: Value = serde_json::from_slice(&crate::animation_snapshot::read_verified(
        root,
        "assets/asset-manifest.json",
        revisions["assets/asset-manifest.json"]
            .as_str()
            .ok_or("Missing manifest revision")?,
        4 * 1024 * 1024,
    )?)
    .map_err(|e| e.to_string())?;
    let asset = manifest["assets"]
        .as_array()
        .ok_or("Missing asset manifest")?
        .iter()
        .find(|a| a["id"] == input.mesh_id)
        .ok_or("Missing draw model")?;
    let path = draw
        .project_path
        .as_deref()
        .ok_or("Missing published mesh")?;
    if asset["path"] != path || asset["sha256"] != input.mesh_hash {
        return Err("ANIMATION_BONE_LOD_PUBLICATION: registration mismatch".into());
    }
    let artifact = crate::animation_snapshot::read_verified(
        root,
        path,
        &input.mesh_hash,
        crate::static_glb::MAX_BYTES,
    )?;
    let glb = gltf::binary::Glb::from_slice(&artifact).map_err(|e| e.to_string())?;
    let metadata: Value = serde_json::from_slice(&glb.json).map_err(|e| e.to_string())?;
    if metadata["extras"]["sourceHash"] != asset["source"]["sourceHash"]
        || metadata["extras"]["transformsBaked"] != true
    {
        return Err("ANIMATION_BONE_LOD_PUBLICATION: model revision mismatch".into());
    }
    let recipe: Recipe = serde_json::from_slice(&crate::animation_snapshot::read_verified(
        root,
        &binding.resource_path,
        &binding.resource_hash,
        1024 * 1024,
    )?)
    .map_err(|e| e.to_string())?;
    let source: Value = serde_json::from_slice(&crate::animation_snapshot::read_verified(
        root,
        &recipe.inspection.path,
        &recipe.inspection.expected_source_hash,
        crate::animation_resource::SOURCE_SAFETY_BYTES,
    )?)
    .map_err(|e| e.to_string())?;
    let derived = crate::animation_bone_lod_derive::derive(
        &source,
        &recipe.inspection.skeleton_id,
        &recipe.inspection.keep_bone_ids,
    )?;

    let mut guards = Vec::new();
    for (path, hash) in revisions.as_object().ok_or("Missing captured revisions")? {
        let limit = if path == &binding.resource_path {
            1024 * 1024
        } else if path.ends_with(".model.json") {
            16_000_000
        } else if path == &recipe.inspection.path {
            crate::animation_resource::SOURCE_SAFETY_BYTES
        } else {
            4 * 1024 * 1024
        };
        guards.push((
            path.clone(),
            hash.as_str().ok_or("Missing revision hash")?.to_owned(),
            limit,
        ));
    }
    guards.push((
        path.to_owned(),
        input.mesh_hash.clone(),
        crate::static_glb::MAX_BYTES,
    ));
    let prepared = Prepared {
        source: serde_json::to_vec(&derived["source"]).map_err(|e| e.to_string())?,
        guards,
    };
    prepared.verify(root)?;
    Ok(prepared)
}
fn reduced_at(
    draw: &crate::visual::draw::MeshDraw,
    camera: [f32; 4],
    binding: &Binding,
) -> Result<bool, String> {
    let distance = (0..3)
        .map(|i| (camera[i] as f64 - draw.gpu.model[3][i] as f64).powi(2))
        .sum::<f64>()
        .sqrt();
    if !distance.is_finite() || distance > 1e9 {
        return Err("ANIMATION_BONE_LOD_DISTANCE".into());
    }
    Ok(distance >= binding.minimum_distance)
}
#[derive(Default, Debug)]
pub struct DrawCache {
    entries: BTreeMap<String, Prepared>,
    active: BTreeSet<String>,
    bytes: usize,
    pub prepared: usize,
    pub reused: usize,
}
impl DrawCache {
    pub fn begin_frame(&mut self) {
        self.active.clear();
    }
    pub fn end_frame(&mut self) {
        self.entries.retain(|key, value| {
            if self.active.contains(key) {
                true
            } else {
                self.bytes -= value.bytes();
                false
            }
        });
    }
    fn insert(&mut self, key: String, value: Prepared) {
        let bytes = value.bytes();
        if bytes > 64 * 1024 * 1024 {
            return;
        }
        while self.entries.len() >= 64 || self.bytes + bytes > 64 * 1024 * 1024 {
            let Some((_, old)) = self.entries.pop_first() else {
                break;
            };
            self.bytes -= old.bytes();
        }
        if let Some(old) = self.entries.insert(key, value) {
            self.bytes -= old.bytes();
        }
        self.bytes += bytes;
    }
    pub fn source(
        &mut self,
        root: &Path,
        draw: &crate::visual::draw::MeshDraw,
        camera: [f32; 4],
    ) -> Result<Option<Vec<u8>>, String> {
        let Some(input) = draw.animation.as_ref() else {
            return Ok(None);
        };
        let Some(binding) = draw_binding(input)? else {
            return Ok(None);
        };
        let reduced = reduced_at(draw, camera, &binding)?;
        let key = serde_json::to_string(&json!([
            root,
            input.binding.schema_version(),
            input.binding["descriptorPath"],
            input.binding["sourcePath"],
            input.binding["skinId"],
            input.mesh_id,
            input.mesh_hash,
            draw.project_path,
            binding.resource_path,
            binding.resource_hash
        ]))
        .map_err(|e| e.to_string())?;
        self.active.insert(key.clone());
        if let Some(entry) = self.entries.get(&key) {
            if let Err(error) = entry.verify(root) {
                let old = self.entries.remove(&key).unwrap();
                self.bytes -= old.bytes();
                return Err(error);
            }
            self.reused += 1;
            return Ok(reduced.then(|| entry.source.clone()));
        }
        let prepared = prepare_source(root, draw, &binding)?;
        self.prepared += 1;
        let result = reduced.then(|| prepared.source.clone());
        self.insert(key, prepared);
        Ok(result)
    }
}
#[cfg(test)]
pub fn draw_source(
    root: &Path,
    draw: &crate::visual::draw::MeshDraw,
    camera: [f32; 4],
) -> Result<Option<Vec<u8>>, String> {
    DrawCache::default().source(root, draw, camera)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires production bone LOD viewport fixture"]
    fn caches_prepared_sources() {
        let path =
            std::path::PathBuf::from(std::env::var("AIGAME_BONE_LOD_VIEWPORT_FIXTURE").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let snapshot = &data["snapshot"];
        let camera = crate::visual::snapshot::snapshot_scene3d(snapshot, 640, 480)
            .unwrap()
            .camera_position;
        let items = crate::visual::snapshot::snapshot_render_items(snapshot).unwrap();
        let draw = items
            .iter()
            .find_map(|i| {
                if let crate::visual::draw::RenderItem::Mesh3D(d) = i {
                    Some(d)
                } else {
                    None
                }
            })
            .unwrap();
        let mut cache = DrawCache::default();
        cache.begin_frame();
        let first = cache.source(root, draw, camera).unwrap().unwrap();
        cache.end_frame();
        cache.begin_frame();
        assert_eq!(cache.source(root, draw, camera).unwrap().unwrap(), first);
        let mut near = draw.clone();
        std::sync::Arc::make_mut(&mut near)
            .animation
            .as_mut()
            .unwrap()
            .bone_lod
            .as_mut()
            .unwrap()["minimumDistance"] = 100.into();
        assert!(cache.source(root, &near, camera).unwrap().is_none());
        cache.end_frame();
        assert_eq!(cache.prepared, 1);
        assert_eq!(cache.reused, 2);
        let mut returned = cache.source(root, draw, camera).unwrap().unwrap();
        returned.fill(0);
        assert_eq!(cache.source(root, draw, camera).unwrap().unwrap(), first);
        let mut wrong = draw.clone();
        std::sync::Arc::make_mut(&mut wrong)
            .animation
            .as_mut()
            .unwrap()
            .mesh_id = "mesh:wrong".into();
        assert!(cache.source(root, &wrong, camera).is_err());
        let recipe_path =
            draw.animation.as_ref().unwrap().bone_lod.as_ref().unwrap()["resourcePath"]
                .as_str()
                .unwrap();
        let file = root.join(recipe_path);
        let original = std::fs::read(&file).unwrap();
        let mut changed = original.clone();
        changed.push(b'\n');
        std::fs::write(&file, changed).unwrap();
        let stale = cache.source(root, draw, camera);
        std::fs::write(&file, original).unwrap();
        assert!(stale.is_err());
        assert!(cache.entries.is_empty());
        assert_eq!(cache.bytes, 0);
        assert_eq!(cache.source(root, draw, camera).unwrap().unwrap(), first);
        assert_eq!(cache.prepared, 2);
        cache.begin_frame();
        cache.end_frame();
        assert!(cache.entries.is_empty());
        assert_eq!(cache.bytes, 0);
        let mut bounded = DrawCache::default();
        for index in 0..65 {
            bounded.insert(
                index.to_string(),
                Prepared {
                    source: vec![0],
                    guards: vec![],
                },
            );
        }
        assert_eq!(bounded.entries.len(), 64);
        assert_eq!(bounded.bytes, 64);
        std::fs::write(path.with_file_name("native-bone-lod-cache-result.json"),serde_json::to_vec_pretty(&json!({"passed":true,"crossFrameQualityPreparations":1,"nearFarReuse":true,"sourceCopiesIndependent":true,"staleRejectedAndEvicted":true,"unusedReleased":true,"entryLimit":64})).unwrap()).unwrap();
    }
    #[test]
    #[ignore = "requires production bone LOD viewport fixture and GPU"]
    fn renders_reduced_bones() {
        let path =
            std::path::PathBuf::from(std::env::var("AIGAME_BONE_LOD_VIEWPORT_FIXTURE").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let out = path.parent().unwrap();
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(640, 480)).unwrap();
        let mut render = |snapshot: &Value, name: &str| {
            let image_path = out.join(format!("native-{name}.png"));
            let items = crate::visual::snapshot::snapshot_render_items(snapshot).unwrap();
            renderer.clear_color = crate::visual::snapshot::snapshot_3d_clear(snapshot);
            renderer
                .render(
                    &items,
                    crate::visual::snapshot::snapshot_camera(snapshot, 640, 480),
                    crate::visual::snapshot::snapshot_scene3d(snapshot, 640, 480).unwrap(),
                    root,
                    Some(&image_path),
                )
                .unwrap();
            image::open(image_path).unwrap().to_rgba8().into_raw()
        };
        let mut snapshot = data["snapshot"].clone();
        let original = snapshot.clone();
        let rest = render(&snapshot, "bone-rest");
        snapshot["tick"] = 30.into();
        let reduced = render(&snapshot, "bone-reduced");
        assert!(rest.iter().zip(&reduced).filter(|(a, b)| a != b).count() > 100);
        let camera = crate::visual::snapshot::snapshot_scene3d(&snapshot, 640, 480)
            .unwrap()
            .camera_position;
        let items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
        let draw = items
            .iter()
            .find_map(|i| {
                if let crate::visual::draw::RenderItem::Mesh3D(d) = i {
                    Some(d)
                } else {
                    None
                }
            })
            .unwrap();
        let selected: Value =
            serde_json::from_slice(&draw_source(root, draw, camera).unwrap().unwrap()).unwrap();
        assert_eq!(
            selected["skins"][0]["bindings"].as_array().unwrap().len(),
            1
        );
        snapshot["payload"]["drawables"][0]["boneLod"]["minimumDistance"] = 100.into();
        let items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
        let draw = items
            .iter()
            .find_map(|i| {
                if let crate::visual::draw::RenderItem::Mesh3D(d) = i {
                    Some(d)
                } else {
                    None
                }
            })
            .unwrap();
        assert!(draw_source(root, draw, camera).unwrap().is_none());
        assert_eq!(render(&snapshot, "bone-full"), reduced);
        snapshot["payload"]["drawables"][0]["boneLod"]["minimumDistance"] = 1.into();
        assert_eq!(render(&snapshot, "bone-rebuilt"), reduced);
        assert_eq!(
            snapshot["payload"]["drawables"][0]["animation"],
            original["payload"]["drawables"][0]["animation"]
        );
        snapshot["payload"]["drawables"][0]["boneLod"]["resourceHash"] = json!("0".repeat(64));
        assert!(
            crate::diagnostics::snapshot::render_snapshot_png(
                &snapshot,
                root,
                &out.join("native-invalid.png"),
                640,
                480
            )
            .is_err()
        );
        drop(render);
        assert_eq!(renderer.scene.resources.gpu.bone_lod_cache.prepared, 1);
        assert_eq!(renderer.scene.resources.gpu.bone_lod_cache.reused, 3);
        assert!(renderer.scene.animation_skinner.ready().is_ok());
        renderer.release_presentation_resources();
        assert_eq!(
            renderer.scene.animation_skinner.observation()["state"],
            "idle"
        );
        assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
        assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
        assert!(
            renderer
                .scene
                .resources
                .gpu
                .bone_lod_cache
                .entries
                .is_empty()
        );
        assert_eq!(renderer.scene.resources.gpu.bone_lod_cache.bytes, 0);
        let mut resumed = original.clone();
        resumed["tick"] = 30.into();
        let restored_path = out.join("native-visibility-restored.png");
        renderer
            .render(
                &crate::visual::snapshot::snapshot_render_items(&resumed).unwrap(),
                crate::visual::snapshot::snapshot_camera(&resumed, 640, 480),
                crate::visual::snapshot::snapshot_scene3d(&resumed, 640, 480).unwrap(),
                root,
                Some(&restored_path),
            )
            .unwrap();
        assert_eq!(
            image::open(restored_path).unwrap().to_rgba8().into_raw(),
            reduced
        );
        assert_eq!(renderer.scene.resources.gpu.bone_lod_cache.prepared, 1);
        std::fs::write(
            out.join("native-visibility-result.json"),
            serde_json::to_vec_pretty(&json!({
                "passed":true,"drawCachesReleased":true,"restoredPixelsExact":true,
                "skinningPipelineReleasedAndRebuilt":renderer.scene.animation_skinner.ready().is_ok(),
                "freshQualityPreparation":true,"actualWindowMinimize":"NOT_RUN"
            }))
            .unwrap(),
        )
        .unwrap();
        renderer
            .render(
                &[],
                crate::visual::snapshot::snapshot_camera(&snapshot, 640, 480),
                crate::visual::snapshot::snapshot_scene3d(&snapshot, 640, 480).unwrap(),
                root,
                None,
            )
            .unwrap();
        assert!(
            renderer
                .scene
                .resources
                .gpu
                .bone_lod_cache
                .entries
                .is_empty()
        );
        assert_eq!(renderer.scene.resources.gpu.bone_lod_cache.bytes, 0);
        std::fs::write(out.join("native-bone-lod-render-result.json"),serde_json::to_vec_pretty(&json!({"passed":true,"fullReducedPixelExact":true,"switchBackExact":true,"nearFullSource":true,"persistentRenderer":true,"qualityPreparations":1,"cacheReuses":3,"unusedReleased":true,"reducedPaletteBones":1,"playbackUnchanged":true,"staleRejected":true})).unwrap()).unwrap();
    }
    #[test]
    #[ignore = "requires shared bone LOD runtime fixture"]
    fn captures_shared_resources() {
        let path =
            std::path::PathBuf::from(std::env::var("AIGAME_BONE_LOD_RUNTIME_FIXTURE").unwrap());
        let data: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let mut request = json!({"scene":data["package"]["scene"]});
        crate::animation_resource::attach_script_resources(root, &mut request).unwrap();
        assert_eq!(request["boneLod"], data["expectedBoneLod"]);
        let mut bad = request.clone();
        let mesh = bad["scene"]["objects"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .flat_map(|o| o["components"].as_array_mut().unwrap())
            .find(|c| c["data"].get("boneLod").is_some())
            .unwrap();
        mesh["data"]["boneLod"]["resourceHash"] = json!("0".repeat(64));
        assert!(attach(root, &mut bad).is_err());
        std::fs::write(path.with_file_name("native-bone-lod-capture-result.json"), serde_json::to_vec_pretty(&json!({"passed":true,"captureExact":true,"staleRejected":true,"nativeQualityGate":true})).unwrap()).unwrap();
    }
}
