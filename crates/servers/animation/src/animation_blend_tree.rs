//! Deterministic nested 1D graphs. Resource loading supplies the admitted leaf sampler.
#![allow(dead_code)]
use crate::animation_pose_layers::{Target, interpolate};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Tree {
    schema_version: String,
    id: String,
    root_id: String,
    nodes: Vec<Node>,
}
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
enum Node {
    #[serde(rename = "clip")]
    Clip { id: String, playback: Value },
    #[serde(rename = "blend1d")]
    Blend {
        id: String,
        #[serde(rename = "parameterId")]
        parameter_id: String,
        children: Vec<Child>,
    },
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Child {
    threshold: f64,
    node_id: String,
}
impl Node {
    fn id(&self) -> &str {
        match self {
            Self::Clip { id, .. } | Self::Blend { id, .. } => id,
        }
    }
}
fn semantic(id: &str) -> bool {
    let Some((kind, name)) = id.split_once(':') else {
        return false;
    };
    id.len() <= 160
        && kind.starts_with(|c: char| c.is_ascii_lowercase())
        && kind
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c))
        && name.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
}
impl Tree {
    pub fn sample(
        &self,
        parameters: &BTreeMap<String, f64>,
        mut leaf: impl FnMut(&Value) -> Result<Vec<Target>, String>,
    ) -> Result<Vec<Target>, String> {
        if self.schema_version != "1.0.0"
            || !semantic(&self.id)
            || self.nodes.is_empty()
            || self.nodes.len() > 256
        {
            return Err("Invalid tree version, identity or budget".into());
        }
        let nodes: BTreeMap<&str, &Node> = self.nodes.iter().map(|n| (n.id(), n)).collect();
        if nodes.len() != self.nodes.len() || !nodes.contains_key(self.root_id.as_str()) {
            return Err("Duplicate tree node or unknown root".into());
        }
        let mut sampled = BTreeMap::new();
        let mut instances = BTreeSet::new();
        let mut clock = None;
        for node in &self.nodes {
            if !semantic(node.id()) {
                return Err("Invalid tree node identity".into());
            }
            match node {
                Node::Clip { id, playback } => {
                    let rate = playback["simulationTicksPerSecond"]
                        .as_u64()
                        .ok_or("Invalid leaf clock")?;
                    if clock.is_some_and(|c| c != rate) {
                        return Err("Tree leaf clock mismatch".into());
                    }
                    clock = Some(rate);
                    let instance = playback["instanceId"]
                        .as_str()
                        .ok_or("Missing leaf instance")?;
                    if !instances.insert(instance) {
                        return Err("Duplicate leaf instance".into());
                    }
                    sampled.insert(id.as_str(), leaf(playback)?);
                }
                Node::Blend {
                    parameter_id,
                    children,
                    ..
                } => {
                    if parameter_id.len() > 80
                        || !parameter_id.starts_with(|c: char| c.is_ascii_lowercase())
                        || !parameter_id.bytes().all(|c| {
                            c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c)
                        })
                        || !parameters.get(parameter_id).is_some_and(|v| v.is_finite())
                    {
                        return Err("Missing or invalid blend parameter".into());
                    }
                    if !(2..=64).contains(&children.len()) {
                        return Err("Invalid child budget".into());
                    }
                    let mut sorted: Vec<&Child> = children.iter().collect();
                    for child in &sorted {
                        if !child.threshold.is_finite()
                            || !nodes.contains_key(child.node_id.as_str())
                        {
                            return Err("Invalid child reference or threshold".into());
                        }
                    }
                    sorted.sort_by(|a, b| a.threshold.total_cmp(&b.threshold));
                    for pair in sorted.windows(2) {
                        if pair[0].threshold == pair[1].threshold
                            || !(pair[1].threshold - pair[0].threshold).is_finite()
                        {
                            return Err("Duplicate or overflowing threshold interval".into());
                        }
                    }
                }
            }
        }
        fn depth<'a>(
            id: &'a str,
            nodes: &BTreeMap<&'a str, &'a Node>,
            visiting: &mut BTreeSet<&'a str>,
            depths: &mut BTreeMap<&'a str, usize>,
        ) -> Result<usize, String> {
            if visiting.contains(id) {
                return Err("Blend tree cycle".into());
            }
            if let Some(value) = depths.get(id) {
                return Ok(*value);
            }
            visiting.insert(id);
            let mut value = 1;
            if let Node::Blend { children, .. } = nodes[id] {
                for child in children {
                    value = value.max(1 + depth(&child.node_id, nodes, visiting, depths)?);
                }
            }
            visiting.remove(id);
            if value > 16 {
                return Err("Tree depth budget exceeded".into());
            }
            depths.insert(id, value);
            Ok(value)
        }
        let mut depths = BTreeMap::new();
        for id in nodes.keys() {
            depth(id, &nodes, &mut BTreeSet::new(), &mut depths)?;
        }
        fn evaluate<'a>(
            id: &'a str,
            nodes: &BTreeMap<&'a str, &'a Node>,
            parameters: &BTreeMap<String, f64>,
            cache: &mut BTreeMap<&'a str, Vec<Target>>,
        ) -> Result<Vec<Target>, String> {
            if let Some(value) = cache.get(id) {
                return Ok(value.clone());
            }
            let Node::Blend {
                parameter_id,
                children,
                ..
            } = nodes[id]
            else {
                return Err("Missing sampled leaf".into());
            };
            let mut sorted: Vec<&Child> = children.iter().collect();
            sorted.sort_by(|a, b| a.threshold.total_cmp(&b.threshold));
            let value = parameters[parameter_id];
            let result = if value <= sorted[0].threshold {
                evaluate(&sorted[0].node_id, nodes, parameters, cache)?
            } else if value >= sorted.last().unwrap().threshold {
                evaluate(&sorted.last().unwrap().node_id, nodes, parameters, cache)?
            } else {
                let right = sorted.iter().position(|c| c.threshold >= value).unwrap();
                let a = sorted[right - 1];
                let b = sorted[right];
                interpolate(
                    &evaluate(&a.node_id, nodes, parameters, cache)?,
                    &evaluate(&b.node_id, nodes, parameters, cache)?,
                    (value - a.threshold) / (b.threshold - a.threshold),
                )?
            };
            cache.insert(id, result.clone());
            Ok(result)
        }
        evaluate(&self.root_id, &nodes, parameters, &mut sampled)
    }
}
