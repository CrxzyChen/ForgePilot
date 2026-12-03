use crate::{Config, Error, Geometry, Obstacle, Result};
use glam::{UVec3, Vec2, Vec3A};
use recastnavigation_rs::detour::*;
use rerecast::{AreaType, CompactHeightfield, ConfigBuilder, ConvexVolume, DetailNavmesh, TriMesh};
use sha2::{Digest, Sha256};

pub(crate) struct Prepared {
    source: TriMesh,
    config: rerecast::Config,
    pub hash: String,
    surface: Option<crate::surface_geometry::Heights>,
}

pub(crate) fn prepare(geometry: &Geometry, config: Config) -> Result<Prepared> {
    prepare_with_budget(geometry, config, false)
}

pub(crate) fn prepare_with_budget(
    geometry: &Geometry,
    config: Config,
    derived_surface: bool,
) -> Result<Prepared> {
    // Authored sources retain their admission limit. Only the resident terrain
    // constructor admits a bounded, once-subdivided derivative of that source.
    let (vertices, triangles) = if derived_surface {
        (16_384, 32_768)
    } else {
        (4096, 8192)
    };
    if geometry.vertices.len() < 3
        || geometry.vertices.len() > vertices
        || geometry.triangles.is_empty()
        || geometry.triangles.len() > triangles
        || (!geometry.areas.is_empty() && geometry.areas.len() != geometry.triangles.len())
    {
        return Err(Error::new("NAV_SOURCE_LIMIT"));
    }
    if geometry
        .vertices
        .iter()
        .flatten()
        .any(|v| !v.is_finite() || v.abs() > 100_000.0)
        || geometry.areas.iter().any(|v| !(1..=15).contains(v))
    {
        return Err(Error::new("NAV_SOURCE_INVALID"));
    }
    let values = [
        config.radius,
        config.height,
        config.cell_size,
        config.cell_height,
        config.climb,
        config.slope_degrees,
    ];
    if values.iter().any(|v| !v.is_finite())
        || !(0.05..=10.0).contains(&config.cell_size)
        || !(0.05..=10.0).contains(&config.cell_height)
        || !(config.cell_size..=100.0).contains(&config.radius)
        || !(3.0 * config.cell_height..=1000.0).contains(&config.height)
        || !(0.0..=config.height).contains(&config.climb)
        || !(0.0..=85.0).contains(&config.slope_degrees)
    {
        return Err(Error::new("NAV_CONFIG_INVALID"));
    }
    let vertices: Vec<_> = geometry
        .vertices
        .iter()
        .copied()
        .map(Vec3A::from_array)
        .collect();
    let mut raster_work = 0_u64;
    for [a, b, c] in &geometry.triangles {
        let (Some(a), Some(b), Some(c)) = (
            vertices.get(*a as usize),
            vertices.get(*b as usize),
            vertices.get(*c as usize),
        ) else {
            return Err(Error::new("NAV_SOURCE_INDEX"));
        };
        if (*b - *a).cross(*c - *a).length_squared() <= 1e-12 {
            return Err(Error::new("NAV_SOURCE_DEGENERATE"));
        }
        let extent = a.max(*b).max(*c) - a.min(*b).min(*c);
        raster_work += (extent.x / config.cell_size + 2.0).ceil() as u64
            * (extent.z / config.cell_size + 2.0).ceil() as u64;
        if raster_work > 16_777_216 {
            return Err(Error::new("NAV_RASTER_BUDGET"));
        }
    }
    let mut source = TriMesh {
        vertices,
        indices: geometry
            .triangles
            .iter()
            .copied()
            .map(UVec3::from_array)
            .collect(),
        area_types: vec![AreaType::NOT_WALKABLE; geometry.triangles.len()],
    };
    let aabb = source
        .compute_aabb()
        .ok_or_else(|| Error::new("NAV_SOURCE_INVALID"))?;
    let size = aabb.max - aabb.min;
    let width = (size.x / config.cell_size + 0.5).floor();
    let depth = (size.z / config.cell_size + 0.5).floor();
    if width < 4.0
        || depth < 4.0
        || width > 65535.0
        || depth > 65535.0
        || width * depth > 262_144.0
        || size.y / config.cell_height > 65500.0
    {
        return Err(Error::new("NAV_GRID_BUDGET"));
    }
    let mut backend = ConfigBuilder {
        aabb,
        agent_radius: config.radius,
        agent_height: config.height,
        cell_size_fraction: config.radius / config.cell_size,
        cell_height_fraction: config.radius / config.cell_height,
        walkable_climb: config.climb,
        walkable_slope_angle: config.slope_degrees.to_radians(),
        min_region_size: 0,
        merge_region_size: 0,
        ..Default::default()
    }
    .build();
    // The selected backend squares this u16 during contour tessellation.
    // Reject unsupported derived values before entering the solver.
    if backend
        .max_edge_len
        .checked_mul(backend.max_edge_len)
        .is_none()
    {
        return Err(Error::new("NAV_CONFIG_INVALID"));
    }
    // This engine builds one complete mesh, not a padded tile. The builder's
    // default reserves radius + 3 cells for tile stitching, which must not cut
    // away the interior of our source bounds. Radius erosion below still owns
    // physical edge clearance.
    backend.border_size = 0;
    source.mark_walkable_triangles(backend.walkable_slope_angle);
    for (i, area) in source.area_types.iter_mut().enumerate() {
        if *area != AreaType::NOT_WALKABLE {
            *area = AreaType(geometry.areas.get(i).copied().unwrap_or(1));
        }
    }
    if source
        .area_types
        .iter()
        .all(|v| *v == AreaType::NOT_WALKABLE)
    {
        return Err(Error::new("NAV_NO_WALKABLE_SURFACE"));
    }
    let surface = if derived_surface {
        Some(crate::surface_geometry::Heights::new(
            &source,
            config.cell_size,
        )?)
    } else {
        None
    };
    // Versioned typed bytes avoid serializing all source numbers to JSON on
    // every terrain revision. Length prefixes and fixed LE scalars preserve
    // complete source/config identity; this is not a partial dirty hash.
    let mut bytes = Vec::with_capacity(
        160 + geometry.vertices.len() * 12 + geometry.triangles.len() * 12 + geometry.areas.len(),
    );
    bytes.extend_from_slice(b"native-navigation-cook/10-bounded24-surface\0");
    bytes.push(u8::from(derived_surface));
    for value in values {
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes.extend_from_slice(&(geometry.vertices.len() as u64).to_le_bytes());
    for vertex in &geometry.vertices {
        for value in vertex {
            bytes.extend_from_slice(&value.to_le_bytes());
        }
    }
    bytes.extend_from_slice(&(geometry.triangles.len() as u64).to_le_bytes());
    for triangle in &geometry.triangles {
        for value in triangle {
            bytes.extend_from_slice(&value.to_le_bytes());
        }
    }
    bytes.extend_from_slice(&(geometry.areas.len() as u64).to_le_bytes());
    bytes.extend_from_slice(&geometry.areas);
    Ok(Prepared {
        source,
        config: backend,
        hash: format!("{:x}", Sha256::digest(bytes)),
        surface,
    })
}

#[derive(Debug)]
pub(crate) struct Base {
    pub compact: CompactHeightfield,
    pub config: rerecast::Config,
    pub(crate) surface: Option<crate::surface_geometry::Heights>,
    source: Option<crate::raster::Cache>,
    pub rasterized_triangles: usize,
    pub partial_rasterization: bool,
}
pub(crate) fn prepare_base(
    prepared: Prepared,
    previous: Option<&Base>,
    observed: &mut dyn FnMut(&'static str),
) -> Result<Base> {
    let Prepared {
        source,
        config,
        surface,
        ..
    } = prepared;
    let crate::raster::Rasterized {
        field,
        triangles,
        partial,
        dirty,
    } = observed!(observed, "navigationRaster", || crate::raster::build(
        &source,
        &config,
        previous.and_then(|base| base.source.as_ref()),
    ))?;
    let source = observed!(observed, "navigationCacheRetain", || {
        crate::raster::Cache::retain(&field, source, config.walkable_climb)
    });
    let compact = crate::compact::build(
        field,
        &config,
        previous.map(|base| &base.compact),
        partial,
        dirty,
        observed,
    )?;
    Ok(Base {
        compact,
        config,
        surface,
        source,
        rasterized_triangles: triangles,
        partial_rasterization: partial,
    })
}

pub(crate) fn cook(
    base: &Base,
    settings: Config,
    obstacles: &[Obstacle],
    observed: &mut dyn FnMut(&'static str),
) -> Result<DtNavMesh> {
    let config = &base.config;
    let mut compact = observed!(observed, "navigationCompactClone", || base.compact.clone());
    observed!(observed, "navigationObstacles", || {
        for obstacle in obstacles {
            let [x0, y0, z0] = obstacle.min;
            let [x1, y1, z1] = obstacle.max;
            // The backend marks cell centers. Expand half a cell so every cell
            // intersecting the box is removed before agent-radius erosion; otherwise
            // raster alignment can leave a path corner inside physical clearance.
            let half_cell = config.cell_size * 0.5;
            let (x0, x1, z0, z1) = (
                x0 - half_cell,
                x1 + half_cell,
                z0 - half_cell,
                z1 + half_cell,
            );
            compact.mark_convex_poly_area(&ConvexVolume {
                vertices: vec![
                    Vec2::new(x0, z0),
                    Vec2::new(x1, z0),
                    Vec2::new(x1, z1),
                    Vec2::new(x0, z1),
                ],
                min_y: y0 - settings.height,
                max_y: y1,
                area: AreaType::NOT_WALKABLE,
            });
        }
    });
    observed!(observed, "navigationErosion", || compact
        .erode_walkable_area(config.walkable_radius));
    observed!(observed, "navigationRegions", || {
        crate::region_partition::build(&mut compact)
    })?;
    let mut contours = observed!(observed, "navigationContours", || compact.build_contours(
        config.max_simplification_error,
        config.max_edge_len,
        config.contour_flags,
    ));
    observed!(observed, "navigationContourHoles", || {
        crate::contour_holes::join(&mut contours)
    })?;
    let mesh = observed!(observed, "navigationPolygons", || contours
        .into_polygon_mesh(config.max_vertices_per_polygon))
    .map_err(|_| Error::new("NAV_BUILD_FAILED"))?;
    if mesh.polygon_count() == 0 {
        return Err(Error::new("NAV_NO_WALKABLE_SURFACE"));
    }
    if mesh.polygon_count() > 4096 {
        return Err(Error::new("NAV_POLYGON_BUDGET"));
    }
    let detail = observed!(observed, "navigationDetail", || DetailNavmesh::new(
        &mesh,
        &compact,
        config.detail_sample_dist,
        config.detail_sample_max_error,
    ))
    .map_err(|_| Error::new("NAV_BUILD_FAILED"))?;
    let mut vertices: Vec<_> = mesh.vertices.iter().map(|v| v.to_array()).collect();
    observed!(observed, "navigationVertexProjection", || -> Result<()> {
        if let Some(surface) = &base.surface {
            for v in &mut vertices {
                let p = [
                    mesh.aabb.min.x + f32::from(v[0]) * mesh.cell_size,
                    mesh.aabb.min.y + f32::from(v[1]) * mesh.cell_height,
                    mesh.aabb.min.z + f32::from(v[2]) * mesh.cell_size,
                ];
                let height = surface.sample(p)?;
                let y = ((height - mesh.aabb.min.y) / mesh.cell_height).round();
                if !(0.0..=65535.0).contains(&y) {
                    return Err(Error::new("NAV_SURFACE_PROJECTION"));
                }
                v[1] = y as u16;
            }
        }
        Ok(())
    })?;
    let nvp = usize::from(mesh.max_vertices_per_polygon);
    let mut polygons = Vec::with_capacity(mesh.polygons.len() * 2);
    for (p, n) in mesh
        .polygons
        .chunks(nvp)
        .zip(mesh.polygon_neighbors.chunks(nvp))
    {
        polygons.extend_from_slice(p);
        polygons.extend_from_slice(n);
    }
    let areas: Vec<_> = mesh.areas.iter().map(|a| a.0).collect();
    if areas.iter().any(|a| !(1..=15).contains(a)) {
        return Err(Error::new("NAV_AREA_INVALID"));
    }
    let flags: Vec<_> = areas.iter().map(|a| 1_u16 << (a - 1)).collect();
    let details: Vec<_> = detail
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
    let mut detail_vertices: Vec<_> = detail.vertices.iter().map(|v| v.to_array()).collect();
    observed!(observed, "navigationDetailProjection", || -> Result<()> {
        if let Some(surface) = &base.surface {
            for p in &mut detail_vertices {
                p[1] = surface.sample(*p)?;
            }
        }
        Ok(())
    })?;
    let detail_triangles: Vec<_> = detail
        .triangles
        .iter()
        .zip(&detail.triangle_flags)
        .map(|(t, f)| [t[0], t[1], t[2], *f])
        .collect();
    let mut params = DtNavMeshCreateParams {
        verts: Some(&vertices),
        polys: Some(&polygons),
        poly_flags: Some(&flags),
        poly_areas: Some(&areas),
        nvp,
        detail_meshes: Some(&details),
        detail_verts: Some(&detail_vertices),
        detail_tris: Some(&detail_triangles),
        bmin: mesh.aabb.min.to_array(),
        bmax: mesh.aabb.max.to_array(),
        walkable_height: settings.height,
        walkable_radius: settings.radius,
        walkable_climb: settings.climb,
        cs: mesh.cell_size,
        ch: mesh.cell_height,
        build_bv_tree: true,
        ..Default::default()
    };
    let data = observed!(observed, "navigationDetourCreate", || {
        dt_create_nav_mesh_data(&mut params)
    })
    .map_err(|_| Error::new("NAV_BUILD_FAILED"))?;
    observed!(observed, "navigationDetourLoad", || DtNavMesh::with_data(
        data
    ))
    .map_err(|_| Error::new("NAV_LOAD_FAILED"))
}
