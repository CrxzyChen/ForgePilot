use crate::{Error, Result, State, Token, World, cook, point_valid, valid_id};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

const MAX_OBSTACLES: usize = 16;
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Obstacle {
    pub id: String,
    pub min: [f32; 3],
    pub max: [f32; 3],
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum ObstacleChange {
    Upsert { obstacle: Obstacle },
    Remove { id: String },
}
#[derive(Debug, Clone)]
pub struct AgentAnchor {
    pub agent: String,
    pub position: [f32; 3],
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ObstacleUpdate {
    pub changed: bool,
    pub revision: u64,
    pub replanned: Vec<Token>,
}
pub(crate) fn validate_base(base: &cook::Base) -> Result<()> {
    if base.compact.cells.len() > 16384 || base.compact.spans.len() > 16384 {
        return Err(Error::new("NAV_OBSTACLE_GRID_BUDGET"));
    }
    Ok(())
}
pub(crate) fn validate_bounds(base: &cook::Base, obstacles: &[Obstacle]) -> Result<()> {
    for obstacle in obstacles {
        if !valid_id(&obstacle.id)
            || !point_valid(obstacle.min)
            || !point_valid(obstacle.max)
            || (0..3).any(|i| obstacle.min[i] >= obstacle.max[i])
        {
            return Err(Error::new("NAV_OBSTACLE_INVALID"));
        }
        for i in [0, 2] {
            if obstacle.min[i] < base.config.aabb.min[i]
                || obstacle.max[i] > base.config.aabb.max[i]
            {
                return Err(Error::new("NAV_OBSTACLE_BOUNDS"));
            }
        }
    }
    Ok(())
}
fn active(state: &State) -> bool {
    !matches!(state, State::Cancelled | State::Invalidated)
}
impl World {
    /// Internal host uses this bounded set to obtain actual physics anchors.
    pub fn active_agents(&self) -> Vec<&str> {
        self.agents
            .iter()
            .filter_map(|(id, a)| {
                a.task
                    .as_ref()
                    .filter(|t| active(&t.state))
                    .map(|_| id.as_str())
            })
            .collect()
    }
    pub fn obstacles(&self) -> Vec<Obstacle> {
        self.obstacles.values().cloned().collect()
    }
    /// Read-only admission used by hosts before queueing; does not cook a mesh.
    pub fn validate_obstacle_changes(
        &self,
        expected_revision: u64,
        changes: &[ObstacleChange],
    ) -> Result<()> {
        self.obstacle_catalog(expected_revision, changes)
            .map(|_| ())
    }
    fn obstacle_catalog(
        &self,
        expected_revision: u64,
        changes: &[ObstacleChange],
    ) -> Result<BTreeMap<String, Obstacle>> {
        let (base, _) = self.mesh.single()?;
        if expected_revision != self.revision {
            return Err(Error::new("NAV_STALE_MESH"));
        }
        if changes.len() > MAX_OBSTACLES {
            return Err(Error::new("NAV_OBSTACLE_BUDGET"));
        }
        let mut catalog = self.obstacles.clone();
        let mut ids = BTreeSet::new();
        for change in changes {
            let id = match change {
                ObstacleChange::Upsert { obstacle } => &obstacle.id,
                ObstacleChange::Remove { id } => id,
            };
            if !valid_id(id) || !ids.insert(id) {
                return Err(Error::new("NAV_OBSTACLE_INVALID"));
            }
            match change {
                ObstacleChange::Upsert { obstacle } => {
                    catalog.insert(id.clone(), obstacle.clone());
                }
                ObstacleChange::Remove { .. } => {
                    if catalog.remove(id).is_none() {
                        return Err(Error::new("NAV_OBSTACLE_UNKNOWN"));
                    }
                }
            }
        }
        if catalog.len() > MAX_OBSTACLES {
            return Err(Error::new("NAV_OBSTACLE_BUDGET"));
        }
        let obstacles: Vec<_> = catalog.values().cloned().collect();
        validate_bounds(base, &obstacles)?;
        if catalog != self.obstacles {
            validate_base(base)?;
        }
        Ok(catalog)
    }
    /// Explicit native resource update. This bounded synchronous core operation
    /// must run off input dispatch. No source geometry is rerasterized.
    pub fn update_obstacles(
        &mut self,
        expected_revision: u64,
        changes: &[ObstacleChange],
        anchors: &[AgentAnchor],
    ) -> Result<ObstacleUpdate> {
        let catalog = self.obstacle_catalog(expected_revision, changes)?;
        let (base, _) = self.mesh.single()?;
        let obstacles: Vec<_> = catalog.values().cloned().collect();
        if anchors.len() > crate::MAX_AGENTS {
            return Err(Error::new("NAV_OBSTACLE_BUDGET"));
        }
        let mut positions = BTreeMap::new();
        for anchor in anchors {
            if !point_valid(anchor.position)
                || positions
                    .insert(anchor.agent.as_str(), anchor.position)
                    .is_some()
            {
                return Err(Error::new("NAV_OBSTACLE_ANCHORS"));
            }
        }
        let agents = self.active_agents();
        if positions.len() != agents.len() || agents.iter().any(|id| !positions.contains_key(id)) {
            return Err(Error::new("NAV_OBSTACLE_ANCHORS"));
        }
        let active_count = agents.len();
        if catalog == self.obstacles {
            return Ok(ObstacleUpdate {
                changed: false,
                revision: self.revision,
                replanned: vec![],
            });
        }
        validate_base(base)?;
        let revision = self
            .revision
            .checked_add(1)
            .ok_or_else(|| Error::new("NAV_VERSION_EXHAUSTED"))?;
        // All fallible admission and mesh generation completes before live mutation.
        let nav = cook::cook(base, self.config, &obstacles, &mut |_| {})?;
        self.pending.clear();
        let mut replanned = Vec::with_capacity(active_count);
        for (id, agent) in &mut self.agents {
            if let Some(task) = &mut agent.task {
                task.query = None;
                if active(&task.state) {
                    task.start = positions[id.as_str()];
                    task.token.mesh_revision = revision;
                    task.state = State::Queued;
                    task.iterations = 0;
                    task.corner = 0;
                    task.follow_progress = None;
                    self.pending.push_back(id.clone());
                    replanned.push(task.token.clone());
                }
            }
        }
        let crate::Mesh::Single { nav: resident, steering, .. } = &mut self.mesh else { unreachable!() };
        *steering = None;
        *resident = nav;
        self.invalidate_avoidance();
        self.revision = revision;
        self.obstacles = catalog;
        self.work.cooks += 1;
        self.work.obstacle_updates += 1;
        Ok(ObstacleUpdate {
            changed: true,
            revision,
            replanned,
        })
    }
}
