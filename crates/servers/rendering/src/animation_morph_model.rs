//! Derive authoring part/array frames from the revision-verified model source.
use glam::{DMat4, DQuat, DVec3};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

struct Scalars<'a> {
    expressions: BTreeMap<&'a str, &'a Value>,
    values: BTreeMap<String, f64>,
    visiting: BTreeSet<String>,
}
impl Scalars<'_> {
    fn eval(&mut self, value: &Value, depth: usize) -> Result<f64, String> {
        if depth > 512 {
            return Err("Morph model expression depth".into());
        }
        let result = if let Some(n) = value.as_f64() {
            n
        } else if let Some(id) = value["parameter"].as_str() {
            if let Some(n) = self.values.get(id) {
                return Ok(*n);
            }
            if !self.visiting.insert(id.into()) {
                return Err("Morph model parameter cycle".into());
            }
            let expression = *self
                .expressions
                .get(id)
                .ok_or("Missing morph model parameter")?;
            let n = self.eval(expression, depth + 1)?;
            self.visiting.remove(id);
            self.values.insert(id.into(), n);
            n
        } else {
            let a = self.eval(&value["left"], depth + 1)?;
            let b = self.eval(&value["right"], depth + 1)?;
            match value["op"].as_str() {
                Some("add") => a + b,
                Some("subtract") => a - b,
                Some("multiply") => a * b,
                Some("divide") if b != 0.0 => a / b,
                _ => return Err("Invalid morph model scalar operation".into()),
            }
        };
        if !result.is_finite() || result.abs() > 1e6 {
            return Err("Invalid morph model scalar range".into());
        }
        Ok(result)
    }
    fn vector(&mut self, value: &Value) -> Result<DVec3, String> {
        let values = value
            .as_array()
            .filter(|a| a.len() == 3)
            .ok_or("Invalid morph model vector")?;
        Ok(DVec3::new(
            self.eval(&values[0], 0)?,
            self.eval(&values[1], 0)?,
            self.eval(&values[2], 0)?,
        ))
    }
    fn local(&mut self, part: &Value, copy: usize) -> Result<DMat4, String> {
        let transform = &part["transform"];
        let mut translation = self.vector(&transform["translation"])?;
        if copy > 0 {
            translation += self.vector(&part["array"]["step"])? * copy as f64;
        }
        let scale = self.vector(&transform["scale"])?;
        if scale.min_element() <= 0.0 {
            return Err("Invalid morph model scale".into());
        }
        let q = transform["rotation"]
            .as_array()
            .filter(|a| a.len() == 4)
            .ok_or("Invalid morph model rotation")?;
        let mut rotation = [0.0; 4];
        for (out, v) in rotation.iter_mut().zip(q) {
            *out = v
                .as_f64()
                .filter(|n| n.is_finite())
                .ok_or("Invalid morph model rotation")?;
        }
        if (rotation.iter().map(|n| n * n).sum::<f64>().sqrt() - 1.0).abs() > 1e-6 {
            return Err("Non-unit morph model rotation".into());
        }
        // The same un-normalized unit-quaternion TRS formula as modelPartTransforms.
        let matrix =
            DMat4::from_scale_rotation_translation(scale, DQuat::from_array(rotation), translation);
        if !matrix.is_finite() {
            return Err("Morph model matrix overflow".into());
        }
        Ok(matrix)
    }
}
fn world(
    id: &str,
    parts: &BTreeMap<&str, &Value>,
    scalars: &mut Scalars<'_>,
    cache: &mut BTreeMap<String, DMat4>,
    visiting: &mut BTreeSet<String>,
) -> Result<DMat4, String> {
    if let Some(m) = cache.get(id) {
        return Ok(*m);
    }
    if !visiting.insert(id.into()) {
        return Err("Morph model parent cycle".into());
    }
    let part = *parts.get(id).ok_or("Missing morph model parent")?;
    let parent = if part["parentId"].is_null() {
        DMat4::IDENTITY
    } else {
        world(
            part["parentId"]
                .as_str()
                .ok_or("Invalid morph model parent")?,
            parts,
            scalars,
            cache,
            visiting,
        )?
    };
    let matrix = parent * scalars.local(part, 0)?;
    if !matrix.is_finite() {
        return Err("Morph model world matrix overflow".into());
    }
    visiting.remove(id);
    cache.insert(id.into(), matrix);
    Ok(matrix)
}
pub fn part_transforms(model: &Value) -> Result<BTreeMap<String, [f64; 16]>, String> {
    let parameters = model["parameters"]
        .as_array()
        .filter(|a| a.len() <= 256)
        .ok_or("Invalid morph model parameters")?;
    let mut scalars = Scalars {
        expressions: BTreeMap::new(),
        values: BTreeMap::new(),
        visiting: BTreeSet::new(),
    };
    for p in parameters {
        let id = p["id"].as_str().ok_or("Invalid morph model parameter ID")?;
        if scalars.expressions.insert(id, &p["value"]).is_some() {
            return Err("Duplicate morph model parameter".into());
        }
    }
    let source = model["parts"]
        .as_array()
        .filter(|a| a.len() <= 250)
        .ok_or("Invalid morph model parts")?;
    let mut parts = BTreeMap::new();
    let mut all = BTreeSet::new();
    for part in source {
        let id = part["id"].as_str().ok_or("Missing morph model part ID")?;
        if parts.insert(id, part).is_some() || !all.insert(id.to_owned()) {
            return Err("Duplicate morph model part ID".into());
        }
    }
    let mut cache = BTreeMap::new();
    let mut visiting = BTreeSet::new();
    for id in parts.keys() {
        world(id, &parts, &mut scalars, &mut cache, &mut visiting)?;
    }
    for part in source {
        if part.get("array").is_some() {
            let parent = part["parentId"]
                .as_str()
                .map(|id| cache.get(id).copied().ok_or("Missing morph model parent"))
                .transpose()?
                .unwrap_or(DMat4::IDENTITY);
            let instances = part["array"]["instanceIds"]
                .as_array()
                .filter(|a| a.len() <= 250)
                .ok_or("Invalid morph model array")?;
            for (index, value) in instances.iter().enumerate() {
                let id = value.as_str().ok_or("Invalid morph model instance ID")?;
                if !all.insert(id.to_owned()) || all.len() > 250 {
                    return Err("Duplicate/over-budget morph model instances".into());
                }
                let matrix = parent * scalars.local(part, index + 1)?;
                if !matrix.is_finite() {
                    return Err("Morph model instance matrix overflow".into());
                }
                cache.insert(id.to_owned(), matrix);
            }
        }
    }
    Ok(cache
        .into_iter()
        .map(|(id, m)| (id, m.to_cols_array()))
        .collect())
}
