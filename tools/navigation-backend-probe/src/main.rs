//! Backend feasibility only. No game SDK, engine capability or timing qualification.
use glam::{UVec3, Vec2, Vec3, Vec3A};
#[cfg(feature = "landmass")]
use landmass::FromAgentRadius;
use rerecast::{
    AreaType, ConfigBuilder, DetailNavmesh, HeightfieldBuilder, PolygonNavmesh, TriMesh,
};
use serde_json::{Value, json};
use std::time::Instant;
#[cfg(feature = "landmass")]
use std::{collections::HashMap, sync::Arc};

fn geometry(case: &str) -> TriMesh {
    let slope = match case {
        "ramp" => 0.25,
        "steep" => 2.0,
        _ => 0.0,
    };
    let mut mesh = TriMesh::default();
    for z in 0..=10 {
        for x in 0..=12 {
            mesh.vertices
                .push(Vec3A::new(x as f32, x as f32 * slope, z as f32));
        }
    }
    for z in 0..10 {
        for x in 0..12 {
            if (case == "hole" && (5..7).contains(&x) && (2..7).contains(&z))
                || (case == "barrier" && (5..7).contains(&x))
            {
                continue;
            }
            let a = z * 13 + x;
            mesh.indices.extend([
                UVec3::new(a, a + 13, a + 1),
                UVec3::new(a + 1, a + 13, a + 14),
            ]);
        }
    }
    assert!(mesh.indices.len() <= 240);
    mesh.area_types = vec![AreaType::NOT_WALKABLE; mesh.indices.len()];
    mesh
}

pub(crate) fn generate(case: &str) -> (PolygonNavmesh, DetailNavmesh) {
    let mut source = geometry(case);
    let aabb = source.compute_aabb().unwrap();
    let config = ConfigBuilder {
        aabb,
        agent_radius: 0.3,
        agent_height: 1.8,
        cell_size_fraction: 2.0,
        cell_height_fraction: 3.0,
        walkable_climb: 0.2,
        walkable_slope_angle: 45_f32.to_radians(),
        min_region_size: 0,
        merge_region_size: 0,
        ..Default::default()
    }
    .build();
    assert!((config.cell_size - 0.15).abs() < 1e-6);
    assert!((config.cell_height - 0.1).abs() < 1e-6);
    assert!(usize::from(config.width) * usize::from(config.height) <= 8192);
    source.mark_walkable_triangles(config.walkable_slope_angle);
    let mut field = HeightfieldBuilder {
        aabb,
        cell_size: config.cell_size,
        cell_height: config.cell_height,
    }
    .build()
    .unwrap();
    field
        .rasterize_triangles(&source, config.walkable_climb)
        .unwrap();
    field.filter_low_hanging_walkable_obstacles(config.walkable_climb);
    field.filter_ledge_spans(config.walkable_height, config.walkable_climb);
    field.filter_walkable_low_height_spans(config.walkable_height);
    let mut compact = field
        .into_compact(config.walkable_height, config.walkable_climb)
        .unwrap();
    compact.erode_walkable_area(config.walkable_radius);
    compact.build_distance_field();
    compact
        .build_regions(
            config.border_size,
            config.min_region_area,
            config.merge_region_area,
        )
        .unwrap();
    let contours = compact.build_contours(
        config.max_simplification_error,
        config.max_edge_len,
        config.contour_flags,
    );
    let mesh = contours
        .into_polygon_mesh(config.max_vertices_per_polygon)
        .unwrap();
    assert!(mesh.polygon_count() > 0 && mesh.polygon_count() <= 1024);
    let detail = DetailNavmesh::new(
        &mesh,
        &compact,
        config.detail_sample_dist,
        config.detail_sample_max_error,
    )
    .unwrap();
    (mesh, detail)
}

pub(crate) fn endpoints(case: &str) -> (Vec3, Vec3) {
    let slope = if case == "ramp" { 0.25 } else { 0.0 };
    (
        Vec3::new(1.5, 1.5 * slope, 4.0),
        Vec3::new(10.5, 10.5 * slope, 4.0),
    )
}

