//! Ordered, detached display projection. Only the preparation owner holds State.
use super::features::{Feature, Features};
use crate::budget as budget;
use crate::projection::packet::Packet;
use crate::projection::packet::Part;
use ai_game_core::{Affine2D, Affine3D, ComponentData};
use ai_game_runtime::commit::CommitIdentity;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    mem::size_of,
    sync::Arc,
};

pub struct ObjectInput {
    pub id: String,
    pub metadata: Option<Value>,
    pub values: super::capture::Values,
    pub matrix2d: Option<Affine2D>,
    pub matrix3d: Option<Affine3D>,
    pub animation:
        Result<Option<crate::projection::animation::CapturedBinding>, String>,
}
// A synchronous conversion borrows the committed read model. Only ObjectInput
// may cross the preparation boundary; no reference is retained by ProjectionCache.
pub struct ObjectView<'a> {
    pub metadata: Option<&'a Value>,
    pub values: &'a BTreeMap<String, ComponentData>,
    pub matrix2d: Option<&'a Affine2D>,
    pub matrix3d: Option<&'a Affine3D>,
    pub animation:
        Result<Option<crate::projection::animation::CapturedBinding>, String>,
}
pub(super) struct Admission {
    pub(super) features: Features,
    pub(super) burst: Option<Value>,
}
#[derive(PartialEq)]
struct StaticInput {
    metadata: Option<Value>,
    values: super::capture::Values,
    matrix2d: Option<Affine2D>,
    matrix3d: Option<Affine3D>,
}
impl StaticInput {
    fn same_mesh_fields(&self, other: &Self) -> bool {
        self.metadata == other.metadata
            && self.matrix2d == other.matrix2d
            && (self.values.shared_with(&other.values)
                || self.values.len() == other.values.len()
                    && self
                        .values
                        .iter()
                        .zip(other.values.iter())
                        .all(|((ak, a), (bk, b))| {
                            ak == bk
                                && a.enabled == b.enabled
                                && a.component_type == b.component_type
                                && (a.component_type.as_deref() == Some("core:transform3d")
                                    || a.value == b.value)
                        }))
    }
    fn bytes(&self, id: &String) -> Result<usize, String> {
        let mut n = size_of::<Self>() + id.capacity() + 128;
        if let Some(v) = &self.metadata {
            n += budget::value_bytes(v, budget::OUTPUT_BYTES)?;
        }
        n += self.values.bytes()?;
        Ok(n)
    }
}
pub struct ProjectionCache {
    pub tick: u64,
    pub resources: Arc<BTreeMap<String, Value>>,
    pub selected: bool,
    pub space3d: bool,
    pub mixed: bool,
    pub transforms2d: bool,
    pub parts: BTreeMap<String, Arc<Part>>,
    pub orders: BTreeMap<String, f64>,
    pub mesh_lod: ai_game_rendering::native_mesh_lod::Projection,
    pub stream_cells: super::stream_cells::Cells,
    pub lights: BTreeMap<String, Vec<Value>>,
    pub exposure_zones: BTreeMap<String, Value>,
    pub exposure_cameras: BTreeSet<String>,
    pub exposure_declarations: BTreeSet<String>,
    burst_counts: BTreeMap<String, usize>,
    pub cameras3d: BTreeSet<String>,
    pub cameras2d: BTreeSet<String>,
    pub active2d: BTreeSet<String>,
    pub converted: usize,
    charges: BTreeMap<String, usize>,
    pub(super) bytes: usize,
    charged: bool,
    // Exact captured input, scoped to this immutable resource catalog/ProjectionCache.
    // Only successful nonempty conversion is reusable; oversized keys are not retained.
    reuse: BTreeMap<String, (StaticInput, usize)>,
    pub(super) reuse_bytes: usize,
}
impl ProjectionCache {
    /// Capture one completed ProjectionCache. Both storage forms use this membership,
    /// semantic-ID capture order and immutable metadata; no consumer rereads it.
    pub(super) fn export_output(
        &self,
        tick: u64,
        mut order: impl FnMut(&str) -> Result<f64, String>,
        header: &mut Value,
        packet: &mut Packet,
    ) -> Result<(), String> {
        let mut parts = Vec::new();
        let mut orders = Vec::new();
        for (id, part) in &self.parts {
            if self.stream_cells.includes(id) {
                orders.push(order(id)?);
                parts.push(part.clone());
            }
        }
        let mut lights = self.lights.values().flatten().cloned().collect::<Vec<_>>();
        lights.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
        ai_game_rendering::native_day_night::resolve(&mut lights, tick)?;
        packet.parts = parts;
        packet.order = Some(orders);
        packet.selected = self.selected;
        header["payload"]["cameras"] = json!([]);
        header["payload"]["drawables"] = json!([]);
        header["payload"]["lights"] = Value::Array(lights);
        header["payload"]["resources"] = Value::Array(self.resources.values().cloned().collect());
        header["payload"]["streaming"] = self.stream_cells.report();
        Ok(())
    }
    pub fn prune_preparation_seed(&mut self, id: &str) {
        // A restored trigger must be the prior input of the original conversion,
        // including retrigger/cancel/appearance changes on the first new Tick.
        // Retain only its existing Arc; admit_seed charges the complete payload.
        if self
            .parts
            .get(id)
            .is_some_and(|part| super::detached_history::has_history(part))
        {
            return;
        }
        self.parts.remove(id);
        self.orders.remove(id);
    }
    pub fn install_detached_history(
        &mut self,
        history: super::detached_history::History,
        tick: u64,
    ) -> Result<(), String> {
        let replacements = history.replacements(self, tick)?;
        if replacements.is_empty() {
            return Ok(());
        }
        // Admission and the full prospective ProjectionCache charge precede mutation.
        // Only small emitter Parts are replaced, never unrelated geometry.
        let mut bytes = size_of::<Self>();
        for (id, value) in &*self.resources {
            bytes = bytes
                .checked_add(
                    id.capacity() + 128 + budget::value_bytes(value, budget::OUTPUT_BYTES)?,
                )
                .ok_or("NATIVE_DISPLAY_CACHE_BYTES")?;
        }
        let ids = self
            .parts
            .keys()
            .chain(self.lights.keys())
            .chain(self.exposure_zones.keys())
            .chain(&self.exposure_cameras)
            .chain(&self.exposure_declarations)
            .chain(self.orders.keys())
            .chain(self.burst_counts.keys())
            .chain(&self.cameras3d)
            .chain(&self.cameras2d)
            .chain(&self.active2d)
            .cloned()
            .collect::<BTreeSet<_>>();
        let mut charges = BTreeMap::new();
        for id in ids {
            let mut n = self.entry_bytes(&id)?;
            if let Some(part) = replacements.get(&id) {
                let old = self.parts[&id].charge.as_ref().map_err(Clone::clone)?.bytes;
                let new = part.charge.as_ref().map_err(Clone::clone)?.bytes;
                n = n
                    .checked_sub(old)
                    .and_then(|n| n.checked_add(new))
                    .ok_or("NATIVE_DISPLAY_CACHE_BYTES")?;
            }
            bytes = bytes.checked_add(n).ok_or("NATIVE_DISPLAY_CACHE_BYTES")?;
            if n > 0 {
                charges.insert(id, n);
            }
        }
        if bytes
            .saturating_add(self.mesh_lod.retained_bytes())
            .saturating_add(self.stream_cells.bytes())
            > budget::frame_limit()
        {
            return Err("NATIVE_DISPLAY_CACHE_BYTES".into());
        }
        for (id, part) in replacements {
            self.parts.insert(id, part);
        }
        self.bytes = bytes;
        self.charges = charges;
        self.charged = true;
        // Only optional reuse keys can be evicted here; the mandatory charge
        // above already passed the same bound before any Part was installed.
        self.check_bound()
    }
    pub fn new(
        resources: Arc<BTreeMap<String, Value>>,
        selected: bool,
        space3d: bool,
        mixed: bool,
        transforms2d: bool,
    ) -> Self {
        Self {
            tick: 0,
            resources,
            selected,
            space3d,
            mixed,
            transforms2d,
            parts: BTreeMap::new(),
            orders: BTreeMap::new(),
            mesh_lod: Default::default(),
            stream_cells: Default::default(),
            lights: BTreeMap::new(),
            exposure_zones: BTreeMap::new(),
            exposure_cameras: BTreeSet::new(),
            exposure_declarations: BTreeSet::new(),
            burst_counts: BTreeMap::new(),
            cameras3d: BTreeSet::new(),
            cameras2d: BTreeSet::new(),
            active2d: BTreeSet::new(),
            converted: 0,
            charges: BTreeMap::new(),
            bytes: 0,
            charged: false,
            reuse: BTreeMap::new(),
            reuse_bytes: 0,
        }
    }
    pub fn take(&mut self) -> Self {
        let mut empty = Self::new(
            self.resources.clone(),
            self.selected,
            self.space3d,
            self.mixed,
            self.transforms2d,
        );
        empty.converted = self.converted;
        empty.tick = self.tick;
        std::mem::replace(self, empty)
    }
    pub fn clear(&mut self) {
        self.reuse.clear();
        self.reuse_bytes = 0;
        self.parts.clear();
        self.orders.clear();
        self.lights.clear();
        self.exposure_zones.clear();
        self.exposure_cameras.clear();
        self.exposure_declarations.clear();
        self.burst_counts.clear();
        self.cameras3d.clear();
        self.cameras2d.clear();
        self.active2d.clear();
        self.mesh_lod = Default::default();
        self.stream_cells = Default::default();
        self.charges.clear();
        self.bytes = 0;
        self.charged = false;
    }
    pub fn finish(&mut self) -> Result<(), String> {
        if self.exposure_declarations.len() > 64 {
            return Err("NATIVE_EXPOSURE_ZONE_BUDGET".into());
        }
        // Legacy/manual scenes have no exposure-camera entries: no full Parts
        // walk and no zone cloning is added to their recurring finish path.
        if !self.exposure_cameras.is_empty() {
            let zones = Value::Array(self.exposure_zones.values().cloned().collect());
            let changed = self
                .exposure_cameras
                .iter()
                .filter(|id| {
                    self.parts.get(*id).is_some_and(|p| {
                        p.0.iter().any(|c| {
                            c["imaging"]["version"] == "native-camera-imaging/2"
                                && c["imaging"]["zones"] != zones
                        })
                    })
                })
                .cloned()
                .collect::<Vec<_>>();
            for id in changed {
                let part = &self.parts[&id];
                let mut cameras = part.0.clone();
                for c in &mut cameras {
                    if c["imaging"]["version"] == "native-camera-imaging/2" {
                        c["imaging"]["zones"] = zones.clone();
                    }
                }
                self.parts
                    .insert(id.clone(), Part::new((cameras, part.1.clone())));
                if self.charged {
                    self.update_charge(&id)?;
                }
            }
        }
        if self.burst_counts.len() > 16 || self.burst_counts.values().sum::<usize>() > 256 {
            return Err("NATIVE_BURST3D_BUDGET".into());
        }
        validate_camera(
            self.selected,
            self.space3d,
            self.mixed,
            &self.active2d,
            &self.cameras2d,
            &self.cameras3d,
        )?;
        for id in self
            .mesh_lod
            .refresh_changed(&mut self.parts, &self.cameras3d)?
        {
            if self.charged {
                self.update_charge(&id)?;
            }
        }
        let camera = self
            .cameras3d
            .iter()
            .filter_map(|id| self.parts.get(id))
            .flat_map(|p| p.0.iter())
            .find(|c| c["space"] == "3d" && c["primary"] == true)
            .and_then(|c| {
                Some([
                    c["worldMatrix"][12].as_f64()?,
                    c["worldMatrix"][13].as_f64()?,
                    c["worldMatrix"][14].as_f64()?,
                ])
            });
        self.stream_cells.refresh(camera)?;
        if self.charged {
            self.check_bound()?;
        }
        Ok(())
    }
    fn entry_bytes(&self, id: &str) -> Result<usize, String> {
        let mut n = 0;
        if let Some((key, part)) = self.parts.get_key_value(id) {
            n += key.capacity()
                + size_of::<Part>()
                + 128
                + part.charge.as_ref().map_err(Clone::clone)?.bytes;
        }
        if let Some((key, lights)) = self.lights.get_key_value(id) {
            n += key.capacity() + 128 + lights.capacity() * size_of::<Value>();
            for v in lights {
                n += budget::value_bytes(v, budget::OUTPUT_BYTES)?;
            }
        }
        if let Some((key, zone)) = self.exposure_zones.get_key_value(id) {
            n += key.capacity() + 128 + budget::value_bytes(zone, budget::OUTPUT_BYTES)?;
        }
        if let Some((key, _)) = self.orders.get_key_value(id) {
            n += key.capacity() + 128;
        }
        for set in [
            &self.cameras3d,
            &self.cameras2d,
            &self.active2d,
            &self.exposure_cameras,
            &self.exposure_declarations,
        ] {
            if let Some(key) = set.get(id) {
                n += key.capacity() + 128;
            }
        }
        if let Some((key, _)) = self.burst_counts.get_key_value(id) {
            n += key.capacity() + std::mem::size_of::<usize>() + 128;
        }
        // Per-object accounting entry and its semantic key.
        if n > 0 {
            n += id.len() + 128;
        }
        Ok(n)
    }
    fn update_charge(&mut self, id: &str) -> Result<(), String> {
        let n = self.entry_bytes(id)?;
        self.bytes -= self.charges.remove(id).unwrap_or(0);
        if n > 0 {
            self.bytes = self
                .bytes
                .checked_add(n)
                .ok_or("NATIVE_DISPLAY_CACHE_BYTES")?;
            self.charges.insert(id.into(), n);
        }
        self.check_bound()
    }
    fn check_bound(&mut self) -> Result<(), String> {
        while self
            .bytes
            .saturating_add(self.mesh_lod.retained_bytes())
            .saturating_add(self.stream_cells.bytes())
            .saturating_add(self.reuse_bytes)
            > budget::frame_limit()
        {
            let Some((_, (_, bytes))) = self.reuse.pop_first() else {
                break;
            };
            self.reuse_bytes -= bytes;
        }
        if self
            .bytes
            .saturating_add(self.mesh_lod.retained_bytes())
            .saturating_add(self.stream_cells.bytes())
            > budget::frame_limit()
        {
            Err("NATIVE_DISPLAY_CACHE_BYTES".into())
        } else {
            Ok(())
        }
    }
    pub fn admit_seed(&mut self) -> Result<usize, String> {
        self.bytes = size_of::<Self>();
        self.charges.clear();
        self.charged = true;
        for (id, v) in &*self.resources {
            self.bytes += id.capacity() + 128 + budget::value_bytes(v, budget::OUTPUT_BYTES)?;
        }
        let ids = self
            .parts
            .keys()
            .chain(self.lights.keys())
            .chain(self.exposure_zones.keys())
            .chain(&self.exposure_cameras)
            .chain(&self.exposure_declarations)
            .chain(self.orders.keys())
            .chain(self.burst_counts.keys())
            .chain(&self.cameras3d)
            .chain(&self.cameras2d)
            .chain(&self.active2d)
            .cloned()
            .collect::<BTreeSet<_>>();
        for id in ids {
            self.update_charge(&id)?;
        }
        self.check_bound()?;
        Ok(self.bytes
            + self.mesh_lod.retained_bytes()
            + self.stream_cells.bytes()
            + self.reuse_bytes)
    }
    pub fn apply(
        &mut self,
        input: ObjectInput,
        timings: &mut crate::observation::steps::StepTimings,
    ) -> Result<(), String> {
        timings.detail_begin();
        let ObjectInput {
            id,
            metadata,
            values,
            matrix2d,
            matrix3d,
            animation,
        } = input;
        let admission = self.admit_input(&id, metadata.as_ref(), &values, timings)?;
        let key = StaticInput {
            metadata,
            values,
            matrix2d,
            matrix3d,
        };
        timings.detail_begin();
        let mesh_only = self.parts.get(&id).is_some_and(|part| {
            part.0.is_empty()
                && !part.1.is_empty()
                && part
                    .1
                    .iter()
                    .all(|d| d["space"] == "3d" && d["primitive"] == "mesh3d")
        }) && !self.lights.contains_key(&id)
            && !admission.features.has(Feature::MeshLod)
            && !admission.features.has(Feature::ExposureZone);
        let previous = self.reuse.get(&id);
        let exact = previous.is_some_and(|(previous, _)| previous == &key);
        let reused = self.charged
            && self.parts.contains_key(&id)
            && (exact
                || mesh_only
                    && previous.is_some_and(|(previous, _)| previous.same_mesh_fields(&key)));
        let moved =
            reused && previous.is_some_and(|(previous, _)| previous.matrix3d != key.matrix3d);
        timings.detail_checkpoint("displayReuseLookup", 1);
        if reused {
            let transform_cost = ai_game_rendering::render_timeline::sum_scope("preparation.mesh-affine");
            let affine = if moved {
                Some(crate::projection::components3d::affine_fields(
                    key.matrix3d.as_ref(),
                )?)
            } else {
                None
            };
            drop(transform_cost);
            let binding_cost = ai_game_rendering::render_timeline::sum_scope("preparation.mesh-binding");
            let binding = animation.map(|v| v.map(|v| v.prepare()))?;
            drop(binding_cost);
            let part = &self.parts[&id];
            if moved
                || part
                    .1
                    .iter()
                    .any(|d| d["space"] == "3d" && d.get("animation") != binding.as_ref())
            {
                // Older Parts may still be in flight. Copy their cold fields once;
                // never clone the old affine/animation values just to discard them.
                let mut rows = (part.0.clone(), Vec::with_capacity(part.1.len()));
                for old in &part.1 {
                    if old["space"] != "3d" {
                        rows.1.push(old.clone());
                        continue;
                    }
                    let clone_cost =
                        ai_game_rendering::render_timeline::sum_scope("preparation.mesh-rows-clone");
                    let mut fields = old
                        .as_object()
                        .expect("converted mesh row")
                        .iter()
                        .filter(|(name, _)| {
                            name.as_str() != "animation"
                                && (affine.is_none()
                                    || !matches!(name.as_str(), "worldMatrix" | "transform3d"))
                        })
                        .map(|(name, value)| (name.clone(), value.clone()))
                        .collect::<serde_json::Map<_, _>>();
                    drop(clone_cost);
                    let replace_cost =
                        ai_game_rendering::render_timeline::sum_scope("preparation.mesh-fields-replace");
                    if let Some((world, transform)) = &affine {
                        fields.insert("worldMatrix".into(), world.clone());
                        fields.insert("transform3d".into(), transform.clone());
                    }
                    if let Some(binding) = &binding {
                        fields.insert("animation".into(), binding.clone());
                    }
                    rows.1.push(Value::Object(fields));
                    drop(replace_cost);
                }
                let charge_cost = ai_game_rendering::render_timeline::sum_scope("preparation.mesh-part-charge");
                self.parts.insert(id.clone(), Part::new(rows));
                drop(charge_cost);
                if self.charged {
                    self.update_charge(&id)?;
                }
                timings.detail_checkpoint(
                    if moved {
                        "displayMeshTransformUpdate"
                    } else {
                        "displayAnimationUpdate"
                    },
                    1,
                );
            } else {
                timings.detail_checkpoint("displayConversionReused", 1);
            }
            // The previous matrix must advance too: returning to an earlier
            // transform must not accidentally reuse the intervening output.
            if !exact {
                self.retain_input(&id, key);
            }
            if self.charged {
                self.check_bound()?;
            }
            // converted is the original logical dirty-object count, not a cache-hit metric.
            self.converted += 1;
            return Ok(());
        }
        if let Some((_, bytes)) = self.reuse.remove(&id) {
            self.reuse_bytes -= bytes;
        }
        self.convert_input(
            &id,
            ObjectView {
                metadata: key.metadata.as_ref(),
                values: &key.values,
                matrix2d: key.matrix2d.as_ref(),
                matrix3d: key.matrix3d.as_ref(),
                animation,
            },
            admission,
            timings,
        )?;
        self.retain_input(&id, key);
        timings.detail_checkpoint("displayOrderChargeRetention", 1);
        if self.charged {
            self.update_charge(&id)
        } else {
            Ok(())
        }
    }
    pub fn apply_borrowed(
        &mut self,
        id: &str,
        input: ObjectView<'_>,
        timings: &mut crate::observation::steps::StepTimings,
    ) -> Result<(), String> {
        timings.detail_begin();
        let admission = self.admit_input(id, input.metadata, input.values, timings)?;
        if let Some((_, bytes)) = self.reuse.remove(id) {
            self.reuse_bytes -= bytes;
        }
        self.convert_input(id, input, admission, timings)?;
        timings.detail_checkpoint("displayOrderChargeRetention", 1);
        if self.charged {
            self.update_charge(id)
        } else {
            Ok(())
        }
    }
    fn admit_input(
        &mut self,
        id: &str,
        metadata: Option<&Value>,
        values: &BTreeMap<String, ComponentData>,
        timings: &mut crate::observation::steps::StepTimings,
    ) -> Result<Admission, String> {
        let features = Features::scan(values);
        timings.detail_checkpoint("displayComponentClassification", 1);
        if self.selected {
            self.stream_cells.admit(id, metadata, values)?;
        }
        timings.detail_checkpoint("displayStreamCellAdmission", 1);
        if self.selected && features.has(Feature::ReflectionProbes) {
            ai_game_rendering::native_reflection_probes::validate_values(values, &self.resources)?;
        }
        self.burst_counts.remove(id);
        let burst = if metadata.is_some() && features.has(Feature::Burst) {
            super::burst::source(values)?
        } else {
            None
        };
        if let Some(value) = &burst {
            self.burst_counts.insert(
                id.into(),
                (value["count"].as_f64().unwrap() * value["maxBursts"].as_f64().unwrap()) as usize,
            );
            if self.burst_counts.len() > 16 || self.burst_counts.values().sum::<usize>() > 256 {
                return Err("NATIVE_BURST3D_BUDGET".into());
            }
        }
        timings.detail_checkpoint("displayBurstAdmission", 1);
        Ok(Admission { features, burst })
    }
    fn convert_input(
        &mut self,
        id: &str,
        input: ObjectView<'_>,
        admission: Admission,
        timings: &mut crate::observation::steps::StepTimings,
    ) -> Result<(), String> {
        let ObjectView {
            metadata,
            values,
            matrix2d,
            matrix3d,
            animation,
        } = input;
        super::conversion::Converter {
            tick: self.tick,
            metadata,
            values,
            admission,
            matrix2d,
            matrix3d,
            transforms2d: self.transforms2d,
            resources: &self.resources,
            stream_cell: self.stream_cells.binding(id),
            selected_render: self.selected,
            space3d: self.space3d,
            mixed: self.mixed,
            parts: &mut self.parts,
            mesh_lod: &mut self.mesh_lod,
            light_parts: &mut self.lights,
            exposure_zones: &mut self.exposure_zones,
            exposure_cameras: &mut self.exposure_cameras,
            exposure_declarations: &mut self.exposure_declarations,
            primary_cameras3d: &mut self.cameras3d,
            primary_cameras2d: &mut self.cameras2d,
            active_2d: &mut self.active2d,
            converted: &mut self.converted,
        }
        .convert(id, timings, || animation.map(|v| v.map(|v| v.prepare())))?;
        timings.detail_checkpoint("displayPartAllocationCharge", 1);
        if self.parts.contains_key(id) {
            self.orders.insert(
                id.into(),
                metadata.and_then(|m| m["order"].as_f64()).unwrap_or(0.),
            );
        } else {
            self.orders.remove(id);
        }
        Ok(())
    }
    fn retain_input(&mut self, id: &String, key: StaticInput) {
        if let Some((_, bytes)) = self.reuse.remove(id) {
            self.reuse_bytes -= bytes;
        }
        if self.charged
            && self.parts.contains_key(id)
            && key.metadata.as_ref().is_some_and(|m| m["enabled"] != false)
        {
            if let Ok(bytes) = key.bytes(&id) {
                if bytes <= 2 * 1024 * 1024 {
                    while self.reuse.len() >= 2048 || self.reuse_bytes + bytes > 2 * 1024 * 1024 {
                        let Some((_, (_, old))) = self.reuse.pop_first() else {
                            break;
                        };
                        self.reuse_bytes -= old;
                    }
                    self.reuse.insert(id.clone(), (key, bytes));
                    self.reuse_bytes += bytes;
                }
            }
        }
    }
}
pub fn validate_camera(
    selected: bool,
    space3d: bool,
    mixed: bool,
    active2d: &BTreeSet<String>,
    cameras2d: &BTreeSet<String>,
    cameras3d: &BTreeSet<String>,
) -> Result<(), String> {
    if selected && (!space3d && !mixed || !active2d.is_empty()) && cameras2d.len() != 1 {
        return Err("NATIVE_RENDER_CAMERA_INVALID: exactly one primary2D camera".into());
    }
    if selected && (space3d || mixed) && cameras3d.len() != 1 {
        return Err("NATIVE_RENDER_CAMERA_INVALID: exactly one primary3D camera".into());
    }
    Ok(())
}

