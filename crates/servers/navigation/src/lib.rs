//! Navigation Server: domain algorithms/state; ECS and authoritative scheduling belong to Runtime Systems.
//! Resident navigation core. No guest VM, I/O, wall clock, renderer or backend handles in outputs.
// Observation owns no clock and cannot change the authoritative result.
macro_rules! observed {
    ($sink:expr, $stage:literal, $run:expr) => {{
        $sink(concat!("+", $stage));
        let value = ($run)();
        $sink(concat!("-", $stage));
        value
    }};
}
mod compact;
mod contour_holes;
mod cook;
mod follow;
pub mod map2d;
mod avoidance;
mod extensions;
mod steering;
pub use map2d::{Map2d, Polygon2d, Observation2d};
pub use avoidance::{AvoidanceConfig, AvoidanceAgent, AvoidanceBatch, AvoidanceWork};
mod obstacles;
mod persistence;
mod region_partition;
mod residency;
pub use residency::{Region, RegionPortal, RegionSource, ResidencyWork, RegionChange, RegionObservation, MAX_GRAPH_REGIONS, MAX_GRAPH_PORTALS, MAX_REGION_CHANGES};
mod surface_geometry;
pub use obstacles::{AgentAnchor, Obstacle, ObstacleChange, ObstacleUpdate};
mod query;
mod raster;
pub use follow::{Follow, FollowSettings, FollowState};
#[cfg(test)]
mod single_mesh_boundary_tests;
#[cfg(test)]
mod tests;
use recastnavigation_rs::detour::DtNavMesh;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, VecDeque};

