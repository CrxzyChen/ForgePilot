//! Private detached Core pose consumer. This stage does not grant window or export support.
use ai_game_core::{
    Affine3D,
    execution::{AnimationPoseRequest, AnimationPoseSnapshot},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{
    Arc, OnceLock,
    atomic::{AtomicU64, Ordering},
};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Part {
    pub resource: String,
    pub source_hash: String,
    pub skin_id: String,
    pub animation_path: String,
    pub animation_hash: String,
    pub first_corner: usize,
    pub corner_count: usize,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Catalog {
    pub version: String,
    pub controller_path: String,
    pub controller_hash: String,
    pub base_path: String,
    pub base_hash: String,
    pose_source_hash: String,
    constraint_hash: String,
    pub morph_hash: String,
    pub parts: Vec<Part>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Selection {
    version: String,
    catalog: Catalog,
    #[serde(default)]
    attachments: Option<Value>,
}
#[derive(Clone)]
struct Actor {
    instance: String,
    object: String,
    clock_component: String,
}
struct Accepted {
    session: String,
    revision: String,
    tick: u64,
    poses: Vec<AnimationPoseSnapshot>,
    charge: OnceLock<Result<crate::input_charge::ProjectionCharge, String>>,
}
pub struct Observer {
    accepted: Arc<Accepted>,
    materializations: Arc<AtomicU64>,
}
impl Observer {
    pub fn charge(&self) -> Result<crate::input_charge::ProjectionCharge, String> {
        self.accepted
            .charge
            .get_or_init(|| {
                crate::input_charge::observer_charge(
                    &self.accepted.session,
                    &self.accepted.revision,
                    &self.accepted.poses,
                    std::mem::size_of::<Accepted>() + 64,
                )
            })
            .clone()
    }
    pub fn expand(self, controller: &mut Value) {
        self.materializations.fetch_add(1, Ordering::Relaxed);
        controller["version"] = json!("native-controller-render/1");
        controller["observation"] = json!({"version":"native-animation-pose-observation/1","session":self.accepted.session,
            "revision":self.accepted.revision,"tick":self.accepted.tick,"actors":self.accepted.poses});
    }
}
pub struct Projection {
    catalog: Catalog,
    catalog_value: Value,
    actors: Vec<Actor>,
    bones: BTreeSet<String>,
    nodes: BTreeSet<String>,
    pose_ids: BTreeSet<String>,
    morph_ids: BTreeSet<String>,
    socket_id: String,
    packet: Option<OnceLock<Value>>,
    accepted: Option<Arc<Accepted>>,
    packet_materializations: Arc<AtomicU64>,
    attachments: Option<crate::native_controller_attachments::Plan>,
}
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_INVALID".into()
}
fn hash(v: &str) -> bool {
    v.len() == 64
        && v.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
fn path(v: &str) -> bool {
    v.len() <= 240
        && v.starts_with("animations/")
        && v.ends_with(".json")
        && !v.contains('\\')
        && v.split('/').all(|p| !p.is_empty() && p != "." && p != "..")
}
fn semantic(v: &str, prefix: Option<&str>) -> bool {
    v.len() <= 160
        && ai_game_core::canonical_semantic_id(v)
        && prefix.is_none_or(|p| v.starts_with(&format!("{p}:")))
}
fn digest(v: &Value) -> Result<String, String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(v).map_err(|_| invalid())?)
    ))
}
impl Catalog {
    fn validate(&self) -> Result<(), String> {
        let valid_parts = match self.version.as_str() {
            "native-controller-resources/1" => self.parts.len() == 4,
            "native-controller-resources/2" => matches!(self.parts.len(), 1 | 4),
            _ => false,
        };
        if !valid_parts
            || !path(&self.controller_path)
            || !path(&self.base_path)
            || [
                &self.controller_hash,
                &self.base_hash,
                &self.pose_source_hash,
                &self.constraint_hash,
                &self.morph_hash,
            ]
            .iter()
            .any(|s| !hash(s))
        {
            return Err(invalid());
        }
        let corners = 1536 / self.parts.len();
        let mut ids = BTreeSet::new();
        let mut skins = BTreeSet::new();
        for (i, p) in self.parts.iter().enumerate() {
            if !semantic(&p.resource, None)
                || !semantic(&p.skin_id, Some("skin"))
                || !hash(&p.source_hash)
                || !hash(&p.animation_hash)
                || !path(&p.animation_path)
                || p.first_corner != i * corners
                || p.corner_count != corners
                || !ids.insert(&p.resource)
                || !skins.insert(&p.skin_id)
            {
                return Err(invalid());
            }
        }
        Ok(())
    }
}
impl Projection {
    pub fn preparation_context(&self) -> Result<(Self, usize), String> {
        let accepted = self.accepted.as_ref().ok_or_else(invalid)?;
        let pose = crate::input_charge::typed_pose_bytes(&accepted.poses);
        // Typed output (no unrequested JSON observer), temporary composition maps,
        // output palette, cloned bounded validation layout and attachments.
        let context = crate::input_charge::value_bytes(
            &self.catalog_value,
            crate::input_charge::OUTPUT_BYTES,
        )? * 2
            + self
                .actors
                .iter()
                .map(|a| a.instance.len() + a.object.len() + a.clock_component.len() + 256)
                .sum::<usize>()
            + self
                .bones
                .iter()
                .chain(&self.nodes)
                .chain(&self.pose_ids)
                .chain(&self.morph_ids)
                .map(|s| s.len() + 256)
                .sum::<usize>()
            + self
                .attachments
                .as_ref()
                .map_or(0, |p| p.binding_count() * 4096)
            + 16384;
        let reservation = pose + 256 * 1024 + context + self.actors.len() * 8192;
        Ok((
            Self {
                catalog: self.catalog.clone(),
                catalog_value: self.catalog_value.clone(),
                actors: self.actors.clone(),
                bones: self.bones.clone(),
                nodes: self.nodes.clone(),
                pose_ids: self.pose_ids.clone(),
                morph_ids: self.morph_ids.clone(),
                socket_id: self.socket_id.clone(),
                packet: None,
                accepted: None,
                packet_materializations: self.packet_materializations.clone(),
                attachments: self.attachments.clone(),
            },
            reservation,
        ))
    }
    pub fn captured_header(&self, session: &str, revision: &str, tick: u64) -> Value {
        json!({"version":"native-controller-frame/1","catalog":self.catalog_value,
            "observation":{"version":"native-controller-frame-context/1","session":session,"revision":revision,"tick":tick}})
    }