#[cfg(test)]
mod reuse_tests {
    use super::*;
    fn component(kind: &str, value: Value) -> ComponentData {
        ComponentData {
            enabled: true,
            component_type: Some(kind.into()),
            value,
        }
    }
    fn input() -> ObjectInput {
        ObjectInput {
            id: "object:mesh".into(),
            metadata: Some(json!({"enabled":true,"visible":true,"order":0})),
            values: [("mesh".into(), component("render:mesh3d", json!({})))].into(),
            matrix2d: None,
            matrix3d: Some([1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.]),
            animation: Ok(None),
        }
    }
    fn scene() -> ProjectionCache {
        let mut s = ProjectionCache::new(Arc::default(), false, true, false, false);
        s.admit_seed().unwrap();
        s
    }
    #[test]
    fn unchanged_input_reuses_rows_and_changed_state_revalidates() {
        let mut s = scene();
        let mut timings = crate::observation::steps::StepTimings::observed(true);
        s.apply(input(), &mut timings).unwrap();
        let original = s.parts["object:mesh"].clone();
        s.apply(input(), &mut timings).unwrap();
        assert!(Arc::ptr_eq(&original, &s.parts["object:mesh"]));
        assert_eq!(timings.details()["displayConversionReused"]["units"], 1);
        let mut changed = input();
        changed.matrix3d.as_mut().unwrap()[9] = 2.;
        s.apply(changed, &mut timings).unwrap();
        assert!(!Arc::ptr_eq(&original, &s.parts["object:mesh"]));
        assert_eq!(s.parts["object:mesh"].1[0]["worldMatrix"][12], 2.);
        let mut bad = input();
        bad.values.insert(
            "material".into(),
            component("render:material", json!({"roughness":2})),
        );
        assert!(
            s.apply(bad, &mut timings)
                .unwrap_err()
                .contains("roughness")
        );
        assert!(
            !s.reuse.contains_key("object:mesh"),
            "failed conversion is never reusable"
        );
        let mut deleted = input();
        deleted.metadata = None;
        s.apply(deleted, &mut timings).unwrap();
        assert!(s.parts.is_empty());
        assert_eq!(s.reuse_bytes, 0);
    }
    #[test]
    fn moving_mesh_reuses_static_conversion_matches_cold_and_revalidates_affine() {
        let mut s = scene();
        let mut timings = crate::observation::steps::StepTimings::observed(true);
        for x in [0., 2., 0., -3., 2.] {
            let make = || {
                let mut i = input();
                i.matrix3d.as_mut().unwrap()[9] = x;
                i.values.insert(
                    "transform".into(),
                    component("core:transform3d", json!({"position":{"x":x,"y":0,"z":0}})),
                );
                i
            };
            s.apply(make(), &mut timings).unwrap();
            let mut cold = ProjectionCache::new(Arc::default(), false, true, false, false);
            cold.apply(make(), &mut Default::default()).unwrap();
            assert_eq!(s.parts["object:mesh"].1, cold.parts["object:mesh"].1);
            assert_eq!(s.parts["object:mesh"].1[0]["worldMatrix"][12], x);
        }
        assert_eq!(timings.details()["displayMeshTransformUpdate"]["units"], 4);
        assert_eq!(timings.details()["display3dConversion"], Value::Null); // unselected converter; static validation asserted below
        let current = s.parts["object:mesh"].clone();
        let mut invalid = input();
        invalid
            .values
            .insert("transform".into(), component("core:transform3d", json!({})));
        invalid.matrix3d.as_mut().unwrap()[0] = f64::INFINITY;
        assert!(s.apply(invalid, &mut timings).is_err());
        assert!(Arc::ptr_eq(&current, &s.parts["object:mesh"]));
        let mut changed = input();
        changed.values.insert(
            "material".into(),
            component("render:material", json!({"roughness":-1})),
        );
        assert!(
            s.apply(changed, &mut timings)
                .unwrap_err()
                .contains("roughness")
        );
    }
    #[test]
    fn animation_only_changes_keep_static_results_and_failed_clock_is_not_hidden() {
        let mut s = scene();
        let mut timings = crate::observation::steps::StepTimings::observed(true);
        let captured = |tick| {
            let binding = component(
                "render:animation",
                json!({"clockObject":"clock:a","clockComponent":"clock","sourcePath":"asset.glb","sourceHash":"a".repeat(64),"skinId":"skin:a"}),
            );
            let components = [
                ("object:mesh".into(), [("binding".into(), binding)].into()),
                (
                    "clock:a".into(),
                    [(
                        "clock".into(),
                        component("animation:clock", json!({"positionTick":tick})),
                    )]
                    .into(),
                ),
            ]
            .into();
            crate::projection::animation::AnimationProjection::new(&components)
                .unwrap()
                .capture("object:mesh", &components)
        };
        let mut first = input();
        first.animation = captured(1);
        s.apply(first, &mut timings).unwrap();
        let old = s.parts["object:mesh"].clone();
        let mut next = input();
        next.animation = captured(2);
        s.apply(next, &mut timings).unwrap();
        let current = s.parts["object:mesh"].clone();
        assert_eq!(current.1[0]["animation"]["state"]["positionTick"], 2);
        assert_eq!(old.1[0]["animation"]["state"]["positionTick"], 1);
        assert_eq!(current.1[0]["worldMatrix"], old.1[0]["worldMatrix"]);
        assert_eq!(timings.details()["displayAnimationUpdate"]["units"], 1);
        let mut same = input();
        same.animation = captured(2);
        s.apply(same, &mut timings).unwrap();
        assert!(Arc::ptr_eq(&current, &s.parts["object:mesh"]));
        let mut bad = input();
        bad.animation = Err("clock-invalid".into());
        assert_eq!(s.apply(bad, &mut timings).unwrap_err(), "clock-invalid");
        s.apply(input(), &mut timings).unwrap();
        assert!(s.parts["object:mesh"].1[0].get("animation").is_none());
        s.clear();
        assert_eq!(s.reuse_bytes, 0);
        assert!(s.reuse.is_empty());
    }
    #[test]
    fn reuse_memory_is_optional_bounded_and_retires_with_scene() {
        let mut s = scene();
        let mut timings = Default::default();
        for n in 0..40 {
            let mut i = input();
            i.id = format!("object:{n}");
            i.values.insert(
                "ignored".into(),
                component("custom:data", json!("x".repeat(65536))),
            );
            s.apply(i, &mut timings).unwrap();
        }
        assert!(s.reuse_bytes <= 2 * 1024 * 1024);
        assert!(s.reuse.len() < s.parts.len());
        assert_eq!(s.parts.len(), 40);
        let mut huge = input();
        huge.id = "object:large".into();
        huge.values.insert(
            "ignored".into(),
            component("custom:data", json!("x".repeat(2 * 1024 * 1024))),
        );
        s.apply(huge, &mut timings).unwrap();
        assert!(s.parts.contains_key("object:large"));
        assert!(!s.reuse.contains_key("object:large"));
        s.bytes = budget::OUTPUT_BYTES;
        s.check_bound().unwrap();
        assert_eq!(s.reuse_bytes, 0);
    }
}
