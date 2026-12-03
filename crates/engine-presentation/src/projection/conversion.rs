//! Shared detached conversion. No VM, world, scheduler, window or GPU ownership.
use super::features::Feature;
use crate::projection::packet::Part;
use crate::projection::{color, render_id};
use ai_game_core::{Affine2D, Affine3D, ComponentData};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
};
fn number(value: Option<&Value>, fallback: f64) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(fallback)
}
fn relevant(kind: &str) -> bool {
    kind.starts_with("render:")
        || kind == ai_game_core::terrain::TYPE
        || matches!(
            kind,
            "core:transform2d" | "core:transform" | "core:transform3d"
        )
}

pub struct Converter<'a> {
    pub tick: u64,
    pub metadata: Option<&'a Value>,
    pub values: &'a BTreeMap<String, ComponentData>,
    pub(super) admission: super::cache::Admission,
    pub matrix2d: Option<&'a Affine2D>,
    pub matrix3d: Option<&'a Affine3D>,
    pub transforms2d: bool,
    pub resources: &'a BTreeMap<String, Value>,
    pub stream_cell: Option<&'a str>,
    pub selected_render: bool,
    pub space3d: bool,
    pub mixed: bool,
    pub parts: &'a mut BTreeMap<String, Arc<Part>>,
    pub mesh_lod: &'a mut ai_game_rendering::native_mesh_lod::Projection,
    pub exposure_zones: &'a mut BTreeMap<String, Value>,
    pub exposure_cameras: &'a mut BTreeSet<String>,
    pub exposure_declarations: &'a mut BTreeSet<String>,
    pub light_parts: &'a mut BTreeMap<String, Vec<Value>>,
    pub primary_cameras3d: &'a mut BTreeSet<String>,
    pub primary_cameras2d: &'a mut BTreeSet<String>,
    pub active_2d: &'a mut BTreeSet<String>,
    pub converted: &'a mut usize,
}
impl Converter<'_> {
    fn retain_part(&mut self, id: &str, mut rows: (Vec<Value>, Vec<Value>)) -> Result<(), String> {
        if let Some(cell) = self.stream_cell {
            if !rows.0.is_empty()
                || rows.1.len() != 1
                || rows.1[0]["primitive"] != "mesh3d"
                || rows.1[0].get("animation").is_some()
            {
                return Err("NATIVE_STREAM_CELL_INVALID".into());
            }
            rows.1[0]["streamCell"] = json!({"version":"native-static-stream-cell/1","cell":cell});
        }
        // Publish and charge the final immutable rows once. No intermediate
        // Part is cloned solely to add its already-admitted partition marker.
        self.parts.insert(id.into(), Part::new(rows));
        Ok(())
    }
    pub fn convert(
        &mut self,
        id: &str,
        timings: &mut crate::observation::steps::StepTimings,
        animation: impl FnOnce() -> Result<Option<Value>, String>,
    ) -> Result<(), String> {
        timings.detail_begin();
        self.primary_cameras2d.remove(id);
        self.active_2d.remove(id);
        self.exposure_zones.remove(id);
        self.exposure_cameras.remove(id);
        self.exposure_declarations.remove(id);
        let Some(metadata) = self.metadata else {
            self.mesh_lod.remove(id);
            self.parts.remove(id);
            self.light_parts.remove(id);
            self.primary_cameras3d.remove(id);
            return Ok(());
        };
        let zone = if self.selected_render && self.admission.features.has(Feature::ExposureZone) {
            if !(self.space3d || self.mixed) {
                return Err("NATIVE_EXPOSURE_ZONE_TRANSFORM_REQUIRED".into());
            }
            let zone = ai_game_rendering::native_camera_exposure::zone(id, self.values, self.matrix3d)?;
            if self.exposure_declarations.len() >= 64 { return Err("NATIVE_EXPOSURE_ZONE_BUDGET".into()); }
            self.exposure_declarations.insert(id.into());
            zone
        } else {
            None
        };
        if metadata.get("enabled") == Some(&Value::Bool(false)) {
            if self.selected_render && self.admission.features.has(Feature::CameraExposure) {
                ai_game_rendering::native_camera_exposure::apply(self.values, &mut [json!({})])?;
            }
            self.mesh_lod.remove(id);
            self.parts.remove(id);
            self.light_parts.remove(id);
            self.primary_cameras3d.remove(id);
            return Ok(());
        }
        if let Some(zone) = zone {
            self.exposure_zones.insert(id.into(), zone);
        }
        let values = self.values;
        let features = self.admission.features;
        let water = if self.selected_render && features.has(Feature::WaterInteraction) {
            super::water_interaction::source(values)?
        } else {
            None
        };
        if water.is_some() && !(self.space3d || self.mixed) {
            return Err("NATIVE_WATER_INTERACTION_INVALID: requires3D".into());
        }
        let particle_medium = if self.selected_render && features.has(Feature::ParticleMedium) {
            super::particle_medium::source(values)?
        } else {
            None
        };
        // ProjectionCache admitted and budgeted this exact input before the metadata
        // early return. Reuse that result rather than parse/clone it again.
        let burst = if self.selected_render {
            self.admission.burst.take()
        } else {
            None
        };
        if burst.is_some() && !(self.space3d || self.mixed) {
            return Err("NATIVE_BURST3D_INVALID: requires3D".into());
        }
        if self.selected_render {
            if !self.space3d
                && !self.mixed
                && (features.has(Feature::MeshLod) || features.has(Feature::MeshVariants))
            {
                return Err("NATIVE_MESH_LOD_INVALID: requires3D".into());
            }
            if features.has(Feature::MeshLod) {
                self.mesh_lod.admit(id, values, &self.resources)?;
            } else {
                self.mesh_lod.remove(id);
            }
        }
        if self.selected_render {
            if !(self.space3d || self.mixed)
                && (features.has(Feature::PointLight) || features.has(Feature::DirectionalLight))
            {
                return Err("NATIVE_RENDER_LIGHT_UNSUPPORTED: point needs3D".into());
            }
            let mut lights = if features.has(Feature::PointLight) {
                ai_game_rendering::native_point_lights::convert(id, metadata, values.iter(), self.matrix3d)?
            } else {
                Vec::new()
            };
            if features.has(Feature::DirectionalLight) {
                lights.extend(ai_game_rendering::native_directional_lights::convert(
                    id,
                    metadata,
                    values.iter(),
                    self.matrix3d,
                )?);
            }
            if !lights.is_empty() || self.light_parts.contains_key(id) {
                ai_game_rendering::native_directional_lights::validate_catalog(
                    // The environment follows the same committed directional owner.
                    self.light_parts
                        .iter()
                        .filter(|(object, _)| object.as_str() != id)
                        .flat_map(|(_, lights)| lights.iter())
                        .chain(lights.iter()),
                )?;
            }
            if features.has(Feature::Environment) {
                ai_game_rendering::data::environment::apply(values.iter(), &mut lights, &self.resources)?;
            }
            if features.has(Feature::LightProbes) {
                ai_game_rendering::native_light_probes::apply(values.iter(), &mut lights, &self.resources)?;
            }
            if features.has(Feature::ReflectionProbes) {
                ai_game_rendering::native_reflection_probes::apply(
                    values.iter(),
                    &mut lights,
                    &self.resources,
                )?;
            }
            if features.has(Feature::DayNight) || features.has(Feature::NightLight) {
                ai_game_rendering::native_day_night::apply(values, &mut lights)?;
            }
            if features.has(Feature::Weather) {
                ai_game_rendering::native_weather::apply(values, &mut lights)?;
            }
            if let Some(burst) = &burst {
                for light in &mut lights {
                    light["burst"] = burst.clone();
                }
            }
            if lights.is_empty() {
                self.light_parts.remove(id);
            } else {
                self.light_parts.insert(id.into(), lights);
            }
        }
        timings.detail_checkpoint("displayAdmissionLights", 1);
        let mut part3d = if self.space3d || self.mixed {
            crate::projection::components3d::convert(
                id,
                metadata,
                values.iter().filter(|(_, c)| {
                    !(self.selected_render
                        && matches!(
                            c.component_type.as_deref(),
                            Some(
                                ai_game_rendering::native_point_lights::TYPE
                                    | ai_game_rendering::native_directional_lights::TYPE
                                    | ai_game_rendering::native_mesh_lod::TYPE
                                    | super::stream_cells::TYPE
                                    | super::particle_medium::TYPE
                                    | super::mesh_variants::TYPE
                                    | super::water_interaction::TYPE
                                    | super::burst::TYPE
                                    | ai_game_rendering::native_camera_imaging::TYPE
                                    | ai_game_rendering::native_camera_exposure::TYPE
                                    | ai_game_rendering::native_camera_exposure::ZONE
                                    | ai_game_rendering::native_spatial_lighting::TYPE
                                    | ai_game_rendering::native_environment_visibility::TYPE
                                    | ai_game_rendering::native_light_probes::TYPE
                                    | ai_game_rendering::native_reflection_probes::TYPE
                                    | ai_game_rendering::data::environment::TYPE
                                    | ai_game_rendering::native_day_night::TYPE
                                    | ai_game_rendering::native_day_night::NIGHT
                                    | ai_game_rendering::native_weather::TYPE
                            )
                        ))
                        && (!self.mixed
                            || !matches!(
                                c.component_type.as_deref(),
                                Some("render:shape2d" | "render:camera2d" | "render:sprite2d")
                            ))
                }),
                self.matrix3d,
                &self.resources,
            )?
        } else {
            (vec![], vec![])
        };
        if self.selected_render {
            timings.detail_checkpoint("display3dConversion", 1);
            if features.has(Feature::Terrain) {
                super::terrain::apply(values, &mut part3d.1)?;
            }
            if features.has(Feature::MeshVariants) {
                super::mesh_variants::apply(values, &self.resources, &mut part3d.1)?;
            }
            if features.has(Feature::Material) {
                ai_game_rendering::native_material_selected::apply(
                    values.iter(),
                    &mut part3d.1,
                    &self.resources,
                )?;
            }
            if features.has(Feature::Camera3d) {
                ai_game_rendering::native_camera3d_selected::apply(values.iter(), &mut part3d.0)?;
            }
            if features.has(Feature::CameraExposure) {
                ai_game_rendering::native_camera_exposure::apply(values, &mut part3d.0)?;
                if part3d.0.iter().any(|c| c["imaging"]["version"] == "native-camera-imaging/2") { self.exposure_cameras.insert(id.into()); }
            }
            if features.has(Feature::CameraImaging) {
                ai_game_rendering::native_camera_imaging::apply(values.iter(), &mut part3d.0)?;
            }
            if features.has(Feature::SpatialLighting) {
                ai_game_rendering::native_spatial_lighting::apply(values.iter(), &mut part3d.0)?;
            }
            if features.has(Feature::EnvironmentVisibility) {
                ai_game_rendering::native_environment_visibility::apply(values.iter(), &mut part3d.0)?;
            }
            self.primary_cameras3d.remove(id);
            if part3d.0.iter().any(|camera| camera["primary"] == true) {
                self.primary_cameras3d.insert(id.into());
            }
        }
        if let Some(binding) = animation()? {
            for draw in &mut part3d.1 {
                draw["animation"] = binding.clone();
            }
        }
        if let Some(burst) = &burst {
            if part3d.1.iter().any(|d| d.get("animation").is_some()) {
                return Err("NATIVE_BURST3D_INVALID".into());
            }
            for draw in &mut part3d.1 {
                draw["burst"] = burst.clone();
                if let Some(m) = &particle_medium {
                    draw["particleMedium"] = m.clone();
                }
                let previous = self
                    .parts
                    .get(id)
                    .and_then(|p| p.1.iter().find(|old| old["id"] == draw["id"]));
                super::burst_emissions::capture(draw, previous, self.tick)?;
            }
        }
        if let Some(water) = water {
            for draw in &mut part3d.1 {
                draw["waterInteraction"] = water.clone();
                let previous = self
                    .parts
                    .get(id)
                    .and_then(|p| p.1.iter().find(|old| old["id"] == draw["id"]));
                super::water_interaction::capture(draw, previous, self.tick)?;
            }
        }
        timings.detail_checkpoint("displayMaterialCameraAnimation", 1);
        if self.space3d {
            if part3d.0.is_empty() && part3d.1.is_empty() {
                self.parts.remove(id);
            } else {
                self.retain_part(id, part3d)?;
                *self.converted += 1;
            }
            return Ok(());
        }
        let mut selected = BTreeMap::new();
        for (key, component) in values {
            let kind = component
                .component_type
                .as_deref()
                .ok_or("NATIVE_PLAYER_COMPONENT_TYPE_MISSING")?;
            if self.mixed
                && matches!(
                    component.component_type.as_deref(),
                    Some(
                        ai_game_rendering::native_point_lights::TYPE
                            | ai_game_rendering::native_directional_lights::TYPE
                            | ai_game_rendering::native_mesh_lod::TYPE
                            | super::stream_cells::TYPE
                            | super::particle_medium::TYPE
                            | super::mesh_variants::TYPE
                            | super::water_interaction::TYPE
                            | super::burst::TYPE
                            | ai_game_rendering::native_camera_imaging::TYPE
                            | ai_game_rendering::native_spatial_lighting::TYPE
                            | ai_game_rendering::native_environment_visibility::TYPE
                            | ai_game_rendering::native_light_probes::TYPE
                            | ai_game_rendering::native_reflection_probes::TYPE
                            | ai_game_rendering::data::environment::TYPE
                    )
                )
                && self.selected_render
            {
                continue;
            }
            if self.mixed
                && (kind == "render:animation" || crate::projection::components3d::TYPES.contains(&kind))
            {
                continue;
            }
            if kind.starts_with("render:")
                && !matches!(kind, "render:shape2d" | "render:camera2d")
                && !(self.selected_render && kind == crate::projection::sprites::TYPE)
            {
                return Err(format!("NATIVE_PLAYER_RENDER_UNSUPPORTED: {id}/{kind}"));
            }
            if component.enabled
                && relevant(kind)
                && selected.insert(kind, (key, &component.value)).is_some()
            {
                return Err(format!(
                    "NATIVE_PLAYER_RENDER_UNSUPPORTED: duplicate {kind}"
                ));
            }
        }
        if !selected.keys().any(|kind| kind.starts_with("render:")) {
            if part3d.0.is_empty() && part3d.1.is_empty() {
                self.parts.remove(id);
            } else {
                self.retain_part(id, part3d)?;
                *self.converted += 1;
            }
            return Ok(());
        }
        timings.detail_checkpoint("display2dSelection", 1);
        let transform = selected
            .get("core:transform2d")
            .or_else(|| selected.get("core:transform"))
            .map_or(&Value::Null, |v| v.1);
        let transform = if self.transforms2d {
            let matrix = self.matrix2d.ok_or("NATIVE_PLAYER_TRANSFORM_MISSING")?;
            json!({"position":[matrix[4],matrix[5]],"rotation":0,"scale":[1,1],"matrix":matrix})
        } else {
            json!({"position":[number(transform.pointer("/position/x"),0.),number(transform.pointer("/position/y"),0.)],"rotation":number(transform.get("rotation"),0.),"scale":[number(transform.pointer("/scale/x"),1.),number(transform.pointer("/scale/y"),1.)]})
        };
        let view_basis = if selected.contains_key("render:camera2d") {
            self.matrix2d
                .copied()
                .map(crate::projection::camera2d::inverse_basis)
                .transpose()?
        } else {
            None
        };
        let mut cameras = Vec::new();
        let mut drawables = Vec::new();
        if let Some((key, c)) = selected.get("render:camera2d") {
            if self.selected_render {
                crate::projection::sprites::validate_camera2d(c)?;
                if c["primary"] == true {
                    self.primary_cameras2d.insert(id.into());
                }
            }
            let zoom = number(c.get("zoom"), 1.);
            if zoom <= 0. {
                return Err("NATIVE_PLAYER_RENDER_INVALID: camera zoom".into());
            }
            cameras.push(json!({"id":render_id(id,key),"space":"2d","primary":c.get("primary")!=Some(&Value::Bool(false)),"transform2d":transform,"orthographicHeight":18./zoom,"clearColor":color(c.get("clearColor"),[0.03,0.05,0.075,1.])}));
        }
        if let (Some(camera), Some(basis)) = (cameras.first_mut(), view_basis) {
            camera["viewBasis2d"] = json!(basis);
        }
        if let Some((key, c)) = selected.get("render:shape2d") {
            if self.selected_render {
                ai_game_rendering::native_shapes_selected::validate_value(c)?;
            }
            drawables.push(json!({"id":render_id(id,key),"objectId":id,"space":"2d","primitive":"shape2d","visible":metadata.get("visible")!=Some(&Value::Bool(false)),"layer":number(c.get("layer"),number(metadata.get("order"),0.)),"transform2d":transform,"tint":color(c.get("color"),[0.55,0.65,0.72,1.]),"size":[number(c.pointer("/size/x"),1.),number(c.pointer("/size/y"),1.)]}));
        }
        if self.selected_render {
            if let Some((key, c)) = selected.get(crate::projection::sprites::TYPE) {
                drawables.push(crate::projection::sprites::convert(
                    id,
                    key,
                    c,
                    metadata,
                    &transform,
                    &self.resources,
                )?);
            }
            if !drawables.is_empty() {
                self.active_2d.insert(id.into());
            }
        }
        timings.detail_checkpoint("display2dConversion", 1);
        part3d.0.extend(cameras);
        part3d.1.extend(drawables);
        self.retain_part(id, part3d)?;
        *self.converted += 1;
        Ok(())
    }
}
