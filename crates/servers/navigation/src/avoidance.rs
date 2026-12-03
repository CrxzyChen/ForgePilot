//! Bounded deterministic velocity sampling. Suggestions never mutate physical bodies.
use crate::{Error, MAX_AGENTS, Result, State, Token, World};
use glam::Vec2;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::Arc};
pub const MAX_NEIGHBORS: usize = 16;
pub const VELOCITY_CANDIDATES: usize = 34;
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AvoidanceConfig {
    pub version: u8,
    pub neighbors: usize,
    pub distance: f32,
    pub horizon: f32,
}
impl AvoidanceConfig {
    pub fn validate(self, radius: f32) -> Result<()> {
        if self.version != 1
            || !(1..=MAX_NEIGHBORS).contains(&self.neighbors)
            || !self.distance.is_finite()
            || self.distance < radius * 2.
            || self.distance > 100.
            || !self.horizon.is_finite()
            || !(0.1..=5.).contains(&self.horizon)
        {
            return Err(Error::new("NAV_AVOIDANCE_CONFIG"));
        }
        Ok(())
    }
}
#[derive(Debug, Clone)]
pub struct AvoidanceAgent {
    pub id: String,
    pub token: Option<Token>,
    pub position: [f32; 2],
    pub elevation: f32,
    pub preferred: [f32; 2],
    pub max_speed: f32,
    pub layers: u16,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct AvoidanceWork {
    pub neighbors: usize,
    pub candidates: usize,
    pub saturated: bool,
    pub blocked: bool,
    pub map_limited: bool,
}
#[derive(Debug)]
pub(crate) struct Context {
    pub config: AvoidanceConfig,
    frame: Arc<()>,
    tick: Option<u64>,
}
#[derive(Debug)]
pub struct AvoidanceBatch {
    frame: Arc<()>,
    tick: u64,
    revision: u64,
    results: BTreeMap<String, (Option<Token>, [f32; 2], AvoidanceWork)>,
}
impl Context {
    pub fn new(config: AvoidanceConfig) -> Self {
        Self {
            config,
            frame: Arc::new(()),
            tick: None,
        }
    }
}
fn collision(p: Vec2, relative: Vec2, radius: f32, horizon: f32) -> bool {
    let speed = relative.length_squared();
    let time = if speed > 1e-10 {
        (-p.dot(relative) / speed).clamp(0., horizon)
    } else {
        0.
    };
    (p + relative * time).length_squared() < radius * radius
}
impl World {
    pub fn select_avoidance(&mut self, config: AvoidanceConfig) -> Result<()> {
        config.validate(self.config.radius)?;
        if self.agents.values().any(|a| a.task.is_some()) || self.derived_surface {
            return Err(Error::new("NAV_AVOIDANCE_SELECTION"));
        }
        self.avoidance = Some(Context::new(config));
        Ok(())
    }
    pub fn avoidance_config(&self) -> Option<AvoidanceConfig> {
        self.avoidance.as_ref().map(|a| a.config)
    }
    /// Explicit invalidation for pause/retirement; no result or velocity survives it.
    pub fn invalidate_avoidance(&mut self) {
        if let Some(c) = &mut self.avoidance {
            c.frame = Arc::new(());
            c.tick = None;
        }
    }
    pub fn avoid(&mut self, tick: u64, mut samples: Vec<AvoidanceAgent>) -> Result<AvoidanceBatch> {
        let config = self
            .avoidance_config()
            .ok_or_else(|| Error::new("NAV_AVOIDANCE_SELECTION"))?;
        if tick > 9_007_199_254_740_991 || samples.len() > MAX_AGENTS {
            return Err(Error::new("NAV_AVOIDANCE_BUDGET"));
        }
        samples.sort_by(|a, b| a.id.cmp(&b.id));
        for (i, s) in samples.iter().enumerate() {
            if !self.agents.contains_key(&s.id)
                || (i > 0 && samples[i - 1].id == s.id)
                || s.position
                    .iter()
                    .chain(&s.preferred)
                    .any(|v| !v.is_finite() || v.abs() > 100_000.)
                || !s.elevation.is_finite()
                || s.elevation.abs() > 100_000.
                || !s.max_speed.is_finite()
                || !(0.01..=100.).contains(&s.max_speed)
                || Vec2::from_array(s.preferred).length() > s.max_speed + 0.0001
                || s.layers == 0
                || s.layers & 0x8000 != 0
            {
                return Err(Error::new("NAV_AVOIDANCE_SAMPLE"));
            }
            if let Some(t) = &s.token {
                if t.agent != s.id || !matches!(self.task(t)?.state, State::Ready { .. }) {
                    return Err(Error::new("NAV_STALE_REQUEST"));
                }
            } else if s.preferred != [0.; 2] {
                return Err(Error::new("NAV_AVOIDANCE_SAMPLE"));
            }
        }
        // At most 128 cell entries and 128 total residents. Dense cells are bounded too.
        let cell = |p: [f32; 2]| {
            (
                (p[0] / config.distance).floor() as i32,
                (p[1] / config.distance).floor() as i32,
            )
        };
        let mut grid: BTreeMap<(i32, i32), Vec<usize>> = BTreeMap::new();
        for (i, s) in samples.iter().enumerate() {
            grid.entry(cell(s.position)).or_default().push(i);
        }
        let mut results = BTreeMap::new();
        let mut cooked = false;
        let searching = self
            .agents
            .values()
            .any(|a| a.task.as_ref().is_some_and(|t| t.route.is_some()));
        for (i, s) in samples.iter().enumerate() {
            let p = Vec2::from_array(s.position);
            let preferred = Vec2::from_array(s.preferred);
            let (cx, cy) = cell(s.position);
            let mut neighbors = Vec::with_capacity(MAX_AGENTS);
            for x in cx - 1..=cx + 1 {
                for y in cy - 1..=cy + 1 {
                    for &j in grid.get(&(x, y)).into_iter().flatten() {
                        let n = &samples[j];
                        let distance = p.distance_squared(Vec2::from_array(n.position));
                        if i != j
                            && s.layers & n.layers != 0
                            && (s.elevation - n.elevation).abs() <= self.config.height
                            && distance <= config.distance * config.distance
                        {
                            neighbors.push((distance, j));
                        }
                    }
                }
            }
            neighbors.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            let saturated = neighbors.len() > config.neighbors;
            neighbors.truncate(config.neighbors);
            let mut work = AvoidanceWork {
                neighbors: neighbors.len(),
                saturated,
                ..Default::default()
            };
            let mut chosen = Vec2::ZERO;
            let mut best = f32::INFINITY;
            // Saturated agents stop conservatively; omitted neighbors cannot be treated as clear.
            if !saturated && s.token.is_some() && preferred != Vec2::ZERO {
                let speed = preferred.length();
                let heading = preferred / speed;
                let candidates = std::iter::once(preferred)
                    .chain((0..32).map(|k| {
                        let angle = (k % 16) as f32 * std::f32::consts::TAU / 16.;
                        let unit = Vec2::new(
                            heading.x * angle.cos() - heading.y * angle.sin(),
                            heading.x * angle.sin() + heading.y * angle.cos(),
                        );
                        unit * speed * if k < 16 { 1. } else { 0.5 }
                    }))
                    .chain(std::iter::once(Vec2::ZERO));
                for v in candidates {
                    work.candidates += 1;
                    let clear = neighbors.iter().all(|&(_, j)| {
                        let n = &samples[j];
                        let delta = p - Vec2::from_array(n.position);
                        let other = Vec2::from_array(n.preferred);
                        // Predict using simultaneous desired velocities; physical sweep is authoritative.
                        !collision(
                            delta,
                            v - other,
                            self.config.radius * 2. + 0.02,
                            config.horizon,
                        )
                    }) && self.obstacles.values().all(|o| {
                        let min = Vec2::new(o.min[0], o.min[2]) - Vec2::splat(self.config.radius);
                        let max = Vec2::new(o.max[0], o.max[2]) + Vec2::splat(self.config.radius);
                        if s.elevation < o.min[1] - self.config.height
                            || s.elevation > o.max[1] + self.config.height
                        {
                            return true;
                        }
                        // Segment/slab test over the complete prediction horizon.
                        let mut lo: f32 = 0.;
                        let mut hi = config.horizon;
                        for axis in 0..2 {
                            if v[axis].abs() < 1e-8 {
                                if p[axis] < min[axis] || p[axis] > max[axis] {
                                    return true;
                                }
                            } else {
                                let a = (min[axis] - p[axis]) / v[axis];
                                let b = (max[axis] - p[axis]) / v[axis];
                                lo = lo.max(a.min(b));
                                hi = hi.min(a.max(b));
                            }
                        }
                        lo > hi
                    });
                    if !clear {
                        continue;
                    }
                    // Stable right-hand preference resolves symmetric crossing choices.
                    let side = heading.perp_dot(v);
                    let score =
                        (v - preferred).length_squared() + if side > 0. { 0.001 } else { 0. };
                    if score < best {
                        best = score;
                        chosen = v;
                    }
                }
                work.blocked = !best.is_finite();
            }
            if chosen != Vec2::ZERO {
                let start = [s.position[0], s.elevation, s.position[1]];
                let end = [
                    start[0] + chosen.x / 60.,
                    start[1],
                    start[2] + chosen.y / 60.,
                ];
                let filter = self.task(s.token.as_ref().expect("moving token"))?.filter;
                let motion = match &mut self.mesh {
                    crate::Mesh::Single { steering, nav, .. } => {
                        if steering.is_none() {
                            *steering = Some(crate::steering::Steering::new(nav)?);
                        }
                        steering
                            .as_ref()
                            .expect("prepared")
                            .motion(start, end, filter)
                    }
                    crate::Mesh::Regions(regions) => regions.steering_motion(
                        start,
                        end,
                        filter,
                        searching,
                        &mut self.work,
                        &mut cooked,
                    )?,
                };
                let limited = Vec2::from_array(motion) * 60.;
                work.map_limited = limited.distance_squared(chosen) > 1e-6;
                chosen = limited;
            }
            debug_assert!(work.candidates <= VELOCITY_CANDIDATES);
            results.insert(s.id.clone(), (s.token.clone(), chosen.to_array(), work));
        }
        let context = self.avoidance.as_mut().expect("selected");
        context.frame = Arc::new(());
        context.tick = Some(tick);
        Ok(AvoidanceBatch {
            frame: context.frame.clone(),
            tick,
            revision: self.revision,
            results,
        })
    }
    pub fn avoidance_motion(
        &self,
        batch: &AvoidanceBatch,
        tick: u64,
        token: &Token,
    ) -> Result<([f32; 2], AvoidanceWork)> {
        let context = self
            .avoidance
            .as_ref()
            .ok_or_else(|| Error::new("NAV_AVOIDANCE_SELECTION"))?;
        if !Arc::ptr_eq(&context.frame, &batch.frame)
            || batch.tick != tick
            || context.tick != Some(tick)
            || batch.revision != self.revision
            || !matches!(self.task(token)?.state, State::Ready { .. })
        {
            return Err(Error::new("NAV_AVOIDANCE_STALE"));
        }
        let (saved, velocity, work) = batch
            .results
            .get(&token.agent)
            .ok_or_else(|| Error::new("NAV_AVOIDANCE_STALE"))?;
        if saved.as_ref() != Some(token) {
            return Err(Error::new("NAV_AVOIDANCE_STALE"));
        }
        Ok((*velocity, *work))
    }
}