pub(crate) fn check_path(case: &str, start: Vec3, target: Vec3, path: &Option<Vec<[f32; 3]>>) {
    if case == "barrier" {
        assert!(path.is_none());
        return;
    }
    let path = path.as_ref().expect("route must exist");
    assert!(!path.is_empty());
    let mut prev = start;
    let mut length = 0.0;
    for point in path {
        let p = Vec3::from_array(*point);
        assert!(p.is_finite());
        length += prev.distance(p);
        if case == "ramp" {
            assert!((p.y - p.x * 0.25).abs() <= 0.25, "height {p:?}");
        }
        if case == "hole" {
            for i in 0..=100 {
                let sample = prev.lerp(p, i as f32 / 100.0);
                assert!(
                    !(sample.x > 5.0 && sample.x < 7.0 && sample.z > 2.0 && sample.z < 7.0),
                    "route crosses obstacle {sample:?}"
                );
            }
        }
        prev = p;
    }
    assert!(Vec2::new(prev.x, prev.z).distance(Vec2::new(target.x, target.z)) < 0.01);
    if case == "hole" {
        assert!(length > start.distance(target) && length < 20.0);
    }
    if case == "ramp" {
        assert!(prev.y > 2.0);
    }
}

#[cfg(feature = "landmass")]
fn landmass_world(mesh: &PolygonNavmesh) -> landmass::Archipelago<landmass::XYZ> {
    // Studio/Recast Y-up -> Landmass Z-up; reverse polygon order for XY winding.
    let vertices = mesh
        .vertices
        .iter()
        .map(|v| {
            let x = mesh.aabb.min.x + f32::from(v.x) * mesh.cell_size;
            let y = mesh.aabb.min.y + f32::from(v.y) * mesh.cell_height;
            let z = mesh.aabb.min.z + f32::from(v.z) * mesh.cell_size;
            glam30::Vec3::new(x, z, y)
        })
        .collect();
    let polygons: Vec<Vec<usize>> = mesh
        .polygons()
        .map(|p| {
            let mut ids: Vec<_> = p.map(usize::from).collect();
            ids.reverse();
            ids
        })
        .collect();
    let navigation = landmass::NavigationMesh::<landmass::XYZ> {
        vertices,
        polygon_type_indices: vec![0; polygons.len()],
        polygons,
        height_mesh: None,
    }
    .validate()
    .expect("landmass generated mesh validation");
    let mut world =
        landmass::Archipelago::new(landmass::ArchipelagoOptions::from_agent_radius(0.3));
    world.add_island(landmass::Island::new(
        landmass::Transform {
            translation: glam30::Vec3::ZERO,
            rotation: 0.0,
        },
        Arc::new(navigation),
    ));
    world.update(1.0 / 60.0);
    world
}

#[cfg(feature = "landmass")]
fn landmass_path(
    world: &landmass::Archipelago<landmass::XYZ>,
    start: Vec3,
    target: Vec3,
) -> Option<Vec<[f32; 3]>> {
    let distance = landmass::PointSampleDistance3d {
        horizontal_distance: 0.1,
        distance_above: 0.3,
        distance_below: 0.3,
        vertical_preference_ratio: 1.0,
        animation_link_max_vertical_distance: 0.3,
    };
    let a = world
        .sample_point(glam30::Vec3::new(start.x, start.z, start.y), &distance)
        .unwrap();
    let b = world
        .sample_point(glam30::Vec3::new(target.x, target.z, target.y), &distance)
        .unwrap();
    match world.find_path(
        &a,
        &b,
        &HashMap::new(),
        landmass::PermittedAnimationLinks::Kinds(Arc::new(Default::default())),
    ) {
        Ok(path) => Some(
            path.into_iter()
                .map(|p| match p {
                    landmass::PathStep::Waypoint(p) => [p.x, p.z, p.y],
                    _ => panic!("unexpected off-mesh link"),
                })
                .collect(),
        ),
        Err(landmass::FindPathError::NoPathFound) => None,
        Err(error) => panic!("query failed: {error:?}"),
    }
}