pub const MAX_AGENTS: usize = 128;
pub const MAX_ADVANCE: usize = 64;
pub const MAX_ITERATIONS: usize = 4096;
pub const MAX_PATH: usize = 128;
pub const QUERY_NODES: usize = 128;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error {
    pub code: &'static str,
}
impl Error {
    pub(crate) fn new(code: &'static str) -> Self {
        Self { code }
    }
}
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Geometry {
    pub vertices: Vec<[f32; 3]>,
    pub triangles: Vec<[u32; 3]>,
    /// Internal area labels 1..15, mapped by project compiler from semantic areas.
    #[serde(default)]
    pub areas: Vec<u8>,
}
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub radius: f32,
    pub height: f32,
    pub cell_size: f32,
    pub cell_height: f32,
    pub climb: f32,
    pub slope_degrees: f32,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            radius: 0.3,
            height: 1.8,
            cell_size: 0.15,
            cell_height: 0.1,
            climb: 0.2,
            slope_degrees: 45.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Filter {
    pub include: u16,
    pub exclude: u16,
}
impl Default for Filter {
    fn default() -> Self {
        Self {
            include: 0x7fff,
            exclude: 0,
        }
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Token {
    pub agent: String,
    pub version: u64,
    pub mesh_revision: u64,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum State {
    Queued,
    Searching,
    Ready { points: Vec<[f32; 3]> },
    Unreachable,
    Outside,
    Cancelled,
    Invalidated,
    Failed { code: String },
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Observation {
    pub token: Token,
    pub state: State,
    pub iterations: usize,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Work {
    /// Successfully committed derived builds; failed attempts are not measured here.
    pub cooks: u64,
    /// Source rasterizations belonging to successfully committed source revisions.
    pub source_rasterizations: u64,
    /// Successfully committed changed obstacle batches (no-ops excluded).
    pub obstacle_updates: u64,
    pub query_starts: u64,
    pub iterations: u64,
    pub scheduling_units: u64,
    pub completed: u64,
    // Internal counters. Keep native-backend-work/1's frozen wire shape intact.
    #[serde(skip)]
    pub follow_samples: u64,
    #[serde(skip)]
    pub follow_terminal_failures: u64,
    #[serde(skip)]
    pub source_triangles_rasterized: u64,
    #[serde(skip)]
    pub partial_source_rasterizations: u64,
}

#[derive(Debug)]
struct Task {
    token: Token,
    start: [f32; 3],
    target: [f32; 3],
    filter: Filter,
    state: State,
    iterations: usize,
    query: Option<query::Query>,
    corner: usize,
    follow_progress: Option<follow::Progress>,
    route: Option<residency::Route>,
    search_units: usize,
}
#[derive(Debug, Default)]
struct Agent {
    version: u64,
    task: Option<Task>,
}
#[derive(Debug)]
enum Mesh {
    Single {
        steering: Option<steering::Steering>,
        base: Box<cook::Base>,
        nav: DtNavMesh,
    },
    Regions(residency::Meshes),
}
impl Mesh {
    fn single(&self) -> Result<(&cook::Base, &DtNavMesh)> {
        match self {
            Self::Single { base, nav, .. } => Ok((base, nav)),
            Self::Regions(_) => Err(Error::new("NAV_REGION_UPDATE_UNSUPPORTED")),
        }
    }
}
#[derive(Debug)]
pub struct World {
    id: String,
    source_hash: String,
    revision: u64,
    work: Work,
    // Field order matters: every query/filter is dropped before the resident mesh.
    agents: BTreeMap<String, Agent>,
    pending: VecDeque<String>,
    config: Config,
    derived_surface: bool,
    obstacles: BTreeMap<String, Obstacle>,
    planar: Option<Map2d>,
    avoidance: Option<avoidance::Context>,
    mesh: Mesh,
}
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 256 && id.contains(':') && !id.chars().any(char::is_control)
}
fn point_valid(p: [f32; 3]) -> bool {
    p.iter().all(|v| v.is_finite() && v.abs() <= 100_000.0)
}

impl World {
    pub fn new(
        id: String,
        geometry: &Geometry,
        config: Config,
        agent_ids: Vec<String>,
    ) -> Result<Self> {
        Self::new_with_budget(id, geometry, config, agent_ids, false)
    }
    /// Refine admitted authored ground once, before projecting its elevations.
    /// Returns the immutable refined baseline for subsequent surface revisions.
    /// This engine-internal path does not enlarge guest source admission.
    pub fn new_with_surface(
        id: String,
        source: &Geometry,
        config: Config,
        agent_ids: Vec<String>,
        project: impl FnOnce(&mut Geometry),
    ) -> Result<(Self, Geometry)> {
        let baseline = surface_geometry::refine(source, config)?;
        let mut geometry = baseline.clone();
        project(&mut geometry);
        Ok((
            Self::new_with_budget(id, &geometry, config, agent_ids, true)?,
            baseline,
        ))
    }
    fn new_with_budget(
        id: String,
        geometry: &Geometry,
        config: Config,
        agent_ids: Vec<String>,
        derived_surface: bool,
    ) -> Result<Self> {
        if !valid_id(&id)
            || agent_ids.len() > MAX_AGENTS
            || agent_ids.iter().any(|id| !valid_id(id))
        {
            return Err(Error::new("NAV_ID_INVALID"));
        }
        let mut agents = BTreeMap::new();
        for id in agent_ids {
            if agents.insert(id, Agent::default()).is_some() {
                return Err(Error::new("NAV_ID_DUPLICATE"));
            }
        }
        let prepared = cook::prepare_with_budget(geometry, config, derived_surface)?;
        let source_hash = prepared.hash.clone();
        let base = cook::prepare_base(prepared, None, &mut |_| {})?;
        let nav = cook::cook(&base, config, &[], &mut |_| {})?;
        Ok(Self {
            id,
            source_hash,
            revision: 1,
            work: Work {
                cooks: 1,
                source_rasterizations: 1,
                source_triangles_rasterized: base.rasterized_triangles as u64,
                ..Work::default()
            },
            agents,
            pending: VecDeque::new(),
            config,
            derived_surface,
            obstacles: BTreeMap::new(),
            planar: None,
            avoidance: None,
            mesh: Mesh::Single {
                steering: None,
                base: Box::new(base),
                nav,
            },
        })
    }
    pub fn id(&self) -> &str {
        &self.id
    }
    pub fn source_hash(&self) -> &str {
        &self.source_hash
    }
    pub fn revision(&self) -> u64 {
        self.revision
    }
    pub fn work(&self) -> Work {
        self.work
    }
    pub fn request(
        &mut self,
        agent: &str,
        start: [f32; 3],
        target: [f32; 3],
        filter: Filter,
    ) -> Result<Token> {
        if self.planar.is_some() && (start[1] != 0. || target[1] != 0.) { return Err(Error::new("NAV_DIMENSION")); }
        if !point_valid(start)
            || !point_valid(target)
            || filter.include == 0
            || (filter.include | filter.exclude) & 0x8000 != 0
        {
            return Err(Error::new("NAV_REQUEST_INVALID"));
        }
        let entry = self
            .agents
            .get_mut(agent)
            .ok_or_else(|| Error::new("NAV_AGENT_UNKNOWN"))?;
        let version = entry
            .version
            .checked_add(1)
            .ok_or_else(|| Error::new("NAV_VERSION_EXHAUSTED"))?;
        let token = Token {
            agent: agent.to_owned(),
            version,
            mesh_revision: self.revision,
        };
        entry.version = version;
        entry.task = Some(Task {
            token: token.clone(),
            start,
            target,
            filter,
            state: State::Queued,
            iterations: 0,
            query: None,
            corner: 0,
            follow_progress: None,
            route: None,
            search_units: 0,
        });
        self.pending.retain(|id| id != agent);
        self.pending.push_back(agent.to_owned());
        self.invalidate_avoidance();
        Ok(token)
    }
    fn task(&self, token: &Token) -> Result<&Task> {
        if token.mesh_revision != self.revision {
            return Err(Error::new("NAV_STALE_REQUEST"));
        }
        self.agents
            .get(&token.agent)
            .and_then(|a| a.task.as_ref())
            .filter(|t| t.token == *token)
            .ok_or_else(|| Error::new("NAV_STALE_REQUEST"))
    }
    pub fn observe(&self, token: &Token) -> Result<Observation> {
        let task = self.task(token)?;
        Ok(Observation {
            token: token.clone(),
            state: task.state.clone(),
            iterations: task.iterations,
        })
    }
    /// Borrow semantic status without copying a ready path on each host Tick.
    pub fn request_state(&self, token: &Token) -> Result<(&State, usize)> {
        let task = self.task(token)?;
        Ok((&task.state, task.iterations))
    }
    /// Cold host checkpoint reconciliation. Semantic values only; no native handles.
    pub fn checkpoint_requests(&self) -> impl Iterator<Item = (&Token, &State, usize)> {
        self.agents
            .values()
            .filter_map(|agent| agent.task.as_ref())
            .map(|task| (&task.token, &task.state, task.iterations))
    }
    /// Cold host reconciliation against the selected solver's authoritative Tick.
    pub fn checkpoint_follow_ticks(&self) -> impl Iterator<Item = (&Token, u64)> {
        self.agents
            .values()
            .filter_map(|a| a.task.as_ref())
            .filter_map(|t| t.follow_progress.as_ref().map(|p| (&t.token, p.last_tick)))
    }
    pub fn cancel(&mut self, token: &Token) -> Result<()> {
        self.task(token)?;
        self.invalidate_avoidance();
        let task = self
            .agents
            .get_mut(&token.agent)
            .and_then(|a| a.task.as_mut())
            .expect("validated task");
        task.query = None;
        task.route = None;
        task.state = State::Cancelled;
        task.follow_progress = None;
        self.pending.retain(|id| id != &token.agent);
        Ok(())
    }
    /// Shared deterministic budget. Initialization costs one scheduling unit;
    /// subsequent units each request at most one native search iteration.
    pub fn advance(&mut self, budget: usize) -> Result<usize> {
        if budget > MAX_ADVANCE {
            return Err(Error::new("NAV_ADVANCE_BUDGET"));
        }
        let mut units = 0;
        let mut cooked = false;
        while units < budget {
            let Some(id) = self.pending.pop_front() else {
                break;
            };
            let task = self
                .agents
                .get_mut(&id)
                .and_then(|a| a.task.as_mut())
                .expect("pending task");
            let progressed = match &mut self.mesh {
                Mesh::Single { nav, .. } => {
                    query::advance(nav, task, &mut self.work);
                    true
                }
                Mesh::Regions(meshes) => meshes.advance(task, &mut self.work, &mut cooked)?,
            };
            if !progressed {
                self.pending.push_front(id);
                break;
            }
            units += 1;
            self.work.scheduling_units += 1;
            if matches!(task.state, State::Queued | State::Searching) {
                if matches!(self.mesh, Mesh::Regions(_)) {
                    self.pending.push_front(id);
                } else {
                    self.pending.push_back(id);
                }
            }
        }
        Ok(units)
    }
    /// Explicit resource revision boundary. Failed cooking preserves all old state.
    /// Identical source/config does not recook or invalidate requests.
    pub fn replace_geometry(&mut self, geometry: &Geometry, config: Config) -> Result<bool> {
        self.replace_geometry_observed(geometry, config, &mut |_| {})
    }
    fn replace_geometry_observed(
        &mut self,
        geometry: &Geometry,
        config: Config,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<bool> {
        if self.planar.is_some() { return Err(Error::new("NAV_MAP2D_IMMUTABLE")); }
        if let Some(c) = self.avoidance_config() { c.validate(config.radius)?; }
        let (previous, _) = self.mesh.single()?;
        let prepared = observed!(observed, "navigationAdmission", || {
            cook::prepare_with_budget(geometry, config, self.derived_surface)
        })?;
        if prepared.hash == self.source_hash {
            return Ok(false);
        }
        let revision = self
            .revision
            .checked_add(1)
            .ok_or_else(|| Error::new("NAV_VERSION_EXHAUSTED"))?;
        let source_hash = prepared.hash.clone();
        let base = cook::prepare_base(prepared, Some(previous), observed)?;
        let obstacles: Vec<_> = self.obstacles.values().cloned().collect();
        if !obstacles.is_empty() {
            obstacles::validate_base(&base)?;
        }
        obstacles::validate_bounds(&base, &obstacles)?;
        let nav = cook::cook(&base, config, &obstacles, observed)?;
        self.pending.clear();
        for agent in self.agents.values_mut() {
            if let Some(task) = &mut agent.task {
                task.query = None;
                task.state = State::Invalidated;
                task.follow_progress = None;
            }
        }
        self.work.source_triangles_rasterized += base.rasterized_triangles as u64;
        self.work.partial_source_rasterizations += u64::from(base.partial_rasterization);
        self.mesh = Mesh::Single {
            steering: None,
            base: Box::new(base),
            nav,
        };
        self.invalidate_avoidance();
        self.config = config;
        self.revision = revision;
        self.source_hash = source_hash;
        self.work.cooks += 1;
        self.work.source_rasterizations += 1;
        Ok(true)
    }
    pub fn active_destinations(&self) -> Vec<(&str, [f32; 3])> {
        self.active_agents()
            .into_iter()
            .map(|id| {
                (
                    id,
                    self.agents[id].task.as_ref().expect("active task").target,
                )
            })
            .collect()
    }
    /// Same destination identities, fresh physics anchors after a surface revision.
    /// All anchor admission precedes the atomic cook/replace boundary.
    pub fn replace_geometry_replan(
        &mut self,
        geometry: &Geometry,
        config: Config,
        anchors: &[AgentAnchor],
        destinations: &[AgentAnchor],
    ) -> Result<Vec<Token>> {
        self.replace_geometry_replan_observed(geometry, config, anchors, destinations, &mut |_| {})
    }
    /// Optional host observations; identical admission and atomic replacement.
    pub fn replace_geometry_replan_observed(
        &mut self,
        geometry: &Geometry,
        config: Config,
        anchors: &[AgentAnchor],
        destinations: &[AgentAnchor],
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<Vec<Token>> {
        let active = self.active_agents();
        let mut positions = BTreeMap::new();
        if anchors.len() > MAX_AGENTS {
            return Err(Error::new("NAV_OBSTACLE_ANCHORS"));
        }
        for a in anchors {
            if !point_valid(a.position) || positions.insert(a.agent.clone(), a.position).is_some() {
                return Err(Error::new("NAV_OBSTACLE_ANCHORS"));
            }
        }
        if active.len() != positions.len() || active.iter().any(|id| !positions.contains_key(*id)) {
            return Err(Error::new("NAV_OBSTACLE_ANCHORS"));
        }
        let targets: BTreeMap<_, _> = destinations
            .iter()
            .map(|a| (a.agent.clone(), a.position))
            .collect();
        if targets.len() != positions.len()
            || destinations.len() != targets.len()
            || targets.keys().ne(positions.keys())
            || targets.values().any(|p| !point_valid(*p))
        {
            return Err(Error::new("NAV_SURFACE_DESTINATIONS"));
        }
        if !self.replace_geometry_observed(geometry, config, observed)? {
            return Ok(vec![]);
        }
        let mut tokens = Vec::with_capacity(positions.len());
        for (id, position) in positions {
            let task = self
                .agents
                .get_mut(&id)
                .and_then(|a| a.task.as_mut())
                .expect("admitted active task");
            task.start = position;
            task.target = targets[&id];
            task.token.mesh_revision = self.revision;
            task.state = State::Queued;
            task.iterations = 0;
            task.corner = 0;
            task.follow_progress = None;
            self.pending.push_back(id);
            tokens.push(task.token.clone());
        }
        Ok(tokens)
    }
}

/// The implemented subset, not device or performance qualification.
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:navigation-3d", contract: 1, provider: "ai-game-navigation",
        scope: "Bounded 3D path/regions/portals and obstacle replanning; no 2D map or local avoidance",
        sdk: ai_game_core::capabilities::SdkAccess::Exposed,
        requires: &[],
    }
}

#[cfg(test)]
mod selected_tests;


/// Explicit XY maps and bounded planar velocity sampling; independently selected.
pub fn planar_avoidance_capability_declaration()->ai_game_core::capabilities::Declaration{
    ai_game_core::capabilities::Declaration{id:"server:navigation-2d-avoidance",contract:1,provider:"ai-game-navigation",scope:"Explicit XY polygon/hole maps and bounded XY/XZ local velocity sampling; 128 agents, 16 neighbors, 34 candidates; Physics owns collision correction; no ORCA/optimal or crowd-performance claim",sdk:ai_game_core::capabilities::SdkAccess::Exposed,requires:&[("server:navigation-3d",1)]}
}

/// Explicit dynamic shared portals and bounded derived region residency.
pub fn regional_graph_capability_declaration()->ai_game_core::capabilities::Declaration{
    ai_game_core::capabilities::Declaration{id:"server:navigation-region-graph",contract:1,provider:"ai-game-navigation",scope:"Explicit 3D shared-portal updates and region availability; 256 regions, 1024 links, 8 resident meshes, versioned bounded replan/save; no authoritative World paging or arbitrary off-mesh traversal",sdk:ai_game_core::capabilities::SdkAccess::Exposed,requires:&[("server:navigation-3d",1)]}
}
