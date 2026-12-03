//! Explicit /3 policy. Legacy /2 admission remains unchanged.
use crate::checkpoint_storage::array;
use crate::{Result, error};
use ciborium::Value;
pub(super) fn validate(bytes: &[u8], dimension: u8) -> Result<()> {
    let value: Value =
        ciborium::from_reader(bytes).map_err(|_| error("PHYSICS_SAVE_INVALID", None))?;
    let wrapper = array(&value)?;
    if wrapper.len() != 3 {
        return Err(error("PHYSICS_SAVE_INVALID", None));
    }
    let base = &wrapper[0];
    crate::checkpoint_storage::validate_value(base)?;
    crate::checkpoint_numeric::validate_policy(base, dimension, true)?;
    crate::checkpoint_body_policy::validate(base, dimension)?;
    crate::checkpoint_mass::validate(base, dimension)?;
    crate::checkpoint_membership::validate(base)?;
    crate::checkpoint_joints::validate(base, &wrapper[1], &wrapper[2], dimension)?;
    crate::checkpoint_contact_graph::validate_policy(base, true)?;
    crate::checkpoint_solver_buckets::validate(base)?;
    crate::checkpoint_contact_cache::validate_policy(base, dimension, true)?;
    crate::checkpoint_broad_phase::validate(base, dimension)?;
    crate::checkpoint_state_schema::validate(base, dimension)
}