#[cfg(feature = "landmass")]
fn follow(world: &mut landmass::Archipelago<landmass::XYZ>) -> Value {
    let target = glam30::Vec3::new(10.5, 4.0, 0.1);
    let mut agent = landmass::Agent::create(
        glam30::Vec3::new(1.5, 4.0, 0.1),
        glam30::Vec3::ZERO,
        0.3,
        2.0,
        2.0,
    );
    agent.current_target = Some(target);
    agent.target_reached_condition = landmass::TargetReachedCondition::Distance(Some(0.1));
    let id = world.add_agent(agent);
    for _ in 0..1200 {
        world.update(1.0 / 60.0);
        let agent = world.get_agent_mut(id).unwrap();
        agent.velocity = *agent.get_desired_velocity();
        agent.position += agent.velocity / 60.0;
    }
    let agent = world.get_agent_mut(id).unwrap();
    assert!(
        agent.position.distance(target) < 0.15,
        "agent at {:?}",
        agent.position
    );
    let reached = agent.position.to_array();
    agent.current_target = Some(glam30::Vec3::new(1.5, 4.0, 0.1));
    world.update(1.0 / 60.0);
    assert!(world.get_agent(id).unwrap().get_desired_velocity().length() > 0.0);
    world.get_agent_mut(id).unwrap().current_target = None;
    world.update(1.0 / 60.0);
    assert_eq!(
        *world.get_agent(id).unwrap().get_desired_velocity(),
        glam30::Vec3::ZERO
    );
    json!({"reached":reached,"cancelledVelocity":[0,0,0]})
}

fn main() {
    let mut cases = Vec::new();
    let mut timings = Vec::new();
    for case in ["open", "hole", "barrier", "ramp"] {
        let began = Instant::now();
        let (mesh, _detail) = generate(case);
        let generation_ms = began.elapsed().as_secs_f64() * 1000.0;
        let polygons = mesh.polygon_count();
        let vertices = mesh.vertices.len();
        // Compare the generated topology and heights, not only its size.
        let generated = json!({
            "vertices": mesh.vertices.iter().map(|v|v.to_array()).collect::<Vec<_>>(),
            "polygons": mesh.polygons,
            "neighbors": mesh.polygon_neighbors,
            "areas": mesh.areas.iter().map(|a|a.0).collect::<Vec<_>>(),
            "detailVertices": _detail.vertices.iter().map(|v|v.to_array()).collect::<Vec<_>>(),
            "detailTriangles": _detail.triangles,
        });
        #[cfg(feature = "landmass")]
        let mut landmass = landmass_world(&mesh);
        #[cfg(feature = "polyanya")]
        let polyanya: polyanya::Mesh = polyanya::RecastFullMesh::new(mesh, _detail).into();
        let (start, target) = endpoints(case);
        let began = Instant::now();
        #[cfg(feature = "polyanya")]
        let poly_path = polyanya
            .path(Vec2::new(start.x, start.z), Vec2::new(target.x, target.z))
            .map(|path| {
                path.path_with_height(start, target, &polyanya)
                    .into_iter()
                    .map(|p| p.to_array())
                    .collect()
            });
        #[cfg(not(feature = "polyanya"))]
        let poly_path: Option<Vec<[f32; 3]>> = None;
        let poly_ms = began.elapsed().as_secs_f64() * 1000.0;
        #[cfg(feature = "polyanya")]
        check_path(case, start, target, &poly_path);
        let began = Instant::now();
        #[cfg(feature = "landmass")]
        let land_path = landmass_path(&landmass, start, target);
        #[cfg(not(feature = "landmass"))]
        let land_path: Option<Vec<[f32; 3]>> = None;
        let land_ms = began.elapsed().as_secs_f64() * 1000.0;
        #[cfg(feature = "landmass")]
        check_path(case, start, target, &land_path);
        #[cfg(feature = "landmass")]
        let agent = if case == "open" || case == "hole" {
            follow(&mut landmass)
        } else {
            Value::Null
        };
        #[cfg(not(feature = "landmass"))]
        let agent = Value::Null;
        cases.push(json!({"case":case,"vertices":vertices,"polygons":polygons,"generated":generated,"polyanya":poly_path,"landmass":land_path,"agent":agent}));
        timings.push(json!({"case":case,"generationMs":generation_ms,"polyanyaQueryMs":if cfg!(feature="polyanya"){Some(poly_ms)}else{None},"landmassQueryMs":if cfg!(feature="landmass"){Some(land_ms)}else{None}}));
    }
    let mut steep = geometry("steep");
    steep.mark_walkable_triangles(45_f32.to_radians());
    assert!(
        steep
            .area_types
            .iter()
            .all(|v| *v == AreaType::NOT_WALKABLE)
    );
    println!(
        "{}",
        json!({"status":"PASS","qualification":"NOT_RUN","cases":cases,"steepRejected":true,"timings":timings})
    );
}
