//! Bounded compound geometry. One body/collider identity, shared material policy.
use crate::{Orientation, Shape, finite, valid_id};
pub const MAX_PARTS: usize = 16;
#[derive(Clone, Debug, PartialEq)]
pub struct ShapePart<const N: usize> {
    pub id: String,
    pub position: [f32; N],
    pub orientation: Orientation,
    pub shape: Shape<N>,
}
pub(crate) fn orientation(value: Orientation, n: usize) -> bool {
    match value {
        Orientation::Angle(a) => n == 2 && a.is_finite() && a.abs() <= std::f32::consts::TAU,
        Orientation::Quaternion(q) => {
            n == 3 && finite(&q, 1.) && (q.iter().map(|v| v * v).sum::<f32>() - 1.).abs() <= 0.0001
        }
    }
}
pub(crate) fn valid_parts<const N: usize>(parts: &[ShapePart<N>]) -> bool {
    let mut ids = std::collections::BTreeSet::new();
    (1..=MAX_PARTS).contains(&parts.len())
        && parts.iter().all(|p| {
            valid_id(&p.id)
                && ids.insert(&p.id)
                && finite(&p.position, 1000.)
                && orientation(p.orientation, N)
                && matches!(
                    p.shape,
                    Shape::Ball { .. } | Shape::Box { .. } | Shape::Capsule { .. }
                )
                && crate::queries::valid_shape(&p.shape)
        })
}
macro_rules! impl_shapes {
    ($n:literal, $cuboid:expr, $rotation:expr) => {
        impl World {
            pub(super) fn collider_shape(shape: &Shape<$n>) -> Result<ColliderBuilder> {
                Ok(match shape {
                    Shape::Ball { radius } => ColliderBuilder::ball(*radius),
                    Shape::Box { half_extents } => ($cuboid)(*half_extents),
                    Shape::Capsule {
                        half_height,
                        radius,
                    } => ColliderBuilder::capsule_y(*half_height, *radius),
                    Shape::TriMesh {
                        vertices,
                        triangles,
                    } => ColliderBuilder::new(
                        physics::SharedShape::trimesh_with_flags(
                            vertices.iter().map(|v| Vector::from_array(*v)).collect(),
                            triangles.as_ref().clone(),
                            physics::TriMeshFlags::FIX_INTERNAL_EDGES,
                        )
                        .map_err(|_| error("PHYSICS_MESH_INVALID", None))?,
                    ),
                    Shape::Compound { parts } => ColliderBuilder::compound(
                        parts
                            .iter()
                            .map(|p| {
                                Ok((
                                    physics::Pose::from_parts(
                                        Vector::from_array(p.position),
                                        ($rotation)(p.orientation)
                                            .ok_or_else(|| error("PHYSICS_BODY_INVALID", None))?,
                                    ),
                                    Self::collider_shape(&p.shape)?
                                        .build()
                                        .shared_shape()
                                        .clone(),
                                ))
                            })
                            .collect::<Result<Vec<_>>>()?,
                    ),
                })
            }
        }
    };
}
pub(crate) use impl_shapes;
