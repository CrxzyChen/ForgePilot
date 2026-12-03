use super::*;
use ai_game_core::physics::{BodyState, Orientation};

/// Trusted engine output, never a guest VM handle or public source manifest.
#[derive(Debug)]
pub enum PhysicsTransform {
    Two(ComponentKey, BodyState<2>),
    Three(ComponentKey, BodyState<3>),
}
fn rotation_degrees(q: [f32; 4]) -> Result<Value, StorageError> {
    let q = q.map(f64::from);
    let norm = q.iter().map(|v| v * v).sum::<f64>();
    if q.iter().any(|v| !v.is_finite()) || (norm - 1.).abs() > 0.0001 {
        return Err(error("SDK_PHYSICS_POSE_INVALID"));
    }
    let [x, y, z, w] = q.map(|v| v / norm.sqrt());
    let r00 = 1. - 2. * (y * y + z * z);
    let r10 = 2. * (x * y + w * z);
    let cy = r00.hypot(r10);
    let ry = (2. * (w * y - z * x)).atan2(cy);
    // Use the matrix's cosine magnitude; asin rounding can manufacture a
    // nonzero cosine at an exact gimbal pose and select unstable atan2(0, 0).
    let (rx, rz) = if cy < 1e-8 {
        ((2. * (w * x - y * z)).atan2(1. - 2. * (x * x + z * z)), 0.)
    } else {
        (
            (2. * (w * x + y * z)).atan2(1. - 2. * (x * x + y * y)),
            r10.atan2(r00),
        )
    };
    Ok(serde_json::json!({"x":rx.to_degrees(),"y":ry.to_degrees(),"z":rz.to_degrees()}))
}
fn same_numbers(a: &Value, b: &Value) -> bool {
    if let (Some(a), Some(b)) = (a.as_f64(), b.as_f64()) {
        return a == b;
    }
    if let (Some(a), Some(b)) = (a.as_object(), b.as_object()) {
        return a.len() == b.len()
            && a.iter()
                .all(|(key, value)| b.get(key).is_some_and(|other| same_numbers(value, other)));
    }
    a == b
}
pub fn pose_fields(
    update: PhysicsTransform,
) -> Result<(ComponentKey, &'static str, Value, Value), StorageError> {
    Ok(match update {
        PhysicsTransform::Two(key, state) => {
            if state
                .position
                .iter()
                .chain(&state.velocity)
                .any(|v| !v.is_finite())
            {
                return Err(error("SDK_PHYSICS_POSE_INVALID"));
            }
            let Orientation::Angle(angle) = state.orientation else {
                return Err(error("SDK_PHYSICS_POSE_INVALID"));
            };
            if !angle.is_finite() {
                return Err(error("SDK_PHYSICS_POSE_INVALID"));
            }
            (
                key,
                "core:transform2d",
                serde_json::json!({"x":state.position[0],"y":state.position[1]}),
                serde_json::json!(f64::from(angle).to_degrees()),
            )
        }
        PhysicsTransform::Three(key, state) => {
            if state
                .position
                .iter()
                .chain(&state.velocity)
                .any(|v| !v.is_finite())
            {
                return Err(error("SDK_PHYSICS_POSE_INVALID"));
            }
            let Orientation::Quaternion(q) = state.orientation else {
                return Err(error("SDK_PHYSICS_POSE_INVALID"));
            };
            (
                key,
                "core:transform3d",
                serde_json::json!({"x":state.position[0],"y":state.position[1],"z":state.position[2]}),
                rotation_degrees(q)?,
            )
        }
    })
}
impl<V: ComponentValidator> ResidentComponents<V> {
    /// Stage only supplied physics results in the existing active system/Tick scope.
    /// # Errors
    /// Rejects lifecycle, authority, unsupported target space, schema or pose errors atomically.
    pub fn stage_physics_transforms(
        &mut self,
        updates: Vec<PhysicsTransform>,
    ) -> Result<usize, StorageError> {
        self.scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        if updates.len() > MAX_BATCH {
            return Err(error("SDK_BATCH_LIMIT"));
        }
        let mut keys = BTreeSet::new();
        let mut writes = Vec::new();
        let mut operations = Vec::new();
        for (operation, update) in updates.into_iter().enumerate() {
            let (key, kind, position, rotation) = pose_fields(update)?;
            let annotate = |mut e: StorageError| {
                e.operation = Some(operation);
                e.key = Some(key.clone());
                e
            };
            if !keys.insert(key.clone()) {
                return Err(annotate(error("SDK_PHYSICS_DUPLICATE")));
            }
            self.authorize_write(&key).map_err(annotate)?;
            let record = self
                .records
                .get(&key)
                .ok_or_else(|| annotate(error("SDK_COMPONENT_MISSING")))?;
            if record.component_type.as_deref() != Some(kind)
                || !record.enabled
                || self.object_graph.as_ref().is_some_and(|graph| {
                    graph
                        .get(&key.object)
                        .is_none_or(|object| object.local.parent.is_some() || !object.local.enabled)
                })
            {
                return Err(annotate(error("SDK_PHYSICS_TARGET_UNSUPPORTED")));
            }
            if record
                .value
                .get("position")
                .is_some_and(|v| same_numbers(v, &position))
                && record
                    .value
                    .get("rotation")
                    .is_some_and(|v| same_numbers(v, &rotation))
            {
                continue;
            }
            let mut value = record.value.clone();
            let object = value
                .as_object_mut()
                .ok_or_else(|| annotate(error("SDK_PHYSICS_POSE_INVALID")))?;
            object.insert("position".into(), position);
            object.insert("rotation".into(), rotation);
            writes.push(FieldWrite {
                key,
                pointer: String::new(),
                value,
            });
            operations.push(operation);
        }
        let count = writes.len();
        self.write_batch(writes).map_err(|mut e| {
            e.operation = e.operation.and_then(|index| operations.get(index).copied());
            e
        })?;
        Ok(count)
    }
}

#[cfg(test)]
mod tests;
