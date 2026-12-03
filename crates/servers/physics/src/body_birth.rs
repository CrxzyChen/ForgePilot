//! Complete immutable insertion data; no backend identity or mutable world access.
use crate::{Body, Motion, Orientation, Result, error, finite};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DynamicsConfig {
    pub gravity_scale: f32,
    pub linear_damping: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ColliderConfig<const N: usize> {
    pub offset: [f32; N],
    pub mass: Option<f32>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct BodyInit<const N: usize> {
    pub body: Body<N>,
    pub orientation: Orientation,
    pub velocity: [f32; N],
    pub dynamics: Option<DynamicsConfig>,
    pub collider: Option<ColliderConfig<N>>,
}

impl<const N: usize> BodyInit<N> {
    pub(crate) fn validate(&self) -> Result<()> {
        let id = Some(self.body.id.as_str());
        crate::validate(&self.body)?;
        if !finite(&self.velocity, 1000.) {
            return Err(error("PHYSICS_VECTOR_INVALID", id));
        }
        if self.body.motion == Motion::Fixed && self.velocity.iter().any(|v| *v != 0.) {
            return Err(error("PHYSICS_MOTION_INVALID", id));
        }
        if let Some(config) = self.dynamics {
            if self.body.motion != Motion::Dynamic {
                return Err(error("PHYSICS_MOTION_INVALID", id));
            }
            if !config.gravity_scale.is_finite()
                || config.gravity_scale.abs() > 1000.
                || !config.linear_damping.is_finite()
                || !(0.0..=1000.).contains(&config.linear_damping)
            {
                return Err(error("PHYSICS_DYNAMICS_INVALID", id));
            }
        }
        if let Some(config) = self.collider {
            if config.mass.is_some() && self.body.motion != Motion::Dynamic {
                return Err(error("PHYSICS_MOTION_INVALID", id));
            }
            if !finite(&config.offset, 1000.)
                || config
                    .mass
                    .is_some_and(|v| !v.is_finite() || !(0.01..=1000.).contains(&v))
            {
                return Err(error("PHYSICS_COLLIDER_CONFIG_INVALID", id));
            }
        }
        Ok(())
    }
}
