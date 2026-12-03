//! One reusable, bounded surface query per resident mesh. Dropped before that mesh.
use crate::{Error, Filter, QUERY_NODES, Result};
use recastnavigation_rs::detour::*;
#[derive(Debug)]
pub(super) struct Steering(DtNavMeshQuery);
impl Steering {
    pub fn new(mesh: &DtNavMesh) -> Result<Self> {
        DtNavMeshQuery::with_mesh(mesh, QUERY_NODES)
            .map(Self)
            .map_err(|_| Error::new("NAV_BACKEND_FAILED"))
    }
    pub fn motion(&self, start: [f32; 3], end: [f32; 3], layers: Filter) -> [f32; 2] {
        let filter = DtQueryFilter {
            include_flags: layers.include,
            exclude_flags: layers.exclude,
            ..Default::default()
        };
        let Ok((poly, nearest)) =
            self.0
                .find_nearest_poly_1(&start, &crate::query::ADMISSION_EXTENTS, &filter)
        else {
            return [0.; 2];
        };
        if poly == DtPolyRef::default()
            || (0..3)
                .any(|i| (start[i] - nearest[i]).abs() > crate::query::ADMISSION_EXTENTS[i] + 1e-5)
        {
            return [0.; 2];
        }
        let mut visited = [DtPolyRef::default(); 32];
        let Ok((position, count)) =
            self.0
                .move_along_surface(poly, &nearest, &end, &filter, &mut visited)
        else {
            return [0.; 2];
        };
        if count == visited.len() {
            return [0.; 2];
        }
        let desired = glam::Vec2::new(end[0] - start[0], end[2] - start[2]);
        glam::Vec2::new(position[0] - start[0], position[2] - start[2])
            .clamp_length_max(desired.length())
            .to_array()
    }
}
