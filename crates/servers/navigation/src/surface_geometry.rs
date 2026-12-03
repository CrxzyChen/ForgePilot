//! One bounded refinement of admitted author geometry; shared edges stay shared.
use crate::{Config, Error, Geometry, Result, cook};
use std::collections::BTreeMap;

#[derive(Debug)]
struct Triangle {
    a: [f32; 3],
    ab: [f32; 3],
    ac: [f32; 3],
    inverse: f32,
}
/// Original walkable surface heights, spatially indexed for output projection.
/// Recast still owns clearance/topology; its conservative voxel top is not the
/// physical floor. Closest height selection keeps stacked floors distinct.
#[derive(Debug)]
pub(crate) struct Heights {
    triangles: Vec<Triangle>,
    bins: BTreeMap<(i32, i32), Vec<usize>>,
    width: f32,
}
impl Heights {
    pub(crate) fn new(source: &rerecast::TriMesh, cell: f32) -> Result<Self> {
        let mut result = Self {
            triangles: Vec::new(),
            bins: BTreeMap::new(),
            width: cell * 16.,
        };
        let mut references = 0usize;
        for (i, t) in source.indices.iter().enumerate() {
            if source.area_types[i] == rerecast::AreaType::NOT_WALKABLE {
                continue;
            }
            let [a, b, c] = t.to_array().map(|n| source.vertices[n as usize].to_array());
            let ab = std::array::from_fn(|j| b[j] - a[j]);
            let ac = std::array::from_fn(|j| c[j] - a[j]);
            let determinant = ab[0] * ac[2] - ab[2] * ac[0];
            if determinant.abs() < 1e-8 {
                return Err(Error::new("NAV_SURFACE_PROJECTION"));
            }
            let index = result.triangles.len();
            result.triangles.push(Triangle {
                a,
                ab,
                ac,
                inverse: 1. / determinant,
            });
            let start = result.bin([a[0].min(b[0]).min(c[0]), 0., a[2].min(b[2]).min(c[2])]);
            let end = result.bin([a[0].max(b[0]).max(c[0]), 0., a[2].max(b[2]).max(c[2])]);
            for z in start.1..=end.1 {
                for x in start.0..=end.0 {
                    references += 1;
                    if references > 1_048_576 {
                        return Err(Error::new("NAV_SURFACE_INDEX_BUDGET"));
                    }
                    result.bins.entry((x, z)).or_default().push(index);
                }
            }
        }
        Ok(result)
    }
    fn bin(&self, p: [f32; 3]) -> (i32, i32) {
        (
            (p[0] / self.width).floor() as i32,
            (p[2] / self.width).floor() as i32,
        )
    }
    pub(crate) fn sample(&self, p: [f32; 3]) -> Result<f32> {
        let mut nearest: Option<f32> = None;
        for &index in self.bins.get(&self.bin(p)).into_iter().flatten() {
            let t = &self.triangles[index];
            let x = p[0] - t.a[0];
            let z = p[2] - t.a[2];
            let u = (x * t.ac[2] - z * t.ac[0]) * t.inverse;
            let v = (t.ab[0] * z - t.ab[2] * x) * t.inverse;
            if u < -0.0001 || v < -0.0001 || u + v > 1.0001 {
                continue;
            }
            let y = t.a[1] + u * t.ab[1] + v * t.ac[1];
            if nearest.is_none_or(|old| (y - p[1]).abs() < (old - p[1]).abs()) {
                nearest = Some(y);
            }
        }
        nearest.ok_or_else(|| Error::new("NAV_SURFACE_PROJECTION"))
    }
}

