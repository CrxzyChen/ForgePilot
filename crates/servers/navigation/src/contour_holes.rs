// Copyright (c) 2009-2010 Mikko Mononen memon@inside.org
//
// This software is provided 'as-is', without any express or implied
// warranty. In no event will the authors be held liable for any damages
// arising from the use of this software.
// Permission is granted to anyone to use this software for any purpose,
// including commercial applications, and to alter it and redistribute it
// freely, subject to the following restrictions:
// 1. The origin of this software must not be misrepresented; you must not
//    claim that you wrote the original software. If you use this software
//    in a product, an acknowledgment in the product documentation would be
//    appreciated but is not required.
// 2. Altered source versions must be plainly marked as such, and must not be
//    misrepresented as being the original software.
// 3. This notice may not be removed or altered from any source distribution.
//
// Altered Rust adaptation of RecastContour.cpp's region-hole joining step.
// rerecast 0.4.0 emits the separate contours but omits this step. Join before
// polygonization; never discard an interior negative-winding contour.
use crate::{Error, Result};
use glam::U16Vec3;
use rerecast::{Contour, ContourSet};
type Vertex = (U16Vec3, u32);
fn area(a: U16Vec3, b: U16Vec3, c: U16Vec3) -> i64 {
    (i64::from(b.x) - i64::from(a.x)) * (i64::from(c.z) - i64::from(a.z))
        - (i64::from(c.x) - i64::from(a.x)) * (i64::from(b.z) - i64::from(a.z))
}
fn winding(c: &Contour) -> i64 {
    c.vertices
        .iter()
        .zip(c.vertices.iter().cycle().skip(1))
        .map(|(a, b)| i64::from(b.0.x) * i64::from(a.0.z) - i64::from(a.0.x) * i64::from(b.0.z))
        .sum()
}
fn equal(a: U16Vec3, b: U16Vec3) -> bool {
    a.x == b.x && a.z == b.z
}
fn between(a: U16Vec3, b: U16Vec3, c: U16Vec3) -> bool {
    area(a, b, c) == 0
        && c.x >= a.x.min(b.x)
        && c.x <= a.x.max(b.x)
        && c.z >= a.z.min(b.z)
        && c.z <= a.z.max(b.z)
}
fn intersects(a: U16Vec3, b: U16Vec3, c: U16Vec3, d: U16Vec3) -> bool {
    let [ac, ad, ca, cb] = [area(a, b, c), area(a, b, d), area(c, d, a), area(c, d, b)];
    (ac != 0 && ad != 0 && ca != 0 && cb != 0 && (ac < 0) != (ad < 0) && (ca < 0) != (cb < 0))
        || between(a, b, c)
        || between(a, b, d)
        || between(c, d, a)
        || between(c, d, b)
}
fn crosses(a: U16Vec3, b: U16Vec3, vertices: &[Vertex]) -> bool {
    vertices
        .iter()
        .zip(vertices.iter().cycle().skip(1))
        .any(|(p, q)| {
            !equal(a, p.0)
                && !equal(b, p.0)
                && !equal(a, q.0)
                && !equal(b, q.0)
                && intersects(a, b, p.0, q.0)
        })
}
fn in_cone(v: &[Vertex], i: usize, p: U16Vec3) -> bool {
    let a = v[i].0;
    let prev = v[(i + v.len() - 1) % v.len()].0;
    let next = v[(i + 1) % v.len()].0;
    if area(prev, a, next) <= 0 {
        area(a, p, prev) < 0 && area(p, a, next) < 0
    } else {
        !(area(a, p, next) <= 0 && area(p, a, prev) <= 0)
    }
}
pub(crate) fn join(set: &mut ContourSet) -> Result<()> {
    let mut holes: Vec<_> = set
        .contours
        .iter()
        .enumerate()
        .filter(|(_, c)| c.vertices.len() >= 3 && winding(c) < 0)
        .map(|(i, c)| {
            let left = c
                .vertices
                .iter()
                .enumerate()
                .min_by_key(|(_, v)| (v.0.x, v.0.z))
                .unwrap()
                .0;
            (i, left, c.vertices[left].0.x, c.vertices[left].0.z)
        })
        .collect();
    holes.sort_by_key(|&(i, _, x, z)| (x, z, i));
    for &(hole, left, _, _) in &holes {
        let region = set.contours[hole].region;
        let area_type = set.contours[hole].area;
        let outlines: Vec<_> = set
            .contours
            .iter()
            .enumerate()
            .filter(|(_, c)| {
                c.region == region && c.area == area_type && c.vertices.len() >= 3 && winding(c) > 0
            })
            .map(|(i, _)| i)
            .collect();
        if outlines.len() != 1 {
            return Err(Error::new("NAV_BUILD_FAILED"));
        }
        let outline = outlines[0];
        let h = &set.contours[hole].vertices;
        let v = &set.contours[outline].vertices;
        // Keep the polygon backend's u16 indexing bound explicit after bridge duplication.
        if h.len() + v.len() + 2 >= usize::from(u16::MAX) {
            return Err(Error::new("NAV_BUILD_FAILED"));
        }
        let mut selected = None;
        for step in 0..h.len() {
            let k = (left + step) % h.len();
            let corner = h[k].0;
            let mut candidates: Vec<_> = (0..v.len()).filter(|&i| in_cone(v, i, corner)).collect();
            candidates.sort_by_key(|&i| {
                let dx = i64::from(v[i].0.x) - i64::from(corner.x);
                let dz = i64::from(v[i].0.z) - i64::from(corner.z);
                (dx * dx + dz * dz, i)
            });
            for i in candidates {
                let point = v[i].0;
                if crosses(point, corner, v)
                    || holes.iter().any(|&(other, _, _, _)| {
                        let c = &set.contours[other];
                        c.region == region && crosses(point, corner, &c.vertices)
                    })
                {
                    continue;
                }
                selected = Some((i, k));
                break;
            }
            if selected.is_some() {
                break;
            }
        }
        let (a, b) = selected.ok_or_else(|| Error::new("NAV_BUILD_FAILED"))?;
        let joined = (0..=v.len())
            .map(|i| v[(a + i) % v.len()])
            .chain((0..=h.len()).map(|i| h[(b + i) % h.len()]))
            .collect();
        set.contours[outline].vertices = joined;
        set.contours[hole].vertices.clear();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rerecast::{AreaType, RegionId};
    #[test]
    fn joining_an_internal_hole_preserves_unwalkable_area() {
        let contour = |points: &[(u16, u16)]| Contour {
            vertices: points
                .iter()
                .map(|&(x, z)| (U16Vec3::new(x, 0, z), 0))
                .collect(),
            raw_vertices: vec![],
            region: RegionId::from_bits_retain(1),
            area: AreaType(1),
        };
        let make = || ContourSet {
            contours: vec![
                contour(&[(0, 0), (0, 20), (20, 20), (20, 0)]),
                contour(&[(8, 8), (12, 8), (12, 12), (8, 12)]),
            ],
            aabb: Default::default(),
            cell_size: 1.,
            cell_height: 0.1,
            width: 20,
            height: 20,
            border_size: 0,
            max_error: 1.3,
        };
        assert!(
            make().into_polygon_mesh(6).is_err(),
            "separate negative contour must reproduce the backend failure"
        );
        let mut set = make();
        join(&mut set).unwrap();
        let mesh = set.into_polygon_mesh(6).unwrap();
        let twice_area: i64 = mesh
            .polygons
            .chunks(6)
            .map(|indices| {
                let vertices: Vec<_> = indices
                    .iter()
                    .take_while(|&&i| i != u16::MAX)
                    .map(|&i| mesh.vertices[usize::from(i)])
                    .collect();
                vertices
                    .iter()
                    .zip(vertices.iter().cycle().skip(1))
                    .map(|(a, b)| i64::from(b.x) * i64::from(a.z) - i64::from(a.x) * i64::from(b.z))
                    .sum::<i64>()
                    .abs()
            })
            .sum();
        assert_eq!(
            twice_area,
            2 * (400 - 16),
            "triangulation filled or cut through the hole"
        );
    }
}
