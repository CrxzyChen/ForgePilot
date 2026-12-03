//! Rebuild bounded primitive/compound shapes before any backend deserialization.
use crate::checkpoint_storage::{array, field, fields, text};
use crate::{Result, error};
use ciborium::Value;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_SHAPE_INVALID", None)
}
pub(super) fn same(a: &Value, b: &Value) -> Result<bool> {
    let mut x = vec![];
    let mut y = vec![];
    ciborium::into_writer(a, &mut x).map_err(|_| invalid())?;
    ciborium::into_writer(b, &mut y).map_err(|_| invalid())?;
    Ok(x == y)
}
macro_rules! dimension {
    ($name:ident,$backend:ident,$n:literal) => {
        pub(super) fn $name(v: &Value) -> Result<$backend::prelude::SharedShape> {
            use $backend::prelude::*;
            let map = v.as_map().filter(|m| m.len() == 1).ok_or_else(invalid)?;
            if text(&map[0].0)? != "Compound" {
                crate::checkpoint_numeric::shape(v, $n)?;
                return v.deserialized().map_err(|_| invalid());
            }
            let data = &map[0].1;
            fields(
                data,
                &["shapes", "bvh", "aabbs", "aabb", "flags", "pseudo_normals"],
            )?;
            let parts = array(field(data, "shapes")?)?;
            if !(1..=crate::MAX_PARTS).contains(&parts.len()) {
                return Err(invalid());
            }
            let mut built = vec![];
            for part in parts {
                let pair = array(part)?;
                if pair.len() != 2 {
                    return Err(invalid());
                }
                crate::checkpoint_numeric::pose(&pair[0], $n)?;
                if crate::checkpoint_numeric::vector(field(&pair[0], "translation")?, $n)?
                    .iter()
                    .any(|x| x.abs() > 1000.)
                {
                    return Err(invalid());
                }
                crate::checkpoint_numeric::shape(&pair[1], $n)?;
                let pose: Pose = pair[0].deserialized().map_err(|_| invalid())?;
                let shape: SharedShape = pair[1].deserialized().map_err(|_| invalid())?;
                built.push((pose, shape));
            }
            let shape = SharedShape::compound(built);
            if !same(v, &Value::serialized(&shape).map_err(|_| invalid())?)? {
                return Err(invalid());
            }
            Ok(shape)
        }
    };
}
dimension!(two, rapier2d, 2);
dimension!(three, rapier3d, 3);
pub(super) fn validate(v: &Value, n: usize) -> Result<()> {
    if n == 2 {
        two(v)?;
    } else {
        three(v)?;
    }
    Ok(())
}
