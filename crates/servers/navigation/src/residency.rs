//! Static region ownership. Semantic routes retain points, never backend mesh references.
use crate::*;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

mod checkpoint;
mod topology;
pub use topology::{RegionChange, RegionObservation, MAX_GRAPH_REGIONS, MAX_GRAPH_PORTALS, MAX_REGION_CHANGES};
#[cfg(test)]
mod tests;
#[cfg(test)]
mod topology_tests;

const MAX_REGIONS: usize = 64;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Region {
    pub id: String,
    pub geometry: Geometry,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegionPortal {
    pub id: String,
    pub regions: [String; 2],
    pub position: [f32; 3],
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegionSource {
    pub version: String,
    pub max_resident: usize,
    pub regions: Vec<Region>,
    pub portals: Vec<RegionPortal>,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct ResidencyWork {
    pub resident: usize,
    pub peak: usize,
    pub loads: u64,
    pub hits: u64,
    pub evictions: u64,
}
#[derive(Debug)]
struct Resident {
    steering: Option<steering::Steering>,
    mesh: DtNavMesh,
    use_order: u64,
}
#[derive(Debug)]
pub(super) struct Meshes {
    source: RegionSource,
    config: Config,
    bounds: Vec<([f32; 3], [f32; 3])>,
    edges: Vec<Vec<(usize, [f32; 3])>>,
    resident: BTreeMap<usize, Resident>,
    order: u64,
    work: ResidencyWork,
    topology: Option<topology::Topology>,
}
#[derive(Debug)]
struct Segment {
    region: usize,
    start: [f32; 3],
    target: [f32; 3],
}
#[derive(Debug)]
pub(super) struct Route {
    segments: Vec<Segment>,
    next: usize,
    points: Vec<[f32; 3]>,
    // Dropped before the next mesh acquisition and before World.mesh.
    local: Box<Task>,
}
fn unavailable() -> State {
    State::Failed {
        code: "NAV_ROUTE_UNAVAILABLE".into(),
    }
}
fn contains(bounds: &([f32; 3], [f32; 3]), p: [f32; 3]) -> bool {
    (0..3).all(|i| {
        p[i] >= bounds.0[i] - query::ADMISSION_EXTENTS[i]
            && p[i] <= bounds.1[i] + query::ADMISSION_EXTENTS[i]
    })
}
impl Meshes {
    fn new(mut source: RegionSource, config: Config, dynamic: bool) -> Result<(Self, String)> {
        if source.version != if dynamic {"native-navigation-regions/2"}else{"native-navigation-regions/1"}
            || !(1..=8).contains(&source.max_resident)
            || source.regions.is_empty()
            || source.regions.len() > if dynamic {MAX_GRAPH_REGIONS}else{MAX_REGIONS}
            || source.portals.len() > if dynamic {MAX_GRAPH_PORTALS}else{256}
            || source
                .regions
                .iter()
                .map(|r| r.geometry.vertices.len())
                .sum::<usize>()
                > 65536
            || source
                .regions
                .iter()
                .map(|r| r.geometry.triangles.len())
                .sum::<usize>()
                > 131072
        {
            return Err(Error::new("NAV_REGION_SOURCE_LIMIT"));
        }
        source.regions.sort_by(|a, b| a.id.cmp(&b.id));
        source.portals.sort_by(|a, b| a.id.cmp(&b.id));
        let mut ids = BTreeMap::new();
        let mut bounds = Vec::new();
        for (index, region) in source.regions.iter().enumerate() {
            if !valid_id(&region.id) || ids.insert(region.id.clone(), index).is_some() {
                return Err(Error::new("NAV_REGION_ID_INVALID"));
            }
            // Full source admission is cold; no rasterization or mesh construction here.
            cook::prepare(&region.geometry, config)?;
            let mut min = [f32::INFINITY; 3];
            let mut max = [f32::NEG_INFINITY; 3];
            for p in &region.geometry.vertices {
                for i in 0..3 {
                    min[i] = min[i].min(p[i]);
                    max[i] = max[i].max(p[i]);
                }
            }
            bounds.push((min, max));
        }
        let mut edges = vec![vec![]; source.regions.len()];
        let mut portals = BTreeSet::new();
        for portal in &source.portals {
            let (Some(&a), Some(&b)) = (ids.get(&portal.regions[0]), ids.get(&portal.regions[1]))
            else {
                return Err(Error::new("NAV_REGION_REFERENCE_INVALID"));
            };
            if !valid_id(&portal.id)
                || !portals.insert(&portal.id)
                || a == b
                || !point_valid(portal.position)
                || !contains(&bounds[a], portal.position)
                || !contains(&bounds[b], portal.position)
            {
                return Err(Error::new("NAV_REGION_PORTAL_INVALID"));
            }
            edges[a].push((b, portal.position));
            edges[b].push((a, portal.position));
        }
        let hash = format!(
            "{:x}",
            Sha256::digest(
                serde_json::to_vec(&(config, &source))
                    .map_err(|_| Error::new("NAV_REGION_SOURCE_INVALID"))?
            )
        );
        Ok((
            Self {
                topology: dynamic.then(|| topology::Topology::new(&source)),
                source,
                config,
                bounds,
                edges,
                resident: BTreeMap::new(),
                order: 0,
                work: ResidencyWork::default(),
            },
            hash,
        ))
    }
    pub(super) fn steering_motion(&mut self, start:[f32;3],end:[f32;3],filter:Filter,searching:bool,work:&mut Work,cooked:&mut bool)->Result<[f32;2]>{
        let candidates:Vec<_>=self.bounds.iter().enumerate().filter(|(i,b)|self.available(*i)&&contains(b,start)).map(|(i,_)|i).collect();
        let mut motion=[0.;2];let mut score=0.;let desired=[end[0]-start[0],end[2]-start[2]];
        for region in candidates {
            // Never evict storage retained by a sliced path query.
            if !self.resident.contains_key(&region) && searching {continue;}
            if !self.acquire(region,work,cooked)? {continue;}
            let r=self.resident.get_mut(&region).expect("acquired");
            if r.steering.is_none(){r.steering=Some(steering::Steering::new(&r.mesh)?);}
            let candidate=r.steering.as_ref().expect("prepared").motion(start,end,filter);
            let dot=candidate[0]*desired[0]+candidate[1]*desired[1];if dot>score{score=dot;motion=candidate;}
            if (candidate[0]-desired[0]).abs()+(candidate[1]-desired[1]).abs()<1e-6{break;}
        }
        Ok(motion)
    }
    fn route(&self, task: &Task) -> std::result::Result<Route, State> {
        let starts: Vec<_> = self
            .bounds
            .iter()
            .enumerate()
            .filter(|(i, b)| self.available(*i) && contains(b, task.start))
            .map(|(i, _)| i)
            .collect();
        let ends: BTreeSet<_> = self
            .bounds
            .iter()
            .enumerate()
            .filter(|(i, b)| self.available(*i) && contains(b, task.target))
            .map(|(i, _)| i)
            .collect();
        if starts.is_empty() || ends.is_empty() {
            if self.topology.is_some() && self.bounds.iter().enumerate().any(|(i,b)|!self.available(i)&&(contains(b,task.start)||contains(b,task.target))) {return Err(State::Failed{code:"NAV_REGION_UNAVAILABLE".into()});}
            return Err(State::Outside);
        }
        let mut pending: VecDeque<_> = starts.iter().copied().collect();
        let mut visited: BTreeSet<_> = starts.iter().copied().collect();
        let mut previous = BTreeMap::new();
        let mut found = None;
        while let Some(region) = pending.pop_front() {
            if ends.contains(&region) {
                found = Some(region);
                break;
            }
            for &(next, point) in &self.edges[region] {
                if visited.insert(next) {
                    previous.insert(next, (region, point));
                    pending.push_back(next);
                }
            }
        }
        let Some(mut region) = found else {
            return Err(unavailable());
        };
        let mut target = task.target;
        let mut segments = Vec::new();
        while let Some(&(prior, portal)) = previous.get(&region) {
            segments.push(Segment {
                region,
                start: portal,
                target,
            });
            target = portal;
            region = prior;
        }
        segments.push(Segment {
            region,
            start: task.start,
            target,
        });
        segments.reverse();
        let local = Box::new(local_task(task, &segments[0]));
        Ok(Route {
            segments,
            next: 0,
            points: vec![],
            local,
        })
    }
    fn acquire(&mut self, region: usize, work: &mut Work, cooked: &mut bool) -> Result<bool> {
        if !self.available(region){return Err(Error::new("NAV_REGION_UNAVAILABLE"));}
        if !self.resident.contains_key(&region) {
            if *cooked {
                return Ok(false);
            }
            // The caller has dropped the previous query. Evict before allocating the next mesh.
            if self.resident.len() == self.source.max_resident {
                let oldest = *self
                    .resident
                    .iter()
                    .min_by_key(|(id, r)| (r.use_order, **id))
                    .expect("resident")
                    .0;
                self.resident.remove(&oldest);
                self.work.evictions += 1;
                self.work.resident = self.resident.len();
            }
            let prepared = cook::prepare(&self.source.regions[region].geometry, self.config)?;
            let base = cook::prepare_base(prepared, None, &mut |_| {})?;
            let mesh = cook::cook(&base, self.config, &[], &mut |_| {})?;
            work.cooks += 1;
            work.source_rasterizations += 1;
            work.source_triangles_rasterized += base.rasterized_triangles as u64;
            self.resident
                .insert(region, Resident { steering: None, mesh, use_order: 0 });
            self.work.loads += 1;
            self.work.resident = self.resident.len();
            self.work.peak = self.work.peak.max(self.work.resident);
            *cooked = true;
        } else {
            self.work.hits += 1;
        }
        self.order = self
            .order
            .checked_add(1)
            .ok_or_else(|| Error::new("NAV_VERSION_EXHAUSTED"))?;
        self.resident.get_mut(&region).expect("acquired").use_order = self.order;
        Ok(true)
    }
    pub(super) fn advance(
        &mut self,
        task: &mut Task,
        work: &mut Work,
        cooked: &mut bool,
    ) -> Result<bool> {
        if task.route.is_none() {
            match self.route(task) {
                Ok(route) => task.route = Some(route),
                Err(state) => {
                    task.state = state;
                    task.search_units += 1;
                    work.completed += 1;
                    return Ok(true);
                }
            }
        }
        let route = task.route.as_mut().expect("route");
        let region = route.segments[route.next].region;
        if matches!(route.local.state, State::Queued) && !self.acquire(region, work, cooked)? {
            return Ok(false);
        }
        let prior = route.local.iterations;
        let completed = work.completed;
        query::advance(&self.resident[&region].mesh, &mut route.local, work);
        // Core counters distinguish native segment starts from complete semantic requests.
        work.completed = completed;
        task.iterations += route.local.iterations - prior;
        task.search_units += 1;
        task.state = State::Searching;
        let mut terminal = None;
        match &route.local.state {
            State::Ready { points } => {
                let skip = usize::from(!route.points.is_empty());
                if route.points.len() + points.len() - skip > if self.topology.is_some(){512}else{MAX_PATH} {
                    terminal = Some(State::Failed {
                        code: "NAV_PATH_BUDGET".into(),
                    });
                } else {
                    route.points.extend_from_slice(&points[skip..]);
                    route.next += 1;
                    if route.next == route.segments.len() {
                        terminal = Some(State::Ready {
                            points: std::mem::take(&mut route.points),
                        });
                    } else {
                        // Clear all FFI query references before the next region can replace a mesh.
                        route.local = Box::new(local_task_parts(
                            &task.token,
                            task.filter,
                            &route.segments[route.next],
                        ));
                    }
                }
            }
            State::Queued | State::Searching => {}
            State::Outside | State::Unreachable => terminal = Some(unavailable()),
            state => terminal = Some(state.clone()),
        }
        if task.iterations >= MAX_ITERATIONS && terminal.is_none() {
            terminal = Some(State::Failed {
                code: "NAV_ITERATION_BUDGET".into(),
            });
        }
        if let Some(state) = terminal {
            task.route = None;
            task.state = state;
            work.completed += 1;
        }
        Ok(true)
    }
}
fn local_task(task: &Task, segment: &Segment) -> Task {
    local_task_parts(&task.token, task.filter, segment)
}
fn local_task_parts(token: &Token, filter: Filter, segment: &Segment) -> Task {
    Task {
        token: token.clone(),
        start: segment.start,
        target: segment.target,
        filter,
        state: State::Queued,
        iterations: 0,
        query: None,
        corner: 0,
        follow_progress: None,
        route: None,
        search_units: 0,
    }
}
impl World {
    pub fn new_regions(
        id: String,
        source: RegionSource,
        config: Config,
        agent_ids: Vec<String>,
    ) -> Result<Self> {
        Self::new_regions_policy(id,source,config,agent_ids,false)
    }
    fn new_regions_policy(id:String,source:RegionSource,config:Config,agent_ids:Vec<String>,dynamic:bool)->Result<Self>{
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
        let (meshes, source_hash) = Meshes::new(source, config, dynamic)?;
        Ok(Self {
            id,
            source_hash,
            revision: 1,
            work: Work::default(),
            agents,
            pending: VecDeque::new(),
            config,
            derived_surface: false,
            obstacles: BTreeMap::new(),
            planar: None,
            avoidance: None,
            mesh: Mesh::Regions(meshes),
        })
    }
    pub fn residency_work(&self) -> Option<ResidencyWork> {
        match &self.mesh {
            Mesh::Regions(meshes) => Some(meshes.work),
            _ => None,
        }
    }
    /// Explicit idle/retirement reclaim, without discarding completed semantic paths.
    pub fn release_idle_regions(&mut self) -> Result<usize> {
        self.invalidate_avoidance();
        if self
            .agents
            .values()
            .any(|a| a.task.as_ref().is_some_and(|t| t.route.is_some()))
        {
            return Err(Error::new("NAV_REGION_BUSY"));
        }
        let Mesh::Regions(meshes) = &mut self.mesh else {
            return Ok(0);
        };
        let count = meshes.resident.len();
        meshes.resident.clear();
        meshes.work.resident = 0;
        meshes.work.evictions += count as u64;
        Ok(count)
    }
}
