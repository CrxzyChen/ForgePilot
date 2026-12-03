//! Device-local resource demand. Bound inputs and admitted immutable static draws
//! reuse validation; changed inputs retain exact comparisons and ownership sets.
use crate::{
    native_controller_presentation, native_material_images, ui_raster_v2,
    visual::draw::{DrawInput, InputIdentity, MeshDraw, RenderItem},
};
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug, Default)]
pub struct Changes {
    pub statics: bool,
    pub materials: bool,
    pub animation: bool,
    pub instances: bool,
    pub layout: bool,
}
impl Changes {
    fn all() -> Self {
        Self {
            statics: true,
            materials: true,
            animation: true,
            instances: true,
            layout: true,
        }
    }
}
#[derive(Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub frames: u64,
    pub compared_rows: u64,
    pub changed_rows: u64,
    pub static_set_rebuilds: u64,
    pub unchanged_frames: u64,
    pub resident_input_reuses: u64,
    pub planned_rows: u64,
    pub load_rows: u64,
    pub ready_static_rows: u64,
    pub static_provenance_reuses: u64,
}
#[derive(Debug)]
struct Mesh {
    key: String,
    path: Option<String>,
    hash: Option<String>,
    texture: Option<String>,
    texture_path: Option<String>,
    texture_hash: Option<String>,
    lod: Vec<String>,
    cell: Option<String>,
    normal: Option<Value>,
    pbr: Option<Value>,
    schema: Option<String>,
    animation_hash: Option<String>,
    source_path: Value,
    source_hash: Value,
    semantic: Option<String>,
}
fn schema(mesh: &MeshDraw) -> Option<&str> {
    mesh.animation
        .as_ref()
        .and_then(|a| a.binding.schema_version())
}
fn source<'a>(mesh: &'a MeshDraw, field: &str) -> &'a Value {
    mesh.animation
        .as_ref()
        .map_or(&Value::Null, |a| &a.binding[field])
}
fn data(mesh: &MeshDraw) -> (Option<&Value>, Option<&Value>) {
    mesh.material.as_ref().map_or((None, None), |m| {
        (
            m.normal_texture.as_ref(),
            m.metallic_roughness_texture.as_ref(),
        )
    })
}
impl Mesh {
    fn new(m: &MeshDraw) -> Self {
        let (normal, pbr) = data(m);
        Self {
            key: m.cache_key.clone(),
            path: m.project_path.clone(),
            hash: m.expected_hash.clone(),
            texture: m.texture_cache_key.clone(),
            texture_path: m.texture_project_path.clone(),
            texture_hash: m.texture_expected_hash.clone(),
            lod: m.lod_mesh_keys.clone(),
            cell: m.stream_cell.clone(),
            normal: normal.cloned(),
            pbr: pbr.cloned(),
            schema: schema(m).map(str::to_owned),
            animation_hash: m.animation.as_ref().map(|a| a.mesh_hash.clone()),
            source_path: source(m, "sourcePath").clone(),
            source_hash: source(m, "sourceHash").clone(),
            semantic: m.semantic_id.clone(),
        }
    }
    fn compare(&self, m: &MeshDraw) -> Changes {
        let (normal, pbr) = data(m);
        let key = self.key != m.cache_key;
        let material = key || self.normal.as_ref() != normal || self.pbr.as_ref() != pbr;
        let animation = self.schema.as_deref() != schema(m)
            || self.animation_hash.as_deref() != m.animation.as_ref().map(|a| a.mesh_hash.as_str())
            || self.source_path != *source(m, "sourcePath")
            || self.source_hash != *source(m, "sourceHash");
        let path = self.path != m.project_path;
        Changes {
            statics: material
                || animation
                || path
                || self.hash != m.expected_hash
                || self.texture != m.texture_cache_key
                || self.texture_path != m.texture_project_path
                || self.texture_hash != m.texture_expected_hash
                || self.lod != m.lod_mesh_keys
                || self.cell != m.stream_cell,
            materials: material,
            animation: animation || path || key,
            instances: self.semantic != m.semantic_id,
            layout: false,
        }
    }
}
#[derive(Debug)]
enum Row {
    Primitive(bool),
    Sprite {
        key: String,
        source: Option<ui_raster_v2::WeakSource>,
    },
    Mesh {
        visible: bool,
        mesh: Mesh,
        source: Option<std::sync::Weak<MeshDraw>>,
    },
}
impl Row {
    fn new(item: &RenderItem) -> Self {
        match item {
            RenderItem::Primitive(_) => Self::Primitive(false),
            RenderItem::UiPrimitive(_) => Self::Primitive(true),
            RenderItem::Sprite(s) => Self::Sprite {
                key: s.cache_key.clone(),
                source: s.ui_raster.as_ref().map(|s| s.weak()),
            },
            RenderItem::Mesh3D(m) => Self::Mesh {
                visible: true,
                mesh: Mesh::new(m),
                source: m.animation.is_none().then(|| std::sync::Arc::downgrade(m)),
            },
            RenderItem::MeshResource(m) => Self::Mesh {
                visible: false,
                mesh: Mesh::new(m),
                source: m.animation.is_none().then(|| std::sync::Arc::downgrade(m)),
            },
        }
    }
    fn compare(&self, item: &RenderItem) -> Changes {
        match (self, item) {
            (Self::Primitive(false), RenderItem::Primitive(_))
            | (Self::Primitive(true), RenderItem::UiPrimitive(_)) => Changes::default(),
            (Self::Sprite { key, source }, RenderItem::Sprite(s)) => Changes {
                statics: key != &s.cache_key
                    || match (source, &s.ui_raster) {
                        (None, None) => false,
                        (Some(a), Some(b)) => !b.matches_weak(a),
                        _ => true,
                    },
                ..Changes::default()
            },
            (
                Self::Mesh {
                    visible: true,
                    mesh,
                    ..
                },
                RenderItem::Mesh3D(m),
            )
            | (
                Self::Mesh {
                    visible: false,
                    mesh,
                    ..
                },
                RenderItem::MeshResource(m),
            ) => mesh.compare(m),
            _ => Changes::all(),
        }
    }
    fn same_static_source(&self, item: &RenderItem) -> bool {
        match (self, item) {
            (
                Self::Mesh {
                    visible: true,
                    source: Some(source),
                    ..
                },
                RenderItem::Mesh3D(mesh),
            )
            | (
                Self::Mesh {
                    visible: false,
                    source: Some(source),
                    ..
                },
                RenderItem::MeshResource(mesh),
            ) => {
                mesh.animation.is_none()
                    && std::ptr::eq(source.as_ptr(), std::sync::Arc::as_ptr(mesh))
            }
            _ => false,
        }
    }
    fn remember_source(&mut self, item: &RenderItem) {
        if let (
            Self::Mesh { source, .. },
            RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh),
        ) = (self, item)
        {
            *source = mesh
                .animation
                .is_none()
                .then(|| std::sync::Arc::downgrade(mesh));
        }
    }
}
impl Changes {
    fn any(self) -> bool {
        self.statics || self.materials || self.animation || self.instances || self.layout
    }
    fn merge(&mut self, other: Self) {
        self.statics |= other.statics;
        self.materials |= other.materials;
        self.animation |= other.animation;
        self.instances |= other.instances;
        self.layout |= other.layout;
    }
}
#[derive(Debug, Default)]
pub struct Demand {
    rows: Vec<Row>,
    pub meshes: BTreeSet<String>,
    pub textures: BTreeSet<String>,
    pub streamed_meshes: BTreeSet<String>,
    pub streamed_textures: BTreeSet<String>,
    scene_textures: BTreeSet<String>,
    dirty: Changes,
    initialized: bool,
    input: Option<std::sync::Weak<InputIdentity>>,
    // Current input's static rows leave this ordered work list only after the
    // original validation/load path admitted them. Dynamic rows always remain.
    load_slots: Vec<usize>,
    admitted_static: Vec<bool>,
    dynamic: Vec<bool>,
    pipeline_required: bool,
    pub work: Work,
}
impl Demand {
    pub fn clear(&mut self) {
        self.rows.clear();
        self.meshes.clear();
        self.textures.clear();
        self.streamed_meshes.clear();
        self.streamed_textures.clear();
        self.scene_textures.clear();
        self.initialized = false;
        self.input = None;
        self.load_slots.clear();
        self.admitted_static.clear();
        self.dynamic.clear();
        self.pipeline_required = false;
        self.dirty = Changes::all();
    }
    pub fn invalidate(&mut self) {
        self.input = None;
        self.dirty = Changes::all();
    }
    pub fn acknowledge(&mut self) {
        self.dirty = Changes::default();
    }
    pub fn update<'a>(
        &mut self,
        input: impl Into<DrawInput<'a>>,
        scene_textures: &BTreeSet<String>,
    ) -> Changes {
        let input = input.into();
        let items = input.items();
        self.work.frames += 1;
        let identity = input.identity();
        if self.initialized
            && self.scene_textures == *scene_textures
            && matches!((&self.input, &identity), (Some(a), Some(b)) if a.ptr_eq(b))
        {
            self.work.resident_input_reuses += 1;
            self.work.unchanged_frames += 1;
            return self.dirty;
        }
        let reuse_static = self.initialized
            && self.input.is_some()
            && identity.is_some()
            && self.scene_textures == *scene_textures;
        self.input = identity;
        self.load_slots.clear();
        self.admitted_static.resize(items.len(), false);
        self.dynamic.clear();
        self.dynamic.resize(items.len(), false);
        self.pipeline_required = false;
        let mut changes = if self.initialized {
            Changes::default()
        } else {
            Changes::all()
        };
        self.initialized = true;
        for (slot, item) in items.iter().enumerate() {
            self.work.planned_rows += 1;
            if reuse_static
                && self.admitted_static[slot]
                && self
                    .rows
                    .get(slot)
                    .is_some_and(|row| row.same_static_source(item))
            {
                self.work.static_provenance_reuses += 1;
                continue;
            }
            self.admitted_static[slot] = false;
            self.work.compared_rows += 1;
            match item {
                RenderItem::Sprite(_) => self.load_slots.push(slot),
                RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) => {
                    self.load_slots.push(slot);
                    self.dynamic[slot] = mesh.animation.is_some();
                    self.pipeline_required |= mesh.animation.as_ref().is_some_and(|a| {
                        a.binding.schema_version() != Some(native_controller_presentation::BINDING)
                    });
                }
                RenderItem::Primitive(_) | RenderItem::UiPrimitive(_) => {}
            }
            if let Some(row) = self.rows.get_mut(slot) {
                let difference = row.compare(item);
                if difference.any() {
                    *row = Row::new(item);
                    changes.merge(difference);
                    self.work.changed_rows += 1;
                } else {
                    // Equal dependency values do not prove immutable input identity.
                    // Remember the newly checked Arc only after taking the old path.
                    row.remember_source(item);
                }
            } else {
                self.rows.push(Row::new(item));
                changes.merge(Changes::all());
                self.work.changed_rows += 1;
            }
        }
        if self.rows.len() > items.len() {
            self.work.changed_rows += (self.rows.len() - items.len()) as u64;
            self.rows.truncate(items.len());
            changes.merge(Changes::all());
        }
        if self.scene_textures != *scene_textures {
            self.scene_textures.clone_from(scene_textures);
            changes.statics = true;
        }
        if changes.statics {
            self.rebuild_static();
        } else if !changes.any() {
            self.work.unchanged_frames += 1;
        }
        self.dirty.merge(changes);
        self.dirty
    }
    pub fn frame_loads(&mut self) -> Vec<usize> {
        self.work.load_rows += self.load_slots.len() as u64;
        // A failed/abandoned preparation cannot reuse a partially admitted plan.
        self.input = None;
        std::mem::take(&mut self.load_slots)
    }
    pub fn pipeline_required(&self) -> bool {
        self.pipeline_required
    }
    pub fn static_ready(&mut self, slot: usize) {
        if !self.dynamic[slot] && !self.admitted_static[slot] {
            self.admitted_static[slot] = true;
            self.work.ready_static_rows += 1;
        }
    }
    pub fn finish_loads(&mut self, mut loads: Vec<usize>, input: DrawInput<'_>) {
        let admitted = &self.admitted_static;
        loads.retain(|&slot| !admitted[slot]);
        self.load_slots = loads;
        self.input = input.identity();
    }
    fn rebuild_static(&mut self) {
        self.work.static_set_rebuilds += 1;
        self.meshes.clear();
        self.textures.clone_from(&self.scene_textures);
        self.streamed_meshes.clear();
        self.streamed_textures.clear();
        for row in &self.rows {
            match row {
                Row::Sprite { key, .. } => {
                    self.textures.insert(key.clone());
                }
                Row::Mesh { mesh: m, .. } => {
                    if m.path.is_some()
                        && (m.animation_hash.is_none()
                            || matches!(
                                m.schema.as_deref(),
                                Some("1.9.0" | native_controller_presentation::BINDING)
                            ))
                    {
                        self.meshes.insert(m.key.clone());
                    }
                    self.meshes.extend(m.lod.iter().cloned());
                    self.textures.extend(m.texture.iter().cloned());
                    for image in [&m.normal, &m.pbr].into_iter().flatten() {
                        if let Some((key, _, _)) = native_material_images::image_parts(image) {
                            self.textures.insert(key.clone());
                            if m.cell.is_some() {
                                self.streamed_textures.insert(key);
                            }
                        }
                    }
                    if m.cell.is_some() {
                        self.streamed_meshes.insert(m.key.clone());
                        self.streamed_meshes.extend(m.lod.iter().cloned());
                        self.streamed_textures.extend(m.texture.iter().cloned());
                    }
                }
                Row::Primitive(_) => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Arc;
    fn mesh() -> MeshDraw {
        crate::visual::snapshot::snapshot_mesh_draw(&json!({
            "id":"neutral:draw","objectId":"neutral:actor","space":"3d","primitive":"mesh3d","visible":true,
            "transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,1,1,1],
            "asset":{"id":"neutral:mesh","kind":"mesh","projectPath":"cell.obj","sourceHash":"a".repeat(64)},
            "streamCell":{"version":"native-static-stream-cell/1","cell":"neutral:cell"}
        }),0).unwrap()
    }
    #[test]
    fn dynamic_frames_reuse_exact_resource_demand_and_versions_invalidate() {
        let mut mesh = mesh();
        mesh.animation=Some(crate::animation_draw::AnimationDraw {
            binding:json!({"schemaVersion":"1.9.0","sourcePath":"animation.json","sourceHash":"b".repeat(64)}).into(),
            root_motion:None,constraints:None,morph:None,lod:None,bone_lod:None,
            mesh_id:"neutral:mesh".into(),mesh_hash:"a".repeat(64),tick:0,
        });
        let mut items = vec![RenderItem::Mesh3D(Arc::new(mesh))];
        let mut demand = Demand::default();
        let environment = BTreeSet::new();
        assert!(demand.update(&items, &environment).animation);
        demand.acknowledge();
        for tick in 1..=120 {
            if let RenderItem::Mesh3D(m) = &mut items[0] {
                let m = Arc::make_mut(m);
                m.gpu.model[3][0] = tick as f32;
                m.animation.as_mut().unwrap().tick = tick;
            }
            assert!(!demand.update(&items, &environment).any());
        }
        assert_eq!(demand.work.static_set_rebuilds, 1);
        assert_eq!(demand.work.changed_rows, 1);
        if let RenderItem::Mesh3D(m) = &mut items[0] {
            let a = Arc::make_mut(m).animation.as_mut().unwrap();
            a.binding=json!({"schemaVersion":"1.9.0","sourcePath":"animation.json","sourceHash":"c".repeat(64)}).into();
        }
        assert!(demand.update(&items, &environment).animation);
        // Failure before acknowledgement must repeat validation, never cache success.
        assert!(demand.update(&items, &environment).animation);
        demand.acknowledge();
        assert!(!demand.update(&items, &environment).any());
        demand.invalidate();
        assert!(demand.update(&items, &environment).animation);
        demand.clear();
        assert!(demand.meshes.is_empty() && demand.rows.is_empty());
        assert!(demand.update(&items, &environment).animation);
    }
    #[test]
    fn shared_hidden_dependencies_scene_images_and_ui_lease_changes_are_exact() {
        use crate::{gpu_wgpu::drawing::GpuSprite, visual::draw::SpriteDraw};
        use ai_game_core::text::Glyph;
        use bytemuck::Zeroable;
        let streamed = mesh();
        let key = streamed.cache_key.clone();
        let mut global = streamed.clone();
        global.stream_cell = None;
        let mut demand = Demand::default();
        let empty = BTreeSet::new();
        let items = vec![
            RenderItem::Mesh3D(Arc::new(streamed)),
            RenderItem::MeshResource(Arc::new(global.clone())),
        ];
        demand.update(&items, &empty);
        demand.acknowledge();
        assert!(demand.meshes.contains(&key) && demand.streamed_meshes.contains(&key));
        demand.update(&[RenderItem::MeshResource(Arc::new(global))], &empty);
        demand.acknowledge();
        assert!(demand.meshes.contains(&key) && demand.streamed_meshes.is_empty());
        let env = BTreeSet::from(["environment:1".to_owned()]);
        demand.update(&[], &env);
        demand.acknowledge();
        assert!(demand.meshes.is_empty());
        assert_eq!(demand.textures, env);
        let glyph = || {
            Arc::new(Glyph {
                texture_key: "glyph:1".into(),
                advance: 1.,
                offset: [0.; 2],
                width: 1,
                height: 1,
                alpha: vec![255].into_boxed_slice(),
            })
        };
        let original = glyph();
        let weak = Arc::downgrade(&original);
        let mut sprite = SpriteDraw {
            upload_identity: None,
            ui_raster: Some(ui_raster_v2::Source::glyph(original)),
            expected_hash: None,
            gpu: GpuSprite::zeroed(),
            project_path: String::new(),
            cache_key: "glyph:1".into(),
            filter: wgpu::FilterMode::Linear,
            atlas_region: None,
            atlas_pixels: false,
            affine_basis: None,
            screen_space: true,
        };
        demand.update(&[RenderItem::Sprite(sprite.clone())], &empty);
        demand.acknowledge();
        assert!(
            !demand
                .update(&[RenderItem::Sprite(sprite.clone())], &empty)
                .any()
        );
        sprite.ui_raster = Some(ui_raster_v2::Source::glyph(glyph()));
        assert!(
            weak.upgrade().is_none(),
            "Demand must not retain UI pixel owners"
        );
        assert!(demand.update(&[RenderItem::Sprite(sprite)], &empty).statics);
        demand.acknowledge();
        demand.update(&[], &empty);
        assert!(demand.textures.is_empty());
    }

    #[test]
    fn resident_inputs_reuse_only_bound_rows_and_keep_pending_dynamic_work() {
        use crate::visual::draw::{DrawInput, ResidentDraws};
        let a = mesh();
        let mut b = a.clone();
        b.semantic_id = Some("neutral:second".into());
        let mut animated = a.clone();
        animated.animation = Some(crate::animation_draw::AnimationDraw {
                    binding: json!({"schemaVersion":"1.9.0","sourcePath":"animation.json","sourceHash":"b".repeat(64)}).into(),
                    root_motion:None, constraints:None, morph:None, lod:None, bone_lod:None,
                    mesh_id:"neutral:mesh".into(), mesh_hash:"a".repeat(64), tick:0,
                });
        let input = ResidentDraws::new(
            vec![
                RenderItem::Mesh3D(Arc::new(a)),
                RenderItem::Mesh3D(Arc::new(b)),
                RenderItem::Mesh3D(Arc::new(animated)),
            ],
            &[],
        );
        let identity = DrawInput::from(&input).identity().unwrap();
        let mut demand = Demand::default();
        let empty = BTreeSet::new();
        assert!(demand.update(&input, &empty).any());
        demand.acknowledge();
        assert_eq!(demand.load_slots, [0, 1, 2]);
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.static_ready(2); // A dynamic row can never be frozen by this call.
        demand.finish_loads(work, (&input).into());
        assert_eq!(demand.load_slots, [1, 2]);
        let compared = demand.work.compared_rows;
        for _ in 0..12 {
            assert!(!demand.update(&input, &empty).any());
            assert_eq!(demand.load_slots, [1, 2]);
            let work = demand.frame_loads();
            demand.finish_loads(work, (&input).into());
        }
        assert_eq!(demand.work.compared_rows, compared);
        // Completion does not require a new snapshot or another install.
        let work = demand.frame_loads();
        demand.static_ready(1);
        demand.finish_loads(work, (&input).into());
        assert_eq!(demand.load_slots, [2]);
        let next_tick = ResidentDraws::new(input.to_vec(), &[]);
        let compared = demand.work.compared_rows;
        let planned = demand.work.planned_rows;
        let reused = demand.work.static_provenance_reuses;
        assert!(!demand.update(&next_tick, &empty).any());
        assert_eq!(demand.work.planned_rows, planned + 3);
        assert_eq!(demand.work.compared_rows, compared + 1);
        assert_eq!(demand.work.static_provenance_reuses, reused + 2);
        assert_eq!(
            demand.load_slots,
            [2],
            "dynamic row still loads at the new Tick"
        );
        let work = demand.frame_loads();
        demand.finish_loads(work, (&next_tick).into());
        assert!(
            demand
                .update(&input, &BTreeSet::from(["sky:changed".into()]))
                .statics
        );
        assert_eq!(demand.load_slots, [0, 1, 2]);
        demand.acknowledge();
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.finish_loads(work, (&input).into());
        demand.invalidate();
        assert!(demand.update(&input, &empty).any());
        assert_eq!(demand.load_slots, [0, 1, 2]);
        let abandoned = demand.frame_loads();
        demand.static_ready(0);
        drop(abandoned);
        demand.update(&input, &empty);
        assert_eq!(
            demand.load_slots,
            [0, 1, 2],
            "an early error rebuilds the work list"
        );
        drop(input);
        assert!(
            identity.upgrade().is_none(),
            "demand cannot retain scene/UI owners"
        );
    }

    #[test]
    fn resident_ui_tail_and_new_draw_versions_force_admission_without_hash_scans() {
        use crate::visual::draw::{DrawInput, ResidentDraws};
        use bytemuck::Zeroable;
        let mut input = ResidentDraws::new(vec![RenderItem::Mesh3D(Arc::new(mesh()))], &[]);
        let mut demand = Demand::default();
        let empty = BTreeSet::new();
        demand.update(&input, &empty);
        demand.acknowledge();
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.finish_loads(work, (&input).into());
        let previous = DrawInput::from(&input).identity().unwrap();
        let mut ui = crate::gpu_wgpu::drawing::GpuPrimitive::zeroed();
        ui.layer = 7.;
        input.replace_ui(&[RenderItem::UiPrimitive(ui)]);
        assert_eq!(input.scene_len(), 1);
        assert_eq!(input.len(), 2);
        assert_eq!(input[1].layer(), 7.);
        assert!(previous.upgrade().is_none());
        demand.invalidate(); // Explicit boundaries re-admit even a shared static Arc.
        assert!(demand.update(&input, &empty).layout);
        assert_eq!(demand.load_slots, [0]);
        demand.acknowledge();
        input.replace_ui(&[]);
        assert_eq!(input.len(), 1);
        assert!(demand.update(&input, &empty).layout);
        demand.acknowledge();
        let mut moved = mesh();
        moved.gpu.model[3][0] = 5.;
        let next = ResidentDraws::new(vec![RenderItem::Mesh3D(Arc::new(moved))], &[]);
        // New item identity still runs admission even where dependency values match.
        let compared = demand.work.compared_rows;
        assert!(!demand.update(&next, &empty).any());
        assert_eq!(demand.work.compared_rows, compared + 1);
        assert_eq!(demand.load_slots, [0]);
        let mut lod = mesh();
        lod.lod_mesh_keys = vec!["lod:near".into(), "lod:far".into()];
        let next = ResidentDraws::new(vec![RenderItem::Mesh3D(Arc::new(lod))], &[]);
        assert!(demand.update(&next, &empty).statics);
        assert!(demand.meshes.contains("lod:near") && demand.meshes.contains("lod:far"));
        demand.acknowledge();
        demand.clear();
        assert!(demand.load_slots.is_empty());
        assert!(demand.meshes.is_empty() && demand.textures.is_empty());
        let shared = Arc::new(mesh());
        let original = ResidentDraws::new(vec![RenderItem::Mesh3D(shared.clone())], &[]);
        demand.update(&original, &empty);
        demand.acknowledge();
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.finish_loads(work, (&original).into());
        let next = ResidentDraws::new(vec![RenderItem::Mesh3D(shared.clone())], &[]);
        let compared = demand.work.compared_rows;
        assert!(!demand.update(&next, &empty).any());
        assert_eq!(demand.work.compared_rows, compared);
        assert!(demand.load_slots.is_empty());
        let mut edited = shared.clone();
        Arc::make_mut(&mut edited).gpu.model[3][0] = 8.;
        let changed = ResidentDraws::new(vec![RenderItem::Mesh3D(edited.clone())], &[]);
        assert!(!demand.update(&changed, &empty).any());
        assert_eq!(demand.work.compared_rows, compared + 1);
        assert_eq!(demand.load_slots, [0]);
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.finish_loads(work, (&changed).into());
        let same_edited = ResidentDraws::new(vec![RenderItem::Mesh3D(edited.clone())], &[]);
        assert!(!demand.update(&same_edited, &empty).any());
        assert_eq!(demand.work.compared_rows, compared + 1);
        assert!(
            demand.load_slots.is_empty(),
            "new checked provenance was remembered"
        );
        let equivalent_new_arc = Arc::new((*edited).clone());
        let equivalent =
            ResidentDraws::new(vec![RenderItem::Mesh3D(equivalent_new_arc.clone())], &[]);
        assert!(!demand.update(&equivalent, &empty).any());
        assert_eq!(demand.work.compared_rows, compared + 2);
        assert_eq!(demand.load_slots, [0]);
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.finish_loads(work, (&equivalent).into());
        let hidden = ResidentDraws::new(
            vec![RenderItem::MeshResource(equivalent_new_arc.clone())],
            &[],
        );
        assert!(demand.update(&hidden, &empty).layout);
        assert_eq!(
            demand.load_slots,
            [0],
            "same Arc with another variant cannot hit"
        );
        demand.acknowledge();
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.finish_loads(work, (&hidden).into());
        let mut changed_hash = (*equivalent_new_arc).clone();
        changed_hash.expected_hash = Some("d".repeat(64));
        let changed_hash =
            ResidentDraws::new(vec![RenderItem::MeshResource(Arc::new(changed_hash))], &[]);
        assert!(demand.update(&changed_hash, &empty).statics);
        assert_eq!(demand.load_slots, [0]);
        demand.acknowledge();
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.finish_loads(work, (&changed_hash).into());
        demand.invalidate();
        assert!(demand.update(&changed_hash, &empty).any());
        assert_eq!(demand.load_slots, [0]);
        let work = demand.frame_loads();
        demand.static_ready(0);
        demand.finish_loads(work, (&changed_hash).into());
        let env = BTreeSet::from(["another:environment".into()]);
        assert!(demand.update(&changed_hash, &env).statics);
        assert_eq!(demand.load_slots, [0]);
        let abandoned = demand.frame_loads();
        demand.static_ready(0);
        drop(abandoned);
        demand.update(&changed_hash, &env);
        assert_eq!(
            demand.load_slots,
            [0],
            "failed prepare cannot inherit partial admission"
        );
        demand.clear();
    }
}
