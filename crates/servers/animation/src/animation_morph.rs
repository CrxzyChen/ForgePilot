//! Derived corner deformation before GPU skinning. Semantic seam references may repeat.
#![allow(dead_code)]
/// Numerical corner interface; the host retains packing and skin influences.
pub trait MorphCorner: Clone {
    fn morph_fields(&self) -> [[f32; 4]; 4];
    fn set_morph_fields(&mut self, fields: [[f32; 4]; 4]);
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Definition {
    version: String,
    base_source_hash: String,
    corner_ids: Vec<String>,
    targets: Vec<MorphTarget>,
    part_transform: Option<[f64; 16]>,
}
#[derive(Debug)]
pub struct MorphProgram {
    profile_hash: String,
    base_source_hash: String,
    targets: [(String, f64); 2],
    plans: Vec<[Option<MorphDelta>; 2]>,
    transform: Option<Transform>,
}
fn hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn semantic(value: &str, prefix: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix(prefix).is_some_and(|tail| {
            tail.as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphanumeric)
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
fn bounded_weight(value: f64) -> bool {
    value.is_finite() && (-1.0..=1.0).contains(&value)
}
impl MorphProgram {
    pub fn parse(bytes: &[u8], verified_profile_hash: &str) -> Result<Self, String> {
        if bytes.len() > 256 * 1024 || !hash(verified_profile_hash) {
            return Err("Controller morph byte/hash budget".into());
        }
        let mut d: Definition = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        if d.version != "native-controller-morph/1"
            || !hash(&d.base_source_hash)
            || d.corner_ids.len() != 1536
            || d.targets.len() != 2
            || d.corner_ids.iter().any(|id| !semantic(id, "vertex:"))
        {
            return Err("Controller morph source identity/count".into());
        }
        d.targets.sort_by(|a, b| a.id.cmp(&b.id));
        let ids: BTreeSet<_> = d.corner_ids.iter().map(String::as_str).collect();
        let mut names = BTreeSet::new();
        let mut target_ids = BTreeSet::new();
        let mut total = 0;
        let mut sparse = Vec::new();
        for target in &d.targets {
            if !semantic(&target.id, "morph:")
                || target.name.trim().is_empty()
                || target.name.len() > 160
                || !names.insert(target.name.as_str())
                || !target_ids.insert(target.id.as_str())
                || !bounded_weight(target.default_weight)
            {
                return Err("Controller morph target identity/default weight".into());
            }
            total += target.deltas.len();
            if total > 3072 {
                return Err("Controller morph delta budget".into());
            }
            let mut plan = BTreeMap::new();
            for delta in &target.deltas {
                if !ids.contains(delta.vertex_id.as_str())
                    || plan.insert(delta.vertex_id.as_str(), delta).is_some()
                    || delta
                        .position
                        .iter()
                        .chain(delta.normal.iter().flatten())
                        .chain(delta.tangent.iter().flatten())
                        .any(|v| !v.is_finite())
                {
                    return Err("Controller morph delta identity/value".into());
                }
            }
            sparse.push(plan);
        }
        let plans = d
            .corner_ids
            .iter()
            .map(|id| {
                std::array::from_fn(|i| sparse[i].get(id.as_str()).map(|delta| (*delta).clone()))
            })
            .collect();
        Ok(Self {
            profile_hash: verified_profile_hash.into(),
            base_source_hash: d.base_source_hash,
            targets: std::array::from_fn(|i| {
                (d.targets[i].id.clone(), d.targets[i].default_weight)
            }),
            plans,
            transform: admitted_transform(d.part_transform)?,
        })
    }
    pub fn profile_hash(&self) -> &str {
        &self.profile_hash
    }
    pub fn deform<V: MorphCorner>(
        &self,
        base: &[V],
        verified_base_hash: &str,
        weights: &BTreeMap<String, f64>,
    ) -> Result<Vec<V>, String> {
        if verified_base_hash != self.base_source_hash
            || base.len() != self.plans.len()
            || weights.len() > 2
            || weights.iter().any(|(id, w)| {
                !self.targets.iter().any(|(known, _)| known == id) || !bounded_weight(*w)
            })
        {
            return Err("Controller morph source/weight/count mismatch".into());
        }
        let weights: [f64; 2] = std::array::from_fn(|i| {
            *weights
                .get(&self.targets[i].0)
                .unwrap_or(&self.targets[i].1)
        });
        let mut output = base.to_vec();
        for (vertex, plans) in output.iter_mut().zip(&self.plans) {
            deform_corner(
                vertex,
                plans
                    .iter()
                    .enumerate()
                    .filter_map(|(i, d)| d.as_ref().map(|delta| (weights[i], delta))),
                self.transform,
            )?;
        }
        Ok(output)
    }
}
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MorphDelta {
    pub vertex_id: String,
    pub position: [f64; 3],
    pub normal: Option<[f64; 3]>,
    pub tangent: Option<[f64; 3]>,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MorphTarget {
    pub id: String,
    pub name: String,
    pub default_weight: f64,
    pub deltas: Vec<MorphDelta>,
}
fn unit(v: [f64; 3]) -> Result<[f64; 3], String> {
    let length = v[0].hypot(v[1]).hypot(v[2]);
    if !length.is_finite() || length < 1e-12 {
        return Err("Singular morph direction".into());
    }
    Ok(v.map(|n| n / length))
}
pub fn deform_corners<V: MorphCorner>(
    targets: &[MorphTarget],
    base: &[V],
    ids: &[String],
    weights: &BTreeMap<String, f64>,
) -> Result<Vec<V>, String> {
    deform_corners_transformed(targets, base, ids, weights, None)
}
pub fn deform_corners_transformed<V: MorphCorner>(
    targets: &[MorphTarget],
    base: &[V],
    ids: &[String],
    weights: &BTreeMap<String, f64>,
    part_transform: Option<[f64; 16]>,
) -> Result<Vec<V>, String> {
    let transform = admitted_transform(part_transform)?;
    if targets.is_empty()
        || targets.len() > 64
        || base.is_empty()
        || base.len() > 1_000_000
        || base.len() != ids.len()
    {
        return Err("Invalid morph corner budget/mapping".into());
    }
    let mut sorted: Vec<_> = targets.iter().collect();
    sorted.sort_by(|a, b| a.id.cmp(&b.id));
    let known: BTreeSet<_> = targets.iter().map(|t| t.id.as_str()).collect();
    if known.len() != targets.len()
        || weights
            .iter()
            .any(|(id, w)| !known.contains(id.as_str()) || !w.is_finite() || w.abs() > 1e6)
    {
        return Err("Invalid morph weights/identity".into());
    }
    let mut prepared = Vec::new();
    let mut total = 0;
    for target in sorted {
        let weight = *weights.get(&target.id).unwrap_or(&target.default_weight);
        if !weight.is_finite() || weight.abs() > 1e6 {
            return Err("Invalid morph weight".into());
        }
        total += target.deltas.len();
        if total > 1_000_000 {
            return Err("Morph delta budget".into());
        }
        let mut deltas = BTreeMap::new();
        for delta in &target.deltas {
            if deltas.insert(delta.vertex_id.as_str(), delta).is_some()
                || delta
                    .position
                    .iter()
                    .chain(delta.normal.iter().flatten())
                    .chain(delta.tangent.iter().flatten())
                    .any(|v| !v.is_finite())
            {
                return Err("Invalid morph delta".into());
            }
        }
        prepared.push((weight, deltas));
    }
    let mut output = base.to_vec();
    for (vertex, id) in output.iter_mut().zip(ids) {
        deform_corner(
            vertex,
            prepared
                .iter()
                .filter_map(|(weight, plan)| plan.get(id.as_str()).map(|d| (*weight, *d))),
            transform,
        )?;
    }
    Ok(output)
}
type Transform = (glam::DMat4, glam::DMat4);
fn deform_corner<'a, V: MorphCorner>(
    vertex: &mut V,
    deltas: impl IntoIterator<Item = (f64, &'a MorphDelta)>,
    transform: Option<Transform>,
) -> Result<(), String> {
    let mut fields = vertex.morph_fields();
    let xyz = |v: [f32; 4]| [v[0] as f64, v[1] as f64, v[2] as f64];
    let mut p = xyz(fields[0]);
    let mut n = xyz(fields[1]);
    let mut t = xyz(fields[2]);
    let mut o = xyz(fields[3]);
    if fields[2][3].abs() != 1.0
        || p.iter()
            .chain(&n)
            .chain(&t)
            .chain(&o)
            .any(|v| !v.is_finite())
    {
        return Err("Invalid morph base corner".into());
    }
    let direction = |matrix: glam::DMat4, v: [f64; 3]| {
        matrix
            .transform_vector3(glam::DVec3::from_array(v))
            .to_array()
    };
    if let Some((matrix, inverse)) = transform {
        n = unit(direction(matrix.transpose(), n))?;
        o = unit(direction(matrix.transpose(), o))?;
        t = unit(direction(inverse, t))?;
    }
    for (w, d) in deltas {
        let offset = if let Some((matrix, _)) = transform {
            direction(matrix, d.position)
        } else {
            d.position
        };
        for axis in 0..3 {
            p[axis] += offset[axis] * w;
            if let Some(normal) = d.normal {
                n[axis] += normal[axis] * w;
                o[axis] += normal[axis] * w;
            }
            if let Some(tangent) = d.tangent {
                t[axis] += tangent[axis] * w;
            }
        }
    }
    if let Some((matrix, inverse)) = transform {
        n = direction(inverse.transpose(), n);
        o = direction(inverse.transpose(), o);
        t = direction(matrix, t);
    }
    n = unit(n)?;
    o = unit(o)?;
    let dot = t.iter().zip(n).map(|(a, b)| a * b).sum::<f64>();
    for axis in 0..3 {
        t[axis] -= dot * n[axis];
    }
    t = unit(t)?;
    let [position, normal, tangent, outline] = &mut fields;
    for (field, values) in [(position, p), (normal, n), (tangent, t), (outline, o)] {
        for axis in 0..3 {
            let value = values[axis] as f32;
            if !value.is_finite() {
                return Err("Morph f32 overflow".into());
            }
            field[axis] = value;
        }
    }

    vertex.set_morph_fields(fields);
    Ok(())
}

fn admitted_transform(part_transform: Option<[f64; 16]>) -> Result<Option<Transform>, String> {
    Ok(if let Some(m) = part_transform {
        let matrix = glam::DMat4::from_cols_array(&m);
        let scale = matrix.x_axis.truncate().length()
            * matrix.y_axis.truncate().length()
            * matrix.z_axis.truncate().length();
        if m.iter().any(|v| !v.is_finite())
            || m[3] != 0.0
            || m[7] != 0.0
            || m[11] != 0.0
            || m[15] != 1.0
            || !scale.is_finite()
            || scale == 0.0
            || matrix.determinant().abs() <= scale * 1e-12
        {
            return Err("Invalid morph part transform".into());
        }
        let inverse = matrix.inverse();
        if !inverse.is_finite() {
            return Err("Invalid morph inverse transform".into());
        }
        Some((matrix, inverse))
    } else {
        None
    })
}
#[cfg(test)]
#[path = "animation_morph/tests.rs"]
mod tests;
