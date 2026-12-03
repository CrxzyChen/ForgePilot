use super::*;
use rapier3d::control::{CharacterLength, KinematicCharacterController};
use rapier3d::prelude::{Capsule, Pose, Vector};
/// Controller policy only; shape, position and collision groups belong to the body.
#[derive(Clone, Copy, Debug)]
pub struct CharacterSettings {
    pub offset: f32,
    pub max_slope_angle: f32,
    pub snap_to_ground: f32,
}
impl Default for CharacterSettings {
    fn default() -> Self {
        let config = CharacterConfig::default();
        Self {
            offset: config.offset,
            max_slope_angle: config.max_slope_angle,
            snap_to_ground: config.snap_to_ground,
        }
    }
}
#[derive(Clone, Copy, Debug)]
pub struct CharacterConfig {
    pub half_height: f32,
    pub radius: f32,
    pub offset: f32,
    pub max_slope_angle: f32,
    pub snap_to_ground: f32,
}
impl Default for CharacterConfig {
    fn default() -> Self {
        Self {
            half_height: 0.5,
            radius: 0.25,
            offset: 0.01,
            max_slope_angle: std::f32::consts::FRAC_PI_4,
            snap_to_ground: 0.15,
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct CharacterMovement {
    pub translation: [f32; 3],
    pub grounded: bool,
    pub sliding_down_slope: bool,
    pub collisions: Vec<String>,
}
impl three::World {
    /// Engine commit phase only: solve against current geometry and apply the correction.
    /// Does not advance the Tick. A failed solve or Pose preflight leaves the body intact;
    /// this is not rollback for a batch of already committed physics operations.
    pub fn move_character_body(
        &mut self,
        id: &str,
        desired: [f32; 3],
        settings: CharacterSettings,
    ) -> Result<CharacterMovement> {
        self.move_character_body_observed(id, desired, settings, &mut |_| {})
    }
    /// Host-only observation: same authoritative path, no clock or retained observer.
    pub fn move_character_body_observed(
        &mut self, id: &str, desired: [f32; 3], settings: CharacterSettings,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<CharacterMovement> {
        observed("+characterAdmission");
        let (position, config, filter) = self.character_body_config(id, settings)?;
        observed("-characterAdmission");
        let movement = self.character_motion_observed(position, desired, config, &filter, observed)?;
        observed("+characterPoseWriteback");
        let before = self.read(id)?;
        let position = std::array::from_fn(|i| before.position[i] + movement.translation[i]);
        self.apply(&[Command::Pose {
            id: id.into(),
            position,
            orientation: before.orientation,
        }])?;
        observed("-characterPoseWriteback");
        Ok(movement)
    }
    /// Computes movement using the resident body's authoritative capsule and groups.
    /// O(log B) identity admission plus the existing bounded character query; no copy
    /// of the solver or body mutation. Caller commits only at its transaction boundary.
    pub fn character_body_motion(
        &self,
        id: &str,
        desired: [f32; 3],
        settings: CharacterSettings,
    ) -> Result<CharacterMovement> {
        let (position, config, filter) = self.character_body_config(id, settings)?;
        self.character_motion(position, desired, config, &filter)
    }
    /// Admission only: no collision query, pose mutation or solver snapshot.
    pub fn validate_character_body_motion(
        &self,
        id: &str,
        desired: [f32; 3],
        settings: CharacterSettings,
    ) -> Result<()> {
        let (position, config, filter) = self.character_body_config(id, settings)?;
        validate_motion(position, desired, config, &filter)
    }
    fn character_body_config(
        &self,
        id: &str,
        settings: CharacterSettings,
    ) -> Result<([f32; 3], CharacterConfig, QueryFilter)> {
        if self.assembly_for_body(id).is_some(){return Err(error("PHYSICS_ASSEMBLY_AUTHORITY",Some(id)));}
        if self.motion(id)? != Motion::Kinematic {
            return Err(error("PHYSICS_CHARACTER_BODY_UNSUPPORTED", Some(id)));
        }
        let body = &self.backend.bodies[self.ids[id].0];
        if body.colliders().len() != 1
            || body.linvel() != Vector::ZERO
            || body.rotation().x != 0.
            || body.rotation().z != 0.
        {
            return Err(error("PHYSICS_CHARACTER_BODY_UNSUPPORTED", Some(id)));
        }
        let collider = &self.backend.colliders[body.colliders()[0]];
        let local = collider
            .position_wrt_parent()
            .ok_or_else(|| error("PHYSICS_CHARACTER_BODY_UNSUPPORTED", Some(id)))?;
        let capsule = collider
            .shape()
            .as_capsule()
            .ok_or_else(|| error("PHYSICS_CHARACTER_BODY_UNSUPPORTED", Some(id)))?;
        if collider.is_sensor()
            || local.translation != Vector::ZERO
            || local.rotation.x != 0.
            || local.rotation.z != 0.
        {
            return Err(error("PHYSICS_CHARACTER_BODY_UNSUPPORTED", Some(id)));
        }
        let groups = collider.collision_groups();
        Ok((
            body.translation().to_array(),
            CharacterConfig {
                half_height: capsule.half_height(),
                radius: capsule.radius,
                offset: settings.offset,
                max_slope_angle: settings.max_slope_angle,
                snap_to_ground: settings.snap_to_ground,
            },
            QueryFilter {
                memberships: groups.memberships.bits(),
                mask: groups.filter.bits(),
                exclude: Some(id.into()),
                include_sensors: false,
                max_hits: MAX_QUERY_HITS,
            },
        ))
    }
    /// Computes collision-corrected motion; caller commits position at its transaction boundary.
    pub fn character_motion(
        &self,
        position: [f32; 3],
        desired: [f32; 3],
        config: CharacterConfig,
        filter: &QueryFilter,
    ) -> Result<CharacterMovement> {
        self.character_motion_observed(position, desired, config, filter, &mut |_| {})
    }
    fn character_motion_observed(
        &self, position: [f32; 3], desired: [f32; 3], config: CharacterConfig,
        filter: &QueryFilter, observed: &mut dyn FnMut(&'static str),
    ) -> Result<CharacterMovement> {
        observed("+characterQuerySetup");
        let backend_filter = self.query_filter(filter)?;
        validate_motion(position, desired, config, filter)?;
        let controller = KinematicCharacterController {
            offset: CharacterLength::Absolute(config.offset),
            max_slope_climb_angle: config.max_slope_angle,
            min_slope_slide_angle: config.max_slope_angle,
            snap_to_ground: if config.snap_to_ground == 0. {
                None
            } else {
                Some(CharacterLength::Absolute(config.snap_to_ground))
            },
            autostep: None,
            ..KinematicCharacterController::default()
        };
        let shape = Capsule::new_y(config.half_height, config.radius);
        let pipeline = self.resident_pipeline(backend_filter);
        let mut collisions = std::collections::BTreeSet::new();
        let mut failure = None;
        self.query_started();
        observed("-characterQuerySetup");
        observed("+characterMoveShape");
        let moved = controller.move_shape_observed(
            FIXED_DT,
            &pipeline,
            &shape,
            &Pose::translation(position[0], position[1], position[2]),
            Vector::from_array(desired),
            |hit| {
                if failure.is_some() {
                    return;
                }
                match self.query_id(hit.handle) {
                    Ok(id) => {
                        if !collisions.contains(id) && collisions.len() == filter.max_hits {
                            failure = Some(error("PHYSICS_QUERY_HIT_LIMIT", None));
                        } else {
                            collisions.insert(id.to_owned());
                        }
                    }
                    Err(error) => failure = Some(error),
                }
            },
            &mut |phase| observed(phase),
        );
        observed("-characterMoveShape");
        observed("+characterResult");
        if let Some(error) = failure {
            return Err(error);
        }
        self.query_returned(collisions.len());
        let result = CharacterMovement {
            translation: moved.translation.to_array(),
            grounded: moved.grounded,
            sliding_down_slope: moved.is_sliding_down_slope,
            collisions: collisions.into_iter().collect(),
        };
        observed("-characterResult");
        Ok(result)
    }
}

fn validate_motion(
    position: [f32; 3],
    desired: [f32; 3],
    config: CharacterConfig,
    filter: &QueryFilter,
) -> Result<()> {
    let extent = |v: f32| v.is_finite() && (0.001..=1000.).contains(&v);
    if !finite(&position, 10000.)
        || !finite(&desired, 10.)
        || !extent(config.half_height)
        || !extent(config.radius)
        || !config.offset.is_finite()
        || !(0.001..=config.radius * 0.5).contains(&config.offset)
        || !config.max_slope_angle.is_finite()
        || !(0.0..std::f32::consts::FRAC_PI_2).contains(&config.max_slope_angle)
        || !config.snap_to_ground.is_finite()
        || !(0.0..=1.).contains(&config.snap_to_ground)
        || filter.include_sensors
    {
        return Err(error("PHYSICS_CHARACTER_CONFIG_INVALID", None));
    }
    Ok(())
}
