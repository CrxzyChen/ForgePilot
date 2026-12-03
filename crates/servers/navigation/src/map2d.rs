//! Authored XY polygons. Projection/triangulation are cold Server work, never Host policy.
use crate::{Config, Error, Filter, FollowSettings, Geometry, Result, Token, World};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
pub const MAX_MAP2D_VERTICES: usize = 128;
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Map2d {
    pub version: String,
    pub polygons: Vec<Polygon2d>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Polygon2d {
    pub id: String,
    pub layer: u8,
    pub outer: Vec<[f32; 2]>,
    pub holes: Vec<Vec<[f32; 2]>>,
}
fn invalid() -> Error {
    Error::new("NAV_MAP2D_INVALID")
}
fn cross(a: [f32; 2], b: [f32; 2], c: [f32; 2]) -> f64 {
    (b[0] as f64 - a[0] as f64) * (c[1] as f64 - a[1] as f64)
        - (b[1] as f64 - a[1] as f64) * (c[0] as f64 - a[0] as f64)
}
fn edges(r: &[[f32; 2]]) -> impl Iterator<Item = ([f32; 2], [f32; 2])> + '_ {
    r.iter()
        .copied()
        .zip(r.iter().copied().cycle().skip(1))
        .take(r.len())
}
fn touches(a: [f32; 2], b: [f32; 2], c: [f32; 2], d: [f32; 2]) -> bool {
    let side = |x: f64| {
        if x > 1e-10 {
            1
        } else if x < -1e-10 {
            -1
        } else {
            0
        }
    };
    let on = |p: [f32; 2], x: [f32; 2], y: [f32; 2]| {
        (0..2).all(|i| p[i] >= x[i].min(y[i]) && p[i] <= x[i].max(y[i]))
    };
    let (ac, ad, ca, cb) = (
        side(cross(a, b, c)),
        side(cross(a, b, d)),
        side(cross(c, d, a)),
        side(cross(c, d, b)),
    );
    (ac * ad < 0 && ca * cb < 0)
        || (ac == 0 && on(c, a, b))
        || (ad == 0 && on(d, a, b))
        || (ca == 0 && on(a, c, d))
        || (cb == 0 && on(b, c, d))
}
fn inside(p: [f32; 2], r: &[[f32; 2]]) -> bool {
    let mut yes = false;
    for (a, b) in edges(r) {
        if (a[1] > p[1]) != (b[1] > p[1])
            && (p[0] as f64)
                < (b[0] as f64 - a[0] as f64) * (p[1] as f64 - a[1] as f64)
                    / (b[1] as f64 - a[1] as f64)
                    + a[0] as f64
        {
            yes = !yes;
        }
    }
    yes
}
impl Map2d {
    /// Even/odd vertical slabs produce bounded, non-overlapping triangles, including holes.
    /// No dependency, backend pointer or hidden height is accepted from authoring.
    pub fn geometry(&self) -> Result<Geometry> {
        if self.version != "native-navigation-map2d/1"
            || self.polygons.is_empty()
            || self.polygons.len() > 16
        {
            return Err(invalid());
        }
        let rings: Vec<_> = self
            .polygons
            .iter()
            .flat_map(|p| std::iter::once(&p.outer).chain(&p.holes))
            .collect();
        if rings.iter().map(|r| r.len()).sum::<usize>() > MAX_MAP2D_VERTICES {
            return Err(Error::new("NAV_MAP2D_BUDGET"));
        }
        let mut ids = BTreeSet::new();
        for p in &self.polygons {
            if !crate::valid_id(&p.id)
                || !ids.insert(&p.id)
                || !(1..=15).contains(&p.layer)
                || p.holes.len() > 8
            {
                return Err(invalid());
            }
        }
        for r in &rings {
            if !(3..=64).contains(&r.len())
                || r.iter()
                    .flatten()
                    .any(|v| !v.is_finite() || v.abs() > 100_000.)
            {
                return Err(invalid());
            }
            let e: Vec<_> = edges(r).collect();
            if e.iter().any(|(a, b)| a == b)
                || e.iter()
                    .map(|(a, b)| a[0] as f64 * b[1] as f64 - b[0] as f64 * a[1] as f64)
                    .sum::<f64>()
                    .abs()
                    < 1e-8
            {
                return Err(invalid());
            }
            if (0..r.len())
                .any(|i| cross(r[i], r[(i + 1) % r.len()], r[(i + 2) % r.len()]).abs() < 1e-10)
            {
                return Err(invalid());
            }
            for i in 0..e.len() {
                for j in i + 1..e.len() {
                    if j != i + 1
                        && !(i == 0 && j == e.len() - 1)
                        && touches(e[i].0, e[i].1, e[j].0, e[j].1)
                    {
                        return Err(invalid());
                    }
                }
            }
        }
        for i in 0..rings.len() {
            for j in i + 1..rings.len() {
                if edges(rings[i]).any(|(a, b)| edges(rings[j]).any(|(c, d)| touches(a, b, c, d))) {
                    return Err(invalid());
                }
            }
        }
        for p in &self.polygons {
            for (i, h) in p.holes.iter().enumerate() {
                if !inside(h[0], &p.outer)
                    || p.holes
                        .iter()
                        .enumerate()
                        .any(|(j, q)| i != j && inside(h[0], q))
                {
                    return Err(invalid());
                }
            }
        }
        for (i, p) in self.polygons.iter().enumerate() {
            for q in &self.polygons[i + 1..] {
                if inside(p.outer[0], &q.outer) || inside(q.outer[0], &p.outer) {
                    return Err(invalid());
                }
            }
        }
        let mut geometry = Geometry {
            vertices: vec![],
            triangles: vec![],
            areas: vec![],
        };
        let mut vertices = BTreeMap::new();
        for p in &self.polygons {
            let e: Vec<_> = std::iter::once(&p.outer)
                .chain(&p.holes)
                .flat_map(|r| edges(r))
                .collect();
            let mut xs: Vec<_> = e.iter().map(|(a, _)| a[0]).collect();
            xs.sort_by(f32::total_cmp);
            xs.dedup();
            for pair in xs.windows(2) {
                let (left, right) = (pair[0], pair[1]);
                let mid = (left as f64 + right as f64) * 0.5;
                let y = |(a, b): ([f32; 2], [f32; 2]), x: f64| {
                    a[1] as f64
                        + (x - a[0] as f64) * (b[1] as f64 - a[1] as f64)
                            / (b[0] as f64 - a[0] as f64)
                };
                let mut crossing: Vec<_> = e
                    .iter()
                    .copied()
                    .filter(|(a, b)| mid > (a[0].min(b[0]) as f64) && mid < (a[0].max(b[0]) as f64))
                    .collect();
                crossing.sort_by(|a, b| y(*a, mid).total_cmp(&y(*b, mid)));
                if crossing.len() % 2 != 0 {
                    return Err(invalid());
                }
                for c in crossing.chunks_exact(2) {
                    let points = [
                        [left, y(c[0], left as f64) as f32],
                        [left, y(c[1], left as f64) as f32],
                        [right, y(c[1], right as f64) as f32],
                        [right, y(c[0], right as f64) as f32],
                    ];
                    for indices in [[0, 1, 2], [0, 2, 3]] {
                        let [a, b, c] = indices.map(|i| points[i]);
                        if cross(a, b, c).abs() < 1e-10 {
                            continue;
                        }
                        let mut triangle = [0; 3];
                        for (slot, point) in triangle.iter_mut().zip([a, b, c]) {
                            let key = point.map(|v| if v == 0. { 0 } else { v.to_bits() });
                            *slot = *vertices.entry(key).or_insert_with(|| {
                                let id = geometry.vertices.len() as u32;
                                geometry.vertices.push(embed(point));
                                id
                            });
                        }
                        geometry.triangles.push(triangle);
                        geometry.areas.push(p.layer);
                        if geometry.vertices.len() > 4096 || geometry.triangles.len() > 8192 {
                            return Err(Error::new("NAV_MAP2D_BUDGET"));
                        }
                    }
                }
            }
        }
        if geometry.triangles.is_empty() {
            return Err(invalid());
        }
        Ok(geometry)
    }
}
pub fn embed(p: [f32; 2]) -> [f32; 3] {
    [p[0], 0., p[1]]
}
pub fn project(p: [f32; 3]) -> [f32; 2] {
    [p[0], p[2]]
}
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Observation2d {
    pub token: Token,
    pub status: String,
    pub points: Vec<[f32; 2]>,
    pub iterations: usize,
}
#[derive(Debug, Clone, PartialEq)]
pub struct Follow2d {
    pub state: crate::FollowState,
    pub translation: [f32; 2],
}
impl World {
    pub fn new_2d(id: String, map: Map2d, config: Config, agents: Vec<String>) -> Result<Self> {
        let mut world = Self::new(id, &map.geometry()?, config, agents)?;
        world.planar = Some(map);
        Ok(world)
    }
    pub fn is_2d(&self) -> bool {
        self.planar.is_some()
    }
    pub fn request_2d(
        &mut self,
        id: &str,
        start: [f32; 2],
        target: [f32; 2],
        layers: Filter,
    ) -> Result<Token> {
        if !self.is_2d() {
            return Err(Error::new("NAV_DIMENSION"));
        }
        self.request(id, embed(start), embed(target), layers)
    }
    pub fn follow_2d_step(
        &mut self,
        token: &Token,
        position: [f32; 2],
        settings: FollowSettings,
        tick: u64,
    ) -> Result<Follow2d> {
        if !self.is_2d() {
            return Err(Error::new("NAV_DIMENSION"));
        }
        let f = self.follow_step(token, embed(position), settings, tick)?;
        Ok(Follow2d {
            state: f.state,
            translation: project(f.translation),
        })
    }
    pub fn observe_2d(&self, token: &Token) -> Result<Observation2d> {
        if !self.is_2d() {
            return Err(Error::new("NAV_DIMENSION"));
        }
        let (state, iterations) = self.request_state(token)?;
        let status = match state {
            crate::State::Queued => "queued",
            crate::State::Searching => "searching",
            crate::State::Ready { .. } => "ready",
            crate::State::Unreachable => "unreachable",
            crate::State::Outside => "outside",
            crate::State::Cancelled => "cancelled",
            crate::State::Invalidated => "invalidated",
            crate::State::Failed { .. } => "failed",
        };
        Ok(Observation2d {
            token: token.clone(),
            status: status.into(),
            points: match state {
                crate::State::Ready { points } => points.iter().copied().map(project).collect(),
                _ => vec![],
            },
            iterations,
        })
    }
}
