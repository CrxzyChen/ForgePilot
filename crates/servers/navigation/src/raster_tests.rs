use super::*;
use crate::{Filter, Geometry, State, World};
use glam::UVec3;
use rerecast::{Aabb3d, AreaType, ConfigBuilder};

fn source() -> TriMesh {
    let mut vertices = Vec::new();
    let mut indices = Vec::new();
    for z in 0..=32 {
        for x in 0..=32 {
            vertices.push(Vec3A::new(x as f32, 2.0, z as f32));
        }
    }
    for z in 0..32 {
        for x in 0..32 {
            let a = z * 33 + x;
            indices.extend([
                UVec3::new(a, a + 33, a + 1),
                UVec3::new(a + 1, a + 33, a + 34),
            ]);
        }
    }
    // Another floor exercises merged spans and vertical clearance.
    let a = vertices.len() as u32;
    vertices.extend([
        Vec3A::new(6., 6., 6.),
        Vec3A::new(6., 6., 10.),
        Vec3A::new(10., 6., 6.),
        Vec3A::new(10., 6., 10.),
    ]);
    indices.extend([UVec3::new(a, a + 1, a + 2), UVec3::new(a + 2, a + 1, a + 3)]);
    let area_types = vec![AreaType(1); indices.len()];
    TriMesh {
        vertices,
        indices,
        area_types,
    }
}
fn config() -> Config {
    ConfigBuilder {
        aabb: Aabb3d {
            min: Vec3A::new(0., -4., 0.).into(),
            max: Vec3A::new(32., 12., 32.).into(),
        },
        agent_radius: 0.3,
        agent_height: 1.8,
        cell_size_fraction: 1.2,
        cell_height_fraction: 3.,
        walkable_climb: 0.2,
        ..Default::default()
    }
    .build()
}
fn signature(field: &Heightfield) -> Vec<Vec<(u16, u16, u8)>> {
    field
        .spans
        .iter()
        .map(|head| {
            let mut key = *head;
            let mut spans = Vec::new();
            while let Some(k) = key {
                let span = &field.allocated_spans[k];
                spans.push((span.min, span.max, span.area.0));
                key = span.next;
            }
            spans
        })
        .collect()
}
fn equal_to_full(result: &Rasterized, source: &TriMesh, config: &Config) {
    let full = build(source, config, None).unwrap();
    assert_eq!(signature(&result.field), signature(&full.field));
    let filtered = |mut field: Heightfield| {
        field.filter_low_hanging_walkable_obstacles(config.walkable_climb);
        field.filter_ledge_spans(config.walkable_height, config.walkable_climb);
        field.filter_walkable_low_height_spans(config.walkable_height);
        format!(
            "{:?}",
            field
                .into_compact(config.walkable_height, config.walkable_climb)
                .unwrap()
        )
    };
    assert_eq!(filtered(result.field.clone()), filtered(full.field));
}

#[test]
fn local_revisions_preserve_full_columns_filters_and_multiple_floors() {
    let mut source = source();
    let config = config();
    let first = build(&source, &config, None).unwrap();
    let mut cache = Cache::retain(&first.field, source.clone(), config.walkable_climb).unwrap();
    for step in 0..20 {
        let x = 2 + (step * 7) % 27;
        let z = 2 + (step * 11) % 27;
        source.vertices[z * 33 + x].y = 1. + step as f32 * 0.025;
        source.area_types[(z * 32 + x) * 2] = AreaType(2 + (step % 3) as u8);
        let result = build(&source, &config, Some(&cache)).unwrap();
        assert!(result.partial);
        assert!(result.triangles < source.indices.len() / 4);
        equal_to_full(&result, &source, &config);
        cache = Cache::retain(&result.field, source.clone(), config.walkable_climb).unwrap();
    }
    // A local upper-floor edit must retain the lower floor and vice versa.
    source.vertices[1089].y -= 0.2;
    let result = build(&source, &config, Some(&cache)).unwrap();
    assert!(result.partial);
    equal_to_full(&result, &source, &config);
}

#[test]
fn edge_and_horizontal_edits_include_old_and_new_footprints() {
    let mut source = source();
    let config = config();
    let first = build(&source, &config, None).unwrap();
    let cache = Cache::retain(&first.field, source.clone(), config.walkable_climb).unwrap();
    source.vertices[0] = Vec3A::new(0.25, 1.7, 0.25);
    source.vertices[34].x += 0.2;
    source.indices.swap(0, 3);
    source.area_types[3] = AreaType(4);
    let result = build(&source, &config, Some(&cache)).unwrap();
    assert!(result.partial);
    equal_to_full(&result, &source, &config);
}

#[test]
fn incompatible_grid_large_edits_and_cache_capacity_use_full_rasterization() {
    let mut source = source();
    let config = config();
    let first = build(&source, &config, None).unwrap();
    let cache = Cache::retain(&first.field, source.clone(), config.walkable_climb).unwrap();
    let mut changed = config.clone();
    changed.aabb.min.y -= 1.;
    assert!(!build(&source, &changed, Some(&cache)).unwrap().partial);
    for vertex in &mut source.vertices {
        vertex.y += 0.1;
    }
    assert!(!build(&source, &config, Some(&cache)).unwrap().partial);
    let mut oversized = first.field;
    oversized
        .allocated_spans
        .reserve(CACHE_BYTES / (2 * std::mem::size_of::<rerecast::Span>()));
    assert!(Cache::retain(&oversized, source, config.walkable_climb).is_none());
}

