use super::*;

const LIMIT: usize = 524_288;
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    version: String,
    payload: Saved,
    digest: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Saved {
    id: String,
    source_hash: String,
    agents: Vec<SavedAgent>,
    pending: Vec<String>,
    resident: Vec<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    graph: Option<topology::SavedTopology>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct SavedAgent {
    id: String,
    version: u64,
    task: Option<SavedTask>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct SavedTask {
    token: Token,
    start: [f32; 3],
    target: [f32; 3],
    filter: Filter,
    state: State,
    iterations: usize,
    search_units: usize,
    corner: usize,
    progress: Option<follow::Progress>,
}
fn invalid() -> Error {
    Error::new("NAV_SAVE_INVALID")
}
fn digest(saved: &Saved) -> Result<String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(saved).map_err(|_| invalid())?)
    ))
}
impl World {
    pub(crate) fn save_regions(&self) -> Result<Vec<u8>> {
        let Mesh::Regions(meshes) = &self.mesh else {
            return Err(invalid());
        };
        let mut resident: Vec<_> = meshes.resident.iter().collect();
        resident.sort_by_key(|(_, r)| r.use_order);
        let resident = resident
            .into_iter()
            .map(|(i, _)| meshes.source.regions[*i].id.clone())
            .collect();
        let payload = Saved {
            graph: meshes.topology.clone().map(|topology|topology::SavedTopology{revision:self.revision,topology}),
            resident,
            id: self.id.clone(),
            source_hash: self.source_hash.clone(),
            pending: self.pending.iter().cloned().collect(),
            agents: self
                .agents
                .iter()
                .map(|(id, a)| SavedAgent {
                    id: id.clone(),
                    version: a.version,
                    task: a.task.as_ref().map(|t| SavedTask {
                        token: t.token.clone(),
                        start: t.start,
                        target: t.target,
                        filter: t.filter,
                        state: t.state.clone(),
                        iterations: t.iterations,
                        search_units: t.search_units,
                        corner: if matches!(t.state, State::Ready { .. }) {
                            t.corner
                        } else {
                            0
                        },
                        progress: t.follow_progress.clone(),
                    }),
                })
                .collect(),
        };
        let digest = digest(&payload)?;
        let bytes = serde_json::to_vec(&Envelope {
            version: if self.has_region_graph(){"native-navigation-regions-save/2"}else{"native-navigation-regions-save/1"}.into(),
            payload,
            digest,
        })
        .map_err(|_| invalid())?;
        if bytes.len() > LIMIT {
            return Err(Error::new("NAV_SAVE_LIMIT"));
        }
        Ok(bytes)
    }
    pub fn restore_regions(
        id: &str,
        source: RegionSource,
        config: Config,
        agents: Vec<String>,
        bytes: &[u8],
    ) -> Result<Self> {
        Self::restore_regions_policy(id,source,config,agents,bytes,false)
    }
    pub fn restore_region_graph(id:&str,source:RegionSource,config:Config,agents:Vec<String>,bytes:&[u8])->Result<Self>{
        Self::restore_regions_policy(id,source,config,agents,bytes,true)
    }
    fn restore_regions_policy(id:&str,source:RegionSource,config:Config,agents:Vec<String>,bytes:&[u8],dynamic:bool)->Result<Self>{
        if bytes.len() > LIMIT {
            return Err(Error::new("NAV_SAVE_LIMIT"));
        }
        let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| invalid())?;
        if !dynamic && value.get("payload").and_then(|v|v.get("graph")).is_some(){return Err(invalid());}
        let envelope: Envelope = serde_json::from_value(value).map_err(|_| invalid())?;
        if envelope.version != if dynamic {"native-navigation-regions-save/2"}else{"native-navigation-regions-save/1"} {
            return Err(Error::new("NAV_SAVE_SCHEMA"));
        }
        if envelope.digest != digest(&envelope.payload)? {
            return Err(Error::new("NAV_SAVE_CORRUPT"));
        }
        let saved = envelope.payload;
        let mut world = Self::new_regions_policy(id.into(), source, config, agents,dynamic)?;
        if saved.id != id || saved.source_hash != world.source_hash {
            return Err(Error::new("NAV_SAVE_SOURCE"));
        }
        if dynamic != saved.graph.is_some(){return Err(invalid());}
        if let Some(graph)=saved.graph {
            if graph.revision==0||graph.revision>9_007_199_254_740_991{return Err(invalid());}
            let Mesh::Regions(m)=&mut world.mesh else{unreachable!()};
            m.validate_topology(&graph.topology)?;
            if graph.revision==1 && m.topology.as_ref()!=Some(&graph.topology){return Err(invalid());}
            m.install_topology(graph.topology);world.revision=graph.revision;
        }
        if saved.agents.len() != world.agents.len()
            || saved.pending.len() > MAX_AGENTS
            || saved.agents.iter().map(|a| &a.id).ne(world.agents.keys())
        {
            return Err(invalid());
        }
        // Reject forged concurrent live queries before any mesh can be evicted.
        if saved
            .agents
            .iter()
            .filter(|a| {
                a.task
                    .as_ref()
                    .is_some_and(|t| matches!(t.state, State::Searching))
            })
            .count()
            > 1
        {
            return Err(invalid());
        }
        let mut pending = BTreeSet::new();
        // Reconstruct completed paths before the one live FIFO query; no query may outlive an eviction.
        let mut saved_agents = saved.agents;
        saved_agents.sort_by_key(|a| {
            usize::from(
                a.task
                    .as_ref()
                    .is_some_and(|t| matches!(t.state, State::Searching)),
            )
        });
        let mut searching = false;
        for a in saved_agents {
            let task = if let Some(t) = a.task {
                if a.version == 0
                    || t.token.agent != a.id
                    || t.token.version != a.version
                    || (if dynamic && matches!(t.state,State::Cancelled){t.token.mesh_revision==0||t.token.mesh_revision>world.revision}else{t.token.mesh_revision!=world.revision})
                    || !point_valid(t.start)
                    || !point_valid(t.target)
                    || t.filter.include == 0
                    || (t.filter.include | t.filter.exclude) & 0x8000 != 0
                    || t.iterations > MAX_ITERATIONS
                    || t.search_units > MAX_ITERATIONS + if dynamic{MAX_GRAPH_REGIONS+1}else{MAX_REGIONS+1}
                {
                    return Err(invalid());
                }
                let mut task = Task {
                    token: t.token,
                    start: t.start,
                    target: t.target,
                    filter: t.filter,
                    state: State::Queued,
                    iterations: 0,
                    query: None,
                    corner: 0,
                    follow_progress: None,
                    route: None,
                    search_units: 0,
                };
                if matches!(t.state, State::Cancelled) {
                    task.state = State::Cancelled;
                    task.iterations = t.iterations;
                    task.search_units = t.search_units;
                } else {
                    let Mesh::Regions(meshes) = &mut world.mesh else {
                        unreachable!()
                    };
                    for _ in 0..t.search_units {
                        if !matches!(task.state, State::Queued | State::Searching) {
                            return Err(invalid());
                        }
                        if !meshes.advance(&mut task, &mut world.work, &mut false)? {
                            return Err(invalid());
                        }
                    }
                    if matches!(&t.state,State::Failed{code} if code=="NAV_FOLLOW_BLOCKED") {
                        let State::Ready { points } = &task.state else {
                            return Err(invalid());
                        };
                        let Some(progress) = &t.progress else {
                            return Err(invalid());
                        };
                        if progress.idle_steps != follow::BLOCKED_LIMIT
                            || progress.corner >= points.len()
                        {
                            return Err(invalid());
                        }
                        task.state = t.state.clone();
                    }
                    if task.state != t.state || task.iterations != t.iterations {
                        return Err(invalid());
                    }
                }
                match &task.state {
                    State::Ready { points } if t.corner < points.len() => {}
                    State::Ready { .. } => return Err(invalid()),
                    _ if t.corner != 0 => return Err(invalid()),
                    _ => {}
                }
                if let Some(progress) = &t.progress {
                    let distance = f32::from_bits(progress.best_distance_bits);
                    if !distance.is_finite()
                        || !(0.0..=400_000.0).contains(&distance)
                        || progress.corner >= if dynamic{512}else{MAX_PATH}
                        || progress.last_tick > 9_007_199_254_740_991
                    {
                        return Err(invalid());
                    }
                    match &task.state {
                        State::Ready { points }
                            if progress.corner == t.corner
                                && progress.corner < points.len()
                                && progress.idle_steps < follow::BLOCKED_LIMIT => {}
                        State::Failed { code }
                            if code == "NAV_FOLLOW_BLOCKED"
                                && progress.idle_steps == follow::BLOCKED_LIMIT => {}
                        _ => return Err(invalid()),
                    }
                }
                task.corner = t.corner;
                task.follow_progress = t.progress;
                if matches!(task.state, State::Queued | State::Searching) {
                    pending.insert(a.id.clone());
                }
                if matches!(task.state, State::Searching) {
                    if searching {
                        return Err(invalid());
                    }
                    searching = true;
                }
                Some(task)
            } else {
                if a.version != 0 {
                    return Err(invalid());
                }
                None
            };
            let entry = world.agents.get_mut(&a.id).ok_or_else(invalid)?;
            entry.version = a.version;
            entry.task = task;
        }
        let actual: BTreeSet<_> = saved.pending.iter().cloned().collect();
        if actual.len() != saved.pending.len() || actual != pending {
            return Err(invalid());
        }
        if searching
            && saved
                .pending
                .first()
                .and_then(|id| world.agents.get(id))
                .and_then(|a| a.task.as_ref())
                .is_none_or(|t| !matches!(t.state, State::Searching))
        {
            return Err(invalid());
        }
        // Warm/cold residency affects the one-cook-per-advance boundary. Restore the exact
        // semantic LRU set, dropping every native query before replacing its mesh.
        for agent in world.agents.values_mut() {
            if let Some(route) = agent.task.as_mut().and_then(|t| t.route.as_mut()) {
                route.local.query = None;
            }
        }
        let Mesh::Regions(meshes) = &mut world.mesh else {
            unreachable!()
        };
        if saved.resident.len() > meshes.source.max_resident {
            return Err(invalid());
        }
        let mut resident = BTreeSet::new();
        let mut ordered = Vec::new();
        for id in &saved.resident {
            let Some(index) = meshes.source.regions.iter().position(|r| &r.id == id) else {
                return Err(invalid());
            };
            if !resident.insert(index) {
                return Err(invalid());
            }
            ordered.push(index);
        }
        meshes.resident.clear();
        meshes.work.resident = 0;
        for index in ordered {
            meshes.acquire(index, &mut world.work, &mut false)?;
        }
        for agent in world.agents.values_mut() {
            let Some(route) = agent.task.as_mut().and_then(|t| t.route.as_mut()) else {
                continue;
            };
            if matches!(route.local.state, State::Searching) {
                let region = route.segments[route.next].region;
                let mesh = meshes.resident.get(&region).ok_or_else(invalid)?;
                let state = route.local.state.clone();
                let iterations = route.local.iterations;
                route.local.state = State::Queued;
                route.local.iterations = 0;
                query::advance(&mesh.mesh, &mut route.local, &mut world.work);
                for _ in 0..iterations {
                    if !matches!(route.local.state, State::Searching) {
                        return Err(invalid());
                    }
                    query::advance(&mesh.mesh, &mut route.local, &mut world.work);
                }
                if route.local.state != state || route.local.iterations != iterations {
                    return Err(invalid());
                }
            }
        }
        world.pending = saved.pending.into();
        Ok(world)
    }
}

#[cfg(test)]
pub(super) fn forge(bytes: &[u8], edit: impl FnOnce(&mut serde_json::Value)) -> Vec<u8> {
    let mut value: serde_json::Value = serde_json::from_slice(bytes).unwrap();
    edit(&mut value);
    let mut envelope: Envelope = serde_json::from_value(value).unwrap();
    envelope.digest = digest(&envelope.payload).unwrap();
    serde_json::to_vec(&envelope).unwrap()
}
