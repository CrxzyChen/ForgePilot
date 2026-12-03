//! Host queries read committed engine-owned state and return bounded values.
use super::{ExecutionError, NativeExecution, failure};
use crate::native_components::ComponentValidator;
use crate::native_spatial::{Aabb, SpatialFilter, SpatialQuery, SpatialWork};

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    /// Committed broad-phase candidates, ordered by semantic ID.
    /// # Errors
    /// Rejects unavailable index, invalid bounds or result limits.
    pub fn spatial_region(
        &self,
        bounds: Aabb,
        filter: SpatialFilter,
        limit: usize,
    ) -> Result<SpatialQuery, ExecutionError> {
        let world = self.world.borrow();
        let result = world
            .spatial_index()
            .map_err(|e| failure(e.code, e.detail))?
            .region(bounds, filter, limit)
            .map_err(|e| failure(e, e))?;
        world.note_spatial_traversal(result.work);
        Ok(result)
    }
    /// Committed candidates ordered by box distance and semantic ID.
    /// # Errors
    /// Rejects unavailable index, invalid point/radius or result limits.
    pub fn spatial_nearest(
        &self,
        point: [f64; 3],
        radius: f64,
        filter: SpatialFilter,
        limit: usize,
    ) -> Result<SpatialQuery, ExecutionError> {
        let world = self.world.borrow();
        let result = world
            .spatial_index()
            .map_err(|e| failure(e.code, e.detail))?
            .nearest(point, radius, filter, limit)
            .map_err(|e| failure(e, e))?;
        world.note_spatial_traversal(result.work);
        Ok(result)
    }
    /// Committed AABB ray candidates, not exact geometry/physics hits.
    /// # Errors
    /// Rejects unavailable index, invalid ray or result limits.
    pub fn spatial_ray(
        &self,
        origin: [f64; 3],
        direction: [f64; 3],
        length: f64,
        filter: SpatialFilter,
        limit: usize,
    ) -> Result<SpatialQuery, ExecutionError> {
        let world = self.world.borrow();
        let result = world
            .spatial_index()
            .map_err(|e| failure(e.code, e.detail))?
            .ray(origin, direction, length, filter, limit)
            .map_err(|e| failure(e, e))?;
        world.note_spatial_traversal(result.work);
        Ok(result)
    }
    /// Counters describe derived work in this instance, not checkpoint authority.
    /// # Errors
    /// Rejects unavailable index or active transaction.
    pub fn spatial_work(&self) -> Result<SpatialWork, ExecutionError> {
        Ok(self
            .world
            .borrow()
            .spatial_index()
            .map_err(|e| failure(e.code, e.detail))?
            .work())
    }
}
