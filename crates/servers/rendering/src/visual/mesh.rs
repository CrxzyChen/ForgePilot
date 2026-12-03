//! Domain-owned implementation extracted from the former application root.
use crate::gpu_wgpu::drawing::Vertex3D;
use crate::resource_decode_cost;
use glam::Vec3;
pub fn cube_vertices() -> Vec<Vertex3D> {
    let faces = [
        (
            [0.0, 0.0, 1.0],
            [
                [-0.5, -0.5, 0.5],
                [0.5, -0.5, 0.5],
                [0.5, 0.5, 0.5],
                [-0.5, 0.5, 0.5],
            ],
        ),
        (
            [0.0, 0.0, -1.0],
            [
                [0.5, -0.5, -0.5],
                [-0.5, -0.5, -0.5],
                [-0.5, 0.5, -0.5],
                [0.5, 0.5, -0.5],
            ],
        ),
        (
            [1.0, 0.0, 0.0],
            [
                [0.5, -0.5, 0.5],
                [0.5, -0.5, -0.5],
                [0.5, 0.5, -0.5],
                [0.5, 0.5, 0.5],
            ],
        ),
        (
            [-1.0, 0.0, 0.0],
            [
                [-0.5, -0.5, -0.5],
                [-0.5, -0.5, 0.5],
                [-0.5, 0.5, 0.5],
                [-0.5, 0.5, -0.5],
            ],
        ),
        (
            [0.0, 1.0, 0.0],
            [
                [-0.5, 0.5, 0.5],
                [0.5, 0.5, 0.5],
                [0.5, 0.5, -0.5],
                [-0.5, 0.5, -0.5],
            ],
        ),
        (
            [0.0, -1.0, 0.0],
            [
                [-0.5, -0.5, -0.5],
                [0.5, -0.5, -0.5],
                [0.5, -0.5, 0.5],
                [-0.5, -0.5, 0.5],
            ],
        ),
    ];
    let mut vertices = Vec::with_capacity(36);
    for (normal, corners) in faces {
        let uv = [[0.0, 1.0], [1.0, 1.0], [1.0, 0.0], [0.0, 0.0]];
        for index in [0, 1, 2, 0, 2, 3] {
            vertices.push(Vertex3D {
                position: corners[index],
                normal,
                uv: uv[index],
                outline_normal: normal,
                tangent: [1.0, 0.0, 0.0, 1.0],
            });
        }
    }
    vertices
}