#[test]
fn admitted_hundred_thousand_cell_surface_keeps_bounded_reuse() {
    let mut source = source();
    for v in &mut source.vertices {
        v.x *= 5.;
        v.z *= 5.;
    }
    let mut config = config();
    config.cell_size = 0.5;
    config.aabb.max.x = 160.;
    config.aabb.max.z = 160.;
    let first = build(&source, &config, None).unwrap();
    println!(
        "large_grid cells={} span_capacity={} span_size={}",
        first.field.spans.len(),
        first.field.allocated_spans.capacity(),
        std::mem::size_of::<rerecast::Span>()
    );
    let cache = Cache::retain(&first.field, source.clone(), config.walkable_climb)
        .expect("admitted single-layer surface must fit 8MiB reuse budget");
    source.vertices[16 * 33 + 16].y -= 0.5;
    let result = build(&source, &config, Some(&cache)).unwrap();
    assert!(result.partial && result.triangles < source.indices.len() / 10);
    equal_to_full(&result, &source, &config);
}

fn geometry(source: &TriMesh) -> Geometry {
    Geometry {
        vertices: source.vertices.iter().map(|p| p.to_array()).collect(),
        triangles: source.indices.iter().map(|t| t.to_array()).collect(),
        areas: source.area_types.iter().map(|a| a.0).collect(),
    }
}
fn query(world: &mut World) -> State {
    let token = world
        .request("actor:test", [2., 2., 8.], [30., 2., 8.], Filter::default())
        .unwrap();
    for _ in 0..128 {
        world.advance(64).unwrap();
        let state = world.observe(&token).unwrap().state;
        if !matches!(state, State::Queued | State::Searching) {
            return state;
        }
    }
    panic!("bounded query did not finish")
}

#[test]
fn partial_navigation_matches_fresh_paths_and_failed_revision_preserves_live_state() {
    let mut source = source();
    source.vertices[0].y = 0.; // Preserve the source's vertical grid origin during local edits.
    let config = crate::Config {
        cell_size: 0.25,
        ..Default::default()
    };
    let make = |source: &TriMesh| {
        World::new(
            "navigation:test".into(),
            &geometry(source),
            config,
            vec!["actor:test".into()],
        )
        .unwrap()
    };
    let mut world = make(&source);
    assert!(matches!(query(&mut world), State::Ready { .. }));
    source.vertices[8 * 33 + 16].y = 1.;
    let before = world.work();
    assert!(world.replace_geometry(&geometry(&source), config).unwrap());
    assert_eq!(world.work().partial_source_rasterizations, 1);
    assert!(world.work().source_triangles_rasterized - before.source_triangles_rasterized < 200);
    let expected = query(&mut make(&source));
    assert!(matches!(expected, State::Ready { .. }));
    assert_eq!(query(&mut world), expected);
    let before = (
        world.revision(),
        world.source_hash().to_owned(),
        world.work(),
    );
    let mut invalid = geometry(&source);
    invalid.vertices[10][1] = f32::NAN;
    assert_eq!(
        world.replace_geometry(&invalid, config).unwrap_err().code,
        "NAV_SOURCE_INVALID"
    );
    assert_eq!(
        (
            world.revision(),
            world.source_hash().to_owned(),
            world.work()
        ),
        before
    );
    assert_eq!(query(&mut world), expected);
    // Failure after candidate raster/filter preparation must also be atomic.
    let before = (
        world.revision(),
        world.source_hash().to_owned(),
        world.work(),
    );
    let impossible = crate::Config {
        radius: 40.,
        ..config
    };
    assert_eq!(
        world
            .replace_geometry(&geometry(&source), impossible)
            .unwrap_err()
            .code,
        "NAV_CONFIG_INVALID"
    );
    assert_eq!(
        (
            world.revision(),
            world.source_hash().to_owned(),
            world.work()
        ),
        before
    );
    assert_eq!(query(&mut world), expected);
    let before = (
        world.revision(),
        world.source_hash().to_owned(),
        world.work(),
    );
    let no_surface = crate::Config {
        radius: 20.,
        cell_size: 4.,
        ..config
    };
    assert_eq!(
        world
            .replace_geometry(&geometry(&source), no_surface)
            .unwrap_err()
            .code,
        "NAV_NO_WALKABLE_SURFACE"
    );
    assert_eq!(
        (
            world.revision(),
            world.source_hash().to_owned(),
            world.work()
        ),
        before
    );
    assert_eq!(query(&mut world), expected);
    assert!(!world.replace_geometry(&geometry(&source), config).unwrap());
    assert_eq!(world.work().partial_source_rasterizations, 1);
}

