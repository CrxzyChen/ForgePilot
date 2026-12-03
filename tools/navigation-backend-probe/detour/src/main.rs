//! FFI stays inside the dependency. All handles in this probe are private.
#[allow(dead_code, unused_variables)]
#[path = "../../src/main.rs"]
mod fixtures;
use recastnavigation_rs::{XError, detour::*};
use rerecast::PolygonNavmesh;
use serde_json::{Value, json};

fn load(mesh: &PolygonNavmesh, detail: &rerecast::DetailNavmesh) -> DtNavMesh {
    let vertices: Vec<_> = mesh.vertices.iter().map(|v| v.to_array()).collect();
    let nvp = usize::from(mesh.max_vertices_per_polygon);
    let mut polygons = Vec::new();
    for (p, n) in mesh
        .polygons
        .chunks(nvp)
        .zip(mesh.polygon_neighbors.chunks(nvp))
    {
        polygons.extend_from_slice(p);
        polygons.extend_from_slice(n);
    }
    let flags = vec![1_u16; mesh.polygon_count()];
    let areas = vec![0_u8; mesh.polygon_count()];
    let detail_meshes: Vec<_> = detail
        .meshes
        .iter()
        .map(|m| {
            [
                m.base_vertex_index,
                u32::from(m.vertex_count),
                m.base_triangle_index,
                u32::from(m.triangle_count),
            ]
        })
        .collect();
    let detail_verts: Vec<_> = detail.vertices.iter().map(|v| v.to_array()).collect();
    let detail_tris: Vec<_> = detail
        .triangles
        .iter()
        .zip(&detail.triangle_flags)
        .map(|(t, f)| [t[0], t[1], t[2], *f])
        .collect();
    let mut params = DtNavMeshCreateParams {
        detail_meshes: Some(&detail_meshes),
        detail_verts: Some(&detail_verts),
        detail_tris: Some(&detail_tris),
        verts: Some(&vertices),
        polys: Some(&polygons),
        poly_flags: Some(&flags),
        poly_areas: Some(&areas),
        nvp,
        bmin: mesh.aabb.min.to_array(),
        bmax: mesh.aabb.max.to_array(),
        walkable_height: 1.8,
        walkable_radius: 0.3,
        walkable_climb: 0.2,
        cs: mesh.cell_size,
        ch: mesh.cell_height,
        build_bv_tree: true,
        ..Default::default()
    };
    eprintln!(
        "creating data vertices={} polygons={} detail={}",
        vertices.len(),
        flags.len(),
        detail_meshes.len()
    );
    let data = dt_create_nav_mesh_data(&mut params).unwrap();
    eprintln!("loading data bytes={}", data.len());
    let nav = DtNavMesh::with_data(data).unwrap();
    eprintln!("loaded");
    nav
}

fn path(
    query: &DtNavMeshQuery,
    start: &[f32; 3],
    end: &[f32; 3],
    corridor: &[DtPolyRef],
    target: DtPolyRef,
) -> Option<Vec<[f32; 3]>> {
    if corridor.last() != Some(&target) {
        return None;
    }
    let mut result = [[0.0; 3]; 128];
    let count = query
        .find_straight_path(start, end, corridor, &mut result, None, None, 0)
        .unwrap();
    Some(result[..count].to_vec())
}

fn main() {
    let mut results = Vec::new();
    for case in ["open", "hole", "barrier", "ramp"] {
        eprintln!("case={case}");
        let (source, detail) = fixtures::generate(case);
        let nav = load(&source, &detail);
        // Mesh and filter outlive every query, including its in-progress state.
        let filter = DtQueryFilter::default();
        let mut query = DtNavMeshQuery::with_mesh(&nav, 128).unwrap();
        let (start, end) = fixtures::endpoints(case);
        eprintln!("query created");
        let (a, ap) = query
            .find_nearest_poly_1(&start.to_array(), &[0.1, 0.3, 0.1], &filter)
            .unwrap();
        let (b, bp) = query
            .find_nearest_poly_1(&end.to_array(), &[0.1, 0.3, 0.1], &filter)
            .unwrap();
        assert_ne!(a, DtPolyRef::default());
        assert_ne!(b, DtPolyRef::default());
        eprintln!("sampled");
        let mut blocking = [DtPolyRef::default(); 128];
        let n = query
            .find_path(a, b, &ap, &bp, &filter, &mut blocking)
            .unwrap();
        let blocking = &blocking[..n];
        eprintln!("blocking count={n}");
        let direct = path(&query, &ap, &bp, blocking, b);
        fixtures::check_path(case, start, end, &direct);
        let initial = query.init_sliced_find_path(a, b, &ap, &bp, &filter, false);
        assert!(initial.is_ok() || matches!(initial, Err(XError::InProgress)));
        let mut steps = 0;
        if matches!(initial, Err(XError::InProgress)) {
            loop {
                steps += 1;
                assert!(steps <= 128);
                match query.update_sliced_find_path(2) {
                    Ok(done) => {
                        assert!(done <= 2);
                        break;
                    }
                    Err(XError::InProgress) => {}
                    Err(e) => panic!("sliced query: {e:?}"),
                }
            }
        }
        let mut corridor = [DtPolyRef::default(); 128];
        let n = query.finalize_sliced_find_path(&mut corridor).unwrap();
        assert_eq!(&corridor[..n], blocking);
        let sliced = path(&query, &ap, &bp, &corridor[..n], b);
        assert_eq!(sliced, direct);
        let mut limited = Value::Null;
        let mut restart = Value::Null;
        if case == "hole" {
            assert!(steps > 1);
            assert!(matches!(
                DtNavMeshQuery::with_mesh(&nav, 1),
                Err(XError::InvalidParam)
            ));
            let limited_query = DtNavMeshQuery::with_mesh(&nav, 4).unwrap();
            let mut partial = [DtPolyRef::default(); 128];
            let (status, n) = limited_query.find_path_status(a, b, &ap, &bp, &filter, &mut partial);
            assert!(
                status.out_of_nodes(),
                "expected node budget flag: {status:?}"
            );
            assert_ne!(partial[..n].last(), Some(&b));
            limited = json!({"oneNode":"rejected","statusBits":status.0,"outOfNodes":status.out_of_nodes(),"complete":false});
            let old = query.init_sliced_find_path(a, b, &ap, &bp, &filter, false);
            assert!(matches!(old, Err(XError::InProgress)));
            let new_target = [2.0, ap[1], 4.0];
            let (c, cp) = query
                .find_nearest_poly_1(&new_target, &[0.1, 0.3, 0.1], &filter)
                .unwrap();
            let state = query.init_sliced_find_path(a, c, &ap, &cp, &filter, false);
            assert!(state.is_ok() || matches!(state, Err(XError::InProgress)));
            for i in 0..128 {
                match query.update_sliced_find_path(2) {
                    Ok(_) => break,
                    Err(XError::InProgress) => assert!(i < 127),
                    Err(e) => panic!("restart query: {e:?}"),
                }
            }
            let n = query.finalize_sliced_find_path(&mut corridor).unwrap();
            let new_path = path(&query, &ap, &cp, &corridor[..n], c).unwrap();
            assert!((new_path.last().unwrap()[0] - 2.0).abs() < 0.01);
            restart = json!({"path":new_path});
        }
        results.push(
            json!({"case":case,"path":sliced,"steps":steps,"nodeBudget":limited,"restart":restart}),
        );
    }
    println!(
        "{}",
        json!({"status":"PASS","qualification":"NOT_RUN","results":results,"limitation":"Local binding preserves status details and rejects undersized pools; SDK, physical following and performance qualification remain pending"})
    );
}
