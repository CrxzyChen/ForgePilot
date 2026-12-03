use super::*;
use std::collections::BTreeSet;

fn entry(x: f64, y: f64, z: f64) -> SpatialEntry {
    SpatialEntry {
        bounds: Aabb {
            min: [x, y, z],
            max: [x + 1.0, y + 1.0, z + 1.0],
        },
        layers: 1,
        enabled: true,
        visible: true,
    }
}

fn invariants(index: &SpatialIndex) {
    fn walk(
        index: &SpatialIndex,
        i: usize,
        parent: Option<usize>,
        seen: &mut BTreeSet<usize>,
    ) -> i32 {
        assert!(seen.insert(i), "cycle or duplicate node");
        let node = index.node(i);
        assert_eq!(node.parent, parent);
        if let Some((l, r)) = node.children {
            assert!(node.leaf.is_none());
            let lh = walk(index, l, Some(i), seen);
            let rh = walk(index, r, Some(i), seen);
            assert!((lh - rh).abs() <= 1);
            assert_eq!(
                node.bounds,
                index.node(l).bounds.union(index.node(r).bounds)
            );
            assert_eq!(node.height, 1 + lh.max(rh));
        } else {
            let (id, value) = node.leaf.as_ref().unwrap();
            assert_eq!(index.objects.get(id), Some(&i));
            assert_eq!(node.bounds, value.bounds);
            assert_eq!(node.height, 0);
        }
        node.height
    }
    let mut seen = BTreeSet::new();
    if let Some(root) = index.root {
        walk(index, root, None, &mut seen);
    }
    assert_eq!(seen.len(), index.len().saturating_mul(2).saturating_sub(1));
    let free: BTreeSet<_> = index.free.iter().copied().collect();
    assert_eq!(free.len(), index.free.len());
    assert_eq!(seen.len() + free.len(), index.nodes.len());
    for i in free {
        assert!(index.nodes[i].is_none());
        assert!(!seen.contains(&i));
    }
    assert!(index.nodes.len() <= 2 * MAX_OBJECTS - 1);
}

// Independent brute-force geometry: no tree traversal or Aabb query helpers.
fn oracle(
    values: &BTreeMap<String, SpatialEntry>,
    point: [f64; 3],
    direction: [f64; 3],
    length: f64,
    region: Aabb,
    filter: SpatialFilter,
    mode: usize,
    limit: usize,
) -> Vec<SpatialHit> {
    let magnitude = direction.iter().map(|x| x * x).sum::<f64>().sqrt();
    let unit = direction.map(|v| v / magnitude);
    let mut hits = Vec::new();
    for (id, e) in values {
        if e.layers & filter.layers == 0
            || (!filter.include_disabled && !e.enabled)
            || (!filter.include_hidden && !e.visible)
        {
            continue;
        }
        let distance = match mode {
            0 => {
                if (0..3)
                    .any(|a| e.bounds.max[a] < region.min[a] || e.bounds.min[a] > region.max[a])
                {
                    continue;
                }
                0.0
            }
            1 => {
                let mut squared = 0.0;
                for (a, p) in point.iter().enumerate() {
                    let closest = p.clamp(e.bounds.min[a], e.bounds.max[a]);
                    squared += (p - closest) * (p - closest);
                }
                if squared > length * length {
                    continue;
                }
                squared
            }
            _ => {
                let mut interval = (0.0_f64, length);
                let mut miss = false;
                for a in 0..3 {
                    if unit[a] == 0.0 {
                        if point[a] < e.bounds.min[a] || point[a] > e.bounds.max[a] {
                            miss = true;
                        }
                    } else {
                        let mut crossings = [
                            (e.bounds.min[a] - point[a]) / unit[a],
                            (e.bounds.max[a] - point[a]) / unit[a],
                        ];
                        crossings.sort_by(f64::total_cmp);
                        interval.0 = interval.0.max(crossings[0]);
                        interval.1 = interval.1.min(crossings[1]);
                    }
                }
                if miss || interval.0 > interval.1 {
                    continue;
                }
                interval.0
            }
        };
        hits.push(SpatialHit {
            object: id.clone(),
            distance,
        });
    }
    hits.sort_by(|a, b| {
        a.distance
            .total_cmp(&b.distance)
            .then(a.object.cmp(&b.object))
    });
    hits.truncate(limit);
    if mode == 1 {
        for h in &mut hits {
            h.distance = h.distance.sqrt();
        }
    }
    hits
}

