//! Policy fields not exposed by the engine cannot be enabled by a saved file.
use crate::checkpoint_numeric::{pose, real};
use crate::checkpoint_storage::{arena, array, field, fields, text, uint};
use crate::{Result, error};
use ciborium::Value;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_BODY_POLICY_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}
pub(super) fn validate(value: &Value, dimension: u8) -> Result<()> {
    let backend = &array(value)?[3];
    let expected = if dimension == 2 {
        Value::serialized(&rapier2d::prelude::RigidBodyActivation::default())
    } else {
        Value::serialized(&rapier3d::prelude::RigidBodyActivation::default())
    }
    .map_err(|_| invalid())?;
    for body in arena(field(field(backend, "bodies")?, "bodies")?)?.values() {
        ensure(field(body, "enabled")?.as_bool() == Some(true))?;
        ensure(uint(field(body, "dominance")?)? == 0 && uint(field(body, "user_data")?)? == 0)?;
        let ccd = field(body, "ccd")?;
        fields(
            ccd,
            &[
                "ccd_thickness",
                "ccd_active",
                "ccd_enabled",
                "soft_ccd_prediction",
                "allow_fast_rotation",
            ],
        )?;
        ensure(real(field(ccd, "ccd_thickness")?)? > 0.)?;
        ensure(field(ccd, "ccd_enabled")?.as_bool() == Some(false))?;
        ensure(field(ccd, "allow_fast_rotation")?.as_bool() == Some(false))?;
        ensure(real(field(ccd, "soft_ccd_prediction")?)? == 0.)?;
        let active = field(ccd, "ccd_active")?.as_bool().ok_or_else(invalid)?;
        ensure(!active || text(field(body, "body_type")?)? == "Dynamic")?;
        let sleep = field(body, "activation")?;
        fields(
            sleep,
            &[
                "normalized_linear_threshold",
                "angular_threshold",
                "time_until_sleep",
                "time_since_can_sleep",
                "sleeping",
                "sleep_prev_pose",
            ],
        )?;
        for key in [
            "normalized_linear_threshold",
            "angular_threshold",
            "time_until_sleep",
        ] {
            ensure(field(sleep, key)? == field(&expected, key)?)?;
        }
        ensure(real(field(sleep, "time_since_can_sleep")?)? >= 0.)?;
        ensure(field(sleep, "sleeping")?.as_bool().is_some())?;
        pose(field(sleep, "sleep_prev_pose")?, dimension as usize)?;
    }
    Ok(())
}
