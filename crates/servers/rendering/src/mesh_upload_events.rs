//! Actual mesh upload calls. Derived part/cache/slot identities stay private.

use crate::{
    gpu_wgpu::drawing::GpuMesh3D, renderer_diagnostics::Activity, sprite_upload_events::charge,
    visual::draw::MeshDraw,
};
use serde_json::{Value, json};
use std::collections::BTreeMap;
pub const MAX_EVENTS: usize = 256;
pub const MAX_BYTES: usize = 524288;
#[derive(Debug)]
struct Identity {
    object: String,
    mesh: Option<String>,
    material: Option<String>,
}
fn id(value: &Value) -> Option<&str> {
    value.as_str().filter(|s| !s.is_empty() && s.len() <= 4096)
}
#[derive(Debug)]
pub struct Capture {
    activity: Option<Activity>,
    context: Value,
    identities: BTreeMap<String, Identity>,
    events: Vec<Value>,
    charged: usize,
    dropped: u64,
    unattributed: u64,
    omitted: u64,
}
impl Capture {
    pub fn new(
        source: Option<&Value>,
        device: u64,
        attempt: u64,
        activity: Option<Activity>,
    ) -> Self {
        let binding = source
            .and_then(|s| s.pointer("/uploadProvenance/source"))
            .filter(|v| charge(v) <= MAX_BYTES / 4)
            .cloned()
            .unwrap_or_else(|| json!({"unavailable":"UPLOAD_SOURCE_UNAVAILABLE_OR_BUDGET"}));
        let context = json!({"source":binding,"sourceTick":source.and_then(|s|s["tick"].as_u64()),"sourceSession":source.and_then(|s|s["sessionId"].as_str()).filter(|s|s.len()<=4096),"sourceGeneration":source.and_then(|s|s["generation"].as_u64()),"deviceGeneration":device,"renderAttempt":attempt});
        let mut value = Self {
            activity,
            charged: 16384 + charge(&context),
            context,
            identities: BTreeMap::new(),
            events: Vec::new(),
            dropped: 0,
            unattributed: 0,
            omitted: 0,
        };
        if let Some(draws) = source
            .and_then(|s| s.pointer("/payload/drawables"))
            .and_then(Value::as_array)
        {
            let mut retained = 0usize;
            for draw in draws {
                if draw["primitive"] != "mesh3d" {
                    continue;
                }
                let (Some(render), Some(object)) = (id(&draw["id"]), id(&draw["objectId"])) else {
                    value.omitted += 1;
                    continue;
                };
                let mesh = id(&draw["uploadMeshComponentId"]);
                let material = id(&draw["uploadMaterialComponentId"]);
                let cost = 256
                    + 6 * (render.len()
                        + object.len()
                        + mesh.map_or(0, str::len)
                        + material.map_or(0, str::len));
                if value.identities.len() >= MAX_EVENTS || retained.saturating_add(cost) > 262144 {
                    value.omitted += 1;
                    continue;
                }
                retained += cost;
                value.identities.insert(
                    render.into(),
                    Identity {
                        object: object.into(),
                        mesh: mesh.map(str::to_owned),
                        material: material.map(str::to_owned),
                    },
                );
            }
        }
        value
    }
    pub fn active(&self) -> bool {
        self.activity.as_ref().is_none_or(Activity::active)
    }
    fn reserve(&mut self, cost: usize) -> bool {
        if !self.active() {
            self.events.clear();
            self.identities.clear();
            return false;
        }
        if self.events.len() >= MAX_EVENTS || self.charged.saturating_add(cost) > MAX_BYTES {
            self.dropped = self.dropped.saturating_add(1);
            return false;
        }
        self.charged += cost;
        true
    }
    pub fn instance(
        &mut self,
        render: Option<&str>,
        operation: &str,
        before: Option<&GpuMesh3D>,
        after: &GpuMesh3D,
        bytes: usize,
    ) {
        let render = render.filter(|s| !s.is_empty() && s.len() <= 4096);
        let identity = render.and_then(|r| self.identities.get(r));
        let strings = render.map_or(0, str::len)
            + identity.map_or(0, |i| {
                i.object.len()
                    + i.mesh.as_ref().map_or(0, String::len)
                    + i.material.as_ref().map_or(0, String::len)
            });
        if !self.reserve(1792 + strings * 6) {
            return;
        }
        let identity = render.and_then(|r| self.identities.get(r));
        let fields = changed(before, after);
        let partial = identity.is_none_or(|i| i.mesh.is_none())
            || self.context["source"]["format"] != "native-scene-source-address/1";
        if partial {
            self.unattributed += 1;
        }
        self.events.push(json!({"category":"mesh-instance","operation":operation,"payloadBytes":bytes,
            "renderId":render,"objectId":identity.map(|i|&i.object),"meshComponentId":identity.and_then(|i|i.mesh.as_ref()),"materialComponentId":identity.and_then(|i|i.material.as_ref()),
            "changedOutputFields":fields,"attribution":if partial{"PARTIAL_OR_UNAVAILABLE"}else{"KNOWN_DRAW_COMPONENTS_NOT_CAUSAL_PROOF"},
            "unresolvedDependencies":["world-transform-ancestors-constraints-and-attachments","imported-part-material-contributors"],
            "callScope":"ONE_ACTUAL_PART_BUFFER_NO_PUBLIC_PART_INDEX"}));
    }
    pub fn material(&mut self, mesh: &MeshDraw, bytes: usize) {
        let mut resources = Vec::new();
        let imported = mesh
            .project_path
            .as_deref()
            .zip(mesh.expected_hash.as_deref());
        let normal = mesh
            .material
            .as_ref()
            .and_then(|m| m.normal_texture.as_ref())
            .and_then(resource);
        let pbr = mesh
            .material
            .as_ref()
            .and_then(|m| m.metallic_roughness_texture.as_ref())
            .and_then(resource);
        let candidates = [
            ("mesh", imported),
            ("normal", normal),
            ("metallicRoughness", pbr),
        ];
        let cost = 2048
            + candidates
                .iter()
                .filter_map(|(_, r)| *r)
                .map(|(p, h)| 6 * (p.len().min(4096) + h.len().min(64)))
                .sum::<usize>();
        if !self.reserve(cost) {
            return;
        }
        let mut missing = false;
        for (role, value) in candidates {
            if let Some((path, hash)) = value {
                let valid = !path.is_empty()
                    && path.len() <= 4096
                    && !path.contains(['\\', ':'])
                    && !path.chars().any(char::is_control)
                    && !path
                        .split('/')
                        .any(|p| p.is_empty() || matches!(p, "." | ".."))
                    && hash.len() == 64
                    && hash
                        .bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
                missing |= !valid;
                resources.push(if valid {
                    json!({"role":role,"path":path,"contentSha256":hash})
                } else {
                    json!({"role":role,"unavailable":"RESOURCE_IDENTITY_UNAVAILABLE"})
                });
            }
        }
        if imported.is_none() {
            missing = true;
            resources.push(json!({"role":"mesh","unavailable":"RESOURCE_IDENTITY_UNAVAILABLE"}));
        }
        if missing {
            self.unattributed += 1;
        }
        self.events.push(json!({"category":"material-data-settings","operation":"buffer-initialize","payloadBytes":bytes,"resources":resources,"attribution":"SHARED_BINDING_NOT_UNIQUE_DRAW","changedOutputFields":["occlusionStrength","toonDirection"],"fieldMeaning":"UPLOADED_PACKED_SETTINGS_NOT_AUTHORED_CHANGE_OR_CAUSAL_PROOF"}));
    }
    pub fn finish(self, outcome: &Result<bool, String>) -> Result<Value, String> {
        if !self.active() {
            return Err("PLAYER_CONTROL_RENDERER_TIMEOUT".into());
        }
        let value = json!({"format":"native-player-mesh-upload-events/1","events":self.events,"context":self.context,"contextAppliesTo":"all-events-in-this-attempt","contextMeaning":"COMMITTED_PRESENTATION_NOT_CAUSAL_REFERRER","complete":self.dropped==0,"droppedEvents":self.dropped,"unattributedEvents":self.unattributed,"omittedIdentityBindings":self.omitted,"maxEvents":MAX_EVENTS,"maxReturnedBytes":MAX_BYTES,"timing":"CPU_API_CALLS_NOT_GPU_COMPLETION","outcome":match outcome{Ok(true)=>"PRESENTED_OR_OFFSCREEN_RENDERED",Ok(false)=>"DEFERRED",Err(_)=>"FAILED"},"error":outcome.as_ref().err().map(|e|e.chars().take(1024).collect::<String>()),"errorTruncated":outcome.as_ref().err().is_some_and(|e|e.chars().take(1025).count()>1024),"unaccountedCategories":["sprite-instance-and-affine","static-textures-and-meshes","controller-and-dynamic-geometry","internal-default-resources","ui-and-other-uploads"],"qualification":"NOT_EVALUATED"});
        if serde_json::to_vec(&value)
            .map_err(|_| "PLAYER_CONTROL_SERIALIZE")?
            .len()
            > MAX_BYTES
        {
            return Err("PLAYER_CONTROL_REPLY_LIMIT".into());
        }
        Ok(value)
    }
}
fn resource(value: &Value) -> Option<(&str, &str)> {
    Some((
        value["projectPath"].as_str()?,
        value
            .get("derivedHash")
            .or_else(|| value.get("sourceHash"))?
            .as_str()?,
    ))
}
fn changed(before: Option<&GpuMesh3D>, after: &GpuMesh3D) -> Vec<&'static str> {
    let mut fields = Vec::new();
    macro_rules! field {
        ($name:ident,$label:literal) => {
            if before
                .is_none_or(|b| bytemuck::bytes_of(&b.$name) != bytemuck::bytes_of(&after.$name))
            {
                fields.push($label);
            }
        };
    }
    field!(model, "worldMatrix");
    field!(color, "color");
    field!(alpha_cutoff, "alphaCutoff");
    field!(toon, "toon");
    field!(toon_shadow, "toonShadow");
    field!(outline, "outline");
    field!(emissive, "emissive");
    field!(material_factors, "materialFactors");
    fields
}

#[cfg(test)]
#[path = "mesh_upload_events_tests.rs"]
mod tests;