#[test]
fn seeded_mutations_match_linear_oracle() {
    let mut index = SpatialIndex::default();
    let mut values = BTreeMap::new();
    let mut seed = 17_u64;
    let mut random = || {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        (seed >> 32) as u32
    };
    for i in 0..512 {
        let id = format!("object:item-{i}");
        let e = entry(
            f64::from(random() % 100),
            f64::from(random() % 100),
            f64::from(random() % 20),
        );
        index.upsert(&id, e).unwrap();
        values.insert(id, e);
    }
    for step in 0..512 {
        let id = format!("object:item-{}", random() % 512);
        if step % 5 == 0 {
            index.remove(&id);
            values.remove(&id);
        } else {
            let mut e = entry(
                f64::from(random() % 100),
                f64::from(random() % 100),
                f64::from(random() % 20),
            );
            e.enabled = random() % 3 != 0;
            e.visible = random() % 3 != 0;
            e.layers = 1 << (random() % 4);
            index.upsert(&id, e).unwrap();
            values.insert(id, e);
        }
        invariants(&index);
        let point = [
            f64::from(random() % 100),
            f64::from(random() % 100),
            f64::from(random() % 20),
        ];
        let region = Aabb {
            min: point.map(|v| v - 10.0),
            max: point.map(|v| v + 10.0),
        };
        let direction = [1.0, -0.5, 0.0];
        let length = 40.0;
        let limit = (random() % 32 + 1) as usize;
        let filter = SpatialFilter {
            layers: random() % 16,
            include_disabled: step % 2 == 0,
            include_hidden: step % 3 == 0,
        };
        for mode in 0..3 {
            let actual = match mode {
                0 => index.region(region, filter, limit),
                1 => index.nearest(point, length, filter, limit),
                _ => index.ray(point, direction, length, filter, limit),
            }
            .unwrap();
            assert_eq!(
                actual.hits,
                oracle(
                    &values, point, direction, length, region, filter, mode, limit
                ),
                "step {step}, mode {mode}"
            );
        }
    }
}

#[test]
fn monotonic_tree_is_bounded_and_prunes() {
    let mut index = SpatialIndex::default();
    for i in 0..4096 {
        index
            .upsert(
                &format!("object:o-{i}"),
                entry(f64::from(i) * 2.0, 0.0, 0.0),
            )
            .unwrap();
    }
    invariants(&index);
    assert!(index.height() < 32);
    let q = index
        .region(entry(100.0, 0.0, 0.0).bounds, SpatialFilter::default(), 256)
        .unwrap();
    assert_eq!(q.hits.len(), 1);
    assert_eq!(q.hits[0].object, "object:o-50");
    assert!(q.work.visited_nodes < 256);
    println!(
        "spatial monotonic objects=4096 height={} visited_nodes={} tested_leaves={}",
        index.height(),
        q.work.visited_nodes,
        q.work.tested_leaves
    );
    let allocated = index.nodes.len();
    for i in 0..4096 {
        assert!(index.remove(&format!("object:o-{i}")));
    }
    invariants(&index);
    for i in 0..4096 {
        index
            .upsert(&format!("object:new-{i}"), entry(f64::from(i), 0.0, 0.0))
            .unwrap();
    }
    assert_eq!(allocated, index.nodes.len());
    invariants(&index);
}

#[test]
fn capacity_rejection_is_atomic_and_storage_is_reused() {
    let mut index = SpatialIndex::default();
    for i in 0..MAX_OBJECTS {
        index
            .upsert(&format!("object:{i}"), entry(i as f64, 0.0, 0.0))
            .unwrap();
    }
    invariants(&index);
    let before = index.work();
    assert_eq!(
        index.upsert("object:overflow", entry(0.0, 0.0, 0.0)),
        Err("SDK_SPATIAL_LIMIT")
    );
    assert_eq!(before, index.work());
    assert_eq!(index.len(), MAX_OBJECTS);
    assert!(index.upsert("object:0", entry(-1.0, 0.0, 0.0)).unwrap());
    assert!(index.remove("object:1"));
    index
        .upsert("object:replacement", entry(1.0, 0.0, 0.0))
        .unwrap();
    assert_eq!(index.nodes.len(), 2 * MAX_OBJECTS - 1);
    invariants(&index);
}

