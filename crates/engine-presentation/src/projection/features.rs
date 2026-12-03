//! Ephemeral type presence for one input. Payload admission stays in its
//! original stage; disabled and duplicate components are not filtered out.
use ai_game_core::ComponentData;
use std::collections::BTreeMap;

#[derive(Clone, Copy)]
pub(super) enum Feature {
    Burst,
    WaterInteraction,
    ParticleMedium,
    MeshLod,
    MeshVariants,
    PointLight,
    DirectionalLight,
    Environment,
    DayNight,
    NightLight,
    Weather,
    Terrain,
    Material,
    Camera3d,
    CameraImaging,
    CameraExposure,
    ExposureZone,
    SpatialLighting,
    EnvironmentVisibility,
    LightProbes,
    ReflectionProbes,
}

#[derive(Clone, Copy, Default)]
pub(super) struct Features(u32);
impl Features {
    pub(super) fn scan(values: &BTreeMap<String, ComponentData>) -> Self {
        let mut result = Self::default();
        for component in values.values() {
            let feature = match component.component_type.as_deref() {
                Some(super::burst::TYPE) => Feature::Burst,
                Some(super::water_interaction::TYPE) => Feature::WaterInteraction,
                Some(super::particle_medium::TYPE) => Feature::ParticleMedium,
                Some(ai_game_rendering::native_mesh_lod::TYPE) => Feature::MeshLod,
                Some(super::mesh_variants::TYPE) => Feature::MeshVariants,
                Some(ai_game_rendering::native_point_lights::TYPE) => Feature::PointLight,
                Some(ai_game_rendering::native_directional_lights::TYPE) => Feature::DirectionalLight,
                Some(ai_game_rendering::data::environment::TYPE) => Feature::Environment,
                Some(ai_game_rendering::native_day_night::TYPE) => Feature::DayNight,
                Some(ai_game_rendering::native_day_night::NIGHT) => Feature::NightLight,
                Some(ai_game_rendering::native_weather::TYPE) => Feature::Weather,
                Some(ai_game_core::terrain::TYPE) => Feature::Terrain,
                Some(ai_game_rendering::native_material_selected::TYPE) => Feature::Material,
                Some("render:camera3d") => Feature::Camera3d,
                Some(ai_game_rendering::native_camera_imaging::TYPE) => Feature::CameraImaging,
                Some(ai_game_rendering::native_camera_exposure::TYPE) => Feature::CameraExposure,
                Some(ai_game_rendering::native_camera_exposure::ZONE) => Feature::ExposureZone,
                Some(ai_game_rendering::native_spatial_lighting::TYPE) => Feature::SpatialLighting,
                Some(ai_game_rendering::native_environment_visibility::TYPE) => Feature::EnvironmentVisibility,
                Some(ai_game_rendering::native_light_probes::TYPE) => Feature::LightProbes,
                Some(ai_game_rendering::native_reflection_probes::TYPE) => Feature::ReflectionProbes,
                _ => continue,
            };
            result.0 |= 1 << feature as u32;
        }
        result
    }

    pub(super) fn has(self, feature: Feature) -> bool {
        self.0 & (1 << feature as u32) != 0
    }
}
