//! Cold asset closure admission for the explicit controller13/14 projection.
//! Window/GPU installation is separate; this never touches live World storage.
use crate::{
    animation_selected_resources::{Model, Resources, Source},
    native_controller_projection::{Catalog, Projection},
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
    sync::Arc,
};

#[allow(dead_code)] // Private owned cold plans will be consumed by the full GPU path.
pub struct Verified {
    pub source: Arc<Source>,
    pub models: Vec<Arc<Model>>,
    controller: Arc<[u8]>,
    base: Arc<[u8]>,
    morph: crate::animation_morph::MorphProgram,
    pub bone_ids: Vec<String>,
    pub skin_bindings: Vec<Value>,
    pub skinned_inputs: Vec<Vec<crate::animation_skinning::SkinVertex>>,
    pub palette_groups: usize,
    pub palette: crate::native_controller_palette::Plan,
    catalog: Value,
    pub gpu_morph: crate::native_controller_gpu::MorphInput,
}
impl Verified {
    pub fn catalog(&self) -> &Value {
        &self.catalog
    }
}
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_RESOURCE_INVALID".into()
}
fn exact<'a>(v: &'a Value, fields: &[&str]) -> Result<&'a serde_json::Map<String, Value>, String> {
    let r = v.as_object().ok_or_else(invalid)?;
    if r.len() != fields.len() || fields.iter().any(|f| !r.contains_key(*f)) {
        return Err(invalid());
    }
    Ok(r)
}
fn sha(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
#[derive(Default)]
struct Cold {
    resources: Resources,
    docs: BTreeMap<(String, String), Arc<[u8]>>,
    doc_bytes: usize,
}
impl Cold {
    fn document(
        &mut self,
        root: &Path,
        path: &str,
        hash: &str,
        limit: usize,
    ) -> Result<Arc<[u8]>, String> {
        let key = (path.to_owned(), hash.to_owned());
        if let Some(b) = self.docs.get(&key) {
            return Ok(b.clone());
        }
        if self.docs.len() >= 32 {
            return Err("NATIVE_CONTROLLER_PLAYER_COLD_ENTRY_BUDGET".into());
        }
        let bytes = crate::animation_snapshot::read_uncached(root, path, limit)
            .map_err(|e| format!("{}: {e}", invalid()))?;
        if sha(&bytes) != hash {
            return Err("NATIVE_CONTROLLER_PLAYER_RESOURCE_HASH_MISMATCH".into());
        }
        if bytes.len() > 64 * 1024 * 1024 - self.doc_bytes {
            return Err("NATIVE_CONTROLLER_PLAYER_COLD_BYTE_BUDGET".into());
        }
        self.doc_bytes += bytes.len();
        let owned = Arc::<[u8]>::from(bytes);
        self.docs.insert(key, owned.clone());
        Ok(owned)
    }
    fn full(&mut self, root: &Path, bundle: &Value, animation: &Value) -> Result<Verified, String> {
        let entries = bundle["resources"].as_array().ok_or_else(invalid)?;
        let probes = crate::native_light_probes::admit_source(bundle)?;
        let resources = crate::native_resources::catalog_selected(
            entries,
            true,
            true,
            probes,
            crate::native_reflection_probes::admit_source(bundle)?,
        )?;
        if let Some(p) = Projection::admit(
            bundle["version"].as_str().ok_or_else(invalid)?,
            bundle.get("controller"),
            Some(animation),
            &resources,
        )? {
            p.validate_attachments(bundle)?;
        }
        let catalog: Catalog = serde_json::from_value(bundle["controller"]["catalog"].clone())
            .map_err(|_| invalid())?;
        let controller = self.document(
            root,
            &catalog.controller_path,
            &catalog.controller_hash,
            2 * 1024 * 1024,
        )?;
        let document: Value = serde_json::from_slice(&controller).map_err(|_| invalid())?;
        if bundle["controller"]["version"] == "native-controller-player/2" {
            exact(
                &document,
                &["version", "runtimeSource", "base", "attachments"],
            )?;
            if document["version"] != "native-animation-controller/2"
                || document["attachments"] != bundle["controller"]["attachments"]
            {
                return Err(invalid());
            }
        } else {
            exact(&document, &["version", "runtimeSource", "base"])?;
            if document["version"] != "native-animation-controller/1" {
                return Err(invalid());
            }
        }
        exact(&document["base"], &["path", "hash"])?;
        if document["base"]["path"] != catalog.base_path
            || document["base"]["hash"] != catalog.base_hash
        {
            return Err(invalid());
        }
        let mut source_program = animation.clone();
        source_program
            .as_object_mut()
            .ok_or_else(invalid)?
            .remove("skins");
        if document["runtimeSource"] != source_program {
            return Err("NATIVE_CONTROLLER_PLAYER_RESOURCE_PROGRAM_CONFLICT".into());
        }
        let base = self.document(root, &catalog.base_path, &catalog.base_hash, 256 * 1024)?;
        let base_document: Value = serde_json::from_slice(&base).map_err(|_| invalid())?;
        exact(&base_document, &["version", "parts"])?;
        let base_parts = base_document["parts"].as_array().ok_or_else(invalid)?;
        let expected_base = if catalog.version == "native-controller-resources/2" {
            "native-controller-morph-base/2"
        } else {
            "native-controller-morph-base/1"
        };
        if base_document["version"] != expected_base || base_parts.len() != catalog.parts.len() {
            return Err(invalid());
        }
        let first = &catalog.parts[0];
        if catalog.parts.iter().any(|p| {
            p.animation_path != first.animation_path || p.animation_hash != first.animation_hash
        }) {
            return Err(invalid());
        }
        let source = self
            .resources
            .source(root, &first.animation_path, &first.animation_hash)?;
        let raw_source: Value = serde_json::from_slice(source.bytes()).map_err(|_| invalid())?;
        let all_skins = raw_source["skins"].as_array().ok_or_else(invalid)?;
        let skeletons = raw_source["skeletons"].as_array().ok_or_else(invalid)?;
        let receivers = &source_program["deformations"]["constraints"]["receiverBones"];
        let mut bone_ids = receivers
            .as_array()
            .ok_or_else(invalid)?
            .iter()
            .map(|b| b["id"].as_str().map(str::to_owned).ok_or_else(invalid))
            .collect::<Result<Vec<_>, _>>()?;
        bone_ids.sort();
        let mut models = Vec::new();
        let mut corners = Vec::new();
        let mut skin_bindings = Vec::new();
        let mut groups = BTreeSet::new();
        let mut skinned_inputs = Vec::new();
        for (i, p) in catalog.parts.iter().enumerate() {
            let b = &base_parts[i];
            exact(b, &["resource", "sourceHash", "skinId", "cornerIds"])?;
            if b["resource"] != p.resource
                || b["sourceHash"] != p.source_hash
                || b["skinId"] != p.skin_id
            {
                return Err(invalid());
            }
            let count = p.corner_count;
            let ids = b["cornerIds"]
                .as_array()
                .filter(|ids| ids.len() == count)
                .ok_or_else(invalid)?;
            let resource = resources.get(&p.resource).ok_or_else(invalid)?;
            let path = resource["projectPath"].as_str().ok_or_else(invalid)?;
            let model = self.resources.model(root, path, &p.source_hash)?;
            if model.resource().parts.len() != 1 {
                return Err(invalid());
            }
            let part = &model.resource().parts[0];
            let mapping = part.vertex_mapping.as_ref().ok_or_else(invalid)?;
            if part.vertices.len() != count
                || mapping.vertex_ids.len() != count
                || mapping
                    .vertex_ids
                    .iter()
                    .zip(ids)
                    .any(|(a, b)| b.as_str() != Some(a.as_str()))
            {
                return Err(invalid());
            }
            let matching = all_skins
                .iter()
                .filter(|s| s["id"] == p.skin_id)
                .collect::<Vec<_>>();
            if matching.len() != 1 {
                return Err(invalid());
            }
            let skin = matching[0];
            if skin["meshResourceId"] != p.resource || skin["meshPartId"] != mapping.source_part_id
            {
                return Err(invalid());
            }
            let skeleton = skeletons
                .iter()
                .find(|s| s["id"] == skin["skeletonId"])
                .ok_or_else(invalid)?;
            if skeleton["bones"] != *receivers {
                return Err("NATIVE_CONTROLLER_PLAYER_RESOURCE_SKELETON_CONFLICT".into());
            }
            let bindings = skin["bindings"]
                .as_array()
                .filter(|b| b.len() == 16)
                .ok_or_else(invalid)?;
            let expected = bone_ids.iter().cloned().collect::<BTreeSet<_>>();
            let actual = bindings
                .iter()
                .map(|b| b["boneId"].as_str().map(str::to_owned).ok_or_else(invalid))
                .collect::<Result<BTreeSet<_>, _>>()?;
            if expected != actual {
                return Err(invalid());
            }
            for bind in bindings {
                exact(bind, &["boneId", "inverseBindMatrix"])?;
                let matrix: [f64; 16] = serde_json::from_value(bind["inverseBindMatrix"].clone())
                    .map_err(|_| invalid())?;
                crate::animation_hierarchy::affine(&matrix)?;
            }
            let bind_matrix: [f64; 16] =
                serde_json::from_value(skin["bindMatrix"].clone()).map_err(|_| invalid())?;
            crate::animation_hierarchy::affine(&bind_matrix)?;
            let weights = skin["vertices"]
                .as_array()
                .filter(|v| v.len() == count)
                .ok_or_else(invalid)?;
            let weighted = weights
                .iter()
                .map(|v| v["vertexId"].as_str().ok_or_else(invalid))
                .collect::<Result<BTreeSet<_>, _>>()?;
            let corners_set = ids
                .iter()
                .map(|v| v.as_str().ok_or_else(invalid))
                .collect::<Result<BTreeSet<_>, _>>()?;
            if weighted.len() != count || weighted != corners_set {
                return Err(invalid());
            }
            let packed = source
                .resource()
                .controller_vertices(&p.skin_id, &p.resource, part)?;
            if packed.bone_ids.as_ref() != &bone_ids || packed.vertices.len() != count {
                return Err(invalid());
            }
            skinned_inputs.push(std::sync::Arc::unwrap_or_clone(packed.vertices));
            let mut sorted = bindings.clone();
            sorted.sort_by(|a, b| a["boneId"].as_str().cmp(&b["boneId"].as_str()));
            groups.insert(
                serde_json::to_string(&serde_json::json!([
                    skin["bindMatrix"],
                    skin.get("bindingMode")
                        .unwrap_or(&Value::String("rest-pose".into())),
                    sorted
                ]))
                .map_err(|_| invalid())?,
            );
            corners.extend(ids.iter().cloned());
            skin_bindings.push(skin.clone());
            models.push(model);
        }
        if source_program["deformations"]["morph"]["cornerIds"] != Value::Array(corners) {
            return Err("NATIVE_CONTROLLER_PLAYER_RESOURCE_CORNERS_CONFLICT".into());
        }
        let morph_bytes =
            serde_json::to_vec(&source_program["deformations"]["morph"]).map_err(|_| invalid())?;
        let morph = crate::animation_morph::MorphProgram::parse(&morph_bytes, &catalog.morph_hash)?;
        let palette = crate::native_controller_palette::Plan::new(
            &bundle["controller"]["catalog"],
            &source_program,
            &skin_bindings,
        )?;
        if palette.group_count() != groups.len() {
            return Err(invalid());
        }
        let gpu_morph = crate::native_controller_gpu::MorphInput::from_admitted(
            &source_program["deformations"]["morph"],
        )?;
        Ok(Verified {
            source,
            models,
            controller,
            base,
            morph,
            bone_ids,
            skin_bindings,
            skinned_inputs,
            palette_groups: groups.len(),
            palette,
            catalog: bundle["controller"]["catalog"].clone(),
            gpu_morph,
        })
    }
}
/// Hold actual immutable CPU versions for the whole internal observation.
pub struct Batch {
    pub report: Value,
    #[allow(dead_code)]
    versions: Vec<Verified>,
}
impl Batch {
    pub fn version(&self, catalog: &Value) -> Result<&Verified, String> {
        self.versions
            .iter()
            .find(|v| &v.catalog == catalog)
            .ok_or_else(invalid)
    }
    pub fn owned_frame(
        &self,
        snapshot: &Value,
        revision: &str,
    ) -> Result<Option<(&Verified, crate::native_controller_palette::Frame)>, String> {
        let Some(packet) = snapshot.pointer("/payload/controller") else {
            return Ok(None);
        };
        let observation = &packet["observation"];
        if packet["version"] != "native-controller-render/1"
            || observation["version"] != "native-animation-pose-observation/1"
            || revision.is_empty()
            || observation["session"] != snapshot["sessionId"]
            || observation["revision"] != revision
            || observation["tick"] != snapshot["tick"]
        {
            return Err(invalid());
        }
        let tick = observation["tick"].as_u64().ok_or_else(invalid)?;
        let version = self
            .versions
            .iter()
            .find(|v| v.catalog == packet["catalog"])
            .ok_or_else(invalid)?;
        let poses: Vec<ai_game_core::execution::AnimationPoseSnapshot> =
            serde_json::from_value(observation["actors"].clone()).map_err(|_| invalid())?;
        let frame = version.palette.prepare(&poses, tick)?;
        Ok(Some((version, frame)))
    }
    pub fn palette_observation(
        &self,
        snapshot: &Value,
        revision: &str,
    ) -> Result<Option<Value>, String> {
        self.owned_frame(snapshot, revision)
            .map(|v| v.map(|(version, frame)| version.palette.observation(&frame)))
    }
    /// Only the Worker owning the validated Projection supplies this typed view.
    /// External observers retain owned_frame's full Value parser above.
    pub fn owned_typed_frame(
        &self,
        snapshot: &Value,
        revision: &str,
        poses: &[ai_game_core::execution::AnimationPoseSnapshot],
    ) -> Result<Option<(&Verified, crate::native_controller_palette::Frame)>, String> {
        let Some(packet) = snapshot.pointer("/payload/controller") else {
            return Ok(None);
        };
        let observation = &packet["observation"];
        let context = matches!(
            (packet["version"].as_str(), observation["version"].as_str()),
            (
                Some("native-controller-render/1"),
                Some("native-animation-pose-observation/1")
            ) | (
                Some("native-controller-frame/1"),
                Some("native-controller-frame-context/1")
            )
        );
        if !context
            || revision.is_empty()
            || observation["session"] != snapshot["sessionId"]
            || observation["revision"] != revision
            || observation["tick"] != snapshot["tick"]
        {
            return Err(invalid());
        }
        let tick = observation["tick"].as_u64().ok_or_else(invalid)?;
        let version = self
            .versions
            .iter()
            .find(|v| v.catalog == packet["catalog"])
            .ok_or_else(invalid)?;
        let frame = version.palette.prepare(poses, tick)?;
        Ok(Some((version, frame)))
    }
}
pub fn verify_bundle(
    root: &Path,
    bundle: &Value,
    active: impl FnOnce() -> Result<Value, String>,
    limits: crate::resource_budget::Limits,
) -> Result<Option<Batch>, String> {
    verify_projected_bundle(root,bundle,active,limits,|source| {
        source.pointer("/program/animation").map(std::borrow::Cow::Borrowed).ok_or_else(invalid)
    })
}
/// Verify the renderer's exact resource closure against a cold animation view.
/// The upstream Presentation owner selects that view; this server has no game
/// pause policy and still verifies the pinned authored controller bytes exactly.
pub fn verify_projected_bundle(
    root: &Path,
    bundle: &Value,
    active: impl FnOnce() -> Result<Value, String>,
    limits: crate::resource_budget::Limits,
    animation: impl for<'a> Fn(&'a Value) -> Result<std::borrow::Cow<'a, Value>, String>,
) -> Result<Option<Batch>, String> {
    if !matches!(
        bundle["version"].as_str(),
        Some("native-player/13" | "native-player/14" | "native-player/15" | "native-player/16")
    ) {
        return Ok(None);
    }
    let active = active()?;
    let mut cold = Cold::default();
    cold.resources.configure(limits)?;
    let mut verified = Vec::new();
    if active.get("controller").is_some() {
        verified.push(cold.full(root, &active, animation(&active)?.as_ref())?)
    }
    if let Some(catalog) = bundle["scene_catalog"].as_object() {
        for entry in catalog.values() {
            let target = &entry["native"];
            if target.get("controller").is_some() {
                verified.push(cold.full(root, target, animation(target)?.as_ref())?)
            }
        }
    }
    if verified.is_empty() {
        return Ok(None);
    }
    let work = cold.resources.work;
    let report = serde_json::json!({"version":"native-controller-player-resources/1","controllerScenes":verified.len(),"actualSourceReads":work.source_reads,
        "actualMeshReads":work.mesh_reads,"actualDocumentReads":cold.docs.len(),"actualSourceParses":work.source_parses,"actualMeshDecodes":work.mesh_decodes,
        "sourceBytes":work.source_read_bytes,"meshBytes":work.mesh_read_bytes,"documentBytes":cold.doc_bytes,
        "paletteGroups":verified.iter().map(|v|v.palette_groups).collect::<Vec<_>>(),"partsPerScene":verified.first().map(|v|v.models.len()),"scenePartCounts":verified.iter().map(|v|v.models.len()).collect::<Vec<_>>(),"cornersPerScene":1536,
        "gpu":"NOT_INSTALLED","window":"UNAVAILABLE","scope":"Actual cold CPU file/semantic admission and owned vertices only; no GPU/window/performance qualification"});
    Ok(Some(Batch {
        report,
        versions: verified,
    }))
}
