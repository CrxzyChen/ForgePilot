//! Versioned shared portals and availability. No World storage, I/O or raw handles.
use super::*;

pub const MAX_GRAPH_REGIONS: usize = 256;
pub const MAX_GRAPH_PORTALS: usize = 1024;
pub const MAX_REGION_CHANGES: usize = 64;
const MAX_REVISION: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum RegionChange {
    MovePortal { id: String, position: [f32; 3] },
    RemovePortal { id: String },
    Availability { id: String, available: bool },
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionObservation {
    pub revision: u64,
    pub regions: usize,
    pub available_regions: usize,
    pub links: usize,
    pub resident: usize,
    pub max_resident: usize,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Topology {
    disabled: BTreeSet<String>,
    portals: BTreeMap<String, RegionPortal>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct SavedTopology {
    pub revision: u64,
    pub topology: Topology,
}
impl Topology {
    pub(super) fn new(source: &RegionSource) -> Self {
        Self {
            disabled: BTreeSet::new(),
            portals: source
                .portals
                .iter()
                .map(|p| (p.id.clone(), p.clone()))
                .collect(),
        }
    }
}
impl Meshes {
    pub(super) fn available(&self, index: usize) -> bool {
        self.topology
            .as_ref()
            .is_none_or(|g| !g.disabled.contains(&self.source.regions[index].id))
    }
    pub(super) fn validate_topology(&self, state: &Topology) -> Result<()> {
        if state.disabled.len() > self.source.regions.len()
            || state.portals.len() > self.source.portals.len()
        {
            return Err(Error::new("NAV_REGION_TOPOLOGY_INVALID"));
        }
        let ids: BTreeMap<_, _> = self
            .source
            .regions
            .iter()
            .enumerate()
            .map(|(i, r)| (r.id.as_str(), i))
            .collect();
        if state
            .disabled
            .iter()
            .any(|id| !ids.contains_key(id.as_str()))
        {
            return Err(Error::new("NAV_REGION_UNKNOWN"));
        }
        for (id, p) in &state.portals {
            let original = self
                .source
                .portals
                .iter()
                .find(|p| &p.id == id)
                .ok_or_else(|| Error::new("NAV_REGION_PORTAL_UNKNOWN"))?;
            if &p.id != id
                || p.regions != original.regions
                || !point_valid(p.position)
                || p.regions
                    .iter()
                    .any(|id| !contains(&self.bounds[ids[id.as_str()]], p.position))
            {
                return Err(Error::new("NAV_REGION_PORTAL_INVALID"));
            }
        }
        Ok(())
    }
    fn staged_topology(&self, changes: &[RegionChange]) -> Result<Topology> {
        let mut state = self
            .topology
            .clone()
            .ok_or_else(|| Error::new("NAV_REGION_SELECTION"))?;
        if changes.is_empty() || changes.len() > MAX_REGION_CHANGES {
            return Err(Error::new("NAV_REGION_CHANGE_LIMIT"));
        }
        let mut seen = BTreeSet::new();
        for change in changes {
            let (region, id) = match change {
                RegionChange::Availability { id, .. } => (true, id),
                RegionChange::MovePortal { id, .. } | RegionChange::RemovePortal { id } => {
                    (false, id)
                }
            };
            if !seen.insert((region, id)) {
                return Err(Error::new("NAV_REGION_CHANGE_CONFLICT"));
            }
            match change {
                RegionChange::Availability { id, available } => {
                    if !self.source.regions.iter().any(|r| &r.id == id) {
                        return Err(Error::new("NAV_REGION_UNKNOWN"));
                    }
                    if *available {
                        state.disabled.remove(id);
                    } else {
                        state.disabled.insert(id.clone());
                    }
                }
                RegionChange::MovePortal { id, position } => {
                    state
                        .portals
                        .get_mut(id)
                        .ok_or_else(|| Error::new("NAV_REGION_PORTAL_UNKNOWN"))?
                        .position = *position
                }
                RegionChange::RemovePortal { id } => {
                    state
                        .portals
                        .remove(id)
                        .ok_or_else(|| Error::new("NAV_REGION_PORTAL_UNKNOWN"))?;
                }
            }
        }
        self.validate_topology(&state)?;
        Ok(state)
    }
    pub(super) fn install_topology(&mut self, state: Topology) {
        // All sliced native queries have already been dropped by the caller.
        let before = self.resident.len();
        self.resident
            .retain(|i, _| !state.disabled.contains(&self.source.regions[*i].id));
        self.work.evictions += (before - self.resident.len()) as u64;
        self.work.resident = self.resident.len();
        let indices: BTreeMap<_, _> = self
            .source
            .regions
            .iter()
            .enumerate()
            .map(|(i, r)| (r.id.as_str(), i))
            .collect();
        self.edges = vec![vec![]; self.source.regions.len()];
        for p in state.portals.values() {
            if p.regions.iter().any(|id| state.disabled.contains(id)) {
                continue;
            }
            let a = indices[p.regions[0].as_str()];
            let b = indices[p.regions[1].as_str()];
            self.edges[a].push((b, p.position));
            self.edges[b].push((a, p.position));
        }
        self.topology = Some(state);
    }
}
impl World {
    pub fn new_region_graph(
        id: String,
        source: RegionSource,
        config: Config,
        agents: Vec<String>,
    ) -> Result<Self> {
        Self::new_regions_policy(id, source, config, agents, true)
    }
    pub fn has_region_graph(&self) -> bool {
        matches!(&self.mesh,Mesh::Regions(m)if m.topology.is_some())
    }
    pub fn read_regions(&self) -> Result<RegionObservation> {
        let Mesh::Regions(m) = &self.mesh else {
            return Err(Error::new("NAV_REGION_SELECTION"));
        };
        let g = m
            .topology
            .as_ref()
            .ok_or_else(|| Error::new("NAV_REGION_SELECTION"))?;
        Ok(RegionObservation {
            revision: self.revision,
            regions: m.source.regions.len(),
            available_regions: m.source.regions.len() - g.disabled.len(),
            links: g.portals.len(),
            resident: m.resident.len(),
            max_resident: m.source.max_resident,
        })
    }
    pub fn region_query_agents(&self) -> Vec<&str> {
        self.agents
            .iter()
            .filter(|(_, a)| {
                a.task
                    .as_ref()
                    .is_some_and(|t| !matches!(t.state, State::Cancelled))
            })
            .map(|(id, _)| id.as_str())
            .collect()
    }
    pub fn validate_region_changes(&self, revision: u64, changes: &[RegionChange]) -> Result<()> {
        if revision != self.revision || revision >= MAX_REVISION {
            return Err(Error::new("NAV_REGION_REVISION"));
        }
        let Mesh::Regions(m) = &self.mesh else {
            return Err(Error::new("NAV_REGION_SELECTION"));
        };
        m.staged_topology(changes)?;
        Ok(())
    }
    pub fn update_regions(
        &mut self,
        revision: u64,
        changes: &[RegionChange],
        anchors: &[AgentAnchor],
    ) -> Result<ObstacleUpdate> {
        self.validate_region_changes(revision, changes)?;
        let Mesh::Regions(m) = &self.mesh else {
            unreachable!()
        };
        let state = m.staged_topology(changes)?;
        let mut positions = BTreeMap::new();
        for a in anchors {
            if !point_valid(a.position) || positions.insert(a.agent.as_str(), a.position).is_some()
            {
                return Err(Error::new("NAV_REGION_ANCHORS"));
            }
        }
        let active = self.region_query_agents();
        if positions.len() != active.len() || active.iter().any(|id| !positions.contains_key(id)) {
            return Err(Error::new("NAV_REGION_ANCHORS"));
        }
        if m.topology.as_ref() == Some(&state) {
            return Ok(ObstacleUpdate {
                changed: false,
                revision: self.revision,
                replanned: vec![],
            });
        }
        let next = revision + 1;
        // No fallible work after this barrier. Queries must die before mesh eviction.
        self.pending.clear();
        let mut replanned = Vec::new();
        for (id, a) in &mut self.agents {
            if let Some(t) = &mut a.task {
                t.query = None;
                t.route = None;
                if !matches!(t.state, State::Cancelled) {
                    t.start = positions[id.as_str()];
                    t.token.mesh_revision = next;
                    t.state = State::Queued;
                    t.iterations = 0;
                    t.search_units = 0;
                    t.corner = 0;
                    t.follow_progress = None;
                    self.pending.push_back(id.clone());
                    replanned.push(t.token.clone());
                }
            }
        }
        let Mesh::Regions(m) = &mut self.mesh else {
            unreachable!()
        };
        m.install_topology(state);
        self.revision = next;
        self.invalidate_avoidance();
        Ok(ObstacleUpdate {
            changed: true,
            revision: next,
            replanned,
        })
    }
}