pub fn parse_obj_mesh(source: &str) -> Result<Vec<Vertex3D>, String> {
    resource_decode_cost::measure(
        "obj-decode",
        source.len(),
        || parse_obj_mesh_inner(source),
        |vertices| {
            (
                (vertices.len() * std::mem::size_of::<Vertex3D>()) as u64,
                vertices.len() as u64,
            )
        },
    )
}
pub fn parse_obj_mesh_inner(source: &str) -> Result<Vec<Vertex3D>, String> {
    const MAX_RECORDS: usize = 262_144;
    const MAX_VERTICES: usize = 1_048_575;
    if source.len() > 8 * 1024 * 1024 {
        return Err("OBJ source budget exceeded".into());
    }
    let mut expanded_vertices = 0usize;
    #[derive(Clone, Copy)]
    struct Reference {
        position: usize,
        texcoord: Option<usize>,
        normal: Option<usize>,
    }
    fn index(value: &str, count: usize) -> Result<usize, String> {
        let raw = value
            .parse::<isize>()
            .map_err(|_| format!("invalid OBJ index {value}"))?;
        let resolved = if raw < 0 {
            count as isize + raw
        } else {
            raw - 1
        };
        usize::try_from(resolved)
            .ok()
            .filter(|candidate| *candidate < count)
            .ok_or_else(|| format!("OBJ index {value} is out of range"))
    }
    let mut positions = Vec::<[f32; 3]>::new();
    let mut normals = Vec::<[f32; 3]>::new();
    let mut texcoords = Vec::<[f32; 2]>::new();
    let mut faces = Vec::<Vec<Reference>>::new();
    for line in source.lines().map(str::trim) {
        if let Some(values) = line.strip_prefix("v ") {
            let values = values
                .split_whitespace()
                .map(str::parse::<f32>)
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| "OBJ contains an invalid position".to_owned())?;
            if values.len() < 3 || values.iter().any(|v| !v.is_finite()) {
                return Err("OBJ position requires three numbers".to_owned());
            }
            if positions.len() >= MAX_RECORDS {
                return Err("OBJ record budget exceeded".into());
            }
            positions.push([values[0], values[1], values[2]]);
        } else if let Some(values) = line.strip_prefix("vn ") {
            let values = values
                .split_whitespace()
                .map(str::parse::<f32>)
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| "OBJ contains an invalid normal".to_owned())?;
            if values.len() < 3 || values.iter().any(|v| !v.is_finite()) {
                return Err("OBJ normal requires three numbers".to_owned());
            }
            if normals.len() >= MAX_RECORDS {
                return Err("OBJ record budget exceeded".into());
            }
            normals.push([values[0], values[1], values[2]]);
        } else if let Some(values) = line.strip_prefix("vt ") {
            let values = values
                .split_whitespace()
                .map(str::parse::<f32>)
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| "OBJ contains an invalid texture coordinate".to_owned())?;
            if values.len() < 2 || values.iter().any(|v| !v.is_finite()) {
                return Err("OBJ texture coordinate requires two numbers".to_owned());
            }
            if texcoords.len() >= MAX_RECORDS {
                return Err("OBJ record budget exceeded".into());
            }
            texcoords.push([values[0], 1.0 - values[1]]);
        } else if let Some(values) = line.strip_prefix("f ") {
            let mut face = Vec::new();
            for value in values.split_whitespace() {
                if face.len() >= MAX_VERTICES / 3 + 2 {
                    return Err("OBJ face budget exceeded".into());
                }
                let parts = value.split('/').collect::<Vec<_>>();
                face.push(Reference {
                    position: index(parts[0], positions.len())?,
                    texcoord: parts
                        .get(1)
                        .filter(|entry| !entry.is_empty())
                        .map(|entry| index(entry, texcoords.len()))
                        .transpose()?,
                    normal: parts
                        .get(2)
                        .filter(|entry| !entry.is_empty())
                        .map(|entry| index(entry, normals.len()))
                        .transpose()?,
                });
            }
            if face.len() >= 3 {
                expanded_vertices = expanded_vertices
                    .checked_add((face.len() - 2) * 3)
                    .ok_or("OBJ vertex budget overflow")?;
                if expanded_vertices > MAX_VERTICES {
                    return Err("OBJ expanded vertex budget exceeded".into());
                }
                faces.push(face);
            }
        }
    }
    let mut vertices = Vec::with_capacity(expanded_vertices);
    for face in faces {
        for triangle in (1..face.len() - 1).map(|index| [face[0], face[index], face[index + 1]]) {
            let a = Vec3::from_array(positions[triangle[0].position]);
            let b = Vec3::from_array(positions[triangle[1].position]);
            let c = Vec3::from_array(positions[triangle[2].position]);
            let face_normal = (b - a).cross(c - a).normalize_or(Vec3::Y).to_array();
            for reference in triangle {
                vertices.push(Vertex3D {
                    position: positions[reference.position],
                    normal: reference.normal.map_or(face_normal, |value| normals[value]),
                    outline_normal: reference.normal.map_or(face_normal, |value| normals[value]),
                    tangent: [1.0, 0.0, 0.0, 1.0],
                    uv: reference
                        .texcoord
                        .map_or([0.0, 0.0], |value| texcoords[value]),
                });
            }
        }
    }
    if vertices.is_empty() {
        return Err("imported OBJ has no triangulatable faces".to_owned());
    }
    Ok(vertices)
}