#[test]
fn floating_order_and_invalid_queries_are_consistent() {
    for value in [0.0, -0.0, f64::NAN, f64::INFINITY] {
        let a = SpatialHit {
            object: "object:a".into(),
            distance: value,
        };
        assert_eq!(a, a.clone());
        let b = SpatialHit {
            object: "object:a".into(),
            distance: -value,
        };
        assert_eq!(a == b, a.cmp(&b).is_eq());
    }
    let mut index = SpatialIndex::default();
    assert_eq!(
        index.upsert("missing-namespace", entry(0.0, 0.0, 0.0)),
        Err("SDK_SPATIAL_INVALID")
    );
    let f = SpatialFilter::default();
    for invalid in [f64::NAN, f64::INFINITY, -1.0, COORDINATE_LIMIT + 1.0] {
        assert!(index.nearest([0.0; 3], invalid, f, 1).is_err());
        assert!(index.ray([0.0; 3], [1.0, 0.0, 0.0], invalid, f, 1).is_err());
    }
    assert!(
        index
            .ray([0.0; 3], [f64::NAN, 0.0, 0.0], 1.0, f, 1)
            .is_err()
    );
    assert!(index.is_empty());
    assert_eq!(index.work(), SpatialWork::default());
}

#[test]
fn ties_filters_rays_and_invalid_updates() {
    let mut index = SpatialIndex::default();
    for id in ["object:c", "object:b", "object:a"] {
        index.upsert(id, entry(0.0, 0.0, 0.0)).unwrap();
    }
    let filter = SpatialFilter::default();
    let q = index
        .ray([0.5; 3], [1.0, 0.0, 0.0], 0.0, filter, 2)
        .unwrap();
    assert_eq!(
        q.hits.iter().map(|h| h.object.as_str()).collect::<Vec<_>>(),
        ["object:a", "object:b"]
    );
    assert!(q.hits.iter().all(|h| h.distance == 0.0));
    assert!(
        index
            .ray([0.5, 2.0, 0.5], [1.0, 0.0, 0.0], 10.0, filter, 2)
            .unwrap()
            .hits
            .is_empty()
    );
    assert!(index.ray([0.0; 3], [0.0; 3], 1.0, filter, 2).is_err());
    let before = index.work();
    let mut bad = entry(0.0, 0.0, 0.0);
    bad.bounds.min[0] = f64::NAN;
    assert!(index.upsert("object:a", bad).is_err());
    assert_eq!(before, index.work());
    assert!(!index.upsert("object:a", entry(0.0, 0.0, 0.0)).unwrap());
    assert_eq!(before, index.work());
    let mut disabled = entry(0.0, 0.0, 0.0);
    disabled.enabled = false;
    disabled.visible = false;
    index.upsert("object:a", disabled).unwrap();
    assert_eq!(before.refits, index.work().refits);
    assert_eq!(
        index.nearest([0.5; 3], 1.0, filter, 1).unwrap().hits[0].object,
        "object:b"
    );
    assert!(
        index
            .region(entry(0.0, 0.0, 0.0).bounds, filter, 0)
            .is_err()
    );
    assert!(
        index
            .region(entry(0.0, 0.0, 0.0).bounds, filter, 257)
            .is_err()
    );
    assert!(index.remove("object:b"));
    assert!(!index.remove("object:b"));
    invariants(&index);
    let flat = Aabb {
        min: [0.0; 3],
        max: [1.0, 1.0, 0.0],
    };
    assert_eq!(
        index.region(flat, filter, 256).unwrap().hits[0].object,
        "object:c"
    );
}

#[test]
fn supplied_hierarchy_changes_match_rebuild() {
    // Adapter-supplied world bounds, not a claim of transform integration.
    let mut index = SpatialIndex::default();
    let mut values = BTreeMap::new();
    for (id, x) in [
        ("object:parent", 0.0),
        ("object:child", 2.0),
        ("object:grandchild", 3.0),
        ("object:static", 100.0),
    ] {
        let e = entry(x, 0.0, 0.0);
        values.insert(id, e);
        index.upsert(id, e).unwrap();
    }
    let before = index.work();
    for id in ["object:parent", "object:child", "object:grandchild"] {
        let e = values.get_mut(id).unwrap();
        e.bounds.min[0] += 10.0;
        e.bounds.max[0] += 10.0;
        index.upsert(id, *e).unwrap();
    }
    assert_eq!(index.work().updates - before.updates, 3);
    index.remove("object:grandchild");
    values.remove("object:grandchild");
    let mut rebuilt = SpatialIndex::default();
    for (id, e) in values {
        rebuilt.upsert(id, e).unwrap();
    }
    assert_eq!(
        index
            .nearest([0.0; 3], 1000.0, SpatialFilter::default(), 256)
            .unwrap()
            .hits,
        rebuilt
            .nearest([0.0; 3], 1000.0, SpatialFilter::default(), 256)
            .unwrap()
            .hits
    );
    invariants(&index);
}
