//! Bounded XY kinematic locomotion. Physics owns the final pose and collision groups.
use super::*;
use rapier2d::parry::query::ShapeCastOptions;
use rapier2d::prelude::Vector;
#[derive(Clone, Debug, PartialEq)]
pub struct PlanarMovement {
    pub translation: [f32; 2],
    pub collisions: Vec<String>,
    pub saturated: bool,
}
impl two::World {
    pub fn planar_body_radius(&self, id: &str) -> Result<f32> {
        self.validate_planar_motion(id, [0.; 2])?;
        let body = &self.backend.bodies[self.ids[id].0];
        Ok(self.backend.colliders[body.colliders()[0]]
            .shape()
            .as_ball()
            .expect("validated circle")
            .radius)
    }
    pub fn validate_planar_motion(&self, id: &str, desired: [f32; 2]) -> Result<()> {
        if !finite(&desired, 10.) {
            return Err(error("PHYSICS_CHARACTER_INVALID", Some(id)));
        }
        if self.motion(id)? != Motion::Kinematic {
            return Err(error("PHYSICS_CHARACTER_BODY_UNSUPPORTED", Some(id)));
        }
        let body = &self.backend.bodies[self.ids[id].0];
        if body.colliders().len() != 1 || body.linvel() != Vector::ZERO {
            return Err(error("PHYSICS_CHARACTER_BODY_UNSUPPORTED", Some(id)));
        }
        let collider = &self.backend.colliders[body.colliders()[0]];
        if collider.is_sensor()
            || collider.shape().as_ball().is_none()
            || collider
                .position_wrt_parent()
                .is_none_or(|p| p.translation != Vector::ZERO)
        {
            return Err(error("PHYSICS_CHARACTER_BODY_UNSUPPORTED", Some(id)));
        }
        Ok(())
    }
    pub fn move_planar_body(&mut self, id: &str, desired: [f32; 2]) -> Result<PlanarMovement> {
        self.validate_planar_motion(id, desired)?;
        let body = &self.backend.bodies[self.ids[id].0];
        let collider = &self.backend.colliders[body.colliders()[0]];
        let groups = collider.collision_groups();
        let filter = self.query_filter(&QueryFilter {
            memberships: groups.memberships.bits(),
            mask: groups.filter.bits(),
            exclude: Some(id.into()),
            include_sensors: false,
            ..Default::default()
        })?;
        let pipeline = self.resident_pipeline(filter);
        let mut pose = *collider.position();
        let origin = pose.translation;
        let mut remaining = Vector::from_array(desired);
        let mut collisions = Vec::with_capacity(3);
        let options = ShapeCastOptions {
            max_time_of_impact: 1.,
            target_distance: 0.001,
            stop_at_penetration: false,
            compute_impact_geometry_on_penetration: true,
        };
        for _ in 0..3 {
            if remaining.length_squared() < 1e-12 {
                break;
            }
            self.query_started();
            let Some((handle, hit)) =
                pipeline.cast_shape(&pose, remaining, collider.shape(), options)
            else {
                pose.translation += remaining;
                remaining = Vector::ZERO;
                break;
            };
            self.query_returned(1);
            collisions.push(self.query_id(handle)?.to_owned());
            let time = hit.time_of_impact.clamp(0., 1.);
            pose.translation += remaining * time;
            remaining *= 1. - time;
            let normal = hit.normal1;
            let inward = remaining.dot(normal);
            if inward < 0. {
                remaining -= normal * inward;
            } else {
                remaining = Vector::ZERO;
                break;
            }
        }
        let result = PlanarMovement {
            translation: (pose.translation - origin).to_array(),
            collisions,
            saturated: remaining.length_squared() >= 1e-12,
        };
        let before = self.read(id)?;
        self.apply(&[Command::Pose {
            id: id.into(),
            position: std::array::from_fn(|i| before.position[i] + result.translation[i]),
            orientation: before.orientation,
        }])?;
        Ok(result)
    }
}
