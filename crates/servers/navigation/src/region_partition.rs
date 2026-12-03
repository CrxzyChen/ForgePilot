//! Build bounded connected regions without changing walkable spans or areas.
//! Regions are internal connected groups, not semantic navigation areas or tiles.
use crate::{Error, Result};
use rerecast::{AreaType, CompactHeightfield, RegionId};

const REGION_CELLS: u16 = 24;

pub(crate) fn build(field: &mut CompactHeightfield) -> Result<()> {
    let original: Vec<_> = field.spans.iter().map(|s| s.region).collect();
    let mut labels = vec![RegionId::NONE; field.spans.len()];
    let mut queue = Vec::new();
    // One region cannot contain two spans above the same XZ cell, even if a
    // ramp connects the floors. Such spans start distinct adjacent regions.
    let mut occupied = vec![0u16; usize::from(field.width) * usize::from(field.height)];
    let mut last = 0u16;
    for z in 0..field.height {
        for x in 0..field.width {
            for seed in field.cell_at(x, z).index_range() {
                let source = original[seed];
                if source.contains(RegionId::BORDER_REGION)
                    || labels[seed] != RegionId::NONE
                    || field.areas[seed] == AreaType::NOT_WALKABLE
                {
                    continue;
                }
                last = last
                    .checked_add(1)
                    .filter(|n| *n < 0x8000)
                    .ok_or_else(|| Error::new("NAV_REGION_BUDGET"))?;
                let label = RegionId::from(last);
                let block = (x / REGION_CELLS, z / REGION_CELLS);
                labels[seed] = label;
                occupied[usize::from(z) * usize::from(field.width) + usize::from(x)] = last;
                queue.clear();
                queue.push((x, z, seed));
                let mut cursor = 0;
                while cursor < queue.len() {
                    let (cx, cz, index) = queue[cursor];
                    cursor += 1;
                    for dir in 0..4 {
                        let Some(connection) = field.spans[index].con(dir) else {
                            continue;
                        };
                        let (nx, nz, neighbor) =
                            field.con_indices(cx.into(), cz.into(), dir, connection);
                        if (nx as u16 / REGION_CELLS, nz as u16 / REGION_CELLS) != block
                            || original[neighbor] != source
                            || labels[neighbor] != RegionId::NONE
                            || field.areas[neighbor] != field.areas[seed]
                            || occupied[nz as usize * usize::from(field.width) + nx as usize]
                                == last
                        {
                            continue;
                        }
                        labels[neighbor] = label;
                        occupied[nz as usize * usize::from(field.width) + nx as usize] = last;
                        queue.push((nx as u16, nz as u16, neighbor));
                    }
                }
            }
        }
    }
    for (span, label) in field.spans.iter_mut().zip(labels) {
        span.region = label;
    }
    field.max_region = RegionId::from(last);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Config, Filter, Geometry, State, World, cook};

    #[test]
    fn connected_floors_use_the_ramp_without_overlapping_a_region_in_xz() {
        let g = Geometry {
            vertices: vec![
                [-40., 0., -40.],
                [-40., 0., 40.],
                [40., 0., -40.],
                [40., 0., 40.],
                [0., 4., -40.],
                [0., 4., 40.],
                [40., 4., -40.],
                [40., 4., 40.],
                [-8., 0., -4.],
                [-8., 0., 4.],
                [0., 4., -4.],
                [0., 4., 4.],
            ],
            triangles: vec![
                [0, 1, 2],
                [2, 1, 3],
                [4, 5, 6],
                [6, 5, 7],
                [8, 9, 10],
                [10, 9, 11],
            ],
            areas: vec![],
        };
        let config = Config {
            cell_size: 0.5,
            radius: 0.5,
            climb: 0.5,
            ..Config::default()
        };
        let base =
            cook::prepare_base(cook::prepare(&g, config).unwrap(), None, &mut |_| {}).unwrap();
        let mut field = base.compact;
        field.erode_walkable_area(base.config.walkable_radius);
        build(&mut field).unwrap();
        for cell in &field.cells {
            let mut seen = std::collections::BTreeSet::new();
            for i in cell.index_range() {
                let r = field.spans[i].region;
                if r != RegionId::NONE {
                    assert!(seen.insert(r));
                }
            }
        }
        let mut world = World::new("nav:ramp".into(), &g, config, vec!["agent:a".into()]).unwrap();
        let token = world
            .request("agent:a", [20., 0.1, 0.], [20., 4.1, 0.], Filter::default())
            .unwrap();
        for _ in 0..crate::MAX_ITERATIONS + 2 {
            world.advance(1).unwrap();
            if !matches!(
                world.observe(&token).unwrap().state,
                State::Queued | State::Searching
            ) {
                break;
            }
        }
        let State::Ready { points } = world.observe(&token).unwrap().state else {
            panic!("connected ramp must remain traversable");
        };
        assert!(
            points.iter().any(|p| p[0] < -1.),
            "floors must connect via the ramp, not vertically"
        );
    }

    fn stacked() -> Geometry {
        let mut g = Geometry {
            vertices: vec![],
            triangles: vec![],
            areas: vec![],
        };
        for y in [0., 4.] {
            let a = g.vertices.len() as u32;
            g.vertices.extend([
                [-40., y, -40.],
                [-40., y, 40.],
                [40., y, -40.],
                [40., y, 40.],
            ]);
            g.triangles
                .extend([[a, a + 1, a + 2], [a + 2, a + 1, a + 3]]);
            g.areas.extend([if y == 0. { 1 } else { 2 }; 2]);
        }
        g
    }

    #[test]
    fn region_split_keeps_heights_areas_and_every_neighbor_connection() {
        let config = Config {
            cell_size: 0.5,
            radius: 0.5,
            ..Config::default()
        };
        let base = cook::prepare_base(
            cook::prepare(&stacked(), config).unwrap(),
            None,
            &mut |_| {},
        )
        .unwrap();
        let mut field = base.compact;
        field.erode_walkable_area(base.config.walkable_radius);
        field.build_distance_field();
        field.build_regions(0, 0, 0).unwrap();
        let before = field.clone();
        build(&mut field).unwrap();
        assert_eq!(before.areas, field.areas);
        let mut groups = std::collections::BTreeMap::new();
        for z in 0..field.height {
            for x in 0..field.width {
                for i in field.cell_at(x, z).index_range() {
                    let a = &before.spans[i];
                    let b = &field.spans[i];
                    assert_eq!(a.y, b.y);
                    assert_eq!(a.height(), b.height());
                    for dir in 0..4 {
                        assert_eq!(a.con(dir), b.con(dir));
                    }
                    if a.region == RegionId::NONE {
                        assert_eq!(b.region, RegionId::NONE);
                        continue;
                    }
                    let identity = (a.region, field.areas[i], x / REGION_CELLS, z / REGION_CELLS);
                    if let Some(old) = groups.insert(b.region, identity) {
                        assert_eq!(old, identity);
                    }
                }
            }
        }
        assert!(
            groups.len() > 2,
            "both floors must be bounded without joining them"
        );
    }

    #[test]
    fn routes_cross_internal_region_seams_but_cannot_jump_between_floors() {
        let config = Config {
            cell_size: 0.5,
            radius: 0.5,
            ..Config::default()
        };
        let mut w = World::new(
            "nav:seams".into(),
            &stacked(),
            config,
            vec!["agent:a".into()],
        )
        .unwrap();
        for (from, to, reachable) in [
            ([-35., 0.1, -35.], [35., 0.1, 35.], true),
            ([-35., 4.1, -35.], [35., 4.1, 35.], true),
            ([-35., 0.1, -35.], [35., 4.1, 35.], false),
        ] {
            let token = w.request("agent:a", from, to, Filter::default()).unwrap();
            for _ in 0..crate::MAX_ITERATIONS + 2 {
                w.advance(1).unwrap();
                if !matches!(
                    w.observe(&token).unwrap().state,
                    State::Queued | State::Searching
                ) {
                    break;
                }
            }
            let state = w.observe(&token).unwrap().state;
            if reachable {
                assert!(matches!(state, State::Ready { .. }), "{state:?}");
            } else {
                assert_eq!(state, State::Unreachable);
            }
        }
    }
}
