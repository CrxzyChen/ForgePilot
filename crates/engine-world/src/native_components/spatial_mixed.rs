//! Explicit dual-space installation; never infer a query's dimensional intent.
use super::{ComponentValidator, ResidentComponents, StorageError, error};
use crate::native_spatial::SpatialIndex;
use serde::Deserialize;

#[derive(Debug, Clone, Copy, Deserialize)]
pub enum SpatialSpace {
    #[serde(rename = "2d")]
    Two,
    #[serde(rename = "3d")]
    Three,
}
impl SpatialSpace {
    pub fn name(self) -> &'static str {
        match self {
            Self::Two => "2d",
            Self::Three => "3d",
        }
    }
}

pub fn revision(base: &str) -> String {
    format!("native-spatial-mixed/1:{base}")
}

impl<V: ComponentValidator> ResidentComponents<V> {
    /// Install both derived models on a fresh metadata-enabled world.
    /// # Errors
    /// Rejects already installed models, invalid source data or active transactions.
    pub fn with_mixed_spatial_indexes(self) -> Result<Self, StorageError> {
        let mut world = self
            .with_transforms3d()?
            .with_spatial_index3d()?
            .install_spatial_index2d(true)?;
        world.object_revision = Some(revision(world.schema_revision()));
        Ok(world)
    }

    /// Borrow an explicitly selected committed index without copying world state.
    /// # Errors
    /// Rejects active transactions, closed worlds and unavailable dimensions.
    pub fn spatial_index_in(&self, space: SpatialSpace) -> Result<&SpatialIndex, StorageError> {
        if self.closed || self.undo.is_some() || self.scope.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        match space {
            SpatialSpace::Two => self.spatial2d.as_ref(),
            SpatialSpace::Three => self.spatial3d.as_ref(),
        }
        .ok_or_else(|| error("SDK_SPATIAL_UNAVAILABLE"))
    }
}

#[cfg(test)]
mod tests;