    pub fn admit(
        version: &str,
        selection: Option<&Value>,
        source: Option<&Value>,
        resources: &BTreeMap<String, Value>,
    ) -> Result<Option<Self>, String> {
        let full = source.is_some_and(|s| s["version"] == "native-animation-clocks/7");
        if version != "native-player/13" && version != "native-player/15" {
            if full || selection.is_some() {
                return Err("NATIVE_CONTROLLER_PLAYER_SELECTION_REQUIRED".into());
            }
            return Ok(None);
        }
        if !full {
            if version == "native-player/15" && selection.is_none() {
                return Ok(None);
            }
            return Err("NATIVE_CONTROLLER_PLAYER_SELECTION_REQUIRED".into());
        }
        let raw = selection.ok_or_else(invalid)?;
        let selected: Selection = serde_json::from_value(raw.clone()).map_err(|_| invalid())?;
        let attachments = match selected.version.as_str() {
            "native-controller-player/1"
                if raw.as_object().is_some_and(|r| r.len() == 2)
                    && selected.attachments.is_none() =>
            {
                None
            }
            "native-controller-player/2" if raw.as_object().is_some_and(|r| r.len() == 3) => {
                Some(crate::native_controller_attachments::Plan::new(
                    selected.attachments.as_ref().ok_or_else(invalid)?,
                )?)
            }
            _ => return Err(invalid()),
        };
        selected.catalog.validate()?;
        let source = source.ok_or_else(invalid)?;
        let c = &selected.catalog;
        if digest(&source["roots"]["definition"])? != c.pose_source_hash
            || digest(&source["deformations"]["constraints"])? != c.constraint_hash
            || digest(&source["deformations"]["morph"])? != c.morph_hash
            || source["deformations"]["morph"]["baseSourceHash"] != c.base_hash
            || source["deformations"]["constraints"]["poseSourceHash"] != c.pose_source_hash
        {
            return Err(invalid());
        }
        let bindings = source["bindings"].as_array().ok_or_else(invalid)?;
        if bindings.is_empty() || bindings.len() > 32 {
            return Err(invalid());
        }
        let mut instances = BTreeSet::new();
        let mut objects = BTreeSet::new();
        let mut actors = Vec::new();
        for b in bindings {
            let instance = b["id"].as_str().ok_or_else(invalid)?;
            let object = b["key"]["object"].as_str().ok_or_else(invalid)?;
            let clock_component = b["key"]["component"].as_str().ok_or_else(invalid)?;
            if !semantic(instance, Some("animation-instance"))
                || !semantic(object, None)
                || !semantic(clock_component, None)
                || !instances.insert(instance)
                || !objects.insert(object)
            {
                return Err(invalid());
            }
            actors.push(Actor {
                instance: instance.into(),
                object: object.into(),
                clock_component: clock_component.into(),
            });
        }
        let skins = source["skins"].as_array().ok_or_else(invalid)?;
        if skins.len() != actors.len() * c.parts.len() {
            return Err(invalid());
        }
        for p in &c.parts {
            let resource = resources.get(&p.resource).ok_or_else(invalid)?;
            if resource["kind"] != "mesh"
                || resource
                    .get("derivedHash")
                    .filter(|h| !h.is_null())
                    .or_else(|| resource.get("sourceHash"))
                    != Some(&Value::String(p.source_hash.clone()))
            {
                return Err(invalid());
            }
            let rows = skins
                .iter()
                .filter(|s| s["value"]["skinId"] == p.skin_id)
                .collect::<Vec<_>>();
            if rows.len() != actors.len()
                || rows.iter().any(|s| {
                    s["value"]["sourcePath"] != p.animation_path
                        || s["value"]["sourceHash"] != p.animation_hash
                })
            {
                return Err(invalid());
            }
            for actor in &actors {
                if rows
                    .iter()
                    .filter(|s| {
                        s["value"]["clockObject"] == actor.object
                            && s["value"]["clockComponent"] == actor.clock_component
                    })
                    .count()
                    != 1
                {
                    return Err(invalid());
                }
            }
        }
        let receiver = source["deformations"]["constraints"]["receiverBones"]
            .as_array()
            .ok_or_else(invalid)?;
        let bones = receiver
            .iter()
            .map(|b| {
                b["id"]
                    .as_str()
                    .filter(|s| semantic(s, Some("bone")))
                    .map(str::to_owned)
                    .ok_or_else(invalid)
            })
            .collect::<Result<BTreeSet<_>, _>>()?;
        if bones.len() != 16 || receiver.len() != 16 {
            return Err(invalid());
        }
        let source_nodes = source["roots"]["definition"]["nodes"]
            .as_array()
            .ok_or_else(invalid)?;
        let nodes = source_nodes
            .iter()
            .map(|n| {
                n["id"]
                    .as_str()
                    .filter(|s| semantic(s, Some("node")))
                    .map(str::to_owned)
                    .ok_or_else(invalid)
            })
            .collect::<Result<BTreeSet<_>, _>>()?;
        if nodes.is_empty() || nodes.len() > 128 || nodes.len() != source_nodes.len() {
            return Err(invalid());
        }
        let targets = source["deformations"]["morph"]["targets"]
            .as_array()
            .ok_or_else(invalid)?;
        let morph_ids = targets
            .iter()
            .map(|t| {
                t["id"]
                    .as_str()
                    .filter(|s| semantic(s, Some("morph")))
                    .map(str::to_owned)
                    .ok_or_else(invalid)
            })
            .collect::<Result<BTreeSet<_>, _>>()?;
        if targets.len() != 2 || morph_ids.len() != 2 {
            return Err(invalid());
        }
        let socket_id = source["roots"]["definition"]["socket"]["id"]
            .as_str()
            .filter(|s| semantic(s, Some("socket")))
            .ok_or_else(invalid)?
            .to_owned();
        let pose_ids = bones.union(&nodes).cloned().collect();
        let catalog_value = serde_json::to_value(&selected.catalog).map_err(|_| invalid())?;
        Ok(Some(Self {
            catalog: selected.catalog,
            catalog_value,
            actors,
            bones,
            nodes,
            pose_ids,
            morph_ids,
            socket_id,
            packet: None,
            accepted: None,
            packet_materializations: Arc::new(AtomicU64::new(0)),
            attachments,
        }))
    }
    pub fn requests(
        &self,
        transforms: &BTreeMap<String, Affine3D>,
    ) -> Result<Vec<AnimationPoseRequest>, String> {
        self.actors
            .iter()
            .map(|a| {
                let m = transforms.get(&a.object).ok_or_else(invalid)?;
                if m.iter().any(|n| !n.is_finite()) {
                    return Err(invalid());
                }
                Ok(AnimationPoseRequest {
                    instance: a.instance.clone(),
                    source_hash: self.catalog.pose_source_hash.clone(),
                    actor_world: [
                        m[0], m[1], m[2], 0., m[3], m[4], m[5], 0., m[6], m[7], m[8], 0., m[9],
                        m[10], m[11], 1.,
                    ],
                })
            })
            .collect()
    }
    pub fn accept(
        &mut self,
        session: &str,
        revision: &str,
        tick: u64,
        poses: Vec<AnimationPoseSnapshot>,
    ) -> Result<(), String> {
        if !semantic(session, Some("session"))
            || revision.is_empty()
            || revision.len() > 256
            || tick > 9_007_199_254_740_991
            || poses.len() != self.actors.len()
        {
            return Err(invalid());
        }
        for (a, p) in self.actors.iter().zip(&poses) {
            let d = p.deformation.as_ref().ok_or_else(invalid)?;
            if p.version != "native-animation-pose-snapshot/2"
                || p.instance != a.instance
                || p.source_hash != self.catalog.pose_source_hash
                || p.committed_tick != tick
                || !p.bone_worlds.keys().eq(self.bones.iter())
                || !p.poses.keys().eq(self.pose_ids.iter())
                || !p.node_worlds.keys().eq(self.nodes.iter())
                || p.socket_id != self.socket_id
                || d.constraint_hash != self.catalog.constraint_hash
                || d.morph_hash != self.catalog.morph_hash
                || d.morph_base_hash != self.catalog.base_hash
                || !d.morph_weights.keys().eq(self.morph_ids.iter())
                || d.morph_weights
                    .values()
                    .any(|w| !w.is_finite() || w.abs() > 1.)
                || p.bone_worlds
                    .values()
                    .chain(p.node_worlds.values())
                    .chain(std::iter::once(&p.socket_world))
                    .any(|m| {
                        m.iter().any(|n| !n.is_finite())
                            || m[3] != 0.
                            || m[7] != 0.
                            || m[11] != 0.
                            || m[15] != 1.
                    })
                || p.poses.values().any(|p| {
                    p.translation
                        .iter()
                        .chain(&p.rotation)
                        .chain(&p.scale)
                        .any(|n| !n.is_finite())
                        || (p.rotation.iter().map(|n| n * n).sum::<f64>().sqrt() - 1.).abs() > 1e-5
                })
            {
                return Err(invalid());
            }
        }
        // Only a whole, detached, validated candidate replaces the prior packet.
        let matrices = self
            .attachments
            .as_ref()
            .map(|p| p.prepare(&poses))
            .transpose()?;
        self.packet = Some(OnceLock::new());
        if let (Some(plan), Some(matrices)) = (&mut self.attachments, matrices) {
            plan.accept(matrices)
        }
        self.accepted = Some(Arc::new(Accepted {
            session: session.into(),
            revision: revision.into(),
            tick,
            poses,
            charge: OnceLock::new(),
        }));
        Ok(())
    }
    pub fn accepted_poses(
        &self,
        session: &str,
        revision: &str,
        tick: u64,
    ) -> Result<Option<&[AnimationPoseSnapshot]>, String> {
        let Some(accepted) = &self.accepted else {
            return Ok(None);
        };
        if accepted.session != session || accepted.revision != revision || accepted.tick != tick {
            return Err(invalid());
        }
        Ok(Some(&accepted.poses))
    }
    pub fn packet(&self) -> Option<&Value> {
        let accepted = self.accepted.as_ref()?;
        self.packet.as_ref().map(|cache|cache.get_or_init(||{
            self.packet_materializations.fetch_add(1,Ordering::Relaxed);
            json!({"version":"native-controller-render/1","catalog":self.catalog_value,
            "observation":{"version":"native-animation-pose-observation/1","session":accepted.session,"revision":accepted.revision,"tick":accepted.tick,"actors":accepted.poses}})
        }))
    }
    pub fn packet_materializations(&self) -> u64 {
        self.packet_materializations.load(Ordering::Relaxed)
    }
    pub fn deferred_observer(&self) -> Option<Observer> {
        self.accepted.as_ref().map(|a| Observer {
            accepted: a.clone(),
            materializations: self.packet_materializations.clone(),
        })
    }
    /// Move an explicitly requested observer into an owned publication. Accepted
    /// typed poses remain available; a later explicit query may rebuild the cache.
    #[cfg(test)]
    pub fn take_packet(&mut self) -> Option<Value> {
        self.packet()?;
        self.packet.as_mut().and_then(OnceLock::take)
    }
    /// Private display context explicitly omits the unrequested full pose observer.
    pub fn frame_header(&self) -> Option<Value> {
        self.accepted.as_ref().map(|accepted|json!({"version":"native-controller-frame/1","catalog":self.catalog_value,
        "observation":{"version":"native-controller-frame-context/1","session":accepted.session,"revision":accepted.revision,"tick":accepted.tick}}))
    }
    pub fn validate_attachments(&self, bundle: &Value) -> Result<(), String> {
        self.attachments
            .as_ref()
            .map_or(Ok(()), |p| p.validate_program(bundle))
    }
    pub fn project_attachments(&self, drawables: &mut [Value]) -> Result<(), String> {
        self.attachments
            .as_ref()
            .map_or(Ok(()), |p| p.project(drawables))
    }
    pub fn attachment_plan(&self) -> Option<crate::native_controller_attachments::Plan> {
        self.attachments.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn catalog() -> Catalog {
        Catalog {
            version: "native-controller-resources/1".into(),
            controller_path: "animations/controller.json".into(),
            controller_hash: "a".repeat(64),
            base_path: "animations/base.json".into(),
            base_hash: "b".repeat(64),
            pose_source_hash: "c".repeat(64),
            constraint_hash: "d".repeat(64),
            morph_hash: "e".repeat(64),
            parts: (0..4)
                .map(|i| Part {
                    resource: format!("mesh:part{i}"),
                    source_hash: "f".repeat(64),
                    skin_id: format!("skin:part{i}"),
                    animation_path: "animations/source.json".into(),
                    animation_hash: "a".repeat(64),
                    first_corner: i * 384,
                    corner_count: 384,
                })
                .collect(),
        }
    }
    #[test]
    fn exact_catalog_rejects_paths_pins_unknown_fields_and_late_partition() {
        catalog().validate().unwrap();
        for mode in 0..7 {
            let mut c = catalog();
            match mode {
                0 => c.controller_path = "animations/../outside.json".into(),
                1 => c.base_hash = "F".repeat(64),
                2 => c.parts[3].first_corner = 0,
                3 => c.parts[3].skin_id = c.parts[0].skin_id.clone(),
                4 => c.parts[3].resource = c.parts[0].resource.clone(),
                5 => c.parts[3].corner_count = 383,
                _ => c.parts[3].animation_path = "animations\\source.json".into(),
            };
            assert!(c.validate().is_err())
        }
        let mut v = serde_json::to_value(catalog()).unwrap();
        v["parts"][3]["extra"] = json!(true);
        assert!(serde_json::from_value::<Catalog>(v).is_err());
    }
    #[test]
    fn full_source_requires_exact_explicit_version_and_null_never_grants_sampling() {
        let source = json!({"version":"native-animation-clocks/7"});
        for version in ["native-player/2", "native-player/11", "native-player/12"] {
            assert!(Projection::admit(version, None, Some(&source), &BTreeMap::new()).is_err())
        }
        assert!(
            Projection::admit(
                "native-player/13",
                Some(&Value::Null),
                Some(&source),
                &BTreeMap::new()
            )
            .is_err()
        );
        assert!(Projection::admit("native-player/13", None, None, &BTreeMap::new()).is_err());
        assert!(
            Projection::admit("native-player/11", None, None, &BTreeMap::new())
                .unwrap()
                .is_none()
        );
    }
    #[test]
    fn late_pose_failure_retains_whole_previous_owned_packet() {
        use ai_game_core::execution::{AnimationDeformation, AnimationLocalPose};
        let c = catalog();
        let bones = (0..16)
            .map(|i| format!("bone:joint{i}"))
            .collect::<BTreeSet<_>>();
        let mut projection = Projection {
            catalog_value: serde_json::to_value(&c).unwrap(),
            catalog: c,
            actors: (0..2)
                .map(|i| Actor {
                    instance: format!("animation-instance:actor{i}"),
                    object: format!("actor:{i}"),
                    clock_component: "instance:clock".into(),
                })
                .collect(),
            bones: bones.clone(),
            nodes: BTreeSet::from(["node:root".into()]),
            pose_ids: bones
                .iter()
                .cloned()
                .chain(std::iter::once("node:root".into()))
                .collect(),
            morph_ids: BTreeSet::from(["morph:a".into(), "morph:b".into()]),
            socket_id: "socket:hand".into(),
            packet: None,
            accepted: None,
            packet_materializations: Arc::new(AtomicU64::new(0)),
            attachments: None,
        };
        let matrix = [
            1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.,
        ];
        let poses = (0..2)
            .map(|i| AnimationPoseSnapshot {
                version: "native-animation-pose-snapshot/2".into(),
                instance: format!("animation-instance:actor{i}"),
                source_hash: "c".repeat(64),
                committed_tick: 1,
                poses: bones
                    .iter()
                    .chain(std::iter::once(&"node:root".to_owned()))
                    .map(|id| {
                        (
                            id.clone(),
                            AnimationLocalPose {
                                translation: [0.; 3],
                                rotation: [0., 0., 0., 1.],
                                scale: [1.; 3],
                            },
                        )
                    })
                    .collect(),
                bone_worlds: bones.iter().map(|id| (id.clone(), matrix)).collect(),
                node_worlds: BTreeMap::from([("node:root".into(), matrix)]),
                socket_id: "socket:hand".into(),
                socket_world: matrix,
                deformation: Some(AnimationDeformation {
                    constraint_hash: "d".repeat(64),
                    morph_hash: "e".repeat(64),
                    morph_base_hash: "b".repeat(64),
                    morph_weights: BTreeMap::from([
                        ("morph:a".into(), 0.25),
                        ("morph:b".into(), -0.5),
                    ]),
                }),
            })
            .collect::<Vec<_>>();
        assert!(
            projection
                .accepted_poses("session:test", "revision", 1)
                .unwrap()
                .is_none()
        );
        projection
            .accept("session:test", "revision", 1, poses.clone())
            .unwrap();
        let header = projection.frame_header().unwrap();
        assert_eq!(header["version"], "native-controller-frame/1");
        assert_eq!(header["observation"]["tick"], 1);
        assert!(header["observation"].get("actors").is_none());
        assert!(projection.packet.as_ref().unwrap().get().is_none());
        assert_eq!(projection.packet_materializations(), 0);
        let before = projection.packet().unwrap().clone();
        assert!(projection.packet.as_ref().unwrap().get().is_some());
        assert_eq!(projection.packet_materializations(), 1);
        projection.packet();
        assert_eq!(projection.packet_materializations(), 1);
        let typed_before = serde_json::to_value(
            projection
                .accepted_poses("session:test", "revision", 1)
                .unwrap()
                .unwrap(),
        )
        .unwrap();
        assert_eq!(typed_before, before["observation"]["actors"]);
        let deferred = projection.deferred_observer().unwrap();
        let reserved = deferred.charge().unwrap();
        for (session, revision, tick) in [
            ("session:foreign", "revision", 1),
            ("session:test", "foreign", 1),
            ("session:test", "revision", 2),
        ] {
            assert!(projection.accepted_poses(session, revision, tick).is_err());
        }
        for mode in 0..11 {
            let mut bad = poses.clone();
            for p in &mut bad {
                p.committed_tick = 2
            }
            let late = &mut bad[1];
            match mode {
                0 => late.committed_tick = 1,
                1 => late.instance = "animation-instance:foreign".into(),
                2 => {
                    late.bone_worlds.remove("bone:joint15");
                }
                3 => late
                    .deformation
                    .as_mut()
                    .unwrap()
                    .morph_weights
                    .insert("morph:a".into(), 2.)
                    .map(|_| ())
                    .unwrap(),
                4 => late.source_hash = "f".repeat(64),
                5 => late.socket_world[0] = f64::NAN,
                6 => late.deformation.as_mut().unwrap().constraint_hash = "f".repeat(64),
                7 => late.socket_id = "socket:foreign".into(),
                8 => {
                    late.deformation
                        .as_mut()
                        .unwrap()
                        .morph_weights
                        .remove("morph:a");
                    late.deformation
                        .as_mut()
                        .unwrap()
                        .morph_weights
                        .insert("morph:foreign".into(), 0.);
                }
                9 => late.socket_world[15] = 0.,
                _ => late.poses.get_mut("bone:joint15").unwrap().rotation = [0.; 4],
            };
            assert!(
                projection
                    .accept("session:test", "revision", 2, bad)
                    .is_err()
            );
            assert_eq!(projection.packet(), Some(&before));
            assert_eq!(
                serde_json::to_value(
                    projection
                        .accepted_poses("session:test", "revision", 1)
                        .unwrap()
                        .unwrap()
                )
                .unwrap(),
                typed_before
            );
        }
        let transform = BTreeMap::from([
            (
                "actor:0".into(),
                [1., 0., 0., 0., 1., 0., 0., 0., 1., 2., 3., 4.],
            ),
            (
                "actor:1".into(),
                [1., 0., 0., 0., 1., 0., 0., 0., 1., 5., 6., 7.],
            ),
        ]);
        let requests = projection.requests(&transform).unwrap();
        assert_eq!(requests[1].actor_world[12..15], [5., 6., 7.]);
        let mut next = poses;
        for pose in &mut next {
            pose.committed_tick = 2;
        }
        projection
            .accept("session:test", "revision", 2, next)
            .unwrap();
        assert!(projection.packet.as_ref().unwrap().get().is_none());
        assert_eq!(projection.frame_header().unwrap()["observation"]["tick"], 2);
        assert!(projection.packet.as_ref().unwrap().get().is_none());
        assert_eq!(projection.packet().unwrap()["observation"]["tick"], 2);
        assert!(
            projection
                .accepted_poses("session:test", "revision", 1)
                .is_err()
        );
        assert_eq!(projection.packet_materializations(), 2);
        let expected = projection.packet().unwrap().clone();
        assert_eq!(projection.take_packet(), Some(expected.clone()));
        assert!(projection.packet.as_ref().unwrap().get().is_none());
        assert_eq!(projection.packet_materializations(), 2);
        assert_eq!(projection.packet(), Some(&expected));
        assert_eq!(projection.packet_materializations(), 3);
        let mut old_header = header;
        deferred.expand(&mut old_header);
        assert_eq!(
            old_header, before,
            "Deferred old pose must not read the new accepted state"
        );
        assert_eq!(
            serde_json::to_vec(&old_header).unwrap(),
            serde_json::to_vec(&before).unwrap()
        );
        let actual = crate::input_charge::projection_charge(
            &vec![],
            &vec![old_header["observation"].clone()],
        )
        .unwrap();
        assert!(reserved.bytes >= actual.bytes);
        assert!(reserved.nodes >= actual.nodes);
        assert_eq!(projection.packet_materializations(), 4);
        assert_eq!(projection.packet().unwrap()["observation"]["tick"], 2);
        let mut over_capacity = String::with_capacity(crate::input_charge::OUTPUT_BYTES + 1);
        over_capacity.push('a');
        assert!(
            crate::input_charge::observer_charge(&over_capacity, &"rev".into(), &vec![], 0)
                .is_err()
        );
    }
}
