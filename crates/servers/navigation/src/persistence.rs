use crate::*;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

const LIMIT: usize = 524_288;
const SCHEMA: &str = "native-navigation-save/2";
#[cfg(test)]
pub(crate) fn rehash_for_test(value: serde_json::Value) -> Vec<u8> {
    let mut envelope: Envelope = serde_json::from_value(value).unwrap();
    envelope.digest = digest(&envelope.payload).unwrap();
    serde_json::to_vec(&envelope).unwrap()
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    schema: String,
    payload: Saved,
    digest: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Saved {
    id: String,
    source_hash: String,
    revision: u64,
    obstacles: Vec<Obstacle>,
    agents: Vec<SavedAgent>,
    pending: Vec<String>,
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
    corner: usize,
    follow_progress: Option<follow::Progress>,
}
fn invalid() -> Error {
    Error::new("NAV_SAVE_INVALID")
}
fn digest(saved: &Saved) -> Result<String> {
    let encoded = serde_json::to_vec(saved).map_err(|_| invalid())?;
    Ok(format!("{:x}", Sha256::digest(encoded)))
}
impl World {
    /// Cold persistence only. Source geometry remains external authority.
    pub fn save(&self) -> Result<Vec<u8>> {
        if self.planar.is_some() || self.avoidance.is_some() { return self.save_extended(); }
        self.save_base()
    }
    pub(super) fn save_base(&self) -> Result<Vec<u8>> {
        if matches!(self.mesh, Mesh::Regions(_)) {
            return self.save_regions();
        }
        if self.derived_surface {
            return Err(Error::new("NAV_SURFACE_SAVE_UNSUPPORTED"));
        }
        let payload = Saved {
            id: self.id.clone(),
            source_hash: self.source_hash.clone(),
            revision: self.revision,
            obstacles: self.obstacles(),
            pending: self.pending.iter().cloned().collect(),
            agents: self
                .agents
                .iter()
                .map(|(id, agent)| SavedAgent {
                    id: id.clone(),
                    version: agent.version,
                    task: agent.task.as_ref().map(|t| SavedTask {
                        token: t.token.clone(),
                        start: t.start,
                        target: t.target,
                        filter: t.filter,
                        state: t.state.clone(),
                        iterations: t.iterations,
                        corner: if matches!(t.state, State::Ready { .. }) {
                            t.corner
                        } else {
                            0
                        },
                        follow_progress: t.follow_progress.clone(),
                    }),
                })
                .collect(),
        };
        let digest = digest(&payload)?;
        let bytes = serde_json::to_vec(&Envelope {
            schema: SCHEMA.into(),
            payload,
            digest,
        })
        .map_err(|_| invalid())?;
        if bytes.len() > LIMIT {
            return Err(Error::new("NAV_SAVE_LIMIT"));
        }
        Ok(bytes)
    }
    /// Rebuild a candidate; never partially mutate an existing live world.
    pub fn restore(
        expected_id: &str,
        geometry: &Geometry,
        config: Config,
        expected_agents: Vec<String>,
        bytes: &[u8],
    ) -> Result<Self> {
        if bytes.len() > LIMIT {
            return Err(Error::new("NAV_SAVE_LIMIT"));
        }
        let envelope: Envelope = serde_json::from_slice(bytes).map_err(|_| invalid())?;
        if envelope.schema != SCHEMA {
            return Err(Error::new("NAV_SAVE_SCHEMA"));
        }
        if envelope.digest != digest(&envelope.payload)? {
            return Err(Error::new("NAV_SAVE_CORRUPT"));
        }
        let saved = envelope.payload;
        if saved.id != expected_id
            || saved.revision == 0
            || saved.agents.len() > MAX_AGENTS
            || saved.pending.len() > MAX_AGENTS
            || saved.obstacles.len() > 16
        {
            return Err(invalid());
        }
        let prepared = cook::prepare(geometry, config)?;
        if saved.source_hash != prepared.hash {
            return Err(Error::new("NAV_SAVE_SOURCE"));
        }
        if !valid_id(expected_id)
            || expected_agents.len() > MAX_AGENTS
            || expected_agents.iter().any(|id| !valid_id(id))
        {
            return Err(invalid());
        }
        let expected: BTreeSet<_> = expected_agents.iter().cloned().collect();
        if expected.len() != expected_agents.len()
            || saved
                .agents
                .iter()
                .map(|a| a.id.clone())
                .collect::<Vec<_>>()
                != expected.into_iter().collect::<Vec<_>>()
        {
            return Err(invalid());
        }
        let base = cook::prepare_base(prepared, None, &mut |_| {})?;
        if !saved.obstacles.is_empty() {
            obstacles::validate_base(&base)?;
        }
        obstacles::validate_bounds(&base, &saved.obstacles)?;
        let catalog: BTreeMap<_, _> = saved
            .obstacles
            .iter()
            .map(|o| (o.id.clone(), o.clone()))
            .collect();
        if catalog.len() != saved.obstacles.len() {
            return Err(invalid());
        }
        let nav = cook::cook(&base, config, &saved.obstacles, &mut |_| {})?;
        let source_triangles_rasterized = base.rasterized_triangles as u64;
        let mut world = Self {
            id: saved.id,
            source_hash: saved.source_hash,
            revision: saved.revision,
            agents: BTreeMap::new(),
            pending: VecDeque::new(),
            config,
            derived_surface: false,
            obstacles: catalog,
            planar: None,
            avoidance: None,
            mesh: Mesh::Single {
                steering: None,
                base: Box::new(base),
                nav,
            },
            work: Work {
                cooks: 1,
                source_rasterizations: 1,
                source_triangles_rasterized,
                ..Work::default()
            },
        };
        let mut pending = BTreeSet::new();
        for agent in saved.agents {
            let task = if let Some(saved) = agent.task {
                if agent.version == 0
                    || saved.token.agent != agent.id
                    || saved.token.version != agent.version
                    || saved.token.mesh_revision == 0
                    || saved.token.mesh_revision > world.revision
                    || !point_valid(saved.start)
                    || !point_valid(saved.target)
                    || saved.filter.include == 0
                    || (saved.filter.include | saved.filter.exclude) & 0x8000 != 0
                    || saved.iterations > MAX_ITERATIONS
                {
                    return Err(invalid());
                }
                let inactive = matches!(saved.state, State::Cancelled | State::Invalidated);
                if !inactive && saved.token.mesh_revision != world.revision {
                    return Err(invalid());
                }
                match &saved.state {
                    State::Ready { points }
                        if points.is_empty()
                            || points.len() > MAX_PATH
                            || saved.corner >= points.len() =>
                    {
                        return Err(invalid());
                    }
                    State::Ready { points } if points.iter().any(|p| !point_valid(*p)) => {
                        return Err(invalid());
                    }
                    State::Ready { .. } => {}
                    _ if saved.corner != 0 => return Err(invalid()),
                    _ => {}
                }
                let mut task = Task {
                    token: saved.token,
                    start: saved.start,
                    target: saved.target,
                    filter: saved.filter,
                    state: State::Queued,
                    iterations: 0,
                    query: None,
                    corner: saved.corner,
                    follow_progress: saved.follow_progress.clone(),
                    route: None,
                    search_units: 0,
                };
                if inactive {
                    task.state = saved.state;
                    task.iterations = saved.iterations;
                } else if saved.state != State::Queued {
                    query::advance(world.mesh.single()?.1, &mut task, &mut world.work);
                    for _ in 0..saved.iterations {
                        if !matches!(task.state, State::Searching) {
                            break;
                        }
                        query::advance(world.mesh.single()?.1, &mut task, &mut world.work);
                    }
                    let blocked =
                        matches!(&saved.state,State::Failed{code} if code=="NAV_FOLLOW_BLOCKED");
                    if blocked {
                        let State::Ready { points } = &task.state else {
                            return Err(invalid());
                        };
                        let Some(progress) = &saved.follow_progress else {
                            return Err(invalid());
                        };
                        if progress.idle_steps != follow::BLOCKED_LIMIT
                            || progress.corner >= points.len()
                        {
                            return Err(invalid());
                        }
                        task.state = saved.state.clone();
                    }
                    if task.state != saved.state || task.iterations != saved.iterations {
                        return Err(invalid());
                    }
                } else if saved.iterations != 0 {
                    return Err(invalid());
                }
                if let Some(progress) = &saved.follow_progress {
                    let best_distance = f32::from_bits(progress.best_distance_bits);
                    if !best_distance.is_finite()
                        || !(0.0..=400_000.).contains(&best_distance)
                        || progress.corner >= MAX_PATH
                        || progress.idle_steps > follow::BLOCKED_LIMIT
                        || progress.last_tick > 9_007_199_254_740_991
                    {
                        return Err(invalid());
                    }
                    match &task.state {
                        State::Ready { points }
                            if progress.corner == task.corner
                                && progress.corner < points.len()
                                && progress.idle_steps < follow::BLOCKED_LIMIT => {}
                        State::Failed { code }
                            if code == "NAV_FOLLOW_BLOCKED"
                                && progress.idle_steps == follow::BLOCKED_LIMIT => {}
                        _ => return Err(invalid()),
                    }
                }
                if matches!(task.state, State::Queued | State::Searching) {
                    pending.insert(agent.id.clone());
                }
                Some(task)
            } else {
                if agent.version != 0 {
                    return Err(invalid());
                }
                None
            };
            world.agents.insert(
                agent.id,
                Agent {
                    version: agent.version,
                    task,
                },
            );
        }
        let actual: BTreeSet<_> = saved.pending.iter().cloned().collect();
        if actual.len() != saved.pending.len() || actual != pending {
            return Err(invalid());
        }
        world.pending = saved.pending.into();
        Ok(world)
    }
}