pub(super) fn refine(source: &Geometry, config: Config) -> Result<Geometry> {
    // Validate the ORIGINAL source, including indices, areas, degeneracy and
    // raster budget. A derived capacity must never admit an oversized source.
    cook::prepare(source, config)?;
    let mut output = Geometry {
        vertices: source.vertices.clone(),
        triangles: Vec::with_capacity(source.triangles.len() * 4),
        areas: Vec::new(),
    };
    let mut edges = BTreeMap::new();
    for (i, &[a, b, c]) in source.triangles.iter().enumerate() {
        let mut midpoint = |a: u32, b: u32| -> Result<u32> {
            let key = (a.min(b), a.max(b));
            if let Some(index) = edges.get(&key) {
                return Ok(*index);
            }
            if output.vertices.len() >= 16_384 {
                return Err(Error::new("NAV_SOURCE_LIMIT"));
            }
            let p = source.vertices[a as usize];
            let q = source.vertices[b as usize];
            let index = output.vertices.len() as u32;
            output
                .vertices
                .push(std::array::from_fn(|axis| (p[axis] + q[axis]) * 0.5));
            edges.insert(key, index);
            Ok(index)
        };
        let ab = midpoint(a, b)?;
        let bc = midpoint(b, c)?;
        let ca = midpoint(c, a)?;
        output
            .triangles
            .extend([[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]);
        if !source.areas.is_empty() {
            output.areas.extend([source.areas[i]; 4]);
        }
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn height_projection_keeps_stacked_floors_and_rejects_missing_support() {
        let source = rerecast::TriMesh {
            vertices: vec![
                glam::Vec3A::new(0., 0., 0.),
                glam::Vec3A::new(0., 0., 10.),
                glam::Vec3A::new(10., 0., 0.),
                glam::Vec3A::new(0., 4., 0.),
                glam::Vec3A::new(0., 4., 10.),
                glam::Vec3A::new(10., 4., 0.),
            ],
            indices: vec![glam::UVec3::new(0, 1, 2), glam::UVec3::new(3, 4, 5)],
            area_types: vec![rerecast::AreaType(1), rerecast::AreaType(2)],
        };
        let heights = Heights::new(&source, 0.4).unwrap();
        assert_eq!(heights.sample([2., 0.2, 2.]).unwrap(), 0.);
        assert_eq!(heights.sample([2., 4.2, 2.]).unwrap(), 4.);
        assert_eq!(
            heights.sample([8., 0., 8.]).unwrap_err().code,
            "NAV_SURFACE_PROJECTION"
        );
    }
    #[test]
    fn derived_surface_preserves_query_height_admission_and_source_budget() {
        use recastnavigation_rs::detour::{DtNavMeshQuery, DtPolyRef, DtQueryFilter};
        let mut source = Geometry {
            vertices: vec![],
            triangles: vec![],
            areas: vec![],
        };
        for z in 0..=40 {
            for x in 0..=40 {
                source.vertices.push([
                    x as f32 * 2. - 40.,
                    (z as f32 * 2. - 40.) * 0.03,
                    z as f32 * 2. - 40.,
                ]);
            }
        }
        for z in 0..40 {
            for x in 0..40 {
                let a = z * 41 + x;
                source
                    .triangles
                    .extend([[a, a + 41, a + 1], [a + 1, a + 41, a + 42]]);
            }
        }
        let height = |x: f32, z: f32| {
            let r = (((x + 9.) / 8.5).powi(2) + ((z + 9.) / 7.2).powi(2)).sqrt();
            z * 0.03
                - if r < 1. {
                    1.8 * (1. - r * r).powi(2)
                } else {
                    0.
                }
                + if (0.72..1.35).contains(&r) {
                    0.18 * ((r - 0.72) / 0.63 * std::f32::consts::PI).sin().powi(2)
                } else {
                    0.
                }
        };
        let config = Config {
            cell_size: 0.4,
            cell_height: 0.1,
            radius: 0.4,
            climb: 0.5,
            ..Config::default()
        };
        let (mut world, baseline) = crate::World::new_with_surface(
            "nav:surface".into(),
            &source,
            config,
            vec!["agent:a".into()],
            |g| {
                for v in &mut g.vertices {
                    v[1] = height(v[0], v[2]);
                }
            },
        )
        .unwrap();
        assert!(baseline.vertices.len() > 4096);
        assert_eq!(
            crate::World::new("nav:source".into(), &baseline, config, vec![])
                .unwrap_err()
                .code,
            "NAV_SOURCE_LIMIT"
        );
        assert_eq!(
            world.save().unwrap_err().code,
            "NAV_SURFACE_SAVE_UNSUPPORTED"
        );
        let query = DtNavMeshQuery::with_mesh(world.mesh.single().unwrap().1, 128).unwrap();
        for z in -14..=-4 {
            for x in -14..=-4 {
                let p = [x as f32, height(x as f32, z as f32) + 0.1, z as f32];
                let (poly, q) = query
                    .find_nearest_poly_1(&p, &[0.1, 0.3, 0.1], &DtQueryFilter::default())
                    .unwrap();
                assert_ne!(poly, DtPolyRef::default(), "{p:?}");
                assert!((p[1] - q[1]).abs() <= 0.30001, "{p:?} -> {q:?}");
            }
        }
        drop(query);
        let mut projected = baseline;
        for v in &mut projected.vertices {
            v[1] = height(v[0], v[2]);
        }
        assert!(!world.replace_geometry(&projected, config).unwrap());
        let hash = world.source_hash().to_owned();
        projected.vertices.resize(16385, [0.; 3]);
        assert_eq!(
            world.replace_geometry(&projected, config).unwrap_err().code,
            "NAV_SOURCE_LIMIT"
        );
        assert_eq!(world.source_hash(), hash);
    }
    #[test]
    fn subdivision_preserves_shared_edges_winding_and_areas_and_rejects_invalid_sources() {
        let source = Geometry {
            vertices: vec![[0., 0., 0.], [10., 0., 0.], [0., 0., 10.], [10., 0., 10.]],
            triangles: vec![[0, 2, 1], [1, 2, 3]],
            areas: vec![2, 3],
        };
        let result = refine(&source, Config::default()).unwrap();
        assert_eq!(result.vertices.len(), 9);
        assert_eq!(result.triangles.len(), 8);
        assert_eq!(result.areas, vec![2, 2, 2, 2, 3, 3, 3, 3]);
        for [a, b, c] in result.triangles {
            let [a, b, c] = [a, b, c].map(|v| result.vertices[v as usize]);
            assert!((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0.);
        }
        let mut invalid = source.clone();
        invalid.vertices.resize(4097, [0.; 3]);
        assert_eq!(
            refine(&invalid, Config::default()).unwrap_err().code,
            "NAV_SOURCE_LIMIT"
        );
        invalid = source;
        invalid.triangles[0][0] = 99;
        assert_eq!(
            refine(&invalid, Config::default()).unwrap_err().code,
            "NAV_SOURCE_INDEX"
        );
    }
}