#[test]
fn rebuild_observation_preserves_results_and_balances_failed_stages() {
    let mut source = source();
    source.vertices[0].y = 0.;
    let config = crate::Config {
        cell_size: 0.25,
        ..Default::default()
    };
    let make = || {
        World::new(
            "navigation:test".into(),
            &geometry(&source),
            config,
            vec!["actor:test".into()],
        )
        .unwrap()
    };
    let mut observed_world = make();
    let mut ordinary_world = make();
    source.vertices[8 * 33 + 16].y = 1.;
    let mut events = Vec::new();
    observed_world
        .replace_geometry_replan_observed(&geometry(&source), config, &[], &[], &mut |name| {
            events.push(name)
        })
        .unwrap();
    ordinary_world
        .replace_geometry(&geometry(&source), config)
        .unwrap();
    assert_eq!(observed_world.source_hash(), ordinary_world.source_hash());
    assert_eq!(observed_world.work(), ordinary_world.work());
    assert_eq!(query(&mut observed_world), query(&mut ordinary_world));
    assert!(events.contains(&"+navigationLedges"));
    assert!(events.contains(&"-navigationDetourLoad"));
    assert!(
        events
            .chunks_exact(2)
            .all(|pair| pair[0][1..] == pair[1][1..]
                && pair[0].starts_with('+')
                && pair[1].starts_with('-'))
    );
    assert_eq!(events.len() % 2, 0);
    let before = (observed_world.revision(), observed_world.work());
    let mut invalid = geometry(&source);
    invalid.vertices[10][1] = f32::NAN;
    events.clear();
    let token = observed_world.agents["actor:test"]
        .task
        .as_ref()
        .unwrap()
        .token
        .clone();
    observed_world.cancel(&token).unwrap();
    assert_eq!(
        observed_world
            .replace_geometry_replan_observed(&invalid, config, &[], &[], &mut |name| events
                .push(name))
            .unwrap_err()
            .code,
        "NAV_SOURCE_INVALID"
    );
    assert_eq!(events, ["+navigationAdmission", "-navigationAdmission"]);
    assert_eq!((observed_world.revision(), observed_world.work()), before);
}

#[test]
fn incremental_compaction_matches_full_across_halos_layers_areas_and_configuration() {
    for scale in [1.0, 0.4] {
        let mut source = source();
        let mut config = config();
        config.cell_size *= scale;
        let mut raster = build(&source, &config, None).unwrap();
        let mut compact = crate::compact::build(
            raster.field.clone(),
            &config,
            None,
            false,
            None,
            &mut |_| {},
        )
        .unwrap();
        let mut cache =
            Cache::retain(&raster.field, source.clone(), config.walkable_climb).unwrap();
        let mut incremental = 0;
        for step in 0..32 {
            let x = (step * 7) % 33;
            let z = (step * 11) % 33;
            source.vertices[z * 33 + x].y = 1. + step as f32 * 0.02;
            if step == 4 {
                source.vertices[34].x += 0.2;
            }
            if step == 6 {
                source.indices.swap(0, 3);
            }
            if step == 8 {
                source.area_types[100] = AreaType::NOT_WALKABLE;
            }
            if step == 9 {
                source.area_types[100] = AreaType(3);
            }
            if step == 12 {
                for v in &mut source.vertices[1089..] {
                    v.y = 2.;
                }
            }
            if step == 13 {
                for v in &mut source.vertices[1089..] {
                    v.y = 6.;
                }
            }
            if step == 16 {
                config.walkable_height += 1;
            }
            if step == 24 {
                for v in &mut source.vertices {
                    v.y += 0.1;
                }
            }
            raster = build(&source, &config, Some(&cache)).unwrap();
            let mut stages = Vec::new();
            let next = crate::compact::build(
                raster.field.clone(),
                &config,
                Some(&compact),
                raster.partial,
                raster.dirty,
                &mut |s| stages.push(s),
            )
            .unwrap();
            let full_raster = build(&source, &config, None).unwrap();
            let full =
                crate::compact::build(full_raster.field, &config, None, false, None, &mut |_| {})
                    .unwrap();
            assert_eq!(
                format!("{next:?}"),
                format!("{full:?}"),
                "scale={scale}, revision={step}"
            );
            if stages.contains(&"+navigationCompactMerge") {
                incremental += 1;
            }
            if step == 16 || step == 24 {
                assert!(!stages.contains(&"+navigationCompactMerge"));
            }
            cache = Cache::retain(&raster.field, source.clone(), config.walkable_climb).unwrap();
            compact = next;
        }
        assert!(
            incremental >= 20,
            "Must exercise actual local reuse: {incremental}"
        );
        let same = build(&source, &config, Some(&cache)).unwrap();
        let mut stages = Vec::new();
        let next = crate::compact::build(
            same.field,
            &config,
            Some(&compact),
            same.partial,
            same.dirty,
            &mut |s| stages.push(s),
        )
        .unwrap();
        assert_eq!(
            stages,
            ["+navigationCompactReuse", "-navigationCompactReuse"]
        );
        assert_eq!(format!("{next:?}"), format!("{compact:?}"));
    }
}
